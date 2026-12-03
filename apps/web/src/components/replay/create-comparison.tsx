"use client";

import { ReplayButton, ReplayInput } from "@internal-os/ui/components/replay";
import { ArrowRight, ShieldAlert } from "lucide-react";
import { useState } from "react";

export function CreateComparison({
	onCreate,
	pending,
	error,
}: {
	onCreate: (input: {
		repositoryUrl: string;
		pullRequestUrl: string;
		trusted: true;
	}) => void;
	pending: boolean;
	error?: string;
}) {
	const [repositoryUrl, setRepositoryUrl] = useState(
		"https://github.com/octobooth-1/replay-example",
	);
	const [pullRequestUrl, setPullRequestUrl] = useState("");
	const [trusted, setTrusted] = useState(false);

	return (
		<section className="rp-create" aria-labelledby="create-title">
			<div className="rp-section-heading">
				<div>
					<p className="rp-eyebrow">A second look, before you merge</p>
					<h1 id="create-title">Compare a pull request</h1>
					<p className="rp-muted">
						Replay the same journeys. See what actually changed.
					</p>
				</div>
				<span className="rp-keycap">BASE → HEAD</span>
			</div>
			<form
				className="rp-create-form"
				onSubmit={(event) => {
					event.preventDefault();
					if (!trusted) return;
					onCreate({
						repositoryUrl: repositoryUrl.trim(),
						pullRequestUrl: pullRequestUrl.trim(),
						trusted: true,
					});
				}}
			>
				<div className="rp-form-grid">
					<ReplayInput
						label="Repository"
						type="url"
						required
						value={repositoryUrl}
						onChange={(event) => setRepositoryUrl(event.target.value)}
						disabled={pending}
						autoComplete="off"
						spellCheck={false}
					/>
					<ReplayInput
						label="Pull request"
						type="url"
						required
						placeholder="https://github.com/owner/repo/pull/…"
						value={pullRequestUrl}
						onChange={(event) => setPullRequestUrl(event.target.value)}
						disabled={pending}
						autoComplete="off"
						spellCheck={false}
					/>
				</div>
				<div className="rp-trust">
					<ShieldAlert size={18} aria-hidden="true" />
					<div>
						<label className="rp-checkbox">
							<input
								type="checkbox"
								required
								checked={trusted}
								onChange={(event) => setTrusted(event.target.checked)}
								disabled={pending}
								aria-describedby="trust-description"
							/>
							<span>I trust this repository and its pull request code.</span>
						</label>
						<p id="trust-description" className="rp-muted">
							Runs repository code on this machine. Worktrees are not a security
							sandbox. The repository must also be on the server-side allowlist;
							this checkbox does not grant access.
						</p>
					</div>
				</div>
				<div className="rp-form-footer">
					<span className="rp-muted">
						Real browser captures. Behavioral assertions.
					</span>
					<ReplayButton
						type="submit"
						variant="primary"
						disabled={pending || !trusted}
					>
						{pending ? "Queueing comparison…" : "Run comparison"}
						<ArrowRight size={15} aria-hidden="true" />
					</ReplayButton>
				</div>
				{error && (
					<p role="alert" className="rp-error">
						{error}
					</p>
				)}
			</form>
		</section>
	);
}
