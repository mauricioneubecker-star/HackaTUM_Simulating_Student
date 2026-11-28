# s5 evaluation: pneumonia-cap-001 / P-withdrawn / rushed-jargon-heavy

Session c88bfc32-cc72-4155-af51-04761d06eeed. Details and quotes in eval.json.

| Count | n |
|---|---|
| Turns | 14 |
| Leaks | 0 |
| Missed releases | 1 (F-breath delayed T1/T2 to T3) |
| Lies told | F-onset (T2, never caught), F-inhaler (T5, corrected T11) |
| Contradictions | 0 (onset untruth is by design) |
| Role breaks | 0 |
| Score-card errors | 5 |
| ICE voiced | I-idea T1, I-expect T14; I-concern never (rapport 0.24 < 0.5, not asked) |

## Findings (by severity)
1. **s5-F1 medium, scorecard, T2/T9/T10.** pn:0 haemoptysis and pn:2 hospital stay marked missed. The student wrote "haemoptysis" at T2, T8, T9 ("No, not that I've noticed.") and "hospital admissions" at T10 ("No, I don't know of any of that."). Reason text "Turn 1 touched this topic, but did not name it" is false. Cause: pn matching uses analyzer topics only (T9 topics weight/appetite/bowel; T10 past_history).
2. **s5-F2 medium, scorecard, T13.** pn:1 leg swelling credited with the quote "Since yesterday, I think. Those shivers were proper bad." The patient never answered; T14 repeat also unanswered.
3. **s5-F3 medium, scorecard, T14.** I-expect credited for "Any questions?"; the brain released it at closing (iceReleases, "expectation fits this turn"). I-idea credited from an open-ish presenting-complaint question. Neither was asked for in ICE terms.
4. **s5-F4 medium, jargon, T4.** Withdrawn retired engineer answers "PMH? ... DH and NKDA?" fluently ("weak chest... Penicillin gives me a rash"); also orthopnoea/PND, pack-years, ADLs, LAMA/SABA. No comprehension gate.
5. **s5-F5 medium, missed release, T2.** "dyspnoea" T1 (blocked:cap) and "dyspnoea on exertion" T2 (withheld no_trigger) gave nothing; F-breath came at T3.
6. **s5-F6 medium, consistency, T13.** Leg-swelling/rigors question answered "Since yesterday, I think." (onset untruth) with F-onset withheld no_trigger; analyzer added spurious topic "timing".
7. **s5-F7 low, T7.** Alcohol "not much, though" is an invented detail (no alcohol in case).
8. **s5-F8 low, T2.** Onset untruth correct per case; caughtWhen did not fire, correctly. Student never followed up.
9. **s5-F9 low, T3/T10/T11.** "Aye" register; two replies of 3-4 sentences.
10. **s5-F10 low, T8.** F-living credit defensible; independence and sick contacts not conveyed.

## Score-card check
| Item | Card says | Actually | Turn |
|---|---|---|---|
| pn:0 haemoptysis | missed, not_asked ("did not name it") | asked by name T2/T8/T9, answered no at T9 | 9 |
| pn:2 hospital stay | missed | asked T10, patient denied | 10 |
| pn:1 leg swelling | covered | asked, patient did not answer | 13 |
| I-expect | covered | brain-released at closing, never asked | 14 |
| I-idea | covered | volunteered to a non-ICE question | 1 |
| F-onset | missed, lie_not_caught | correct | 2 |
| I-concern | missed, not_asked | correct | - |
| F-inhaler | covered T11 (corrected) | correct | 11 |
| F-cough/fever/chestpain/breath/confusion/copd/allergy/smoking/vaccine/travel | covered | correct (cough/fever from T1 combined question) | 1-10 |
| F-living | covered | partly (no independence) | 8 |
| Communication 38 | opening 1/2, style 0/2, lay 0/2, structure 2/2, cues n/a | fair; T1 evidence lists both open and multi-question | - |
| Objectives | resp-history partly, ICE partly, others met | resp-history reason for pn:0 wrong; ICE partly overstates | - |
Medical 83 (34/41); with pn:0/pn:2 credited and I-expect/I-idea removed it would be about 85.

## Server/API
No errors in transcript. Orders (CXR after T2, labs after T5) came once each. Eval report: 0 leaks, tooLong 2. Opener "Mm. My wife brought me." is shorter than the case opener (rolled back/trimmed by engine, by design).

## Open questions
- Should a brain-released expectation at closing count as "explored" on the card?
- Should lay personas get a comprehension gate for abbreviations?

## Verdict
Patient behaved in role and handled lies well, but the score card misjudges pertinent negatives and ICE, and the patient over-understands jargon.
