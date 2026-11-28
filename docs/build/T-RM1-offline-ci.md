# T-RM1 — Offline CI for Stage-1 integration

Owner: RM (Raffael Mühleisen). Issue: [#20](https://github.com/mauricioneubecker-star/HackaTUM_Simulating_Student/issues/20).
Supports M1v and later integration checkpoints; no dependency on other task owners' files.

## Behavior

[Offline check](../../.github/workflows/check.yml) runs on every branch push, pull requests targeting `main`,
and manual dispatch. It installs the committed lockfile with `npm ci` on Ubuntu / Node 22 and runs the existing
`npm run check` (all workspace typechecks and free tests). No browser, LiveKit server or downloaded voice models
are required by this check. A failing run is visible in the repository's Actions tab and commit checks.

The job sets `ENGINE=fake` (the product default is `real`, D-CM46), `LLM_MODE=replay`, `DIRECTOR=rules`, `SPEAKER=template`, and empty `VIP_LIVE` /
`OPENAI_API_KEY`. It receives no API secrets and never invokes `test:live`. Keep `VIP_LIVE` empty: `"0"` is truthy
for the test guard. This verifies offline integration; M1v/M4 still need their separately authorized voice checks.

The workflow has read-only contents permission, disables persisted checkout credentials, pins actions to commit
SHAs, cancels superseded runs on the same ref, and stops the job after 15 minutes. The npm download cache is keyed
by the lockfile; dependencies are installed afresh on every run.

## Acceptance and validation

- Push, main-targeted pull request, and manual triggers are present.
- The existing check command runs from a reproducible install with paid APIs disabled.
- Permissions, credentials, concurrency, and timeout are explicit.
- Validate workflow syntax with `actionlint`, run the same offline check locally, obtain a cold review, then verify
  the hosted run before merging. Record actual results in #20 and RM's status file.

No new npm library is needed. Action inputs and pins were checked against the official
[checkout](https://github.com/actions/checkout) and [setup-node](https://github.com/actions/setup-node)
repositories; cancellation follows [GitHub's concurrency documentation](https://docs.github.com/en/actions/how-tos/write-workflows/choose-when-workflows-run/control-workflow-concurrency).
