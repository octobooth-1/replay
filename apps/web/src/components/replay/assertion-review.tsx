import type {
	AssertionResult,
	ComparisonResult,
} from "@internal-os/replay/types";
import { ReplayBadge } from "@internal-os/ui/components/replay";
import { Check, Minus, X } from "lucide-react";
import { externalUrl } from "./review-model";

const classifications = {
	regression: { label: "Regression", tone: "red" },
	improvement: { label: "Improvement", tone: "green" },
	"existing-failure": { label: "Existing failure", tone: "neutral" },
	pass: { label: "Pass", tone: "green" },
} as const;

function ActualValue({ value, passed }: { value: string; passed: boolean }) {
	return (
		<span className={`rp-actual ${passed ? "rp-success" : "rp-error"}`}>
			{passed ? (
				<Check size={14} aria-hidden="true" />
			) : (
				<X size={14} aria-hidden="true" />
			)}
			<span className="rp-sr-only">{passed ? "Passed: " : "Failed: "}</span>
			<code>{value || "(empty)"}</code>
		</span>
	);
}

export function AssertionReview({
	assertions,
}: {
	assertions: AssertionResult[];
}) {
	return (
		<section className="rp-panel" aria-labelledby="assertions-title">
			<div className="rp-panel-toolbar">
				<div className="rp-inline">
					<h3 id="assertions-title">Behavioral assertions</h3>
					<ReplayBadge>{assertions.length}</ReplayBadge>
				</div>
				<span className="rp-muted">Expected vs. observed</span>
			</div>
			{assertions.length === 0 ? (
				<p className="rp-inline-empty">
					<Minus size={16} aria-hidden="true" /> No assertions were recorded for
					this step. Screenshots alone do not verify behavior.
				</p>
			) : (
				<section
					className="rp-table-scroll"
					aria-label="Behavioral assertion results"
					// biome-ignore lint/a11y/noNoninteractiveTabindex: The horizontal overflow region must be keyboard-scrollable.
					tabIndex={0}
				>
					<table className="rp-table">
						<caption className="rp-sr-only">
							Expected and observed assertion values on base and head
						</caption>
						<thead>
							<tr>
								<th scope="col">Assertion</th>
								<th scope="col">Expected</th>
								<th scope="col">Base</th>
								<th scope="col">Head</th>
								<th scope="col">Classification</th>
							</tr>
						</thead>
						<tbody>
							{assertions.map((assertion, index) => (
								<tr key={`${assertion.testId}-${index}`}>
									<th scope="row">
										<code>{assertion.testId}</code>
									</th>
									<td>
										<code>{assertion.expected || "(empty)"}</code>
									</td>
									<td>
										<ActualValue
											value={assertion.baseActual}
											passed={assertion.basePassed}
										/>
									</td>
									<td>
										<ActualValue
											value={assertion.headActual}
											passed={assertion.headPassed}
										/>
									</td>
									<td>
										<ReplayBadge
											tone={classifications[assertion.classification].tone}
										>
											{classifications[assertion.classification].label}
										</ReplayBadge>
									</td>
								</tr>
							))}
						</tbody>
					</table>
				</section>
			)}
		</section>
	);
}

export function ReviewContext({ result }: { result: ComparisonResult }) {
	const baseUrl = externalUrl(result.baseUrl);
	const headUrl = externalUrl(result.headUrl);
	return (
		<div className="rp-context-grid">
			<section className="rp-panel rp-context" aria-labelledby="ai-title">
				<div className="rp-section-heading">
					<h3 id="ai-title">AI explanation</h3>
					<ReplayBadge
						tone={result.ai.status === "available" ? "blue" : "neutral"}
					>
						{result.ai.status}
					</ReplayBadge>
				</div>
				<p className="rp-muted rp-preserve">
					{result.ai.status === "available"
						? result.ai.explanation || "No explanation was returned."
						: result.ai.reason ||
							"AI explanation is not available for this comparison."}
				</p>
				<p className="rp-caption">
					Assertions and screenshots are the source of truth.
				</p>
			</section>
			<section className="rp-panel rp-context" aria-labelledby="live-title">
				<h3 id="live-title">Running applications</h3>
				<p className="rp-muted">
					Captures above are screenshots, not interactive browsers. Runner URLs
					may be unavailable after a run ends.
				</p>
				<div className="rp-actions">
					{baseUrl ? (
						<a href={baseUrl} target="_blank" rel="noopener noreferrer">
							Open base ↗<span className="rp-sr-only"> (new tab)</span>
						</a>
					) : (
						<span className="rp-muted">Base URL unavailable</span>
					)}
					{headUrl ? (
						<a href={headUrl} target="_blank" rel="noopener noreferrer">
							Open head ↗<span className="rp-sr-only"> (new tab)</span>
						</a>
					) : (
						<span className="rp-muted">Head URL unavailable</span>
					)}
				</div>
				<p className="rp-caption">
					These links execute repository code. Loopback URLs refer to the runner
					host, not your laptop when the runner is remote. Reachability is not
					verified.
				</p>
			</section>
		</div>
	);
}
