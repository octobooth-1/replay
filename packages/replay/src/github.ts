import { z } from "zod";

const namePattern = /^[A-Za-z0-9](?:[A-Za-z0-9_.-]*[A-Za-z0-9_-])?$/;
const sha = z.string().regex(/^[0-9a-f]{40}$/i);
const pullSchema = z.object({
	number: z.number().int().positive(),
	title: z.string(),
	base: z.object({ sha, repo: z.object({ full_name: z.string() }) }),
	head: z.object({ sha, repo: z.object({ full_name: z.string() }).nullable() }),
});

function githubPath(input: string): string[] {
	let url: URL;
	try {
		url = new URL(input);
	} catch {
		throw new Error("Expected an absolute https://github.com URL");
	}
	if (
		url.protocol !== "https:" ||
		url.hostname.toLowerCase() !== "github.com" ||
		url.port ||
		url.username ||
		url.password ||
		url.search ||
		url.hash
	) {
		throw new Error(
			"Expected a public https://github.com URL without credentials, port, query, or fragment",
		);
	}
	return url.pathname.replace(/\/+$/, "").split("/").slice(1);
}

function validateNames(
	owner: string | undefined,
	repo: string | undefined,
): asserts owner is string {
	if (
		!owner ||
		!repo ||
		!namePattern.test(owner) ||
		!namePattern.test(repo) ||
		owner === "." ||
		owner === ".." ||
		repo === "." ||
		repo === ".."
	) {
		throw new Error("Invalid GitHub owner/repository");
	}
}

export function parsePullRequestUrl(input: string): {
	owner: string;
	repo: string;
	number: number;
	repository: string;
} {
	const parts = githubPath(input);
	const [owner, repo, pull, number] = parts;
	validateNames(owner, repo);
	if (
		!repo ||
		parts.length !== 4 ||
		pull !== "pull" ||
		!number ||
		!/^[1-9]\d*$/.test(number) ||
		!Number.isSafeInteger(Number(number))
	) {
		throw new Error("Expected https://github.com/owner/repository/pull/NUMBER");
	}
	return {
		owner,
		repo,
		number: Number(number),
		repository: `${owner}/${repo}`,
	};
}

export function validateRepositoryMatch(
	repositoryUrl: string,
	pullRequestUrl: string,
): string {
	const parts = githubPath(repositoryUrl);
	const owner = parts[0];
	const repo = parts[1]?.replace(/\.git$/i, "");
	validateNames(owner, repo);
	if (parts.length !== 2 || !repo)
		throw new Error("Expected https://github.com/owner/repository");
	const repository = `${owner}/${repo}`;
	if (
		repository.toLowerCase() !==
		parsePullRequestUrl(pullRequestUrl).repository.toLowerCase()
	) {
		throw new Error(
			"Repository URL must match the pull request's base repository",
		);
	}
	return repository;
}

export function assertTrustedRepository(repository: string): void {
	const [owner, repo, ...extra] = repository.split("/");
	validateNames(owner, repo);
	if (extra.length || !repo)
		throw new Error("Expected repository in owner/repo form");
	const allowed = (process.env.REPLAY_TRUSTED_REPOSITORIES ?? "")
		.split(",")
		.map((entry) => entry.trim().toLowerCase())
		.filter(Boolean);
	if (!allowed.includes(repository.toLowerCase())) {
		throw new Error(
			`Repository ${repository} is not trusted. Add ${repository} to REPLAY_TRUSTED_REPOSITORIES before running repository code.`,
		);
	}
}

export async function resolvePullRequest(
	pullRequestUrl: string,
	repositoryUrl: string,
) {
	const parsed = parsePullRequestUrl(pullRequestUrl);
	const repository = validateRepositoryMatch(repositoryUrl, pullRequestUrl);
	assertTrustedRepository(repository);
	// GitHub's metadata endpoint is public; no token is passed to repo code or git.
	const response = await fetch(
		`https://api.github.com/repos/${parsed.owner}/${parsed.repo}/pulls/${parsed.number}`,
		{
			headers: {
				Accept: "application/vnd.github+json",
				"User-Agent": "internal-os-replay",
			},
			signal: AbortSignal.timeout(30_000), // Bound a stalled metadata request to 30 seconds.
			redirect: "error",
		},
	);
	if (!response.ok)
		throw new Error(
			`GitHub PR metadata request failed (${response.status}); check that the pull request is public and the API rate limit is not exhausted.`,
		);
	const data = pullSchema.parse(await response.json());
	if (
		data.number !== parsed.number ||
		data.base.repo.full_name.toLowerCase() !== repository.toLowerCase()
	) {
		throw new Error(
			"GitHub metadata does not match the requested pull request repository",
		);
	}
	if (!data.head.repo)
		throw new Error(
			"The pull request's head repository was deleted and cannot be fetched",
		);
	assertTrustedRepository(data.head.repo.full_name);
	return {
		repository: data.base.repo.full_name,
		headRepository: data.head.repo.full_name,
		number: data.number,
		title: data.title,
		baseSha: data.base.sha,
		headSha: data.head.sha,
	};
}
