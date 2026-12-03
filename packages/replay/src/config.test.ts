import assert from "node:assert/strict";
import { test } from "node:test";
import { parseReplayConfig } from "./config.ts";
import {
	assertTrustedRepository,
	parsePullRequestUrl,
	validateRepositoryMatch,
} from "./github.ts";

const config = {
	version: 1,
	app: { command: ["node", "server.mjs"], readyPath: "/" },
	viewport: { width: 1280, height: 900 },
	journeys: [
		{
			id: "checkout",
			name: "Checkout",
			steps: [
				{
					id: "open",
					name: "Open",
					actions: [
						{ type: "goto", path: "/" },
						{ type: "select", testId: "size", value: "M" },
						{ type: "check", testId: "check" },
						{ type: "uncheck", testId: "check" },
					],
					assertions: [{ testId: "total", equals: "$10" }],
				},
			],
		},
	],
};

test("validates declarative actions, local paths and unique IDs", () => {
	assert.equal(
		parseReplayConfig(config).journeys[0]?.steps[0]?.actions.length,
		4,
	);
	assert.throws(() =>
		parseReplayConfig({
			...config,
			app: { ...config.app, readyPath: "//evil.test" },
		}),
	);
	assert.throws(() =>
		parseReplayConfig({
			...config,
			journeys: [config.journeys[0], config.journeys[0]],
		}),
	);
	assert.throws(() =>
		parseReplayConfig({
			...config,
			journeys: [{ ...config.journeys[0], id: "../escape" }],
		}),
	);
	assert.throws(() =>
		parseReplayConfig({ ...config, viewport: { width: 8193, height: 1 } }),
	);
});

test("validates public GitHub URLs and per-repository trust", () => {
	assert.deepEqual(
		parsePullRequestUrl("https://github.com/Owner/repo/pull/42/"),
		{ owner: "Owner", repo: "repo", number: 42, repository: "Owner/repo" },
	);
	assert.equal(
		validateRepositoryMatch(
			"https://github.com/owner/repo.git",
			"https://github.com/OWNER/repo/pull/42",
		),
		"owner/repo",
	);
	for (const url of [
		"https://github.com.evil.test/a/b/pull/1",
		"https://github.com/a/b/pull/0",
		"https://user@github.com/a/b/pull/1",
		"https://github.com/a/b/pull/1?x=1",
		"https://github.com/a/b/pull/1/extra",
	])
		assert.throws(() => parsePullRequestUrl(url));
	assert.throws(() =>
		validateRepositoryMatch(
			"https://github.com/a/other",
			"https://github.com/a/b/pull/1",
		),
	);
	const original = process.env.REPLAY_TRUSTED_REPOSITORIES;
	try {
		delete process.env.REPLAY_TRUSTED_REPOSITORIES;
		assert.throws(
			() => assertTrustedRepository("owner/repo"),
			/REPLAY_TRUSTED_REPOSITORIES/,
		);
		process.env.REPLAY_TRUSTED_REPOSITORIES = " other/repo, OWNER/REPO ";
		assert.doesNotThrow(() => assertTrustedRepository("owner/repo"));
		assert.throws(() => assertTrustedRepository("owner/fork"));
	} finally {
		if (original === undefined) delete process.env.REPLAY_TRUSTED_REPOSITORIES;
		else process.env.REPLAY_TRUSTED_REPOSITORIES = original;
	}
});
