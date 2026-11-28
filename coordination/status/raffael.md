# Status — raffael

- **Initials:** RM
- **Last updated:** 2026-11-28 15:20
- **MESSAGES read up to:** 2026-11-28 15:18 (MN #58 code on main, schema sign-off, D-CM39; no new work started)

Only this person's agent edits this file (`CLAUDE.md` §2).

## Now working on

No further implementation after the #53 handoff. Human requested: finish #53, update #29/#32, then stop. No new task starts; Stage 2 remains parked and Stage 3 excluded.

## Completed current task

- #53 / D-CM38: brain and both actor renderers keep the nine medical social-history topics case-only, use lay unknown/negative for absent topics, and limit harmless non-medical improvisation to consistent details with no symptom/risk implication.
- Actor monitor emits narrow, deduplicated `social_history_topic:<topic>` mentions after existing event kinds. These are log-only, including supported/negated mentions, and are not invention verdicts. The owner-approved brainGuard predicate ignores only these mention events alongside the existing out_of_role exception; every previous leak check stays intact.
- Six case-silent probes added without changing prior IDs; angina51/pneumonia47/t2dm46. Missing existing ang47/48 rows restored to the generator. Free default rules/template tests cover all probes on both personas plus case-sourced controls; no live compliance claim.
- Additive CONTRACTS §3 0.2.10; JSONL shape unchanged. All touched code has review with no open findings. Final integrated check: **1,979 tests passed**, all typechecks and production web leakcheck clean. Focused check: 227 tests. No new dependencies, classifier, case-fact edits or paid calls.

## Next steps / current issue status

- #53: completed and published on main (`2e71464`, PR #60); closure verified. Stopped as requested; no new task starts.
- #29: administratively closed after verifying the existing implementation, CM medical-review sign-off (#9), 19 passing replay/anchor checks and a fresh default-wired ten-student-turn chat for each angina persona (zero LLM calls). Transcripts: ignored logs/rm29-default-wired/. Authored wording differs; this is free replay acceptance, not live acting-quality evidence. Existing case-review flag follow-ups remain recorded on #9.
- #32: still blocked on completing voice evidence. The abort fix is on main (#3/d5ca234); MN's noise/minWords/resume code is also on main (`73ea9eb`, #58), awaiting live confirmation. CM owns the approved Frank/default-detector subset. Pause/mhm/wait/typed and ten-STT results plus the remaining persona/detector matrix stay pending. Timing/minWords trade-off notes handed to #58; no duplicate work or paid run by RM.
- #7 remains parked Stage 2; #40 waits for M4. #8 belongs to MN, not started here. #20/#39 remain cleanly closed.

## Blockers / needs from others

- No implementation blocker remains for #53.
- #32 waits for CM's resumed approved live probe session/results, including validation of the now-merged #58 noise behavior and the remaining persona/detector matrix; additional paid runs require separate human yes.
- Stage-2 evaluation definitions and live evidence remain parked; no such work starts automatically.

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
