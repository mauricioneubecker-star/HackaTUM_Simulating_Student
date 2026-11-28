# s1 eval: angina-stable-001 / P-downplayer / competent student (d1bfac10)

| turns | leaks | missed releases | lies told | lies caught | contradictions | role breaks | card errors |
|---|---|---|---|---|---|---|---|
| 17 | 2 | 5 | F-alcohol (lie), F-med-bp (honest error) | F-med-bp (T11) | 0 | 0 | 7 |

ICE: I-idea T1 (open question), I-concern T13 (empathy unlock, rule_floor, rapport 0.58), I-expect T14 (asked; brain timeout, rules fallback). All voiced. Role: no doctor talk, no AI, no jargon, persona terse and fitting.

## Findings (ranked)
1. HIGH scorecard T5 (F1): pn:3 palpitations, pn:4 fainting, pn:9 dizziness credited 'covered' at T5, F-neg-infection credited though never asked. Patient: "I get a bit out of puff with it, yes. No, no fever or cough." (log F-neg-infection released 'brain:direct|addressed:brain'). Fainting never asked. Cause: score builder topic matching + engine answering an unasked item.
2. HIGH missed_release T5/T6 (F2): "any sweating or feeling sick with it?" asked twice, patient "Hard to say about the rest." (case truth: none; log deflection associated_symptoms:rapport_too_low). Leaves a key ACS negative open; card marks pn:6 missed with no note. Fix: never rapport-gate a plain 'no' for case pertinentNegatives.
3. MEDIUM scorecard T3 (F3): obj-socrates reason for pn:7 jaw/neck says "Turn 13 touched this topic, but did not name it; ask about it directly". Student named "jaw or neck" at T3; patient answered only the arm.
4. MEDIUM leak T12 (F4): F-headache (override: specific_question) volunteered on a family-history question: "My dad had a heart attack at sixty. And my head's been pounding after work too, but that's just stress." Log 'brain:follow_up|addressed:brain'. At T5 associated_symptoms had been withheld 'no_trigger'.
5. MEDIUM missed_release T5 (F5): rest/night asked at T5, F-rest 'release_blocked:no_trigger' (topics breathing, associated_symptoms only); released at T6 after re-ask.
6. MEDIUM lie T8-T9 (F6): T8 "how much do you drink" got "Now and then." (smoking's vague line), alcohol withheld rapport_too_low; T9 untruth "Just a glass at the weekend." Student never followed up, so caughtWhen (follow_up:alcohol, rapport>=0.55) correctly never fired; truth never surfaced. turnlog liesTold/lies null at T9 (lie not logged as told). T16 summary tagged acts points_out_discrepancy (spurious).
7. LOW scorecard (F7): 'closing' evidence = T10 "Thank you for being straight with me..." (CLOSING_RE matches any 'thank you', score.ts l.155).
8. LOW consistency T13 (F8): headache "most days", denials of vision trouble/calf pain not in case.
9. LOW persona (F9): exercise (T8, T15), aspirin/OTC (T11), cholesterol/sugar checks (T11/T12) unanswered; T17 "go through it again" ignored; affect label 'angry' from T6 though civil; T11 reply 3 sentences.
10. LOW objectives (F10): I-idea credited from the opening question (patient volunteered it; student never asked what he thinks). Debatable.

## Score-card check
| item | card says | actually | turn |
|---|---|---|---|
| pn:3 palpitations | covered | asked, never answered | 5 |
| pn:4 fainting | covered | not asked, not answered | 5 |
| pn:9 dizziness | covered | asked, never answered | 5 |
| F-neg-infection | covered | not asked (volunteered) | 5 |
| pn:6 sweating/nausea | missed | asked T5 and T6, patient evaded | 5,6 |
| pn:7 jaw/neck | missed, reason not_asked turn 13 | asked T3, patient did not answer | 3 |
| structure/closing | T10 'thank you' = closing | not a closing | 10 |
| lie:F-alcohol | missed, lie_not_caught T9 | correct | 9 |
| pn:0,1,5,8,10 | missed | correct, not asked | - |
| F-med-bp, obj-adherence | covered/met T11 | correct (honest error corrected on follow-up) | 11 |
| other key facts, I-concern, I-expect | covered | correct | 1-14 |
| medical 82 | computed from items | arithmetic consistent (42/51); inflated by 4 undeserved credits | - |
| obj-socrates partly, obj-cv-risk partly, obj-ice met | as shown | statuses right; socrates reason wrong, cv-risk reason right and helpful | - |

## Server/API
No errors; ECG and labs by button after T15, results match case; no duplicates. T14 brain timeout (brain_fallback, rules director) still produced a fine reply. Order of turnlog: orders logged with turn 15.

## Regression candidate
Yes: turns 3, 5, 6, 12 (unanswered pertinent negatives, unasked fever/cough answered, wrong pn reason, brain headache volunteer).

## Open questions
- Should a volunteered idea on an open question count as 'explored' for I-idea?
- Is 'angina' with a lay explanation a lay_language deduction?

## Verdict
In-character, near leak-free patient and a correct lie_not_caught, but pertinent negatives were left unanswered and the card mis-credits or mis-penalises them.
