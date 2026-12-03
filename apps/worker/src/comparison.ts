import {
	comparisonStopRequested,
	findComparison,
	updateComparison,
} from "@internal-os/db/comparisons";
import { runComparison, stopComparison } from "@internal-os/replay/runner";
import { z } from "zod";
import { explainComparison } from "./explain.ts";

const payloadSchema = z.object({
	runId: z.uuid(),
	organizationId: z.string().min(1),
});

export async function executeComparison(
	payload: unknown,
	renewLease: () => Promise<boolean>,
) {
	const { runId, organizationId } = payloadSchema.parse(payload);
	let leaseLost = false;
	async function verifyLease() {
		if (!(await renewLease())) {
			leaseLost = true;
			throw new Error(
				`Comparison ${runId} lost its job lease; the reclaiming worker owns further progress`,
			);
		}
	}
	async function checkpoint() {
		await verifyLease();
		if (await comparisonStopRequested(runId, organizationId)) {
			throw new Error("Comparison stopped by user");
		}
	}
	await verifyLease();
	const run = await findComparison(runId, organizationId);
	if (!run)
		throw new Error(`Comparison ${runId} not found in its owning organization`);
	if ((run.status === "completed" && run.result) || run.status === "stopped")
		return;
	if (await comparisonStopRequested(runId, organizationId)) {
		await executeStop(payload);
		return;
	}
	try {
		const result = await runComparison({
			runId,
			repositoryUrl: run.repositoryUrl,
			pullRequestUrl: run.pullRequestUrl,
			checkpoint,
			onProgress: async (status, progress) => {
				await checkpoint();
				await updateComparison(runId, organizationId, {
					status,
					progress,
					error: null,
				});
			},
		});
		result.ai = await explainComparison(result);
		await verifyLease();
		if (await comparisonStopRequested(runId, organizationId)) {
			await executeStop(payload);
			return;
		}
		await updateComparison(runId, organizationId, {
			status: "completed",
			progress:
				"Browser comparison complete. Evidence saved; live previews remain on the runner host until stopped.",
			result,
			error: null,
		});
	} catch (error) {
		if (leaseLost) throw error;
		await verifyLease();
		const stopped = await comparisonStopRequested(runId, organizationId);
		await updateComparison(runId, organizationId, {
			status: stopped ? "stopped" : "failed",
			progress: stopped
				? "Comparison stopped; live previews released"
				: "Comparison failed. No successful result was substituted.",
			error: stopped
				? null
				: error instanceof Error
					? error.message
					: String(error),
		});
		if (!stopped) throw error;
	}
}

export async function executeStop(payload: unknown) {
	const { runId, organizationId } = payloadSchema.parse(payload);
	const run = await findComparison(runId, organizationId);
	if (!run)
		throw new Error(`Comparison ${runId} not found in its owning organization`);
	await stopComparison(runId);
	await updateComparison(runId, organizationId, {
		status: "stopped",
		progress:
			"Live previews and worktrees released. Captured evidence is preserved.",
		result: run.result ? { ...run.result, baseUrl: null, headUrl: null } : null,
	});
}
