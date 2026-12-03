import { constants } from "node:fs";
import {
	lstat,
	mkdir,
	open,
	readFile,
	rename,
	rm,
	writeFile,
} from "node:fs/promises";
import path from "node:path";

export function dataRoot(): string {
	return path.resolve(
		/* turbopackIgnore: true */ process.env.REPLAY_DATA_DIR ||
			path.join(/* turbopackIgnore: true */ process.cwd(), ".replay"),
	);
}

export function runPath(runId: string): string {
	if (!/^[A-Za-z0-9][A-Za-z0-9_-]*$/.test(runId))
		throw new Error(
			"Run ID must contain only letters, numbers, underscores, and hyphens",
		);
	return path.join(/* turbopackIgnore: true */ dataRoot(), runId);
}

export function safeArtifactPath(runId: string, filename: string): string {
	if (
		!/^[A-Za-z0-9][A-Za-z0-9_.-]*\.png$/.test(filename) ||
		filename.includes("..")
	)
		throw new Error("Invalid artifact filename");
	return path.join(
		/* turbopackIgnore: true */ runPath(runId),
		"artifacts",
		filename,
	);
}

export async function readArtifact(
	runId: string,
	filename: string,
): Promise<Buffer> {
	const root = runPath(runId);
	for (const directory of [
		root,
		path.join(/* turbopackIgnore: true */ root, "artifacts"),
	]) {
		const info = await lstat(directory);
		if (!info.isDirectory() || info.isSymbolicLink())
			throw new Error("Invalid artifact directory");
	}
	const file = await open(
		/* turbopackIgnore: true */ safeArtifactPath(runId, filename),
		constants.O_RDONLY | constants.O_NOFOLLOW,
	);
	try {
		if (!(await file.stat()).isFile())
			throw new Error("Artifact is not a regular file");
		return await file.readFile();
	} finally {
		await file.close();
	}
}

export async function atomicJson(
	filename: string,
	value: unknown,
): Promise<void> {
	const temporary = `${filename}.${process.pid}.${crypto.randomUUID()}.new`;
	try {
		await writeFile(temporary, JSON.stringify(value), {
			mode: 0o600,
			flag: "wx",
		});
		await rename(temporary, filename);
	} finally {
		await rm(temporary, { force: true });
	}
}

// Linux /proc starttime is monotonic since boot and distinguishes recycled PIDs.
export async function processIdentity(pid: number): Promise<string | null> {
	try {
		const [stat, bootId] = await Promise.all([
			readFile(`/proc/${pid}/stat`, "utf8"),
			readFile("/proc/sys/kernel/random/boot_id", "utf8"),
		]);
		const fields = stat.slice(stat.lastIndexOf(")") + 2).split(" ");
		if (fields[0] === "Z") return null;
		if (!fields[19]) throw new Error(`Invalid process identity for PID ${pid}`);
		return `${bootId.trim()}:${fields[19]}`;
	} catch (error) {
		if (
			["ENOENT", "ESRCH"].includes((error as NodeJS.ErrnoException).code ?? "")
		)
			return null;
		throw error;
	}
}

export async function lockRun(root: string): Promise<() => Promise<void>> {
	const lock = path.join(root, ".lock");
	const start = Date.now();
	const identity = await processIdentity(process.pid);
	if (!identity)
		throw new Error(
			"Replay requires Linux /proc process identities for safe cleanup",
		);
	for (;;) {
		try {
			await mkdir(lock);
			try {
				await atomicJson(path.join(lock, "owner.json"), {
					pid: process.pid,
					identity,
				});
			} catch (error) {
				await rm(lock, { recursive: true, force: true });
				throw error;
			}
			return async () => {
				await rm(lock, { recursive: true, force: true });
			};
		} catch (error) {
			if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
			try {
				const owner = JSON.parse(
					await readFile(path.join(lock, "owner.json"), "utf8"),
				) as { pid: number; identity: string };
				if ((await processIdentity(owner.pid)) !== owner.identity) {
					await rm(lock, { recursive: true, force: true });
					continue;
				}
			} catch (readError) {
				if ((readError as NodeJS.ErrnoException).code !== "ENOENT")
					throw readError;
				// Allow the lock creator time to write its identity before reclaiming an abandoned lock.
				const age =
					Date.now() -
					(await lstat(lock).catch(() => ({ mtimeMs: Date.now() }))).mtimeMs;
				if (age > 5_000) {
					await rm(lock, { recursive: true, force: true });
					continue;
				}
			}
			// A checkout can hold the lock during a bounded two-minute git request.
			if (Date.now() - start > 180_000)
				throw new Error(
					"Timed out waiting 180 seconds for the run lock; retry stop after the active operation finishes",
				);
			await new Promise((resolve) => setTimeout(resolve, 100));
		}
	}
}
