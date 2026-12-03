import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import {
	copyFile,
	mkdir,
	readFile,
	rm,
	symlink,
	writeFile,
} from "node:fs/promises";
import path from "node:path";
import { test } from "node:test";
import { pathToFileURL } from "node:url";
import { chromium } from "playwright";
import { PNG } from "pngjs";
import { readServers } from "./processes.ts";
import { readArtifact, runComparison, stopComparison } from "./runner.ts";
import { processIdentity } from "./storage.ts";

test("runs isolated base and fork head, compares real images and keeps servers until stopped", {
	skip: process.platform !== "linux" || !existsSync(chromium.executablePath()),
}, async () => {
	const root = path.resolve(
		import.meta.dirname,
		"..",
		`.test-data-${process.pid}`,
	);
	const work = path.join(root, "fixture");
	const bin = path.join(root, "bin");
	const data = path.join(root, "runs");
	const original = {
		path: process.env.PATH,
		data: process.env.REPLAY_DATA_DIR,
		trusted: process.env.REPLAY_TRUSTED_REPOSITORIES,
		secret: process.env.REPLAY_TEST_SECRET,
		githubToken: process.env.REPLAY_GITHUB_TOKEN,
	};
	const originalFetch = globalThis.fetch;
	const gitPath = execFileSync("which", ["git"], { encoding: "utf8" }).trim();
	const git = (...args: string[]) =>
		execFileSync(gitPath, ["-c", "commit.gpgsign=false", ...args], {
			cwd: work,
		});
	const sha = () =>
		execFileSync(gitPath, ["rev-parse", "HEAD"], {
			cwd: work,
			encoding: "utf8",
		}).trim();
	let runStarted = false;
	try {
		await mkdir(work, { recursive: true });
		await mkdir(bin);
		git("init");
		git("config", "user.name", "Replay Test");
		git("config", "user.email", "replay@example.invalid");
		const config = {
			version: 1,
			app: { command: ["node", "server.mjs"], readyPath: "/" },
			viewport: { width: 320, height: 240 },
			journeys: [
				{
					id: "cart",
					name: "Cart",
					steps: [
						{
							id: "open",
							name: "Open",
							actions: [
								{ type: "goto", path: "/" },
								{ type: "fill", testId: "coupon", value: "SAVE20" },
								{ type: "select", testId: "size", value: "M" },
								{ type: "check", testId: "check" },
								{ type: "uncheck", testId: "check" },
							],
							assertions: [
								{ testId: "total", equals: "wrong" },
								{ testId: "total", equals: "10" },
							],
						},
						{
							id: "apply",
							name: "Apply",
							actions: [
								{ type: "click", testId: "apply" },
								{ type: "waitFor", testId: "state", equals: "Applied" },
							],
							assertions: [
								{ testId: "total", equals: "10" },
								{ testId: "total", equals: "20" },
							],
						},
					],
				},
			],
		};
		const server = (value: string, color: string) =>
			`import http from "node:http"; import fs from "node:fs"; if(process.env.REPLAY_TEST_SECRET || process.env.REPLAY_GITHUB_TOKEN) throw new Error("Secret leaked"); const side=process.cwd().split("/").pop(); http.createServer((req,res)=>{if(req.url==="/"||req.url==="/input")fs.appendFileSync(process.env.HOME+"/actions.log",side+":"+req.url+"\\n");res.setHeader("content-type","text/html");res.end('<body><div data-testid="total">10</div><div data-testid="state">Waiting</div><input data-testid="coupon" oninput="fetch(&quot;/input&quot;)"><select data-testid="size"><option value="M">M</option></select><input type="checkbox" data-testid="check"><button data-testid="apply" onclick="setTimeout(()=>{document.querySelector(\\'[data-testid=total]\\').textContent=\\'${value}\\';document.body.style.background=\\'${color}\\';document.querySelector(\\'[data-testid=state]\\').textContent=\\'Applied\\'},200)">Apply</button></body>')}).listen(process.env.PORT,process.env.HOST);`;
		await writeFile(path.join(work, "server.mjs"), server("10", "white"));
		await writeFile(
			path.join(work, "replay.config.json"),
			JSON.stringify(config),
		);
		git("add", ".");
		git("commit", "-m", "base");
		const baseSha = sha();
		await writeFile(path.join(work, "server.mjs"), server("20", "red"));
		await writeFile(
			path.join(work, "replay.config.json"),
			JSON.stringify({ ...config, journeys: [] }),
		);
		git("add", ".");
		git("commit", "-m", "head");
		const headSha = sha();
		const wrapper = `#!${process.execPath}\nimport {spawnSync} from "node:child_process";const args=process.argv.slice(2).map(x=>x.startsWith("https://github.com/")?${JSON.stringify(work)}:x);const result=spawnSync(${JSON.stringify(gitPath)},args,{stdio:"inherit",env:{...process.env,GIT_ALLOW_PROTOCOL:"file:https"}});process.exit(result.status ?? 1);\n`;
		await writeFile(path.join(bin, "git"), wrapper, { mode: 0o755 });
		process.env.PATH = `${bin}:${original.path}`;
		process.env.REPLAY_DATA_DIR = data;
		process.env.REPLAY_TRUSTED_REPOSITORIES = "owner/repo,contributor/fork";
		process.env.REPLAY_TEST_SECRET = "must-not-reach-repository-code";
		process.env.REPLAY_GITHUB_TOKEN = "metadata-only-test-token";
		await stopComparison("not-started-run");
		globalThis.fetch = async (input, init) => {
			if (String(input).startsWith("https://api.github.com/")) {
				assert.equal(
					new Headers(init?.headers).get("Authorization"),
					"Bearer metadata-only-test-token",
				);
				return new Response(
					JSON.stringify({
						number: 7,
						title: "Test",
						base: {
							sha: baseSha,
							repo: { full_name: "owner/repo", private: false },
						},
						head: {
							sha: headSha,
							repo: { full_name: "contributor/fork", private: false },
						},
					}),
					{ status: 200 },
				);
			}
			return originalFetch(input, init);
		};
		const progress: string[] = [];
		runStarted = true;
		const result = await runComparison({
			runId: "test-run",
			repositoryUrl: "https://github.com/owner/repo",
			pullRequestUrl: "https://github.com/owner/repo/pull/7",
			onProgress: async (status) => {
				progress.push(status);
			},
		});
		assert.deepEqual(progress, [
			"resolving",
			"starting",
			"capturing",
			"capturing",
		]);
		assert.equal(result.baseSha, baseSha);
		assert.equal(result.headSha, headSha);
		assert.equal(
			result.journeys[0]?.steps[0]?.assertions[0]?.classification,
			"existing-failure",
		);
		assert.equal(result.journeys[0]?.steps[0]?.changedPixels, 0);
		assert.equal(
			result.journeys[0]?.steps[0]?.assertions[1]?.classification,
			"pass",
		);
		assert.equal(
			result.journeys[0]?.steps[1]?.assertions[0]?.classification,
			"regression",
		);
		assert.equal(
			result.journeys[0]?.steps[1]?.assertions[1]?.classification,
			"improvement",
		);
		const step = result.journeys[0]?.steps[1];
		assert.ok(step);
		assert.ok(step.changedPixels > 0);
		assert.equal(step.totalPixels, 320 * 240);
		const image = PNG.sync.read(
			await readArtifact("test-run", step.diffScreenshot),
		);
		assert.equal(image.width, 320);
		if (process.env.REPLAY_FIXTURE_EVIDENCE_DIR) {
			const evidence = path.resolve(process.env.REPLAY_FIXTURE_EVIDENCE_DIR);
			await mkdir(evidence, { recursive: true });
			for (const fixtureStep of result.journeys.flatMap(
				(journey) => journey.steps,
			)) {
				for (const filename of [
					fixtureStep.baseScreenshot,
					fixtureStep.headScreenshot,
					fixtureStep.diffScreenshot,
				]) {
					await copyFile(
						path.join(data, "test-run", "artifacts", filename),
						path.join(evidence, filename),
					);
				}
			}
			await writeFile(
				path.join(evidence, "result.json"),
				`${JSON.stringify(
					{
						provenance:
							"Local two-commit integration fixture; GitHub metadata and remote transport were mocked. This is not public PR evidence.",
						result: { ...result, baseUrl: null, headUrl: null },
					},
					null,
					"\t",
				)}\n`,
			);
		}
		assert.equal((await originalFetch(result.baseUrl as string)).status, 200);
		assert.equal((await originalFetch(result.headUrl as string)).status, 200);
		await assert.rejects(readArtifact("test-run", "../base.png"));
		await symlink(
			path.join(root, "outside"),
			path.join(data, "test-run", "artifacts", "escape.png"),
		);
		await assert.rejects(readArtifact("test-run", "escape.png"));
		const servers = await readServers(path.join(data, "test-run"));
		assert.equal(servers.length, 2);
		const runnerUrl = pathToFileURL(
			path.resolve(import.meta.dirname, "runner.ts"),
		).href;
		execFileSync(
			process.execPath,
			[
				"--input-type=module",
				"-e",
				`import { stopComparison } from ${JSON.stringify(runnerUrl)}; await stopComparison("test-run");`,
			],
			{ env: process.env },
		);
		assert.deepEqual(await readServers(path.join(data, "test-run")), []);
		for (const item of servers)
			assert.notEqual(await processIdentity(item.pid), item.identity);
		assert.ok(!existsSync(path.join(data, "test-run", "base")));
		assert.ok(
			(await readFile(path.join(data, "test-run", "stop"))).length === 0,
		);
		let capturing = false;
		await assert.rejects(
			runComparison({
				runId: "cancel-run",
				repositoryUrl: "https://github.com/owner/repo",
				pullRequestUrl: "https://github.com/owner/repo/pull/7",
				onProgress: async (status) => {
					capturing = status === "capturing";
				},
				checkpoint: async () => {
					if (!capturing) return;
					const actions = await readFile(
						path.join(data, "cancel-run", "actions.log"),
						"utf8",
					);
					// Readiness also visits /. Only stop once capture has navigated
					// both pages; the next action would fill the coupon.
					if (
						actions.split("base:/\n").length > 2 &&
						actions.split("head:/\n").length > 2
					) {
						throw new Error("User requested stop between actions");
					}
				},
			}),
			/User requested stop between actions/,
		);
		assert.doesNotMatch(
			await readFile(path.join(data, "cancel-run", "actions.log"), "utf8"),
			/:\/input/,
		);
		assert.deepEqual(await readServers(path.join(data, "cancel-run")), []);
		assert.ok(
			!existsSync(
				path.join(data, "cancel-run", "artifacts", "journey-0-step-0-base.png"),
			),
		);
		await assert.rejects(
			runComparison({
				runId: "failure-run",
				repositoryUrl: "https://github.com/owner/repo",
				pullRequestUrl: "https://github.com/owner/repo/pull/7",
				onProgress: async (status) => {
					if (status === "capturing")
						throw new Error("Injected capture failure");
				},
			}),
			/Injected capture failure/,
		);
		assert.deepEqual(await readServers(path.join(data, "failure-run")), []);
		assert.ok(!existsSync(path.join(data, "failure-run", "base")));
		const retried = await runComparison({
			runId: "failure-run",
			repositoryUrl: "https://github.com/owner/repo",
			pullRequestUrl: "https://github.com/owner/repo/pull/7",
			onProgress: async () => {},
		});
		assert.equal(
			retried.journeys[0]?.steps[1]?.assertions[0]?.classification,
			"regression",
		);
		await stopComparison("failure-run");
	} finally {
		if (runStarted && existsSync(path.join(data, "test-run")))
			await stopComparison("test-run");
		globalThis.fetch = originalFetch;
		if (original.path === undefined) delete process.env.PATH;
		else process.env.PATH = original.path;
		if (original.data === undefined) delete process.env.REPLAY_DATA_DIR;
		else process.env.REPLAY_DATA_DIR = original.data;
		if (original.trusted === undefined)
			delete process.env.REPLAY_TRUSTED_REPOSITORIES;
		else process.env.REPLAY_TRUSTED_REPOSITORIES = original.trusted;
		if (original.secret === undefined) delete process.env.REPLAY_TEST_SECRET;
		else process.env.REPLAY_TEST_SECRET = original.secret;
		if (original.githubToken === undefined)
			delete process.env.REPLAY_GITHUB_TOKEN;
		else process.env.REPLAY_GITHUB_TOKEN = original.githubToken;
		await rm(root, { recursive: true, force: true });
	}
});
