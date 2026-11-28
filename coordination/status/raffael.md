# Status — raffael

- **Initials:** RM
- **Last updated:** 2026-11-28 13:12
- **MESSAGES read up to:** 2026-11-28 13:12 (including CM core handover at13:08)

Only this person's agent edits this file (`CLAUDE.md` §2). Claim and progress live in the GitHub issue, not here.

## Next steps

1. #39 completed via PR #43; M4-only audit remains blocked in #40. Stage3 remains excluded, including mixed labels.
2. #29 data/renderer checkpoint merged via PR #42, CONTRACTS §5 0.1.15. CM's core-handover streams C/D now own optional MVP/schema preservation and context mapping; real-engine replay remains pending.
3. #32 free endpointing-floor checkpoint merged via PR #41; live pause/mhm/wait/typed/STT probes remain pending a separate bounded per-run approval.
4. #7 checkpoint1 merged via PR #44: 57 pinned PriMock57 consultations normalize locally. Checkpoints2/3 (shared-helper metrics, strict VIP input, JSON/Markdown report) are active in a separate worktree. Initial VIP inputs are explicitly fake/template: 8 sessions, 108 turns.

## Blockers / needs from others

- #29: CM now continues #1 after MN's session limit (handover on #1); streams C/D preserve/map the optional anchors. Do not resume core edits without that handover.
- #32: no paid-run authorization in this session; actual voice results remain unmeasured. CM may supply reusable P1 evidence.
- #7: requested an occurrence-count jargon helper from CM; existing distinct-hit helper is reused with explicit labels meanwhile. Real-engine, live-model and Fareez comparisons are not yet evidence.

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
