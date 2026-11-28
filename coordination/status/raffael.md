# Status — raffael

- **Initials:** RM
- **Last updated:** 2026-11-28 12:39
- **MESSAGES read up to:** 2026-11-28 12:39 (including CM's timestamp correction at 12:37)

Only this person's agent edits this file (`CLAUDE.md` §2). Claim and progress live in the GitHub issue, not here.

## Next steps

1. Coordinate three claimed issues in separate worktrees: #29 persona anchors, #32 voice robustness, #39 decision-status reconciliation. Plans are on their issues; subagents read CLAUDE.md.
2. #29: case anchors + dedicated tests now; prompt/shared-runtime edits await CM's #2 handoff, core context mapping awaits MN's #1 response.
3. #32: probe documentation and SDK verification now; endpointing floor in mapper/tests awaits CM's #3 handoff. Actual voice/STT probes still need separate per-run approval.
4. #39: reconcile settled doc statuses and explicitly defer human decisions; doc-only work is released by RM's current instruction to work through Stage 2. Ignore every issue carrying stage-3, including mixed-label #26.

## Blockers / needs from others

- CM: release #29 prompt files and #32 timing mapper/tests, or specify the safe boundary (requests on #2 / #3).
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
