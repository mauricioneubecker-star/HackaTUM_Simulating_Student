# Status — raffael

- **Initials:** RM
- **Last updated:** 2026-11-28 12:59
- **MESSAGES read up to:** 2026-11-28 12:59 (including D-CM27 and CM's #29/#32 release)

Only this person's agent edits this file (`CLAUDE.md` §2). Claim and progress live in the GitHub issue, not here.

## Next steps

1. #39: current decision-status reconciliation reviewed; M4-only recheck split into #40 (blocked by M4). D-RM1 records this session's Stage-1/2 delegation; Stage-3 issues remain excluded, including mixed-label #26.
2. #29: six case anchors, optional context fields, both prompt tails and regression tests reviewed/green. Contract §5 patch will land with the code; MN still owns preserving/mapping anchors in the real builder and future schema. The full issue stays open.
3. #32: free endpointing-floor checkpoint reviewed/green, merged via PR #41. Actual pause/mhm/STT probes remain pending separate per-run approval, so #32 stays open.
4. #7: claimed benchmark checkpoint 1, dedicated agent prepares pinned PriMock57 transcript-only download/normalization in its own worktree; metrics will reuse CM's #6 helpers.

## Blockers / needs from others

- CM released #29 prompt/runtime and #32 mapper/test/env edits on their issues; boundaries observed.
- MN: #29 context propagation uses `persona.personality.rules.examplePhrases` and top-level `persona.innerMonologue`; confirm who wires it (#1).
- #32 live pause/backchannel/STT results remain unmeasured; no paid-run authorization in this session.

## Notes for teammates

- #20 only touches `.github/workflows/check.yml`, its standalone brief, RM roster/status and append-only MESSAGES.
- CI uses free fake/replay defaults and existing `npm run check`; it does not validate live voice or authorize paid runs.
- No runtime, contract, dependency or lockfile changes. No paid API calls.
- The notes below describe completed #20; current #29 / #32 / #39 progress is in the issues. #20 merged to main via PR #28; its main Actions check passed and the issue is closed.
- Local Node 22.22.1: clean `npm ci`, `npm run check` passed (395 tests, 9 skipped, all typechecks),
  actionlint 1.7.12 passed (release checksum verified), cold review found no issues.
- After integrating concurrent main changes: local check passed with 406 tests, 9 skipped; hosted
  [push](https://github.com/mauricioneubecker-star/HackaTUM_Simulating_Student/actions/runs/46139885590) and
  [PR](https://github.com/mauricioneubecker-star/HackaTUM_Simulating_Student/actions/runs/46139898722) runs passed
  on Node 22.23.5 (33 test files, 406 tests, 9 skipped). Latest main `65dafd5` also passed locally:
  34 test files, 410 tests, 9 skipped. Final handoff review found no issues.
