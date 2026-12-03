# Replay

**Review what your application does, not just what its source says.**

Replay compares a GitHub pull request's exact base and head commits in real
browsers. Follow the same journey on both revisions, inspect observed assertion
changes, drag a before/after slider, view actual pixel heatmaps, or open the
separately running application previews.

No sample findings or simulated captures are shown. An empty installation has no
results until its worker successfully runs a comparison.

## Run locally

Requires a **Linux runner** with `/proc`, Node.js 24+, pnpm 11.20.0, Git,
and Docker with Compose v2 for PostgreSQL. Safe persistent process cleanup
currently uses Linux process identities; native macOS/Windows workers are not supported.

```bash
pnpm install
pnpm setup:local
pnpm --filter @internal-os/replay exec playwright install --with-deps chromium
```

In **both** `apps/web/.env` and `apps/worker/.env`, set the same absolute
`REPLAY_DATA_DIR` and explicitly allow only repositories whose **base and PR head
code you have inspected and trust**:

```dotenv
REPLAY_DATA_DIR=/tmp/replay-data
REPLAY_TRUSTED_REPOSITORIES=octobooth-1/replay-example
```

```bash
pnpm dev:stack
```

Open **http://localhost:3001**, sign up, create/select an organization, then return
to Replay. Enter a repository URL and its pull request URL, acknowledge the code
execution warning, and start a comparison. The web request persists the run and
job atomically; the standalone worker performs checkout, startup, capture and
diffing. A queued row is not a successful comparison.

The public [example application](https://github.com/octobooth-1/replay-example)
contains a deterministic checkout journey. With two $60 items and SAVE20, the
discounted subtotal is $96. Free shipping requires a discounted subtotal of $100,
so shipping must be $8 and the total $104. Its demonstration PR intentionally
improves the visual design while incorrectly granting free shipping ($96 total).
Replay derives that regression from the actual DOM observations against the
base-authored journey, not from knowledge of the fixture.

**Verified against the real public
[octobooth-1/replay-example#1](https://github.com/octobooth-1/replay-example/pull/1):**
all 13 base assertions passed; Replay observed three head-only regressions:
shipping `$8.00 -> $0.00`, order total `$104.00 -> $96.00`, and confirmation total
`$104.00 -> $96.00`. The first two steps pass on both revisions despite their
intentional visual redesign. [Exact refs, persisted run, real screenshots and
interception-free UI evidence](./docs/evidence/public-pr/README.md) are included.

## Repository contract

Commit `replay.config.json` to the **base revision** of the repository under
review. Replay freezes this configuration for both revisions: a PR cannot weaken
its own assertions. Commands are executable/argument arrays, never interpolated
shell strings. Dependencies must already be available; Replay does not silently
install packages or execute install scripts.

```json
{
  "version": 1,
  "app": {
    "command": ["node", "server.mjs"],
    "readyPath": "/"
  },
  "viewport": { "width": 1280, "height": 900 },
  "journeys": [{
    "id": "checkout",
    "name": "Discounted checkout",
    "steps": [{
      "id": "open",
      "name": "Open checkout",
      "actions": [{ "type": "goto", "path": "/" }],
      "assertions": []
    }, {
      "id": "discount",
      "name": "Apply SAVE20 to two items",
      "actions": [
        { "type": "fill", "testId": "product-quantity", "value": "2" },
        { "type": "fill", "testId": "coupon-input", "value": "SAVE20" },
        { "type": "click", "testId": "apply-coupon" }
      ],
      "assertions": [
        { "testId": "discounted-subtotal", "equals": "$96.00" },
        { "testId": "shipping-amount", "equals": "$8.00" },
        { "testId": "order-total", "equals": "$104.00" }
      ]
    }]
  }]
}
```

Actions support same-origin `goto`, `fill`, `click`, `select`, `check`,
`uncheck` and `waitFor`; element actions target `data-testid`. For asynchronous
flows, end the actions with a shared completion signal, for example
`{"type":"waitFor","testId":"coupon-message","equals":"Coupon applied"}`.
Text assertions use `equals` and observe visible state after the actions.
Each step records both screenshots and actual text, even when an assertion
fails. Separate fresh browser contexts isolate the revisions and journeys.
Base-pass/head-fail is a **regression**; failure on both is an **existing
failure**, not a new regression. Pixel changes alone are not functional failures.

Public github.com repository and pull-request URLs are supported, including
fork-based PRs (both base and fork must be explicitly allowlisted). Exact commit SHAs are resolved via GitHub and checked out
detached. Private repositories, GitHub Enterprise, automatic dependency setup,
service provisioning and authenticated application journeys are not implemented.
GitHub metadata is anonymous by default. If your host requires authenticated
GitHub API requests or reaches its anonymous rate limit, set
`REPLAY_GITHUB_TOKEN` **on the worker only**. This optional token is sent only to
the fixed GitHub metadata endpoint, never repository commands, Git, browsers,
or AI providers; authenticated metadata still rejects private repositories.

## Trust and deployment

**Worktrees are not a security sandbox. This is a trusted-local-code runner,
not a multi-tenant public execution service.** Checking a box and putting a
repository on an allowlist is a trust decision, not isolation. A fork PR can
contain hostile code even if the target repository is familiar.

Repository commands run as the worker's OS user and can read that user's files,
access its network and spawn processes. A minimal child environment avoids
inheriting application/provider secrets, but does not prevent filesystem access.
Use a disposable machine or externally enforced container/VM boundary with no
credentials for code you do not fully trust. Do not expose open signup and an
allowlisted worker to untrusted users. Better Auth registration and organization
creation are inherited as open defaults; restrict access before deployment.

Both apps bind their preview servers to loopback on separately allocated ports.
Preview URLs refer to the **worker host**, not necessarily your browser's
machine. Forward each port privately when using a remote runner. Captured
screenshots are evidence, not interactive previews. Use **Stop previews** to
release live processes/worktrees; screenshots remain available. A stopped
worker cannot promise continued previews; restart or stop/re-run explicitly
after host/process failure.

Artifacts are stored outside `public/`, served through membership-checked
organization routes, and use validated filenames. Web and worker must share
the same absolute `REPLAY_DATA_DIR`. Do not delete organizations with live
previews; stop them first. Evidence retention/deletion policy is operator-managed.

`pnpm docker:up` also builds web/worker, migrates PostgreSQL, and shares the
evidence volume. Container loopback previews are internal to the worker
container; for interactive local previews prefer the native Node launch above.
Never mount the Docker socket or sensitive host directories into a runner.

## Optional explanations

Deterministic comparisons are fully keyless. Vercel AI SDK is not a UI toolkit
or a source of verdicts. AI is explicitly marked unavailable unless the worker
has `REPLAY_AI_ENABLED=true`, `REPLAY_AI_MODEL` and `OPENAI_API_KEY`.
Opting in sends observed assertion text and pixel counts to OpenAI, never source
files, screenshots or process secrets. Do not enable it for sensitive journey
data. Provider failures are reported without changing deterministic findings.

## Architecture

Built on [Cachaza/internal-os-starter](https://github.com/Cachaza/internal-os-starter):
Next.js App Router, React, typed organization-aware tRPC procedures, Better Auth
organizations, Drizzle/PostgreSQL migrations, renewable durable job leases,
LISTEN/NOTIFY and a standalone Node worker. No in-process web queue or timers
execute comparisons.

| Boundary | Location |
| --- | --- |
| Comparison engine, config, browser capture, pixel diff | `packages/replay` |
| Organization-owned runs and atomic job creation | `packages/db` |
| Typed authorization/API | `packages/api` |
| Durable comparison/cleanup handlers and optional AI | `apps/worker` |
| Review workspace | `apps/web/src/components/replay` |
| Custom accessible review primitives | `packages/ui/src/components/replay.tsx` |

New product UI uses custom native components and semantic design tokens.
Existing starter authentication/organization screens retain their original
shared primitives. See [NOTICE](./NOTICE) for attribution and [LICENSE](./LICENSE).

## Checks

```bash
pnpm exec biome check .
pnpm test
pnpm test:replay
pnpm check-types
pnpm build
```

Integration checks require a separate migrated database with a name ending in
`_test`, never an application database:

```bash
export TEST_DATABASE_URL=postgresql://postgres:password@localhost:5432/replay_test
DATABASE_URL="$TEST_DATABASE_URL" pnpm db:migrate
pnpm test:integration
```

The durable worker requires `JOB_RECONCILE_INTERVAL_MS`, `JOB_LEASE_MS` and
`JOB_MAX_ATTEMPTS`; operational defaults and their rationale are in
`apps/worker/.env.example`. Database startup, migrations and worker logs expose
failures explicitly. Never infer that a queued or failed run contains a completed
comparison.
