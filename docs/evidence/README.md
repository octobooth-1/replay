# Verification evidence

These are **local integration and UI test artifacts**, not results from the
requested public example pull request. Publication/execution of that separate
example was blocked by its session's repository-trust/permission gates at the
time these artifacts were recorded. No public PR result has been fabricated.

## Real local-git engine test

[`local-fixture/result.json`](./local-fixture/result.json) and its PNGs were
produced by `packages/replay/src/runner.test.ts` using two genuine temporary Git
commits, detached base/head worktrees, separate loopback application processes
and ports, real Chromium actions, and actual PNG pixel differences.

**GitHub metadata and remote transport were mocked** to point to that local Git
fixture. The fixture does not implement the public example's shipping scenario.
Its initial total is `10` on both revisions. A deliberately incorrect baseline
expectation fails on both and is classified `existing-failure`, not regression.
After a deliberately asynchronous action and a declarative completion wait,
base remains `10` and head becomes `20`; expectation `10` is a regression and
expectation `20` is an improvement. The test also checks that head cannot weaken
the base configuration, inherited secrets are excluded, previews remain reachable,
cleanup works from a different process, failed attempts can retry, and artifact
traversal/symlinks are rejected. A stop checkpoint after both navigations
prevents the next input action from executing and releases both processes.

Reproduce on Linux after installing Chromium:

```bash
REPLAY_FIXTURE_EVIDENCE_DIR=/tmp/replay-fixture-evidence pnpm test:replay
```

Commit hashes in the JSON are the actual temporary fixture commits, not public
GitHub commits. Re-runs produce new hashes. Preview URLs are null because those
test processes were stopped deliberately.

## Production UI browser checks

[`ui-verification.json`](./ui-verification.json), desktop and mobile empty-state
screenshots came from the actual production web build with real Better Auth
registration, organization activation and PostgreSQL. No comparison was
submitted. Consent was tested before and after acknowledging the trust warning.

[`renderer-verification.json`](./renderer-verification.json), the
[`slider screenshot`](./replay-fixture-slider.png) and
[`heatmap screenshot`](./replay-fixture-heatmap.png) exercise the production UI
against the real local fixture's captures. **tRPC and artifact HTTP transport
were intercepted only in this browser test**, without seeding production database
results. The screenshot itself labels the run as a local fixture, not a public
PR. Browser checks exercised step selection, existing-failure/regression labels,
keyboard slider movement with the actual clipping change, decoded heatmap PNG,
and absence of uncaught page errors. Captures use a deliberate viewport with
the internal review scroller reset to the top, keeping provenance visible.
The review shell is constrained to its viewport; the browser check also rejects
document overflow outside the application's own scroller.

These renderer checks are separate from the API integration suite's real
membership, atomic job persistence and worker tests. Neither substitutes for the
still-pending final execution of the public shipping-regression PR.

The API suite also runs the actual Replay worker with repository execution
disabled, observes a persisted trust failure with no fabricated result, then
processes its durable cleanup job. It verifies that the database rejects a
premature completed-without-result transition while leaving the queued run
retryable, closing the worker crash window between progress and saved evidence.
