import {
	createComparison,
	findComparison,
	listComparisons,
	requestComparisonStop,
} from "@internal-os/db/comparisons";
import {
	assertTrustedRepository,
	validateRepositoryMatch,
} from "@internal-os/replay/config";
import { TRPCError } from "@trpc/server";
import { z } from "zod";
import { organizationProcedure, router } from "../index.ts";

const runInput = z.object({ id: z.uuid() });

export const replayRouter = router({
	list: organizationProcedure.query(({ ctx }) =>
		listComparisons(ctx.organizationId),
	),
	get: organizationProcedure.input(runInput).query(async ({ ctx, input }) => {
		const run = await findComparison(input.id, ctx.organizationId);
		if (!run)
			throw new TRPCError({
				code: "NOT_FOUND",
				message: "Comparison not found in this organization",
			});
		return run;
	}),
	create: organizationProcedure
		.input(
			z.object({
				repositoryUrl: z.url(),
				pullRequestUrl: z.url(),
				trusted: z.literal(true, {
					error:
						"Confirm that you trust this repository before running its code",
				}),
			}),
		)
		.mutation(async ({ ctx, input }) => {
			try {
				const repository = validateRepositoryMatch(
					input.repositoryUrl,
					input.pullRequestUrl,
				);
				assertTrustedRepository(repository);
			} catch (error) {
				throw new TRPCError({
					code: "BAD_REQUEST",
					message: error instanceof Error ? error.message : String(error),
				});
			}
			return createComparison({
				organizationId: ctx.organizationId,
				repositoryUrl: input.repositoryUrl,
				pullRequestUrl: input.pullRequestUrl,
			});
		}),
	stop: organizationProcedure
		.input(runInput)
		.mutation(async ({ ctx, input }) => {
			const run = await requestComparisonStop(input.id, ctx.organizationId);
			if (!run)
				throw new TRPCError({
					code: "NOT_FOUND",
					message: "Comparison not found in this organization",
				});
			return run;
		}),
});
