"use client";

import type { StepResult } from "@internal-os/replay/types";
import { ReplayViewTabs } from "@internal-os/ui/components/replay";
import { ImageOff } from "lucide-react";
import { useId, useState } from "react";

const views = [
	{ value: "side-by-side", label: "Side by side" },
	{ value: "overlay", label: "Slider" },
	{ value: "heatmap", label: "Heatmap" },
] as const;
type View = (typeof views)[number]["value"];

function Capture({
	runId,
	filename,
	alt,
}: {
	runId: string;
	filename: string;
	alt: string;
}) {
	const [failed, setFailed] = useState(false);
	// Artifacts are server-generated PNG basenames, never URLs or paths.
	const safe = /^[a-zA-Z0-9][a-zA-Z0-9._-]*\.png$/.test(filename);
	if (!safe || failed) {
		return (
			<div className="rp-image-error" role="status">
				<ImageOff size={20} aria-hidden="true" />
				<span>{alt}: capture unavailable.</span>
			</div>
		);
	}
	return (
		<img
			className="rp-capture"
			src={`/api/replay/artifacts/${encodeURIComponent(runId)}/${encodeURIComponent(filename)}`}
			alt={alt}
			onError={() => setFailed(true)}
			loading="lazy"
		/>
	);
}

export function ScreenshotReview({
	runId,
	step,
}: {
	runId: string;
	step: StepResult;
}) {
	const [view, setView] = useState<View>("side-by-side");
	// The range is a visual split position, not fabricated execution progress.
	const [split, setSplit] = useState(50);
	const sliderId = useId();
	const changePercentage =
		step.totalPixels > 0
			? `${((step.changedPixels / step.totalPixels) * 100).toLocaleString(undefined, { maximumFractionDigits: 2 })}%`
			: "Unavailable";

	return (
		<section className="rp-panel rp-visual" aria-labelledby="visual-title">
			<div className="rp-panel-toolbar">
				<div>
					<h3 id="visual-title">Visual comparison</h3>
					<span className="rp-muted">
						{step.changedPixels.toLocaleString()} /{" "}
						{step.totalPixels.toLocaleString()} pixels changed ·{" "}
						{changePercentage}
					</span>
				</div>
				<ReplayViewTabs
					label="Comparison view"
					value={view}
					options={views}
					onChange={setView}
				/>
			</div>
			{view === "side-by-side" ? (
				<div className="rp-capture-grid">
					<figure>
						<figcaption>
							<span className="rp-status-dot" /> Base <span>Before</span>
						</figcaption>
						<div className="rp-image-well">
							<Capture
								key={step.baseScreenshot}
								runId={runId}
								filename={step.baseScreenshot}
								alt={`${step.name}, base revision`}
							/>
						</div>
					</figure>
					<figure>
						<figcaption>
							<span className="rp-status-dot rp-status-dot--blue" /> Head{" "}
							<span>After</span>
						</figcaption>
						<div className="rp-image-well">
							<Capture
								key={step.headScreenshot}
								runId={runId}
								filename={step.headScreenshot}
								alt={`${step.name}, head revision`}
							/>
						</div>
					</figure>
				</div>
			) : view === "overlay" ? (
				<div className="rp-slider-view">
					<div className="rp-slider-labels">
						<span>Base · before</span>
						<span>Head · after</span>
					</div>
					<div className="rp-overlay">
						<Capture
							key={step.headScreenshot}
							runId={runId}
							filename={step.headScreenshot}
							alt={`${step.name}, head revision`}
						/>
						<div
							className="rp-overlay-base"
							style={{ clipPath: `inset(0 ${100 - split}% 0 0)` }}
						>
							<Capture
								key={step.baseScreenshot}
								runId={runId}
								filename={step.baseScreenshot}
								alt={`${step.name}, base revision`}
							/>
						</div>
						<div
							className="rp-overlay-line"
							style={{ left: `${split}%` }}
							aria-hidden="true"
						>
							<span>↔</span>
						</div>
					</div>
					<div className="rp-range-control">
						<label htmlFor={sliderId}>Reveal base</label>
						<input
							id={sliderId}
							type="range"
							min={0}
							max={100}
							value={split}
							onChange={(event) => setSplit(Number(event.target.value))}
							aria-valuetext={`${split}% base revealed`}
						/>
						<output htmlFor={sliderId}>{split}%</output>
					</div>
					<p className="rp-capture-note">
						Drag the divider using the slider, or use the arrow keys. Captures
						retain their original proportions; different page heights may not
						align.
					</p>
				</div>
			) : (
				<div className="rp-heatmap">
					<p className="rp-capture-note">
						Actual pixel-difference artifact from this step. Visual differences
						are not necessarily behavioral regressions.
					</p>
					<div className="rp-image-well">
						<Capture
							key={step.diffScreenshot}
							runId={runId}
							filename={step.diffScreenshot}
							alt={`Pixel difference heatmap for ${step.name}`}
						/>
					</div>
				</div>
			)}
		</section>
	);
}
