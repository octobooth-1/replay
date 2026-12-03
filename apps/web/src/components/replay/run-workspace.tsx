"use client";

import type { ComparisonRun } from "@internal-os/replay/types";
import {
	ReplayBadge,
	ReplayButton,
	ReplayEmpty,
} from "@internal-os/ui/components/replay";
import {
	ArrowLeft,
	ArrowRight,
	GitBranch,
	GitPullRequest,
	Route,
	Square,
} from "lucide-react";
import { useState } from "react";
import { AssertionReview, ReviewContext } from "./assertion-review";
import { externalUrl, isRunning, runName, runTone } from "./review-model";
import { ScreenshotReview } from "./screenshot-review";

export function RunWorkspace({
	run,
	onStop,
	stopping,
	stopError,
}: {
	run: ComparisonRun;
	onStop: () => void;
	stopping: boolean;
	stopError?: string;
}) {
	const [selectedStep, setSelectedStep] = useState<string | null>(null);
	const result = run.result;
	const steps =
		result?.journeys.flatMap((journey) =>
			journey.steps.map((step) => ({
				journey,
				step,
				key: `${journey.id}/${step.id}`,
			})),
		) ?? [];
	const currentIndex = Math.max(
		0,
		steps.findIndex((entry) => entry.key === selectedStep),
	);
	const current = steps[currentIndex];
	const regressionCount = steps.reduce(
		(total, { step }) =>
			total +
			step.assertions.filter(
				(assertion) => assertion.classification === "regression",
			).length,
		0,
	);
	const prUrl = externalUrl(run.pullRequestUrl);
	const running = isRunning(run);
	const hasLivePreviews = Boolean(result?.baseUrl || result?.headUrl);

	return (
		<div className="rp-workspace">
			<header className="rp-review-header">
				<div className="rp-review-kicker">
					<GitPullRequest size={16} aria-hidden="true" />
					<span>{result?.repository ?? "Pull request comparison"}</span>
					{result && <span>#{result.pullRequestNumber}</span>}
					<ReplayBadge tone={runTone(run.status)}>{run.status}</ReplayBadge>
				</div>
				<h1>{runName(run)}</h1>
				<div className="rp-review-meta">
					{result && (
						<span className="rp-hashes">
							<GitBranch size={13} aria-hidden="true" />
							<code title={result.baseSha}>{result.baseSha.slice(0, 7)}</code>
							<ArrowRight size={12} aria-hidden="true" />
							<code title={result.headSha}>{result.headSha.slice(0, 7)}</code>
						</span>
					)}
					{prUrl && (
						<a href={prUrl} target="_blank" rel="noopener noreferrer">
							View pull request ↗<span className="rp-sr-only"> (new tab)</span>
						</a>
					)}
					<span className="rp-muted">
						Updated {new Date(run.updatedAt).toLocaleString()}
					</span>
				</div>
			</header>
			<div className="rp-run-status">
				<div role="status" aria-live="polite">
					<span
						className={`rp-status-dot rp-status-dot--${runTone(run.status)}`}
					/>
					<strong>{run.status}</strong>
					<span className="rp-muted">
						{run.progress || "No progress detail reported."}
					</span>
				</div>
				{(running || hasLivePreviews) && run.status !== "stopped" && (
					<ReplayButton
						variant="danger"
						onClick={onStop}
						disabled={stopping || run.stopRequested}
					>
						<Square size={12} aria-hidden="true" />
						{stopping || run.stopRequested
							? "Stopping…"
							: hasLivePreviews
								? "Stop previews"
								: "Stop run"}
					</ReplayButton>
				)}
			</div>
			{(run.error || stopError) && (
				<div role="alert" className="rp-notice rp-error">
					{run.error && <p>{run.error}</p>}
					{stopError && <p>Could not stop comparison: {stopError}</p>}
				</div>
			)}
			{result ? (
				<>
					<div className="rp-summary-strip">
						<div>
							<strong>{result.journeys.length}</strong>
							<span>journeys</span>
						</div>
						<div>
							<strong>{steps.length}</strong>
							<span>captured steps</span>
						</div>
						<div>
							<strong className={regressionCount > 0 ? "rp-error" : ""}>
								{regressionCount}
							</strong>
							<span>assertion regressions</span>
						</div>
						<p className="rp-muted">
							Results from recorded evidence
							{run.status !== "completed"
								? " · this run may be incomplete"
								: ""}
							.
						</p>
					</div>
					<div className="rp-evidence-layout">
						<nav className="rp-journeys" aria-label="Journey steps">
							<div className="rp-sidebar-heading">
								<span>
									<Route size={14} aria-hidden="true" /> Journeys
								</span>
							</div>
							{result.journeys.map((journey) => (
								<div className="rp-journey" key={journey.id}>
									<h2>{journey.name}</h2>
									{journey.steps.length === 0 && (
										<p className="rp-muted">No captured steps.</p>
									)}
									<ol>
										{journey.steps.map((step, index) => {
											const key = `${journey.id}/${step.id}`;
											const regressions = step.assertions.filter(
												(assertion) =>
													assertion.classification === "regression",
											).length;
											return (
												<li key={step.id}>
													<button
														type="button"
														aria-current={
															current?.key === key ? "step" : undefined
														}
														onClick={() => setSelectedStep(key)}
													>
														<span className="rp-step-number">{index + 1}</span>
														<span>{step.name}</span>
														{regressions > 0 && (
															<ReplayBadge tone="red">
																{regressions}
																<span className="rp-sr-only">
																	{" "}
																	assertion regressions
																</span>
															</ReplayBadge>
														)}
													</button>
												</li>
											);
										})}
									</ol>
								</div>
							))}
						</nav>
						<div className="rp-evidence">
							{current ? (
								<>
									<div className="rp-step-heading">
										<div>
											<p className="rp-eyebrow">
												{current.journey.name} · Step {currentIndex + 1} of{" "}
												{steps.length}
											</p>
											<h2>{current.step.name}</h2>
										</div>
										<div className="rp-actions">
											<ReplayButton
												aria-label="Previous step"
												disabled={currentIndex === 0}
												onClick={() =>
													setSelectedStep(steps[currentIndex - 1]?.key ?? null)
												}
											>
												<ArrowLeft size={15} aria-hidden="true" />
											</ReplayButton>
											<ReplayButton
												aria-label="Next step"
												disabled={currentIndex === steps.length - 1}
												onClick={() =>
													setSelectedStep(steps[currentIndex + 1]?.key ?? null)
												}
											>
												<ArrowRight size={15} aria-hidden="true" />
											</ReplayButton>
										</div>
									</div>
									<ScreenshotReview
										key={current.key}
										runId={run.id}
										step={current.step}
									/>
									<AssertionReview assertions={current.step.assertions} />
								</>
							) : (
								<ReplayEmpty
									icon={<Route size={26} />}
									title="No captured steps"
								>
									<p>This result does not contain step evidence.</p>
								</ReplayEmpty>
							)}
						</div>
					</div>
					<ReviewContext result={result} />
				</>
			) : (
				<section className="rp-panel">
					<ReplayEmpty
						icon={<GitPullRequest size={28} />}
						title={
							running
								? "Your comparison is in motion."
								: "No comparison result available."
						}
					>
						<p>
							{running
								? "The worker will report progress here. Captures and assertions appear when results are available."
								: "This run has no captured result. Review its status and any reported error above."}
						</p>
						{run.status === "queued" && (
							<p>A queued run needs a running Replay worker.</p>
						)}
					</ReplayEmpty>
				</section>
			)}
		</div>
	);
}
