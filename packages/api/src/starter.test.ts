import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { after, test } from "node:test";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { auth } from "@internal-os/auth";
import { db } from "@internal-os/db";
import {
	createComparison,
	updateComparison,
} from "@internal-os/db/comparisons";
import { enqueueJob } from "@internal-os/db/jobs";
import { member, organization, user } from "@internal-os/db/schema/auth";
import { comparison } from "@internal-os/db/schema/comparisons";
import { job } from "@internal-os/db/schema/jobs";
import { and, eq, inArray, sql } from "drizzle-orm";
import { z } from "zod";
import { appRouter } from "./routers/index.ts";

const suffix = crypto.randomUUID();
const email = `${suffix}@example.com`;
const password = crypto.randomUUID();
const organizations: string[] = [];
const jobs: string[] = [];
let userId: string | undefined;
const origin = process.env.BETTER_AUTH_URL ?? "http://localhost:3001";
async function request(path: string, body: object, cookie = "") {
	const response = await auth.handler(
		new Request(`${origin}/api/auth/${path}`, {
			method: "POST",
			headers: { "content-type": "application/json", origin, cookie },
			body: JSON.stringify(body),
		}),
	);
	const data = await response.json();
	assert.equal(response.status, 200, JSON.stringify(data));
	return {
		data,
		cookie: response.headers
			.getSetCookie()
			.map((value) => value.split(";")[0])
			.join("; "),
	};
}
async function caller(cookie: string) {
	return appRouter.createCaller({
		auth: null,
		session: await auth.api.getSession({ headers: new Headers({ cookie }) }),
	});
}
async function runWorker(maxAttempts = "3") {
	await promisify(execFile)(process.execPath, ["src/index.ts", "--once"], {
		cwd: fileURLToPath(new URL("../../../apps/worker/", import.meta.url)),
		env: {
			...process.env,
			JOB_LEASE_MS: "60000",
			JOB_RECONCILE_INTERVAL_MS: "30000",
			JOB_MAX_ATTEMPTS: maxAttempts,
			REPLAY_TRUSTED_REPOSITORIES: "",
			REPLAY_DATA_DIR: `/tmp/replay-api-${suffix}`,
		},
	});
}
after(async () => {
	if (jobs.length) await db.delete(job).where(inArray(job.id, jobs));
	if (userId) await db.delete(member).where(eq(member.userId, userId));
	if (organizations.length)
		await db
			.delete(organization)
			.where(inArray(organization.id, organizations));
	if (userId) await db.delete(user).where(eq(user.id, userId));
	await db.$client.end();
});

test("returning members can select an organization; API enforces membership and job ownership", async () => {
	const signup = await request("sign-up/email", {
		email,
		password,
		name: "Starter test",
	});
	userId = z.object({ user: z.object({ id: z.string() }) }).parse(signup.data)
		.user.id;
	const created = await request(
		"organization/create",
		{ name: "Test organization", slug: `test-${suffix}` },
		signup.cookie,
	);
	const organizationId = z.object({ id: z.string() }).parse(created.data).id;
	organizations.push(organizationId);
	await request("sign-out", {}, signup.cookie);
	const signin = await request("sign-in/email", { email, password });
	const headers = new Headers({ cookie: signin.cookie });
	const available = await auth.api.listOrganizations({ headers });
	assert.ok(available.some((org) => org.id === organizationId));
	const noActiveCaller = await caller(signin.cookie);
	await assert.rejects(noActiveCaller.organizationContext(), {
		code: "FORBIDDEN",
	});
	await assert.rejects(noActiveCaller.enqueueSystemTest({ message: "test" }), {
		code: "FORBIDDEN",
	});
	const foreignOrganizationId = crypto.randomUUID();
	await db.insert(organization).values({
		id: foreignOrganizationId,
		name: "Other organization",
		slug: foreignOrganizationId,
		createdAt: new Date(),
	});
	organizations.push(foreignOrganizationId);
	await assert.rejects(
		auth.api.setActiveOrganization({
			headers,
			body: { organizationId: foreignOrganizationId },
		}),
	);
	const activated = await request(
		"organization/set-active",
		{ organizationId },
		signin.cookie,
	);
	// setActive updates both the database session and session cookies.
	const activeCookie = activated.cookie || signin.cookie;
	const activeCaller = await caller(activeCookie);
	assert.equal((await activeCaller.organizationContext()).id, organizationId);
	const queued = await activeCaller.enqueueSystemTest({ message: "test" });
	jobs.push(queued.id);
	assert.equal(
		(await activeCaller.systemTestJob({ id: queued.id })).status,
		"pending",
	);
	// Use the actual one-shot worker with the documented example configuration.
	await runWorker();
	assert.equal(
		(await activeCaller.systemTestJob({ id: queued.id })).status,
		"completed",
	);
	await assert.rejects(
		activeCaller.replay.create({
			repositoryUrl: "https://github.com/octobooth-1/replay-example",
			pullRequestUrl: "https://github.com/octobooth-1/replay-example/pull/1",
			// @ts-expect-error Verify that runtime validation also rejects untrusted input.
			trusted: false,
		}),
		{ code: "BAD_REQUEST" },
	);
	const previousTrust = process.env.REPLAY_TRUSTED_REPOSITORIES;
	process.env.REPLAY_TRUSTED_REPOSITORIES = "";
	await assert.rejects(
		activeCaller.replay.create({
			repositoryUrl: "https://github.com/octobooth-1/replay-example",
			pullRequestUrl: "https://github.com/octobooth-1/replay-example/pull/1",
			trusted: true,
		}),
		{ code: "BAD_REQUEST" },
	);
	process.env.REPLAY_TRUSTED_REPOSITORIES = "octobooth-1/replay-example";
	let replayRun: Awaited<ReturnType<typeof activeCaller.replay.create>>;
	try {
		replayRun = await activeCaller.replay.create({
			repositoryUrl: "https://github.com/octobooth-1/replay-example",
			pullRequestUrl: "https://github.com/octobooth-1/replay-example/pull/1",
			trusted: true,
		});
	} finally {
		if (previousTrust === undefined)
			delete process.env.REPLAY_TRUSTED_REPOSITORIES;
		else process.env.REPLAY_TRUSTED_REPOSITORIES = previousTrust;
	}
	assert.equal(replayRun.status, "queued");
	const [persisted] = await db
		.select()
		.from(comparison)
		.where(eq(comparison.id, replayRun.id));
	assert.ok(persisted?.jobId, "run and durable job are persisted together");
	jobs.push(persisted.jobId);
	assert.equal(
		(await activeCaller.replay.get({ id: replayRun.id })).id,
		replayRun.id,
	);
	assert.ok(
		(await activeCaller.replay.list()).some((run) => run.id === replayRun.id),
	);
	// A crash between progress and result persistence must not leave a terminal
	// success. The rejected transition leaves this same job/run retryable.
	await assert.rejects(
		updateComparison(replayRun.id, organizationId, { status: "completed" }),
		(error) => {
			assert.ok(error instanceof Error);
			assert.match(String(error.cause), /comparison_completed_result_check/);
			return true;
		},
	);
	assert.equal(
		(await activeCaller.replay.get({ id: replayRun.id })).status,
		"queued",
	);
	// Execute the actual Replay handler with execution disabled. A terminal
	// trust failure must be persisted rather than success-shaped evidence.
	await runWorker("1");
	const rejectedRun = await activeCaller.replay.get({ id: replayRun.id });
	assert.equal(rejectedRun.status, "failed");
	assert.match(rejectedRun.error ?? "", /not trusted/);
	assert.equal(rejectedRun.result, null);
	await activeCaller.replay.stop({ id: replayRun.id });
	const cleanupJobs = await db
		.select({ id: job.id })
		.from(job)
		.where(
			and(
				eq(job.type, "replay.stop"),
				sql`${job.payload}->>'runId' = ${replayRun.id}`,
			),
		);
	jobs.push(...cleanupJobs.map((row) => row.id));
	await runWorker("1");
	assert.equal(
		(await activeCaller.replay.get({ id: replayRun.id })).status,
		"stopped",
	);
	const foreignRun = await createComparison({
		organizationId: foreignOrganizationId,
		repositoryUrl: replayRun.repositoryUrl,
		pullRequestUrl: replayRun.pullRequestUrl,
	});
	const [foreignPersisted] = await db
		.select()
		.from(comparison)
		.where(eq(comparison.id, foreignRun.id));
	assert.ok(foreignPersisted?.jobId);
	jobs.push(foreignPersisted.jobId);
	await assert.rejects(activeCaller.replay.get({ id: foreignRun.id }), {
		code: "NOT_FOUND",
	});
	await assert.rejects(activeCaller.replay.stop({ id: foreignRun.id }), {
		code: "NOT_FOUND",
	});
	assert.ok(
		!(await activeCaller.replay.list()).some((run) => run.id === foreignRun.id),
	);
	const foreign = await enqueueJob({
		type: "system.test",
		payload: { organizationId: crypto.randomUUID() },
	});
	const otherType = await enqueueJob({
		type: "private.handler",
		payload: { organizationId },
	});
	jobs.push(foreign.id, otherType.id);
	await assert.rejects(activeCaller.systemTestJob({ id: foreign.id }), {
		code: "NOT_FOUND",
	});
	await assert.rejects(activeCaller.systemTestJob({ id: otherType.id }), {
		code: "NOT_FOUND",
	});
	// Revoked membership must invalidate existing sessions, not just future logins.
	await db.delete(member).where(eq(member.userId, userId));
	await assert.rejects(activeCaller.organizationContext(), {
		code: "FORBIDDEN",
	});
	await assert.rejects(activeCaller.replay.get({ id: replayRun.id }), {
		code: "FORBIDDEN",
	});
	await assert.rejects(activeCaller.enqueueSystemTest({ message: "test" }), {
		code: "FORBIDDEN",
	});
	await assert.rejects(activeCaller.systemTestJob({ id: queued.id }), {
		code: "FORBIDDEN",
	});
	const anonymous = appRouter.createCaller({ auth: null, session: null });
	await assert.rejects(anonymous.enqueueSystemTest({ message: "test" }), {
		code: "UNAUTHORIZED",
	});
});
