# Phrase bank (D-CM21)

**Status: `review: "unreviewed"`.** Claude-written, no API cost; the medical teammate reviews with the cases (issue #9).

Pre-generated patient phrases for `ReplayLlmClient` (`LLM_MODE=replay`, T-CM3): fast, free dev and eval runs that still exercise prompts, parsing, markup, guard and logs. Answers are picked by **semantic key** (fact id + stage, ICE id, deflection kind, ...), not by prompt hash.

- `<caseId>.phrases.json`: `{ caseId, review, personas: { <personaId>: { openers[], facts{ <F-id>: { vague?, full, stated?, corrected? } }, ice{ <I-id>: [] }, deflections{ not_in_case, rapport_too_low, meta_probe, cap }, negatives[], acknowledgements{ greeting, empathy, filler }, exitLines[], connectors[] } } }`.
- Phrases carry Speaker markup: `{F-id}` / `{I-id}` after the sentence, optional `[tag]` from the persona's `allowedTags`. Stages: `vague` (only if the fact has `vague`), `full` (always), `stated` (untruth; contradiction = one phrase per statement), `corrected`. `stated` phrases must not leak the fact's `truth`.
- Source: `generate.mjs` (tables). Edit there, then `node cases/phrases/generate.mjs`; never hand-edit the JSON. Rerun after a case edit.
- Validation: `packages/shared/test/phrases.test.ts`.
- Later (Stage 2): `RecordingLlmClient` writes live model output in this format to refresh the bank (paid, needs the human's yes).
