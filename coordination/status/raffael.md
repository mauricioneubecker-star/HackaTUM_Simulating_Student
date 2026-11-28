# Status — raffael

- **Initials:** RM
- **Last updated:** 2026-11-28 14:48
- **MESSAGES read up to:** 2026-11-28 14:40 (CM #53 assignment, D-CM37/38 and prompt ownership boundaries)

Only this person's agent edits this file (`CLAUDE.md` §2).

## Now working on

- #53 (assigned by CM, explicitly requested by RM's human): implement D-CM38 through small brain/actor prompt instructions, log-only boundary-topic mentions and free case-silent replay probes. No classifier, new dependency or paid call.
- Disjoint monitor and probe worktrees are active. Actor prompt waits for CM #49 on main; brain prompt/focused tests wait for LM's release on #15. Parent integrates/reviews/pushes and owns contracts/status/messages.

## Next steps

1. Finish only #53, run focused tests plus `npm run check`, cold-review and push/merge; close when all four checklist items are verified.
2. Update #29/#32 with current evidence, then stop per the user's instruction. Do not start #8 or other issues; Stage 2 remains parked and Stage 3 excluded.

## Blockers / needs from others

- #53 actor prompt: CM asked to wait until #49 spotlighting/canary changes are on main. Monitor/probe work can proceed now.
- #53 log-only integration: existing brainGuard note validation treats every monitor event except out_of_role as a violation; CM/MN release requested on #1 for a minimal event-prefix predicate + regression. No core edit before ack.
- #53 brain prompt: LM owns the file and must release the one-line touchpoint/focused test; request posted on #15. Probe additions will also require its known angina line-count assertion to move from 48 to 51.
- #29: previous dependencies resolved. Real engine wiring is on main and CM closed medical review #9; 19 free replay/anchor tests passed on `92bc9ce`. Case metadata still says `unreviewed`; closure/bookkeeping is pending, not a missing engine implementation. No extra #29 implementation is started in this #53-only session.
- #32: endpoint floor is implemented. CM's approved Frank/default-detector pilot (BUDGET +$0.15, four pause/interruption controls + ten STT lines) has no posted results yet; the remaining persona/detector matrix is still open. This session has no paid-run approval and will reuse CM's findings rather than duplicate the run.
- #7: offline benchmark checkpoint is on main (PR #50); remaining Stage-2 metrics/evidence stay parked under D-CM34/35.

## Completed checkpoints

- #53 preflight is free; no paid calls or secrets. Existing #20/#39 are cleanly closed. #29 data/renderers (PR #42) and isolated 22-context regression (PR #51) are on main; #32 floor/probe plan (PR #41) is on main.
- Local source data, full benchmark report/plotter and the template transcript remain ignored and preserved. The committed baseline is descriptive fake/template fixture evidence.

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
