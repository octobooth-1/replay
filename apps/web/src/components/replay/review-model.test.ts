import assert from "node:assert/strict";
import test from "node:test";
import type { ComparisonRun } from "@internal-os/replay/types";
import {
	externalUrl,
	isRunning,
	needsRefresh,
	runName,
} from "./review-model.ts";

test("review links only open absolute HTTP applications, including an explicit runner loopback", () => {
	assert.equal(
		externalUrl("https://example.com/review"),
		"https://example.com/review",
	);
	assert.equal(externalUrl("http://127.0.0.1:3100"), "http://127.0.0.1:3100/");
	for (const url of [
		null,
		"",
		"/api/replay",
		"javascript:alert(1)",
		"data:text/html,test",
		"file:///etc/hosts",
	]) {
		assert.equal(externalUrl(url), null);
	}
});

const run: ComparisonRun = {
	id: "run-id",
	organizationId: "organization-id",
	repositoryUrl: "https://github.com/example/app",
	pullRequestUrl: "https://github.com/example/app/pull/42",
	status: "queued",
	stopRequested: false,
	progress: "",
	error: null,
	createdAt: "2026-01-01T00:00:00.000Z",
	updatedAt: "2026-01-01T00:00:00.000Z",
	result: null,
};

test("polling ends for each terminal state and continues for worker states", () => {
	for (const status of [
		"queued",
		"resolving",
		"starting",
		"capturing",
	] as const) {
		assert.equal(isRunning({ ...run, status }), true, status);
	}
	for (const status of ["completed", "failed", "stopped"] as const) {
		assert.equal(isRunning({ ...run, status }), false, status);
	}
});

test("completed previews keep polling until their durable cleanup finishes", () => {
	assert.equal(
		needsRefresh({ ...run, status: "completed", stopRequested: true }),
		true,
	);
	assert.equal(
		needsRefresh({ ...run, status: "stopped", stopRequested: true }),
		false,
	);
	assert.equal(
		needsRefresh({ ...run, status: "failed", stopRequested: true }),
		false,
	);
});

test("a run without a result has an honest pull request label", () => {
	assert.equal(runName(run), "example/app/pull/42");
	assert.equal(
		runName({ ...run, pullRequestUrl: "unavailable" }),
		"unavailable",
	);
});
