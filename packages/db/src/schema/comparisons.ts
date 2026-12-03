import type {
	ComparisonResult,
	ComparisonRun,
} from "@internal-os/replay/types";
import { sql } from "drizzle-orm";
import {
	boolean,
	check,
	index,
	jsonb,
	pgEnum,
	pgTable,
	text,
	timestamp,
	uuid,
} from "drizzle-orm/pg-core";
import { organization } from "./auth.ts";
import { job } from "./jobs.ts";

export const comparisonStatus = pgEnum("comparison_status", [
	"queued",
	"resolving",
	"starting",
	"capturing",
	"completed",
	"failed",
	"stopped",
]);

export const comparison = pgTable(
	"comparison",
	{
		id: uuid("id").defaultRandom().primaryKey(),
		organizationId: text("organization_id")
			.notNull()
			.references(() => organization.id, { onDelete: "cascade" }),
		jobId: uuid("job_id").references(() => job.id, { onDelete: "set null" }),
		repositoryUrl: text("repository_url").notNull(),
		pullRequestUrl: text("pull_request_url").notNull(),
		status: comparisonStatus("status").default("queued").notNull(),
		progress: text("progress")
			.default("Waiting for the comparison worker")
			.notNull(),
		error: text("error"),
		result: jsonb("result").$type<ComparisonResult>(),
		stopRequested: boolean("stop_requested").default(false).notNull(),
		createdAt: timestamp("created_at", { withTimezone: true })
			.defaultNow()
			.notNull(),
		updatedAt: timestamp("updated_at", { withTimezone: true })
			.defaultNow()
			.notNull(),
	},
	(table) => [
		index("comparison_organization_created_idx").on(
			table.organizationId,
			table.createdAt,
		),
		check(
			"comparison_completed_result_check",
			sql`${table.status} <> 'completed' OR ${table.result} IS NOT NULL`,
		),
	],
);

export function comparisonDto(
	row: typeof comparison.$inferSelect,
): ComparisonRun {
	return {
		id: row.id,
		organizationId: row.organizationId,
		repositoryUrl: row.repositoryUrl,
		pullRequestUrl: row.pullRequestUrl,
		status: row.status,
		stopRequested: row.stopRequested,
		progress: row.progress,
		error: row.error,
		result: row.result,
		createdAt: row.createdAt.toISOString(),
		updatedAt: row.updatedAt.toISOString(),
	};
}
