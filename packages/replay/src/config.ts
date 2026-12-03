import { z } from "zod";

export {
	assertTrustedRepository,
	parsePullRequestUrl,
	validateRepositoryMatch,
} from "./github.ts";

const id = z
	.string()
	.regex(
		/^[A-Za-z0-9][A-Za-z0-9_-]*$/,
		"Use letters, numbers, underscores or hyphens",
	);
const localPath = z
	.string()
	.refine(
		(value) =>
			value.startsWith("/") &&
			!value.startsWith("//") &&
			!value.includes("\\") &&
			![...value].some((character) => character.charCodeAt(0) < 32),
		"Use a local absolute URL path beginning with a single /",
	);
const target = { testId: z.string().min(1) };
const action = z.discriminatedUnion("type", [
	z.object({ type: z.literal("goto"), path: localPath }).strict(),
	z.object({ type: z.literal("fill"), ...target, value: z.string() }).strict(),
	z.object({ type: z.literal("click"), ...target }).strict(),
	z
		.object({ type: z.literal("select"), ...target, value: z.string() })
		.strict(),
	z.object({ type: z.literal("check"), ...target }).strict(),
	z.object({ type: z.literal("uncheck"), ...target }).strict(),
	z
		.object({ type: z.literal("waitFor"), ...target, equals: z.string() })
		.strict(),
]);
const step = z
	.object({
		id,
		name: z.string().min(1),
		actions: z.array(action),
		assertions: z.array(
			z.object({ testId: z.string().min(1), equals: z.string() }).strict(),
		),
	})
	.strict();
const journey = z
	.object({ id, name: z.string().min(1), steps: z.array(step).min(1) })
	.strict();

// 8192 limits screenshot memory; a single RGBA image at that size is 256 MiB.
export const replayConfigSchema = z
	.object({
		version: z.literal(1),
		app: z
			.object({
				command: z.array(z.string().min(1)).min(1),
				readyPath: localPath,
			})
			.strict(),
		viewport: z
			.object({
				width: z.number().int().min(1).max(8192),
				height: z.number().int().min(1).max(8192),
			})
			.strict(),
		journeys: z.array(journey).min(1),
	})
	.strict()
	.superRefine((config, context) => {
		const ids = new Set<string>();
		for (const [index, item] of config.journeys.entries()) {
			if (ids.has(item.id))
				context.addIssue({
					code: "custom",
					path: ["journeys", index, "id"],
					message: "Duplicate journey ID",
				});
			ids.add(item.id);
			const stepIds = new Set<string>();
			for (const [stepIndex, entry] of item.steps.entries()) {
				if (stepIds.has(entry.id))
					context.addIssue({
						code: "custom",
						path: ["journeys", index, "steps", stepIndex, "id"],
						message: "Duplicate step ID",
					});
				stepIds.add(entry.id);
			}
		}
	});

export type ReplayConfig = z.infer<typeof replayConfigSchema>;
export type ReplayAction = z.infer<typeof action>;

export function parseReplayConfig(input: unknown): ReplayConfig {
	return replayConfigSchema.parse(input);
}
