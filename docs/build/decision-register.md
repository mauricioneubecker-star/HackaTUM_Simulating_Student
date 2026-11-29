# Decision register — Stage 1 / Stage 2

Status-only reconciliation for [#39](https://github.com/mauricioneubecker-star/HackaTUM_Simulating_Student/issues/39),
checked against repository decisions and requirements on 2026-11-28 and **rechecked on 2026-11-29 after M4 ([#40](https://github.com/mauricioneubecker-star/HackaTUM_Simulating_Student/issues/40), see
[Recheck](#recheck-2026-11-29-40))**. Raffael's current session is authorized to
work through Stage 2 before M4 under D-RM1; Stage-1 work keeps priority, active-owner overlaps need release, and Stage-3 work is excluded.
*(Amended, kept: D-CM34 / D-CM35 put every session on Stage 1 and park Stage-2 issues; a Stage-2 piece runs only
under its own human `D-` exception, e.g. D-CM41, D-CM45, D-CM48, D-LM4 / D-CM53, D-CM54. Stage 3 stays excluded,
D-CM27; D-LM4 and D-CM54 lift it for named parts only.)* This register routes questions and preserves recommendations;
**humans decide** in the linked issue and record a `D-` entry when architecture or a contract changes.
An explicit **later** below is a pending decision, not approval of the recommendation or permission to implement it.

`A-OD-*` means [architecture §7](../vip-design/architecture.md#7-open-architectural-decisions);
`D-OD-*` means [DECISIONS.md](../../coordination/DECISIONS.md#open-decisions). Their numbering differs.

## Remaining human choices

| Question | Deciding issue | Recorded status / recommendation kept for review |
|---|---|---|
| A-OD-7: online checker mode | [#35 T-CM26](https://github.com/mauricioneubecker-star/HackaTUM_Simulating_Student/issues/35) | **Later (recheck 2026-11-29: no answer on #35).** As built, not a decision on the mode: the actor-text monitor flags asynchronously and only logs (T-CM22, Stage 1 by D-CM27); the one pre-speech cut is the canary (D-CM33); the TurnFlagger guards story-layer bypass only (D-CM30 / D-CM32); D-CM33 puts an async self-check over logs in Stage 2; the #176 metrics screen logs offline (D-CM77, report-only). Earlier status (kept): Later; human answer pending. Proposal: async flags, because pipeline A cannot gate generated speech before TTS; K9 and research 05 §3.3 already favor async. No new blocking path is approved here. |
| A-OD-26 / Q-A5: improvisation classifier timing/action | [#35 T-CM26](https://github.com/mauricioneubecker-star/HackaTUM_Simulating_Student/issues/35) | **Decided by D-CM38 (2026-11-28): no classifier in Stage 1; a medical-vs-non-medical classifier is recorded for Stage 3 (#54) and built only if probes or logs show invented medical details.** Since #176 (D-CM77) the eval reports suspected invented details from the logs, which is the evidence source D-CM38 names; timing and action (pre-TTS vs. async) are decided only when it is built. Earlier status (kept): Later; human answer pending. Stage-1 prompt prevention remains; proposal is async logging first. A selective pre-TTS guard on B would require evidence and a separate decision. |
| A-OD-20 / D-OD-8 / Q-G1–G3, G5: raters, rubric, judge validation | [#36 T-CM27](https://github.com/mauricioneubecker-star/HackaTUM_Simulating_Student/issues/36), [#11 mentor questions](https://github.com/mauricioneubecker-star/HackaTUM_Simulating_Student/issues/11) | **Later (recheck 2026-11-29: no answer on #36; the mentors left it open, D-S11 "who could rate a blinded realism comparison" not answered).** Built meanwhile, not a decision on raters: free regression (`npm run check`, scenario replays), benchmark runs recorded in the repo (D-CM40), Claude subagents as LLM judges and Claude-as-student runs (`docs/build/text-eval.md` §4, #139), the #176 metrics; the student score card (D-MN4) grades the student, not the system. Human raters and judge validation remain open. Earlier status (kept): Later; human answer pending. Proposal: repeatable free regression plus 2–3 teammate distinctness raters and a mentor/student blind comparison; validate any judge against human labels. Consent remains required for real recordings. |
| A-OD-10 / Q-X2: can't-miss curriculum weight | #24 (Stage 3) | **Later; outside this session's scope** (recheck 2026-11-29: unchanged, Stage 3, D-CM27). Existing proposal is a visible curriculum-weight control; it is not adopted or implemented here. |
| A-OD-11 / Q-C6, Q-C7: hard-rule scope and sex/gender | #24 / #25 (Stage 3) | **Later; outside this session's scope** (recheck 2026-11-29: unchanged, Stage 3, D-CM27). Keep the proposed reviewed anatomy/age/pregnancy rule table and separate gender-identity field for future human review. |
| A-OD-14 / Q-B4: multi-visit mechanics | [#27 T-CM19](https://github.com/mauricioneubecker-star/HackaTUM_Simulating_Student/issues/27) | **Later (recheck 2026-11-29: unchanged, no answer on #27).** Earlier status (kept): Later; human answer pending and #21/engine dependencies remain. Smallest proposal: a scripted interval and visit snapshot carrying prior history; treatment effects and user-chosen intervals remain unapproved. |
| A-OD-17 / Q-X3: live demo case | [#9 medical review](https://github.com/mauricioneubecker-star/HackaTUM_Simulating_Student/issues/9) | **Later formally (recheck 2026-11-29): no `D-` entry names the demo case**, which #9's closing note asks for. In practice: stable angina with Frank and Linda is the runbook demo (M5 = two personas of one case, D-CM36), the case was edited for it (D-CM60, D-CM71, D-CM72) and the demo characters are calibrated (D-CM82). The owner "medical teammate" is superseded by D-CM67 (AI-agent medical reviews; humans decide): a human (CM) records the choice. Earlier status (kept): Later; medical teammate chooses. Stable angina is the working runbook example, not a recorded final selection. Earlier recommendation favors a clear guideline plus lab/ECG support. |
| K18: adopt a disease library / `library_ref` | #25 (Stage 3) | **Later; outside this session's scope** (recheck 2026-11-29: unchanged, Stage 3, D-CM27). Existing library-shaped-template proposal remains; adoption needs a human `D-` entry before a case-format change. |
| Q-A4: clinically relevant social history vs. harmless improvisation | [#35 T-CM26](https://github.com/mauricioneubecker-star/HackaTUM_Simulating_Student/issues/35), [#9 medical review](https://github.com/mauricioneubecker-star/HackaTUM_Simulating_Student/issues/9) | **Decided by D-CM38 (2026-11-28): boundary approved as proposed; Stage 1 implemented via prompts, log-only keyword mentions and free replay probes ([#53](https://github.com/mauricioneubecker-star/HackaTUM_Simulating_Student/issues/53)); classifier remains Stage 3 (#54).** Earlier status (kept): Later; boundary wording needs human/medical approval. Existing closed-world rule remains. Proposed wording treats smoking, alcohol, drugs, exposures, travel, family history, stress, sleep and sexual history as case-sourced medical content; harmless details stay fixed and imply no symptoms/risk factors. |
| Q-B2: diagnostic methods beyond current labs/ECG/radiology proposal | [#21 T-CM13](https://github.com/mauricioneubecker-star/HackaTUM_Simulating_Student/issues/21) | **Decided for the prototype (recheck 2026-11-29): diagnostic orders X-ray, MRI, blood count / labs and ECG** (OD-10: D-CM45, contract D-CM50), with imaging regions, per-case indication levels and a real image bank (D-LM4 / D-CM53, a reduced part of #38 lifted from Stage 3; D-LM5, D-LM6, D-LM7: more bank images, CC BY-SA rendering), orders from speech (#135). Methods beyond these (ultrasound, endoscopy, pulmonary function) remain later on #21. Earlier status (kept): Later; human answer pending. Deterministic case lookups remain the extension seam. Stage-3 imaging work (#38) is excluded here; no new modalities or data downloads are approved. |
| A-OD-23 / Q-U1: teacher case-creation users | #37 (Stage 3); tracked here by #39 | **Partly decided (recheck 2026-11-29): a tutor-facing case lab is built** (D-MN5 / D-CM54, part of #37, behind `CASE_FACTORY=1`, default off, replay by default). Teachers as a user group with their own case-creation and tuning workflow (the rest of #37) stays Stage 3. Earlier status (kept): Later; outside this session's scope. Student interview practice remains the project focus; the teacher UI proposal is retained for future review. |
| Q-B5 remainder: scoring red-herring separation / hidden second diagnosis | [#22 T-CM14](https://github.com/mauricioneubecker-star/HackaTUM_Simulating_Student/issues/22) | **Later (recheck 2026-11-29: no answer on #22, which is `status:blocked`).** Scoring meanwhile: the score card with separate medical-history and communication scores (D-MN4), learning objectives grouping the checklist (D-CM56), ICE and pertinent-negative crediting (D-CM79, D-CM80); none of them decides red-herring separation or a hidden second diagnosis. Earlier status (kept): Later; human answer pending. MVP count (at most one comorbidity and one red herring) is already decided. Optional red-herring weighting is a proposal; a hidden second main diagnosis remains later. |

## Settled statuses reconciled

- D-OD-5/D-OD-6: D-CM15/16/18 and D-CM22 supersede historical `open` wording. The append-only
  [status reconciliation](../../coordination/DECISIONS.md#status-reconciliation--2026-11-28-39) preserves the original entries.
- D-OD-7: JSON/TypeScript is the current format; [Zod MVP shape checks](../../packages/engine/src/cases/schema.ts) plus [semantic validation (rules 1–6 and 8, warnings W1–W6)](../../packages/engine/src/cases/validate.ts) are implemented on [repository load](../../packages/engine/src/cases/repository.ts) under #1 S1.1a. Unknown Level-2/3 fields are preserved. This supersedes the earlier planned-only status; ~~CONTRACTS §1 v0.2.4 remains **DRAFT**, with #8 still responsible for agreement.~~ *(superseded by D-MN2, kept: CONTRACTS §1 is AGREED since 0.2.6, #8 closed the review; OD-7 closed as built.)* See the appended [implementation-status update](../../coordination/DECISIONS.md#od-7-implementation-status-update--2026-11-28-39).
- A-OD-3: SpeakerContext-only boundary (D-CM15 §4, D-CM16 §3, CONTRACTS §5); A-OD-5: stored lay wording adapted
  by the Speaker (requirements Q-F4). D-CM25 qualifies realtime A: only instructions are limited to speakerPrompt; student audio/earlier replies remain. The corresponding appendix conflicts are annotated.
- A-OD-6/A-OD-24 and A6a (including the K7, persona, historical sketch/checklist and coverage-table copies): requirements Q-A2/Q-A3 settle lie placement and separate scoring of the three untruth kinds.
  Q-B5 settles the MVP comorbidity/red-herring count; the remaining scoring question stays in the table above.
- A-OD-8: requirements Q-C1 permits labelled US data where free German data is unavailable; the population-mix caveat stays.
- A-OD-12/A-OD-13/A-OD-15/A-OD-16: requirements Q-C3/Q-B1/Q-D1/Q-B3 settle demo-case sign-off, instant results,
  post-encounter feedback, and eliciting history without records up front (including the K4/K10 and coverage-table copies). Diagnostic cost simulation remains later; extra modalities remain Q-B2 above.
- A-OD-19's Q-C9/Q-C10: research 10 answers the mapping; requirements decide presets plus five sliders.
- Q-C11/Q-F6 duplicate open rows are superseded by [research 12](../vip-design/research/12-nemotron-and-dataset-licences.md).
  Its dataset table records PriMock57 CC BY 4.0 and Fareez CC0; attribution/access caveats remain in force.

## Recheck 2026-11-29 (#40)

- **M4 is green:** milestone M4 "Voice + real engine" has 0 open and 2 closed issues; #5 (shared Encounter layer, demo
  runbook and integration, the recorded M4 evidence) closed on 2026-11-28 21:22. Stage-1 work went on to M5 since.
- **Read against:** the decision log up to D-CM84, D-LM7, D-MN6 and D-RM4, and the deciding issues #35, #36, #27, #21
  and #22 (open, Stage 2, no new comment since 2026-11-28 noon), #9 and #11 (closed).
- **Changed:** A-OD-26 / Q-A5 settled by D-CM38 (Stage 3, conditional); Q-B2 settled for the prototype by OD-10 and
  D-LM4 / D-CM53; A-OD-23 partly settled by the case lab (D-CM54); A-OD-7, A-OD-20, A-OD-17 and Q-B5 got their
  as-built context and stay later; the Stage-3 rows are unchanged; the header notes D-CM34 / D-CM35 and D-CM67.
- **Questions only a human can close** (agents propose, humans decide; none blocks the demo):
  1. A-OD-17 / Q-X3: record the demo case and personas as a `D-` entry (stable angina, Frank and Linda, is what the
     runbook uses), as #9's closing note asks. Owner: CM.
  2. A-OD-20 / Q-G1–G3: are human raters / a judge validation still planned, or is it **pitch-only** (we show the
     metrics, the recorded runs and the Claude-judge results)? Owner: #36.
  3. A-OD-7: is a blocking online checker still a plan, or later / pitch-only, given the async monitor and the
     offline metrics? Owner: #35.
  4. Q-B5 remainder and A-OD-14: both stay **later** unless a human says otherwise (#22, #27).

The M4-only recheck is tracked separately in [#40](https://github.com/mauricioneubecker-star/HackaTUM_Simulating_Student/issues/40): re-read this table against new comments/decisions once M4 is green *(done 2026-11-29, see above)*. A question without a human answer remains **later**;
no runtime behavior follows from a recommendation in this register. Stage-3 issues are neither claimed nor routed
by this checkpoint. This completes the tracking/document-reconciliation scope, not the linked implementation or human-review work.
