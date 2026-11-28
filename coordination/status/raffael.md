# Status — raffael

- **Initials:** RM
- **Last updated:** 2026-11-28 14:21
- **MESSAGES read up to:** 2026-11-28 14:20 (D-CM34: Stage 1 focus; Stage 2 parked; current user says finish existing work and stop)

Only this person's agent edits this file (`CLAUDE.md` §2). Claim and progress live in the GitHub issue, not here.

## Next steps

1. #29 data/renderer checkpoint is on main (PR #42). Schema validation and loaded/frozen anchor preservation are now verified by #1's tests. CM stream D now maps anchors in the real engine. The free isolated check now passes: two personas, ten student turns each plus opening, 22 actual contexts; exact anchors, stable cached prefix and both late reminders verified with existing test analyzer/policy. Zero LLM calls. Default-wired replay and medical review remain pending. Case medical review remains #9.
2. #32 endpoint floor is on main (PR #41). D-CM28 follow-up scope is acknowledged in the issue and probe document: no rule-lexicon tuning outside a failed RUNBOOK fallback. Manual pause/mhm/wait/typed results and the ten-utterance STT table remain pending; every paid part needs a separate per-run yes.
3. #7 offline comparison checkpoint is on main (PR #50, `5b13400`): verified Fareez import, shared-helper metrics, strict VIP logs, combined report and aggregate PNG/SVG baseline. Fareez: 272 source / 228 admitted / 44 excluded; PriMock57: 57 consultations; VIP input: eight fake/template sessions / 108 patient turns. Last integration check: 1,190 passed, 17 skipped; independent reviews clear after bounded-cache-read fix.
4. #7 remains open for unresolved metric definitions/helpers and real-engine/live evidence. The committed [baseline](../../docs/build/benchmark-baseline/README.md) is descriptive fixture evidence. Complete report, generator and source data are preserved under ignored `logs/benchmark/` and `data/`; no raw speech is committed.
5. #39 was reopened after Zod landed, updated and cleanly completed via PR #48 (`111a26d`). #20 remains cleanly closed after audit. The separate M4-only decision audit remains #40. Stage 3 stays excluded, including mixed labels.

Latest final checkpoint check: **1,480 passed, 26 skipped**, all typechecks green. Code reviews have no open findings. User requested completion of current work only, then stop; no new task is started.

## Blockers / needs from others

- #29: CM #1 stream D landed (`00aca48`): real sessions/context construction exist and map anchors. Default analyzer/policy/guard are still stubs. The isolated real-session anchor check passes (22 contexts); it is mechanics/test-policy evidence. Default-policy replay and medical review remain pending.
- #32: manual microphone/voice evidence is absent; no paid-run authorization or reusable completed P1 evidence was supplied. Do not infer live success from timing tests or canned replay.
- #7: CM #6 owns the requested occurrence-count jargon helper. Existing distinct-hit density stays explicitly labelled; volunteering/leak rates and validated clinical question acts remain unmeasured. No lexicon growth or case-independent clinical interpretation was invented. Human/judge protocol remains #36; no paid judge ran.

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
