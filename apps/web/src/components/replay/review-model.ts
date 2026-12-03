import type { ComparisonRun } from "@internal-os/replay/types";

export function isRunning(run: ComparisonRun) {
	return !["completed", "failed", "stopped"].includes(run.status);
}

export function needsRefresh(run: ComparisonRun) {
	return isRunning(run) || (run.stopRequested && run.status === "completed");
}

export function runTone(status: ComparisonRun["status"]) {
	if (status === "failed") return "red";
	if (status === "completed") return "green";
	if (status === "stopped") return "neutral";
	return "blue";
}

export function externalUrl(value: string | null) {
	if (!value) return null;
	try {
		const url = new URL(value);
		return ["https:", "http:"].includes(url.protocol) ? url.href : null;
	} catch {
		return null;
	}
}

export function runName(run: ComparisonRun) {
	if (run.result) return run.result.title;
	try {
		return new URL(run.pullRequestUrl).pathname.replace(/^\//, "");
	} catch {
		return run.pullRequestUrl;
	}
}
