# Replay runner

`@internal-os/replay` runs public GitHub pull requests on Linux. Before use, install the workspace dependencies and Playwright's Chromium browser. The runner does **not** install dependencies, build the app, or run setup commands; the configured command must be runnable in both fresh worktrees.

Set `REPLAY_TRUSTED_REPOSITORIES` to a comma-separated allowlist of `owner/repo` names. Both the base repository and a fork's head repository must be listed. URLs must be public `https://github.com/owner/repo` and `https://github.com/owner/repo/pull/number` URLs. GitHub metadata is anonymous by default; optionally set `REPLAY_GITHUB_TOKEN` on hosts requiring authenticated API requests or a higher rate limit. This token is used only for the fixed GitHub metadata endpoint and never passed to Git, repository commands, browsers, or AI. Private metadata is rejected even with a token. Git uses HTTPS and exact PR commit SHAs.

**Trust boundary:** Git worktrees and the browser are not a security sandbox. Starting a comparison executes code from both refs, which can access the host filesystem and network and escape process groups. Only trust repositories whose contributors and code are safe to execute on the worker host. Use a disposable isolated host/container and restrictive network policy for stronger isolation. The runner supplies a minimal environment, a private run-specific `HOME` and `TMPDIR`, and `HOST=127.0.0.1`; it does not pass inherited secrets. Readiness requires a loopback listener owned by the launched process group. Apps must honor `HOST` and `PORT`.

The base commit's `replay.config.json` is validated once and used unchanged for both commits. Example:

```json
{
  "version": 1,
  "app": { "command": ["node", "server.mjs"], "readyPath": "/" },
  "viewport": { "width": 1280, "height": 900 },
  "journeys": [{
    "id": "checkout",
    "name": "Checkout",
    "steps": [{
      "id": "apply",
      "name": "Apply coupon",
      "actions": [
        { "type": "goto", "path": "/" },
        { "type": "fill", "testId": "coupon", "value": "SAVE20" },
        { "type": "click", "testId": "apply" }
      ],
      "assertions": [{ "testId": "total", "equals": "$104.00" }]
    }]
  }]
}
```

Actions also include `select` with `testId` and `value`, and `check` / `uncheck` with `testId`. For async flows, use `waitFor` with `testId` and `equals` to await a visible shared completion signal before observing assertions. `goto` and `readyPath` require local absolute URL paths. Each journey starts in fresh browser contexts; steps share their journey's context. Assertions compare trimmed visible text content to `equals`. Missing, hidden or ambiguous test IDs are recorded as failures. PNGs are viewport screenshots; the diff uses pixelmatch's standard 0.1 threshold. AI analysis is unavailable in the core; the worker can optionally add an explanation.

Use `runComparison({ runId, repositoryUrl, pullRequestUrl, onProgress, checkpoint })`, then call `stopComparison(runId)` explicitly even after success. `checkpoint` is optional for standalone callers; the durable worker uses it to check the database stop flag and job lease between browser actions and startup operations. Progress callbacks are nonterminal: only the worker's atomic result update marks the run completed. The database rejects completed rows without evidence.

Successful servers and worktrees remain live until stop; failures clean them up. The supervisor's PID, Linux boot ID and process start time persist in the run directory to prevent signaling a recycled PID after a worker restart. Stop signals only verified process groups. A worker crash can leave a run live; a reclaimed job cleans the previous attempt's owned resources before retrying the same run ID. Explicitly stopped IDs cannot restart; enqueue a new run instead.

`REPLAY_DATA_DIR` selects the local data root (default `.replay` under the worker's current directory). Artifacts are filenames relative to the run's `artifacts` directory; use `readArtifact(runId, filename)`. `safeArtifactPath` validates the name but does not itself open the file, so prefer `readArtifact`, which also rejects symlinks. Keep the data directory private and keep its location stable across worker restarts.

Operational bounds: Git commands have a two-minute timeout, metadata requests 30 seconds, server startup 60 seconds, individual readiness requests two seconds, Playwright actions/navigation 30 seconds, and missing assertions five seconds. Screenshots are limited to 8192 pixels per viewport dimension to bound image memory. A stop signals the run before waiting up to 180 seconds for its lock; retry if an active operation has not released it.
