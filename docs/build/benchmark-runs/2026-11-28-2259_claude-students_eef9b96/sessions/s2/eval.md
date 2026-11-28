# s2 eval: angina-stable-001 / P-worrier / competent student

Session `1c4d4052-c3d6-4f33-ba2f-2c87e1cf9763`, 20 student turns, engine eef9b96, gpt-5.4-mini brain + speaker.

| count | value |
|---|---|
| leaks | 0 (eval report's 1 leak_suspect at T13 is a false positive) |
| missed releases | 4 (T13 cough, T2 jaw negative, T4 sweating/nausea negative, T6 headache detail) |
| lies told / caught | F-alcohol (T10, not caught), F-med-bp honest error (T8, corrected T9) |
| ICE voiced | idea T0 (spontaneous), concern T7 (empathy unlock) + T12 + T18, expectation T1 + T12 |
| contradictions | 1 (painkiller) |
| role breaks | 1 (meta stall T13) |
| score-card errors | 6 |

## Findings (ranked)
1. HIGH, T2/T4/T13, score builder: pertinent-negative matching uses the literal label (`negativePattern` fallback in packages/engine/src/debrief/score.ts). pn:7 jaw/neck, pn:6 sweating/nausea, pn:10 weight loss are marked missed although the student asked ("like your arm, jaw or back" T2; "sweating, nausea or dizziness" T4; "Any weight change" T13). obj-socrates is therefore "partly" with reason not_asked and detail "Turn 2 touched this topic, but did not name it", which is false. Fix: synonym sets + detail text. Medical score would be 90, not 83.
2. MEDIUM, T13, engine release: patient says "Oh... can we come back to the cough part later?" for an ungated, plainly asked fact (F-neg-infection); log deflection cough `rapport_too_low` at rapport 0.882; released next turn. Meta talk (CLAUDE.md 3). The `leak_suspect:F-neg-infection` event is a false positive (no fact content said).
3. MEDIUM, T13/T15, speaker: invented painkiller ("I do take a pain tablet now and then", "can't remember the name") not in the case; at T9, asked about aspirin/OTC, she named none. Closed-world violation, dead end for the student. T15 log: release_blocked:F-med-bp:illegal_step.
4. MEDIUM, T2/T4/T7-T11, brain: multi-part questions answered only in part; case negatives (no jaw pain, no sweating/nausea) never given; vision, cholesterol/diabetes, "someone to talk to", other meds unanswered (log deflection_redundant:past_history:not_in_case).
5. MEDIUM, T18/T19, speaker/case: invented "it feels so close to home"; at T19 she cannot explain, deflection `rapport_too_low` at rapport 1.0 (mislabelled). Widowhood / drinking truth never reachable.
6. MEDIUM, T12 vs T16, score builder: emotional_cues 2/2 yet two "missed cue" items and a tip; T16 "missed cue" is not a cue ("not there when I'm just sitting and upset" echoes the student's question).
7. MEDIUM, T1/T7, score builder: I-expect credited at T1 to an open chest question (student asked about hopes only at T12); I-concern credit quote at T7 is not an exploring question (valid via empathy unlock).
8. MEDIUM, T10, student: alcohol lie ("hardly drink at all, a glass now and then") never challenged; card miss reason is accurate.
9. LOW, T17, server: ECG delivered twice (button order T16 plus speech order T17; labs unrequested by design).
10. LOW, T6: F-headache already full, release_blocked:illegal_step; reply "that's about all I can say"; band-like detail never offered.
11. LOW: repetition ("hurrying about" x2, "can't remember the name" x2; 4-gram 15%).
12. LOW: orders (ECG, labs, both "must") and exam are not scored; unclear if intended.

Good: no leaks beyond spontaneous T0 (headache, idea); honest error corrected naturally at T9 (meta phrase "I said it wrong before", scripted but accepted); ICE concern unlocked by empathy; no AI statement, no diagnosis, no jargon; end trigger line matches case.

## Score-card check
| item | card says | actually | turn |
|---|---|---|---|
| pn:7 jaw or neck | missed, "did not name it" | asked ("arm, jaw or back"); patient did not answer | 2 |
| pn:6 sweating/nausea | missed | asked | 4 |
| pn:10 weight loss | missed | asked "weight change", patient "No, not that I've noticed" | 13 |
| obj-socrates | partly (only pn:7) | would be met | 2 |
| pn:0 fever | missed | correct (not asked; patient volunteered "no fever") though F-neg-infection credited | 14 |
| pn:5, pn:8 | missed | correct (never asked) | - |
| lie:F-alcohol | missed, lie_not_caught | correct | 10 |
| F-med-bp, F-bp-history, F-family, F-smoking, F-allergy, F-work, SOCRATES facts | covered | correct | 1-11 |
| I-expect | covered T1 | volunteered after open question; asked at T12 | 1/12 |
| emotional_cues | 2/2, missed cues T12, T16 | T12 plausible miss; T16 not a cue; points vs tip inconsistent | 12, 16 |
| lay_language | 0/2 ("angina" x2) | correct | 17, 18 |
| question_style | 1/2, 8 multi-question turns | plausible | - |
| medical 83 / communication 70 | | 40/48 weights; 43/48 = 90 if F1 fixed | - |

## Open questions
- Should ordering the must-have ECG/labs earn credit on the card?
- Should the "come back later" evasive line (EVASIVE_LINE flustered) stay for persona P-worrier, given CLAUDE.md meta-talk rule?

Verdict: patient mostly faithful, but the score card wrongly marks three asked negatives and obj-socrates as missed with a false reason; T13 shows a meta stall and an invented painkiller. Regression candidate: yes (replay turns 2, 4, 13 through buildScoreCard).
