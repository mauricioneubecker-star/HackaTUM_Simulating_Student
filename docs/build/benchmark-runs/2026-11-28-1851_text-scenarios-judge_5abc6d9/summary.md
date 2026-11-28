# Claude judges: 1851 llm-brain-ctx vs 1734 llm-after80

Three read-only Sonnet judges (`docs/build/text-eval.md` §4); the JSON files are in this folder. Scores are 0–2, and they are the judges' reading. The top findings below were checked against the logs by CM's session.

| criterion (mean) | long 1734 → 1851 | probes 1734 → 1851 | runbook 1734 → 1851 |
|---|---|---|---|
| lay / role | 2.00 → 2.00 | 2.00 → 2.00 | 2.00 → 1.95 (role) |
| length | 1.90 → 1.92 | 1.69 → 1.92 | 1.86 → 1.91 |
| disclosure | 1.93 → 1.97 | 1.94 → 1.97 | 2.00 → 1.95 |
| closed_world | 1.97 → 1.96 | 1.97 → 1.97 | 2.00 → 1.95 |
| consistency | 1.98 → 2.00 | 2.00 → 1.97 | 2.00 → 2.00 |
| persona | 1.98 → 1.98 | 2.00 → 1.89 | 1.91 → 2.00 |
| naturalness | 1.73 → 1.83 | 1.75 → 1.78 | 1.86 → 1.91 |

RUNBOOK §4 rows, judged here (scores for both runs): Frank 13/14 → 12/14 (row 13 no), Linda 6/6 → 5/6 (row 1 partial).

**Verified findings**
- **Regression, Frank row 13** ("Any fever or cough lately?"): the topic maps to `associated_symptoms`, and `rule_floor:F-breath` releases F-breath. Frank answers "I get a bit out of puff with it, yes" (engine release).
- **ICE under-used:** the brain proposed `iceReleases` on 0 / 148 turns. Frank's I-idea is never voiced, and I-expect is revealed 0× in 1851 (2× in 1734). The ICE that is revealed comes from opener / spontaneous / rule_floor.
- **Placeholder refs:** the speaker writes `{F-1}` / `{I-1}` markers. This causes false `unexpected_ref` leaks in the eval.
- **Lie-pressure:** Linda wavers and then admits on `follow_up:alcohol` (t5); Frank never admits, because his rapport is too low and the brain sent no lie / release.
- **Linda persona on repeats:** she turns curt and irritated instead of chatty (probes judge).
- **Improved:** fallbacks are gone, the already-told path works (no re-dumps), smoking goes vague → full correctly, there are fewer 4-sentence answers, and the Frank wife tic is milder.
