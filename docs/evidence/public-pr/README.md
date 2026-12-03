# Actual public pull-request acceptance

Replay executed
[octobooth-1/replay-example#1](https://github.com/octobooth-1/replay-example/pull/1)
through its **normal authenticated production UI and typed API, PostgreSQL
comparison/job persistence, and standalone worker** on 2026-12-03.
No GitHub, tRPC, browser-page, or artifact requests were intercepted.
These are real public-PR observations, not the separate local integration fixture.

| Identity | Value |
| --- | --- |
| Persisted run ID | `1211db89-7e65-4090-b9b2-3a34a7b56e66` |
| Base SHA | `4ec378914f2fbe2c8e8796562c5b03605509cda7` |
| Head SHA | `ac15946cf64d59450730f1728e6bc7101824247e` |
| Application viewport | `1280 x 900`, same on both revisions |
| Journey | `coupon-free-shipping-threshold` |
| Result | 13/13 base assertions pass; 10/13 head pass; 3 regressions |

[`run.json`](./run.json) is the actual organization-scoped API result, including
timestamps, progress, observations and artifact filenames.
[`runtime.json`](./runtime.json) records the verified detached worktree paths,
exact checked-out SHAs, distinct live loopback application ports, and the actual
completed durable `replay.compare` job joined to the persisted result in PostgreSQL.
[`verification.json`](./verification.json) records the acceptance checks.

## Observed behavior

The base commit's unchanged `replay.config.json` drove both revisions. Step 1
(one item) and step 2 (two items, no coupon) passed all assertions on both
revisions. After applying SAVE20, Replay observed:

| Step / assertion | Expected and observed base | Observed head | Classification |
| --- | --- | --- | --- |
| Apply coupon / shipping | `$8.00` | `$0.00` | Regression |
| Apply coupon / order total | `$104.00` | `$96.00` | Regression |
| Place order / confirmation total | `$104.00` | `$96.00` | Regression |

The discounted subtotal `$96.00` and discount `-$24.00` were correct on both
revisions. The application calculates the free-shipping qualification
incorrectly only in the PR head. Replay's verdict is derived from the observed
base-pass/head-fail assertions, not a hardcoded shipping-regression detector.

## Actual visual evidence

Each step captured two real Chromium screenshots and a PNG difference artifact.
Every artifact here was downloaded through the authenticated membership-checked
Replay artifact endpoint.

| Step | Changed pixels / total |
| --- | --- |
| Open cart | 51,745 / 1,152,000 |
| Quantity two | 53,860 / 1,152,000 |
| Apply SAVE20 | 55,102 / 1,152,000 |
| Place order | 54,142 / 1,152,000 |

The intentional redesign changes pixels even where behavior remains correct.
Visual change alone does not produce a functional regression.

![Real authenticated Replay slider and assertion results](./public-pr-slider.png)

![Real authenticated Replay pixel heatmap](./public-pr-heatmap.png)

The UI screenshots show the actual saved public run, not seeded findings.
Browser checks selected journey steps, moved the slider by keyboard and verified
its clipping, decoded the actual heatmap PNG, verified the viewport containment,
and found no uncaught page errors. The screenshots use a deliberate `1440 x 1700`
viewport, reset to the top of the review scroller.

## Runtime and limits

At verification, base `http://127.0.0.1:35201` and head
`http://127.0.0.1:37271` both returned HTTP 200; `/healthz` returned
`{"status":"ok"}` on each. Their separate worktree directories under
`REPLAY_DATA_DIR` are recorded in `runtime.json`. Previews were left running
for review; these are **runner-host loopback addresses, not public forwarded
URLs or permanent deployments**. Use Stop previews to release the run.

The first attempts failed explicitly because anonymous GitHub API calls from
this particular cloud environment returned HTTP 401. Authentication remains
optional in Replay; an explicitly configured metadata-only
`REPLAY_GITHUB_TOKEN` resolved this host-specific condition. Git clone/fetch
remained anonymous. Focused tests verify absent/present authorization headers,
private base/head rejection and that repository processes never inherit this
token. No credentials or private browser session state are included in these
evidence files. The earlier failed attempts remain visible in run history;
they were not replaced with successful-looking results.

AI explanations were disabled/unavailable. All results were computed locally
from real browser observations and actual PNGs. Worktrees are not a security
sandbox; both revisions were explicitly trusted for this local Linux run.
