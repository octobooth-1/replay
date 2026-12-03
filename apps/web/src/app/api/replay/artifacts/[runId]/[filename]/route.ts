import { createContext } from "@internal-os/api/context";
import { appRouter } from "@internal-os/api/routers/index";
import { findComparison } from "@internal-os/db/comparisons";
import { readArtifact } from "@internal-os/replay/storage";
import type { NextRequest } from "next/server";
import { z } from "zod";

export const runtime = "nodejs";

export async function GET(
	request: NextRequest,
	{ params }: { params: Promise<{ runId: string; filename: string }> },
) {
	const parsed = z
		.object({
			runId: z.uuid(),
			filename: z.string().regex(/^[a-zA-Z0-9_-]+\.png$/),
		})
		.safeParse(await params);
	if (!parsed.success)
		return Response.json({ error: "Invalid artifact path" }, { status: 400 });
	const ctx = await createContext(request);
	if (!ctx.session)
		return Response.json(
			{ error: "Sign in to view comparison evidence" },
			{ status: 401 },
		);
	// Reuse the same organization membership middleware as the typed API.
	const caller = appRouter.createCaller(ctx);
	let organizationId: string;
	try {
		organizationId = (await caller.organizationContext()).id;
	} catch (error) {
		console.warn(
			"Artifact access denied",
			error instanceof Error ? error.message : String(error),
		);
		return Response.json(
			{ error: "Select an organization you belong to" },
			{ status: 403 },
		);
	}
	const run = await findComparison(parsed.data.runId, organizationId);
	const allowed = run?.result?.journeys.some((journey) =>
		journey.steps.some((step) =>
			[step.baseScreenshot, step.headScreenshot, step.diffScreenshot].includes(
				parsed.data.filename,
			),
		),
	);
	if (!allowed)
		return Response.json(
			{ error: "Artifact not found in this organization" },
			{ status: 404 },
		);
	try {
		const bytes = await readArtifact(parsed.data.runId, parsed.data.filename);
		return new Response(new Uint8Array(bytes), {
			headers: {
				"Content-Type": "image/png",
				"Cache-Control": "private, no-store",
				"X-Content-Type-Options": "nosniff",
			},
		});
	} catch (error) {
		console.error(
			`Unable to read comparison artifact ${parsed.data.runId}/${parsed.data.filename}`,
			error,
		);
		return Response.json(
			{
				error:
					"Saved evidence is unavailable on this web host. Check that REPLAY_DATA_DIR is shared with the worker.",
			},
			{ status: 404 },
		);
	}
}
