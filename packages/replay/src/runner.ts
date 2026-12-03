import { constants } from "node:fs";
import { lstat, mkdir, open, writeFile } from "node:fs/promises";
import net from "node:net";
import path from "node:path";
import { capture } from "./capture.ts";
import { parseReplayConfig } from "./config.ts";
import {
	assertTrustedRepository,
	parsePullRequestUrl,
	resolvePullRequest,
	validateRepositoryMatch,
} from "./github.ts";
import {
	cleanup,
	git,
	type ServerRecord,
	serverIsRunning,
	serverOwnsLoopbackPort,
	startServer,
} from "./processes.ts";
import {
	dataRoot,
	lockRun,
	readArtifact,
	runPath,
	safeArtifactPath,
} from "./storage.ts";
import type { ComparisonResult, ComparisonStatus } from "./types.ts";

export {
	assertTrustedRepository,
	parsePullRequestUrl,
	readArtifact,
	safeArtifactPath,
	validateRepositoryMatch,
};

export interface RunComparisonOptions {
	runId: string;
	repositoryUrl: string;
	pullRequestUrl: string;
	checkpoint?: () => Promise<void>;
	onProgress: (
		status: Exclude<
			ComparisonStatus,
			"queued" | "completed" | "failed" | "stopped"
		>,
		progress: string,
	) => Promise<void>;
}

async function checkStopped(root: string): Promise<void> {
	try {
		await lstat(path.join(root, "stop"));
	} catch (error) {
		if ((error as NodeJS.ErrnoException).code === "ENOENT") return;
		throw error;
	}
	throw new Error("Comparison was stopped");
}

async function allocatePort(): Promise<number> {
	return new Promise((resolve, reject) => {
		const server = net.createServer();
		server.once("error", reject);
		server.listen(0, "127.0.0.1", () => {
			const address = server.address();
			if (!address || typeof address === "string") {
				server.close();
				reject(new Error("Could not allocate a loopback port"));
				return;
			}
			server.close((error) => (error ? reject(error) : resolve(address.port)));
		});
	});
}

async function waitReady(
	root: string,
	record: ServerRecord,
	readyPath: string,
	checkpoint: () => Promise<void>,
): Promise<void> {
	const url = `http://127.0.0.1:${record.port}`;
	// Give development servers 60 seconds to start; fail rather than report a fictitious URL.
	const deadline = Date.now() + 60_000;
	while (Date.now() < deadline) {
		await checkpoint();
		if (!(await serverIsRunning(root, record)))
			throw new Error(
				`${record.side} server exited before becoming ready; inspect ${record.side}.log in the run directory`,
			);
		let ready = false;
		try {
			const response = await fetch(new URL(readyPath, url), {
				redirect: "manual",
				signal: AbortSignal.timeout(2_000),
			});
			ready = response.ok;
		} catch {
			/* Retry connection failures until the startup deadline. */
		}
		if (ready && (await serverOwnsLoopbackPort(record))) return;
		await new Promise((resolve) => setTimeout(resolve, 250));
	}
	throw new Error(
		`${record.side} server did not return HTTP 2xx from ${readyPath} within 60 seconds; inspect ${record.side}.log`,
	);
}

async function readBaseConfig(root: string) {
	const filename = path.join(root, "base", "replay.config.json");
	const file = await open(
		filename,
		constants.O_RDONLY | constants.O_NOFOLLOW,
	).catch((error: unknown) => {
		throw new Error(
			`Cannot open base replay.config.json as a regular non-symlink file: ${error instanceof Error ? error.message : String(error)}`,
			{ cause: error },
		);
	});
	try {
		if (!(await file.stat()).isFile())
			throw new Error("Base replay.config.json must be a regular file");
		return parseReplayConfig(JSON.parse(await file.readFile("utf8")));
	} catch (error) {
		throw new Error(
			`Invalid base replay.config.json: ${error instanceof Error ? error.message : String(error)}`,
			{ cause: error },
		);
	} finally {
		await file.close();
	}
}

export async function runComparison(
	options: RunComparisonOptions,
): Promise<ComparisonResult> {
	const root = runPath(options.runId);
	const repository = validateRepositoryMatch(
		options.repositoryUrl,
		options.pullRequestUrl,
	);
	assertTrustedRepository(repository);
	if (process.platform !== "linux")
		throw new Error(
			"Replay currently requires Linux /proc for safe persistent process ownership",
		);
	await mkdir(dataRoot(), { recursive: true, mode: 0o700 });
	await mkdir(root, { recursive: true, mode: 0o700 });
	const info = await lstat(root);
	if (!info.isDirectory() || info.isSymbolicLink())
		throw new Error("Invalid run directory");
	const unlock = await lockRun(root);
	const checkpoint = async () => {
		await checkStopped(root);
		await options.checkpoint?.();
	};
	try {
		await checkpoint();
		// A reclaimed durable job reuses its run ID. Release only this run's
		// recorded processes/worktrees before retrying an interrupted attempt.
		await cleanup(root);
		await mkdir(path.join(root, "artifacts"), { recursive: true, mode: 0o700 });
		await options.onProgress("resolving", "Resolving pull request");
		const pr = await resolvePullRequest(
			options.pullRequestUrl,
			options.repositoryUrl,
		);
		await checkpoint();
		await options.onProgress(
			"starting",
			"Fetching exact base and head commits",
		);
		await git(root, ["init", "--bare", "repo.git"]);
		await git(root, [
			"--git-dir=repo.git",
			"fetch",
			"--no-tags",
			`https://github.com/${pr.repository}.git`,
			pr.baseSha,
		]);
		await checkpoint();
		await git(root, [
			"--git-dir=repo.git",
			"fetch",
			"--no-tags",
			`https://github.com/${pr.headRepository}.git`,
			pr.headSha,
		]);
		await checkpoint();
		await git(root, [
			"--git-dir=repo.git",
			"worktree",
			"add",
			"--detach",
			path.join(root, "base"),
			pr.baseSha,
		]);
		await git(root, [
			"--git-dir=repo.git",
			"worktree",
			"add",
			"--detach",
			path.join(root, "head"),
			pr.headSha,
		]);
		await checkpoint();
		const config = await readBaseConfig(root);
		const basePort = await allocatePort();
		let headPort = await allocatePort();
		while (headPort === basePort) headPort = await allocatePort();
		// Ports are reserved by the OS then released just before startup; another process can race.
		const base = await startServer(root, "base", config.app.command, basePort);
		const head = await startServer(root, "head", config.app.command, headPort);
		await Promise.all([
			waitReady(root, base, config.app.readyPath, checkpoint),
			waitReady(root, head, config.app.readyPath, checkpoint),
		]);
		const baseUrl = `http://127.0.0.1:${basePort}`;
		const headUrl = `http://127.0.0.1:${headPort}`;
		await options.onProgress(
			"capturing",
			"Running journeys and comparing screenshots",
		);
		const journeys = await capture(root, config, baseUrl, headUrl, checkpoint);
		await checkpoint();
		for (const server of [base, head]) {
			if (!(await serverIsRunning(root, server)))
				throw new Error(`${server.side} server exited during capture`);
		}
		const result: ComparisonResult = {
			repository: pr.repository,
			pullRequestNumber: pr.number,
			title: pr.title,
			baseSha: pr.baseSha,
			headSha: pr.headSha,
			baseUrl,
			headUrl,
			journeys,
			ai: { status: "unavailable", reason: "AI analysis is not configured" },
		};
		await options.onProgress(
			"capturing",
			"Browser evidence captured; awaiting durable result persistence",
		);
		return result;
	} catch (error) {
		try {
			await cleanup(root);
		} catch (cleanupError) {
			throw new AggregateError(
				[error, cleanupError],
				"Comparison failed and cleanup also failed; call stopComparison to retry cleanup",
			);
		}
		throw error;
	} finally {
		await unlock();
	}
}

export async function stopComparison(runId: string): Promise<void> {
	const root = runPath(runId);
	const info = await lstat(root).catch((error: unknown) => {
		if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
		throw error;
	});
	// A queued run has not created any resources yet.
	if (!info) return;
	if (!info.isDirectory() || info.isSymbolicLink())
		throw new Error("Invalid run directory");
	// Signal an in-progress run before waiting for its lock.
	await writeFile(path.join(root, "stop"), "", { flag: "a", mode: 0o600 });
	const unlock = await lockRun(root);
	try {
		await cleanup(root);
	} finally {
		await unlock();
	}
}
