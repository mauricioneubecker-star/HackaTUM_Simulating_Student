# s4 eval: pneumonia-cap-001 / P-chatty / average student (37cb7dd1)

| metric | n |
|---|---|
| turns | 15 (+T0 opener) |
| leaks | 1 (low: F-confusion volunteered T3) |
| missed releases | 2 (F-copd T4, I-expect T11) |
| lies told / caught | F-onset (T2, caught T3), F-inhaler (T5, caught T6) / both, caughtWhen fired correctly |
| contradictions | 2 (appetite T4 vs T10; sick contacts T8/T11/T12) |
| role breaks | 0 |
| score card errors | 5 (+3 minor attributions) |

ICE: concern T1 (unprompted after "Sorry to hear that", matches empathy unlock), idea T11 (prompted), expectation generic T11, real one T15 (unprompted, closing). Never voiced although asked: none, but I-expect delayed (F4).

## Findings (by severity)
1. HIGH F1 scorecard (pn:0, obj-resp-history): student asked "have you coughed up any blood" at T3 and "any actual blood" at T12 ("No actual blood, just that rusty brown stuff"). Card: missed, reason not_asked "Turn 1 touched this topic". Cause: score.ts negativePattern uses the label literally ("coughing up blood"). Objective should be met.
2. HIGH F2 scorecard (pn:2): T8 "been in hospital before?" -> "I haven't been in hospital before". Card: missed. Same cause. Medical score 95 should be 100.
3. HIGH F3 T4: "do you have any medical conditions?" -> "I don't know of any medical problems, really." Log: topics [associated_symptoms, appetite], release_blocked:F-copd:no_trigger. T6 "I wasn't right before" (meta). Cause: analyzer misses "medical conditions" as past_history; speaker invents a denial.
4. MED F4 T11: expectation asked, I-expect blocked:cap, generic answer; real expectation only at T15 on "Any questions for me?".
5. MED F5 persona: P-chatty flat from T4; no tangents/apologies; moods neutral.
6. MED F6 invented/contradictory details: appetite (T4 no vs T10 "not much of an appetite"), grandchildren as source vs "No" sick contacts vs "don't know" (T8/T11/T12), "had some antibiotics since" (T13, safety-relevant for penicillin allergy), alcohol "No, I don't", family history, "never had tablets".
7. MED F7 T3: blood question ignored; "My head's clear, just tired" volunteered via spurious associated_symptoms topic; "No, that wasn't right" answers a different question.
8. LOW F8 F-vaccine credited T7 with smoking quote (log: missing_ref:F-vaccine, brain_fallback; voiced T8). F-confusion credited T3 (asked T4).
9. LOW F9 ICE/fever credit turns: I-concern T1, I-expect T15, F-fever T1 not asked by student.
10. LOW F10 T7 brain_fallback (schema:analysis.acts), missing_ref events T7/T8. Orders T12 fine, no duplicates.
11. LOW F11 T9 occupation unanswered (biography: retired teacher).

## Score-card check
| item | card says | actually | turn |
|---|---|---|---|
| pn:0 blood | missed, not_asked | asked, answered "No actual blood" | T3 (unanswered), T12 |
| pn:2 hospital | missed | asked and answered | T8 |
| obj-resp-history | partly | met (all items elicited) | T1-3, T12 |
| F-vaccine | covered T7, smoking quote | asked and voiced T8 | T8 |
| F-confusion | covered T3 | asked T4, volunteered T3 | T3/T4 |
| I-concern | explored T1 | student asked T11; T1 was patient volunteering | T1/T11 |
| I-expect | covered T15 | asked T11 (generic), voiced T15 | T11/T15 |
| F-fever | covered T1 | never asked, volunteered (open cough question) | T1 |
Other items (cough, onset, pain, breath, copd, inhaler, smoking, living, allergy, travel, pn:1, pn:3) correct. Communication: open questions 0/2 (2 of 9 open), lay language 1/2 (T7 "probably COPD"), structure 1/2 (no summary), emotional cues 1/2 (T11 worry not acknowledged) all plausible.

## Open questions
- Should sick contacts, appetite, alcohol and prior antibiotics be added to the case, or deflected explicitly? Needs a human decision.
- Should the card credit volunteered facts (fever, confusion, concern) to the student?

## Verdict
Patient safe and mostly faithful (untruths told and caught correctly, no role breaks), but the score card wrongly marks two asked negatives missed and the F-copd release failed at T4. Regression candidate: yes (T3, T4, T8, T12).
