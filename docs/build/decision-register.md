# Decision register — Stage 1 / Stage 2

Status-only reconciliation for [#39](https://github.com/mauricioneubecker-star/HackaTUM_Simulating_Student/issues/39),
checked against repository decisions and requirements on 2026-11-28. Raffael's current session is authorized to
work through Stage 2 before M4 under D-RM1; Stage-1 work keeps priority, active-owner overlaps need release, and Stage-3 work is excluded. This register routes questions and preserves recommendations;
**humans decide** in the linked issue and record a `D-` entry when architecture or a contract changes.
An explicit **later** below is a pending decision, not approval of the recommendation or permission to implement it.

`A-OD-*` means [architecture §7](../vip-design/architecture.md#7-open-architectural-decisions);
`D-OD-*` means [DECISIONS.md](../../coordination/DECISIONS.md#open-decisions). Their numbering differs.

## Remaining human choices

| Question | Deciding issue | Recorded status / recommendation kept for review |
|---|---|---|
| A-OD-7: online checker mode | [#35 T-CM26](https://github.com/mauricioneubecker-star/HackaTUM_Simulating_Student/issues/35) | **Later; human answer pending.** Proposal: async flags, because pipeline A cannot gate generated speech before TTS; K9 and research 05 §3.3 already favor async. No new blocking path is approved here. |
| A-OD-26 / Q-A5: improvisation classifier timing/action | [#35 T-CM26](https://github.com/mauricioneubecker-star/HackaTUM_Simulating_Student/issues/35) | **Later; human answer pending.** Stage-1 prompt prevention remains; proposal is async logging first. A selective pre-TTS guard on B would require evidence and a separate decision. |
| A-OD-20 / D-OD-8 / Q-G1–G3, G5: raters, rubric, judge validation | [#36 T-CM27](https://github.com/mauricioneubecker-star/HackaTUM_Simulating_Student/issues/36), [#11 mentor questions](https://github.com/mauricioneubecker-star/HackaTUM_Simulating_Student/issues/11) | **Later; human answer pending.** Proposal: repeatable free regression plus 2–3 teammate distinctness raters and a mentor/student blind comparison; validate any judge against human labels. Consent remains required for real recordings. |
| A-OD-10 / Q-X2: can't-miss curriculum weight | #24 (Stage 3) | **Later; outside this session's scope.** Existing proposal is a visible curriculum-weight control; it is not adopted or implemented here. |
| A-OD-11 / Q-C6, Q-C7: hard-rule scope and sex/gender | #24 / #25 (Stage 3) | **Later; outside this session's scope.** Keep the proposed reviewed anatomy/age/pregnancy rule table and separate gender-identity field for future human review. |
| A-OD-14 / Q-B4: multi-visit mechanics | [#27 T-CM19](https://github.com/mauricioneubecker-star/HackaTUM_Simulating_Student/issues/27) | **Later; human answer pending and #21/engine dependencies remain.** Smallest proposal: a scripted interval and visit snapshot carrying prior history; treatment effects and user-chosen intervals remain unapproved. |
| A-OD-17 / Q-X3: live demo case | [#9 medical review](https://github.com/mauricioneubecker-star/HackaTUM_Simulating_Student/issues/9) | **Later; medical teammate chooses.** Stable angina is the working runbook example, not a recorded final selection. Earlier recommendation favors a clear guideline plus lab/ECG support. |
| K18: adopt a disease library / `library_ref` | #25 (Stage 3) | **Later; outside this session's scope.** Existing library-shaped-template proposal remains; adoption needs a human `D-` entry before a case-format change. |
| Q-A4: clinically relevant social history vs. harmless improvisation | [#35 T-CM26](https://github.com/mauricioneubecker-star/HackaTUM_Simulating_Student/issues/35), [#9 medical review](https://github.com/mauricioneubecker-star/HackaTUM_Simulating_Student/issues/9) | **Decided by D-CM38 (2026-11-28): boundary approved as proposed; Stage 1 implemented via prompts, log-only keyword mentions and free replay probes ([#53](https://github.com/mauricioneubecker-star/HackaTUM_Simulating_Student/issues/53)); classifier remains Stage 3 (#54).** Earlier status (kept): Later; boundary wording needs human/medical approval. Existing closed-world rule remains. Proposed wording treats smoking, alcohol, drugs, exposures, travel, family history, stress, sleep and sexual history as case-sourced medical content; harmless details stay fixed and imply no symptoms/risk factors. |
| Q-B2: diagnostic methods beyond current labs/ECG/radiology proposal | [#21 T-CM13](https://github.com/mauricioneubecker-star/HackaTUM_Simulating_Student/issues/21) | **Later; human answer pending.** Deterministic case lookups remain the extension seam. Stage-3 imaging work (#38) is excluded here; no new modalities or data downloads are approved. |
| A-OD-23 / Q-U1: teacher case-creation users | #37 (Stage 3); tracked here by #39 | **Later; outside this session's scope.** Student interview practice remains the project focus; the teacher UI proposal is retained for future review. |
| Q-B5 remainder: scoring red-herring separation / hidden second diagnosis | [#22 T-CM14](https://github.com/mauricioneubecker-star/HackaTUM_Simulating_Student/issues/22) | **Later; human answer pending.** MVP count (at most one comorbidity and one red herring) is already decided. Optional red-herring weighting is a proposal; a hidden second main diagnosis remains later. |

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

The M4-only recheck is tracked separately in [#40](https://github.com/mauricioneubecker-star/HackaTUM_Simulating_Student/issues/40): re-read this table against new comments/decisions once M4 is green. A question without a human answer remains **later**;
no runtime behavior follows from a recommendation in this register. Stage-3 issues are neither claimed nor routed
by this checkpoint. This completes the tracking/document-reconciliation scope, not the linked implementation or human-review work.
