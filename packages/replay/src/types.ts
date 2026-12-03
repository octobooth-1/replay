export type ComparisonStatus =
	| "queued"
	| "resolving"
	| "starting"
	| "capturing"
	| "completed"
	| "failed"
	| "stopped";

export interface ComparisonRun {
	id: string;
	organizationId: string;
	repositoryUrl: string;
	pullRequestUrl: string;
	status: ComparisonStatus;
	stopRequested: boolean;
	progress: string;
	error: string | null;
	createdAt: string;
	updatedAt: string;
	result: ComparisonResult | null;
}

export interface ComparisonResult {
	repository: string;
	pullRequestNumber: number;
	title: string;
	baseSha: string;
	headSha: string;
	baseUrl: string | null;
	headUrl: string | null;
	journeys: JourneyResult[];
	ai: {
		status: "unavailable" | "available";
		explanation?: string;
		reason?: string;
	};
}

export interface JourneyResult {
	id: string;
	name: string;
	steps: StepResult[];
}

export interface StepResult {
	id: string;
	name: string;
	baseScreenshot: string;
	headScreenshot: string;
	diffScreenshot: string;
	changedPixels: number;
	totalPixels: number;
	assertions: AssertionResult[];
}

export interface AssertionResult {
	testId: string;
	expected: string;
	baseActual: string;
	headActual: string;
	basePassed: boolean;
	headPassed: boolean;
	classification: "regression" | "improvement" | "existing-failure" | "pass";
}
