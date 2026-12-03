import assert from "node:assert/strict";
import { test } from "node:test";
import { resolvePullRequest } from "./github.ts";

test("metadata credentials are explicit and do not enable private repositories", async () => {
	const previousFetch = globalThis.fetch;
	const previousToken = process.env.REPLAY_GITHUB_TOKEN;
	const previousTrust = process.env.REPLAY_TRUSTED_REPOSITORIES;
	let privateBase = false;
	let privateHead = false;
	let expectedAuthorization: string | null = null;
	try {
		process.env.REPLAY_TRUSTED_REPOSITORIES = "owner/repo";
		delete process.env.REPLAY_GITHUB_TOKEN;
		globalThis.fetch = async (input, init) => {
			assert.equal(
				String(input),
				"https://api.github.com/repos/owner/repo/pulls/1",
			);
			assert.equal(
				new Headers(init?.headers).get("Authorization"),
				expectedAuthorization,
			);
			const ref = { sha: "a".repeat(40), repo: { full_name: "owner/repo" } };
			return Response.json({
				number: 1,
				title: "Test",
				base: { ...ref, repo: { ...ref.repo, private: privateBase } },
				head: { ...ref, repo: { ...ref.repo, private: privateHead } },
			});
		};
		const resolve = () =>
			resolvePullRequest(
				"https://github.com/owner/repo/pull/1",
				"https://github.com/owner/repo",
			);
		await resolve();
		process.env.REPLAY_GITHUB_TOKEN = "metadata-test-token";
		expectedAuthorization = "Bearer metadata-test-token";
		await resolve();
		privateBase = true;
		await assert.rejects(resolve(), /public repositories only/);
		privateBase = false;
		privateHead = true;
		await assert.rejects(resolve(), /public repositories only/);
	} finally {
		globalThis.fetch = previousFetch;
		if (previousToken === undefined) delete process.env.REPLAY_GITHUB_TOKEN;
		else process.env.REPLAY_GITHUB_TOKEN = previousToken;
		if (previousTrust === undefined)
			delete process.env.REPLAY_TRUSTED_REPOSITORIES;
		else process.env.REPLAY_TRUSTED_REPOSITORIES = previousTrust;
	}
});
