# Status — raffael

- **Initials:** RM
- **Last updated:** 2026-11-29 02:28
- **MESSAGES read up to:** 2026-11-29 02:28

Only this person's agent edits this file (`CLAUDE.md` §2).

## Now working on

**2026-11-29 02:28: all remaining open RM issues handed to Clemens (`cm343`) at Raffael’s explicit request (agent token allowance exhausted).** Ownership verified: #199 (medium, gated ICE/repetition, not started), #198 (low, punctuation spacing, not started), #7 (Stage 2, remains blocked/parked by D-CM34/D-CM35). Each issue has a pickup comment with evidence, state and next steps. RM has no open assigned issues and stops here. #180 remains CLOSED on main (`96bb443`); subsequent main `0b4aa3c` hosted CI passed (superseded source run was cancelled). No unmerged code/worktree, new runtime work, paid call or app session. All entries below are historical.

**2026-11-29 02:14: stopped after #180.** Merged/pushed to main as `96bb443`; GitHub closure verified and `status:doing` removed. Clemens human design review recorded per Raffael; cold code review has no open findings. Final current-main check passed (219 files / 4,537 tests + 11 expected failures, typechecks and web leakcheck clean). Task worktree and merged branch removed. Hosted CI for `96bb443` was still running at handoff; local acceptance is complete. No paid run or app session. No new task starts. All entries below are historical checkpoints.

**2026-11-29 02:13: #180 implementation complete, publishing/merging.** Direct authored-negative targets in all actor paths, precise speech matching, 30% explicitly unrelated volunteering after asked answers (D-RM5), and safe exact-denial handling in leak checks. Final cold code review: all findings fixed, none open. Integrated onto `6414a66` (migraine showcase included): `npm run check` green, 219 files / 4,537 tests passed + 11 expected failures; typechecks and web leakcheck clean. No paid calls or local session. Stop after merge/closure; #199/#198 not started.

**2026-11-29 02:03: #180 in progress** on `t-rm180-asked-negatives`. Offline reproductions and precise speech targets implemented; D-RM5 records Raffael’s 30% opt-in unrelated-background policy. Clemens’s personal design review recorded per Raffael; no pending Fable request claimed as completed by a tool. Full checks and cold code review running. No apps or paid calls. #199/#198 assigned but not started here; #122 and #32 are closed. Older current-state statements below are historical.

**2026-11-29 01:27: #189 done** (c2aed79: engine cue floor import, wiring seam + test, per-sentence cue test, test page JSON decode) **and #40 done** (decision register rechecked after M4; 4 human-only questions listed, main one for CM: a D- entry naming the demo case). No open RM work except parked #7.

**2026-11-29 01:14: #176 merged and closed by RM** (0fd4c89; the earlier "handed to CM-impl" note was wrong: the coordinator corrected it, #176 stayed with RM). D-CM77 symptom denials implemented. Claimed, not started: #189, #40.

**2026-11-29 01:08: claimed #189** (CP2 follow-ups: cue wiring tests, testPage JSON decode, import #157's `MIN_CUE_INTENSITY`) **and #40** (T-RM2 decision-register recheck; M4 green, blocker removed). Not started yet.

**2026-11-29 01:03: #195 done** (`./start.sh free|voice|full`, ends with `VIP_READY http://localhost:5173`; STARTUP.md rewritten, `→ all` sent). **#176 handed to CM-impl** (CM's decision, coordinator 01:0x): rework reviewed OK at 00:37; CM-impl merges `t-rm-176-rework`, adds the D-CM77 specific-denial flagging and closes. Nothing open for RM there (2026-11-29 01:07).

**2026-11-29 00:32:** **#93 closed** (CP2 merged by CM-impl 7e76607; optional follow-ups in #189, worktree and branch deleted). **#176 rework built** on branch `t-rm-176-rework` @ 5d7e4c9 (pushed, check green: 204 files / 3845 tests): lie collapse from `revealed[]` with the D-CM70 window, invented details rewritten (per-text co-occurrence, denial / unreleased-answer kinds, must-flag tests from the 22:59 run; no other false positives in 207 committed sessions). **Waiting for CM-impl's cold code review on #176**, then merge (`Closes #176`). CM is co-assignee on #176 (Raffael's call). Next candidate: #40 T-RM2 if Raffael OKs the claim.

**17:36 new-account pickup:** nothing actionable for RM. #32 is `status:review`: CM's human marked the live voice run on the real engine done (coordinator 16:33); CM's implementer session closes it with a pointer, and the probe write-up is optional. #7 stays parked (D-CM34/D-CM35); the audit issues #82–#91 are Stage 2 and parked as well (17:28). RM is waiting for a new task from Raffael/CM, with no paid run and no product work.

Raffael is switching Codex/chat accounts and requested `raffael_handoff.md` (#73). Portable context is published at [raffael_handoff.md](raffael_handoff.md); stop after this final handoff. D-CM42 arrived during the handoff: existing RM replay/evaluation logs were preserved after JSON/secret checks; no new runs. No product implementation resumes; Stage 2 stays parked and Stage 3 excluded.

## Completed current task

- #73 account-switch handoff: [raffael_handoff.md](raffael_handoff.md) summarises completed work, both RM blockers, owners, current team changes, identity, safety/cost constraints, preserved/local artifacts and pickup commands. Snapshot main bff249a (16:41); publication check **2,107 tests**; final layout check on main 7443ee8 **2,116 tests**, all typechecks and production web leakcheck pass. Cold review approved with no material findings; no paid run or runtime change.

- #63 / D-CM41: research 18 compares hosted and self-hosted live avatars against E1/P9/F8/P11, exact published JS 1.11.0 artifacts, emotion, fictional appearance, privacy/terms and demo/class cost. Research 06 is annotated, index/source links updated, #10 gets the pointer. No runtime/dependency/contract changes, signup, trial or paid call.
- Conditional first candidate: Anam for a short free compatibility spike after applicable terms/testing permission is resolved. No option proves every requirement; full encounters, emotion fidelity and live F8/P11 remain unverified. Cached media tests cannot establish live complete-path latency.
- Cold review found two clarity issues (cached-vs-live evidence and LemonSlice retention); both fixed and rereviewed with no open findings. Full check: **2,077 tests**, all typechecks and production web leakcheck clean; local doc links and cost arithmetic checked.

- #53 / D-CM38: brain and both actor renderers keep the nine medical social-history topics case-only, use lay unknown/negative for absent topics, and limit harmless non-medical improvisation to consistent details with no symptom/risk implication.
- Actor monitor emits narrow, deduplicated `social_history_topic:<topic>` mentions after existing event kinds. These are log-only, including supported/negated mentions, and are not invention verdicts. The owner-approved brainGuard predicate ignores only these mention events alongside the existing out_of_role exception; every previous leak check stays intact.
- Six case-silent probes added without changing prior IDs; angina51/pneumonia47/t2dm46. Missing existing ang47/48 rows restored to the generator. Free default rules/template tests cover all probes on both personas plus case-sourced controls; no live compliance claim.
- Additive CONTRACTS §3 0.2.10; JSONL shape unchanged. All touched code has review with no open findings. Final integrated check: **1,979 tests passed**, all typechecks and production web leakcheck clean. Focused check: 227 tests. No new dependencies, classifier, case-fact edits or paid calls.

## Next steps / current issue status

- Current handoff: #199 → CM first (medium); #198 → CM next (low); #7 → CM ownership only, still blocked Stage 2. Raffael has no open assigned issues. #180 is CLOSED (`96bb443`); no Stage 3 work or paid-run approval transfers.

- #73: handoff and replay evidence published in PR #76; final location is linked above. Next account reads this handoff and fresh coordination before acting; no new task starts automatically.
- #63: CLOSED, PR #68 merged by CM as e9d03b7, closure and green PR CI verified. #10 pointer posted to immutable report commit 56b2900. No avatar implementation or vendor trial follows automatically.
- #53: completed and published on main (`2e71464`, PR #60); closure verified.
- #29: administratively closed after verifying the existing implementation, CM medical-review sign-off (#9), 19 passing replay/anchor checks and a fresh default-wired ten-student-turn chat for each angina persona (zero LLM calls). Transcripts: ignored logs/rm29-default-wired/. Authored wording differs; this is free replay acceptance, not live acting-quality evidence. Existing case-review flag follow-ups remain recorded on #9.
- #32: still blocked on completing voice evidence. The abort fix is on main (#3/d5ca234); MN's noise/minWords/resume code is also on main (`73ea9eb`, #58), awaiting live confirmation. CM owns the approved Frank/default-detector subset. Pause/mhm/wait/typed and ten-STT results plus the remaining persona/detector matrix stay pending. Timing/minWords trade-off notes handed to #58; no duplicate work or paid run by RM.
- #7: parked Stage 2 by D-CM34/D-CM35. Old #1 factory blocker is resolved; remaining acceptance needs CM shared jargon-occurrence helper (#6), human-validated semantic definitions and real-engine/live comparison evidence. Resume only when the human releases the park; paid runs need separate yes and D-CM40 records. #40 waits for M4 and is not RM-assigned. #8 belongs to MN. #20/#39 remain cleanly closed.

## Blockers / needs from others

- Current ownership: all remaining issue decisions/pickup belong to CM; RM has stopped. #7 stays blocked by the human’s Stage-2 park; inherited acceptance gaps are listed on #7. #199/#198 are queued, not actively implemented or newly marked blocked.

- Current: #180 design blocker cleared by the relayed Clemens human review. #7 remains parked Stage 2; no Stage 3 work. Historical #32 blocker notes below are superseded by its closure.

- No research blocker remains for #63; no implementation blocker remains for #53.
- #32 waits for CM's completed planned live probe/results and remaining approved matrix, not the old brain-default flip: CM completed that in b864b2f. CM's #71 fix branch is now on main 7443ee8; check CM's #71/#70 post-fix results and #64 follow-up before current-main live work; LM #4 S1.8/live check remains open. General voice logs are now committed (6f6458e) but do not establish completion of the planned controls/STT table or full matrix. #3/#58 code is already merged.
- #7 waits first for the human to release the Stage-2 park, then CM/shared evaluation definitions and authorised representative evidence. No such work starts automatically. #32/#7 received refreshed issue comments during this handoff.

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
