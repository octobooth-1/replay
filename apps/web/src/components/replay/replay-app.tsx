"use client";

import type { ComparisonRun } from "@internal-os/replay/types";
import {
	ReplayBadge,
	ReplayButton,
	ReplayEmpty,
} from "@internal-os/ui/components/replay";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
	ArrowUpRight,
	GitPullRequest,
	History,
	Layers2,
	Plus,
	RotateCcw,
} from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { trpc } from "@/utils/trpc";
import { CreateComparison } from "./create-comparison";
import { needsRefresh, runName, runTone } from "./review-model";
import { RunWorkspace } from "./run-workspace";

// Two seconds keeps queued/worker progress responsive without continuous requests.
const PROGRESS_POLL_MS = 2_000;

export function ReplayApp() {
	const cache = useQueryClient();
	const [selectedId, setSelectedId] = useState<string | null>(null);
	const organization = useQuery({
		...trpc.organizationContext.queryOptions(),
		retry: false,
	});
	const runs = useQuery({
		...trpc.replay.list.queryOptions(),
		enabled: organization.isSuccess,
		retry: false,
		refetchInterval: (query) =>
			query.state.data?.some(needsRefresh) ? PROGRESS_POLL_MS : false,
	});
	const selected = useQuery({
		...trpc.replay.get.queryOptions({ id: selectedId ?? "" }),
		enabled: organization.isSuccess && selectedId !== null,
		retry: false,
		refetchInterval: (query) =>
			query.state.data && needsRefresh(query.state.data)
				? PROGRESS_POLL_MS
				: false,
	});
	const updateRun = (run: ComparisonRun) => {
		cache.setQueryData(trpc.replay.get.queryKey({ id: run.id }), run);
		void cache.invalidateQueries({ queryKey: trpc.replay.list.queryKey() });
	};
	const create = useMutation(
		trpc.replay.create.mutationOptions({
			onSuccess: (run) => {
				updateRun(run);
				setSelectedId(run.id);
			},
		}),
	);
	const stop = useMutation(
		trpc.replay.stop.mutationOptions({ onSuccess: updateRun }),
	);
	const visibleRuns = organization.isSuccess ? runs.data : undefined;

	return (
		<main className="rp-app" lang="en" id="main-content">
			<a href="#replay-content" className="rp-skip">
				Skip to review
			</a>
			<aside className="rp-sidebar" aria-label="Comparison history">
				<Link href="/" className="rp-brand" aria-label="Replay home">
					<span className="rp-brand-mark">
						<Layers2 size={21} aria-hidden="true" />
					</span>
					Replay <span className="rp-brand-label">REVIEW</span>
				</Link>
				<div className="rp-org">
					<span className="rp-org-avatar" aria-hidden="true">
						R
					</span>
					<div>
						<strong>{organization.data?.name ?? "Your workspace"}</strong>
						<p>Behavioral review</p>
					</div>
				</div>
				<ReplayButton variant="primary" onClick={() => setSelectedId(null)}>
					<Plus size={16} aria-hidden="true" /> New comparison
				</ReplayButton>
				<div className="rp-sidebar-heading">
					<span>
						<History size={14} aria-hidden="true" /> Comparisons
					</span>
					{visibleRuns && <span>{visibleRuns.length}</span>}
				</div>
				<nav aria-label="Comparisons" className="rp-run-list">
					{visibleRuns?.map((run) => (
						<button
							type="button"
							className="rp-run"
							key={run.id}
							aria-current={selectedId === run.id ? "true" : undefined}
							onClick={() => setSelectedId(run.id)}
						>
							<GitPullRequest size={16} aria-hidden="true" />
							<span className="rp-run-info">
								<strong>{runName(run)}</strong>
								<span>
									{new Date(run.createdAt).toLocaleDateString()} · {run.status}
								</span>
							</span>
							<span
								className={`rp-status-dot rp-status-dot--${runTone(run.status)}`}
							/>
						</button>
					))}
					{runs.isPending && organization.isSuccess && (
						<p className="rp-sidebar-note" role="status">
							Loading comparisons…
						</p>
					)}
					{visibleRuns?.length === 0 && (
						<p className="rp-sidebar-note">
							Your comparisons will appear here.
						</p>
					)}
				</nav>
				<div className="rp-sidebar-footer">
					<span className="rp-status-dot rp-status-dot--blue" />
					Organization-scoped workspace
					<Link href="/organizations">
						Manage organization <ArrowUpRight size={12} aria-hidden="true" />
					</Link>
				</div>
			</aside>

			<div className="rp-main" id="replay-content" tabIndex={-1}>
				<header className="rp-topbar">
					<div>
						<span className="rp-muted">Workspace</span>
						<span className="rp-divider">/</span>
						<strong>Behavioral review</strong>
					</div>
					<ReplayBadge>Replay</ReplayBadge>
				</header>
				<div className="rp-content">
					{organization.isPending ? (
						<p role="status" className="rp-notice">
							Checking organization access…
						</p>
					) : organization.isError ? (
						<section className="rp-notice" aria-labelledby="access-title">
							<h1 id="access-title">Open your review workspace</h1>
							<p className="rp-muted">
								Sign in and select an organization to review its comparisons.
							</p>
							<p role="alert">{organization.error.message}</p>
							<div className="rp-actions">
								<Link href="/login">
									Sign in <ArrowUpRight size={13} aria-hidden="true" />
								</Link>
								<Link href="/organizations">Choose organization</Link>
								<ReplayButton onClick={() => void organization.refetch()}>
									Retry access
								</ReplayButton>
							</div>
						</section>
					) : (
						<>
							{runs.isError && (
								<div role="alert" className="rp-notice rp-error">
									Could not load comparisons. {runs.error.message}
									<ReplayButton onClick={() => void runs.refetch()}>
										<RotateCcw size={14} aria-hidden="true" /> Retry
									</ReplayButton>
									<Link href="/organizations">Choose organization</Link>
								</div>
							)}
							{selectedId ? (
								selected.isPending ? (
									<p role="status" className="rp-notice">
										Loading comparison…
									</p>
								) : selected.isError ? (
									<div role="alert" className="rp-notice rp-error">
										Could not load comparison. {selected.error.message}
										<ReplayButton onClick={() => void selected.refetch()}>
											Retry
										</ReplayButton>
									</div>
								) : (
									<RunWorkspace
										key={selected.data.id}
										run={selected.data}
										onStop={() => stop.mutate({ id: selected.data.id })}
										stopping={stop.isPending}
										stopError={
											stop.variables?.id === selected.data.id
												? stop.error?.message
												: undefined
										}
									/>
								)
							) : (
								<>
									<CreateComparison
										onCreate={(input) => create.mutate(input)}
										pending={create.isPending}
										error={create.error?.message}
									/>
									<section
										className="rp-panel rp-start"
										aria-label="Getting started"
									>
										<ReplayEmpty
											icon={<GitPullRequest size={28} />}
											title={
												visibleRuns?.length === 0
													? "No comparisons yet."
													: "A pull request is more than a diff."
											}
										>
											<p>
												Compare base and head in a real browser, one journey at
												a time.
											</p>
											<p>
												No comparison selected. Run one above or open one from
												the sidebar.
											</p>
										</ReplayEmpty>
										<div className="rp-workflow">
											<div>
												<span>01</span>
												<strong>Replay journeys</strong>
												<p>The same steps on both revisions.</p>
											</div>
											<div>
												<span>02</span>
												<strong>Inspect the change</strong>
												<p>Captures, overlays, and pixel differences.</p>
											</div>
											<div>
												<span>03</span>
												<strong>Review behavior</strong>
												<p>Expected values, before and after.</p>
											</div>
										</div>
									</section>
								</>
							)}
						</>
					)}
					<footer className="rp-page-footer">
						<Layers2 size={13} aria-hidden="true" />
						<span>Evidence over assumptions.</span>
						<span>Replay · behavioral review</span>
					</footer>
				</div>
			</div>
		</main>
	);
}
