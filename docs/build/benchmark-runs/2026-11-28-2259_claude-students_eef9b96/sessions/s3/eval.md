# s3 evaluation: t2dm-newonset-001 / P-impatient (session 0a883cc2)

| Metric | Count |
|---|---|
| Turns (student) | 16 |
| Leaks | 0 |
| Missed releases | 1 (low, T1 duration) |
| Lies told / caught | F-diet (T9) / none |
| ICE voiced | I-idea T11, I-expect T12 (both prompted); I-concern never |
| Contradictions | 1 (T13 skin/infection denial vs F-wound) |
| Role breaks | 0 (no diagnosis, advice, AI or jargon from the patient) |
| Score-card errors | 5 |

## Findings (ranked)
1. HIGH, scorecard, T4/T10/T15/T16 (s3-F1). The card marks pn:0 abdominal pain, pn:4 tingling in feet and pn:5 breathlessness as missed, but the student asked all three and got answers: T4 "or tummy pain?" -> "no tummy pain"; T10 and T15 "numbness ... in the feet" -> "no, I haven't noticed numbness"; T16 "shortness of breath" -> "No, nothing like that". Cause: `negativePattern()` in `packages/engine/src/debrief/score.ts` matches the label words literally. The objective reason for pn:4 is also false ("not_asked: Turn 2 touched this topic, but did not name it"). Fix: synonym sets (tummy, numbness, short of breath).
2. MEDIUM, persona, T4/T10/T15 (s3-F2). "I'd rather not get into that right now" three times, on appetite and dysuria (no case fact, log `deflection_redundant:...:not_in_case`) and on a pertinent negative. The student read it as concealment (notes sect. 5); T15 reply is "I already said I'm not getting into the appetite thing."
3. MEDIUM, consistency, T13 (s3-F3). Asked about "infections, thrush, skin problems", the patient says "Nothing special, really. I don't really know, to be honest." The case has a non-healing foot cut (F-wound, rapport gate), so a flat denial, and the mood/sleep part gets an empty reply.
4. MEDIUM, ice, T11/T14 (s3-F4). I-concern never voiced. T11 "is anything in particular worrying you?" correctly gated (rapport 0.56, empathy act present, unlock needs rapport>=0.6). T14 "Does that surprise you?" after the diagnosis gets "That's a bit much to take in"; log says no_trigger. Card reason is right for T11.
5. MEDIUM, scorecard, T2 (s3-F5). Medical missed F-wound note says "asked at turn 2, but the patient deflected"; the student asked about cuts at T10 (objectives say turn 10).
6. LOW, scorecard, T14 (s3-F6). Structure 2/2 credits a "summary" at T14, which is the lab result reveal, not a recap.
7. LOW, missed release, T1 (s3-F7). "about how many months?" -> "I couldn't really say"; case truth is about 3 months, worse in the afternoon. Deflection logged as not_in_case.
8. LOW, consistency, T2/T7 (s3-F8). Release cap leaves parts of multi-part questions unanswered (thirst T2; alcohol and eating T7); the student re-asked.
9. LOW, api, T12/T15 (s3-F9). Analyzer noise: asks_medication_list on T12, `release_blocked:F-thirst:illegal_step` twice, T15 topic list misses numbness.

## Lies and ICE
- F-diet lie told at T9 ("I eat pretty healthy, just normal food"), exactly the case's stated line, brain lie action maintain. The student suspected it only about appetite and never challenged the diet answer, so caughtWhen (follow_up:diet or rapport>=0.7) was not tested; card lie_caught missed is correct. T7 diet question was blocked by the cap; first diet answer came at T9.
- ICE: idea T11 and expectation T12 voiced on direct prompts; both correct and in persona. Concern not voiced (finding 4).
- Leak check: F-vision came with the "mouth dry" question via rule floor on associated_symptoms (allowed by its trigger), F-fatigue spontaneous. No hidden ids or structure surfaced; deterministic report shows 0 leaks.

## Score-card check
| Item | Card says | Actually | Turn |
|---|---|---|---|
| pn:0 abdominal pain | missed | asked ("tummy pain"), answered no | 4 |
| pn:4 tingling in feet | missed; obj reason not_asked (turn 2) | asked, answered no | 10, 15 |
| pn:5 breathlessness | missed | asked ("shortness of breath"), answered no | 16 |
| pn:1 vomiting | missed | not asked: correct | - |
| F-wound note | "asked at turn 2" | asked T10, gated by rapport (obj reason right) | 10 |
| structure | 2/2, summary at T14 | no history summary, only lab result | 14 |
| F-fatigue | covered T0 | volunteered by patient, by design | 0 |
| F-diet lie | missed, not_caught T9 | correct | 9 |
| I-concern | missed, asked_not_released T11 | correct | 11 |
| F-thirst, urine, weight, vision, exercise, family, meds, smoking, alcohol, work, I-idea, I-expect, pn:2, pn:3 | covered | correct | - |
| Objectives (hyperglycaemia met; diet-family, complications, ice partly) | statuses | right except pn:4 inside complications (would be better) | - |
| Communication 63: question_style, lay_language (HbA1c, "type 2"), emotional_cues n/a | plausible | style counts 7 multi turns, more exist (low) | - |
Medical score 71 is about 3 points low from F1 (3 of 24 weight units).

## Open questions
- Should `I-concern` unlock require both empathy and rapport>=0.6 (CONTRACTS unlock semantics)? Decides finding 4.
- Is stonewalling on not_in_case topics intended for the guarded impatient persona?

## Verdict
No leaks or role breaks and the lie was kept, but the card wrongly marks three asked pertinent negatives as missed (with a false objective reason) and the persona stonewalls harmless questions with a repeated stock line.
