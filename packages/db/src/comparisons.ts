import type {
	ComparisonResult,
	ComparisonRun,
} from "@internal-os/replay/types";
import { and, desc, eq, sql } from "drizzle-orm";
import { db } from "./index.ts";
import { comparison, comparisonDto } from "./schema/comparisons.ts";
import { job } from "./schema/jobs.ts";

export async function createComparison(input: {
	organizationId: string;
	repositoryUrl: string;
	pullRequestUrl: string;
}) {
	return db.transaction(async (tx) => {
		const id = crypto.randomUUID();
		const [queued] = await tx
			.insert(job)
			.values({
				type: "replay.compare",
				payload: { runId: id, organizationId: input.organizationId },
			})
			.returning();
		if (!queued) throw new Error("Database did not return the comparison job");
		const [created] = await tx
			.insert(comparison)
			.values({
				...input,
				id,
				jobId: queued.id,
			})
			.returning();
		if (!created) throw new Error("Database did not return the comparison");
		await tx.execute(sql`select pg_notify('job_available', ${queued.id})`);
		return comparisonDto(created);
	});
}

export async function listComparisons(organizationId: string) {
	const rows = await db
		.select()
		.from(comparison)
		.where(eq(comparison.organizationId, organizationId))
		.orderBy(desc(comparison.createdAt));
	return rows.map(comparisonDto);
}

export async function findComparison(id: string, organizationId: string) {
	const [row] = await db
		.select()
		.from(comparison)
		.where(
			and(eq(comparison.id, id), eq(comparison.organizationId, organizationId)),
		);
	if (!row) return null;
	// A worker can lose its final lease after a crash. Never leave a terminal
	// job looking like an actively running comparison.
	if (row.jobId && !["completed", "failed", "stopped"].includes(row.status)) {
		const [queued] = await db.select().from(job).where(eq(job.id, row.jobId));
		if (queued?.status === "failed") {
			return comparisonDto({
				...row,
				status: "failed",
				progress:
					"Worker job failed; start a new comparison after inspecting the error",
				error: queued.lastError,
			});
		}
	}
	return comparisonDto(row);
}

export async function comparisonStopRequested(
	id: string,
	organizationId: string,
) {
	const [row] = await db
		.select({ requested: comparison.stopRequested })
		.from(comparison)
		.where(
			and(eq(comparison.id, id), eq(comparison.organizationId, organizationId)),
		);
	if (!row) throw new Error(`Comparison ${id} no longer exists`);
	return row.requested;
}

export async function updateComparison(
	id: string,
	organizationId: string,
	update: {
		status?: ComparisonRun["status"];
		progress?: string;
		error?: string | null;
		result?: ComparisonResult | null;
	},
) {
	const [row] = await db
		.update(comparison)
		.set({ ...update, updatedAt: new Date() })
		.where(
			and(eq(comparison.id, id), eq(comparison.organizationId, organizationId)),
		)
		.returning();
	if (!row) throw new Error(`Comparison ${id} no longer exists`);
	return comparisonDto(row);
}

export async function requestComparisonStop(
	id: string,
	organizationId: string,
) {
	return db.transaction(async (tx) => {
		const [row] = await tx
			.update(comparison)
			.set({
				stopRequested: true,
				progress:
					"Stop requested; the worker will release the live previews and worktrees",
				updatedAt: new Date(),
			})
			.where(
				and(
					eq(comparison.id, id),
					eq(comparison.organizationId, organizationId),
				),
			)
			.returning();
		if (!row) return null;
		const [queued] = await tx
			.insert(job)
			.values({
				type: "replay.stop",
				payload: { runId: id, organizationId },
			})
			.returning();
		if (!queued) throw new Error("Database did not return the cleanup job");
		await tx.execute(sql`select pg_notify('job_available', ${queued.id})`);
		return comparisonDto(row);
	});
}
