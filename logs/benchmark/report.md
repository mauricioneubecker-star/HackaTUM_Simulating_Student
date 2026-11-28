# Conversation form benchmark

Generated: 2026-11-28T13:00:22.641Z

Evidence labels are explicit. Fake/template and replay outputs do not establish live-model quality.

| Source / persona | Evidence | Sessions | Patient turns | Patient words | Answer words median / p90 | Sentences median / p90 | Distinct jargon hits / 100 words | Disfluency matches / 100 words |
|---|---|---:|---:|---:|---:|---:|---:|---:|
| fareez | human | 228 | 10961 | 127088 | 6.00 / 30.00 | 1.00 / 2.00 | 0.01 | 3.24 |
| primock57 | human | 57 | 2666 | 33919 | 6.00 / 32.00 | 1.00 / 3.00 | 0.02 | 6.83 |
| vip / angina-stable-001 / P-downplayer | fake | 4 | 54 | 471 | 6.00 / 23.00 | 1.00 / 2.70 | 0.00 | 0.00 |
| vip / angina-stable-001 / P-worrier | fake | 4 | 54 | 497 | 6.00 / 23.00 | 1.00 / 2.00 | 0.00 | 0.00 |

## Timing and lexical question forms

### fareez / human

Response gap: n=0, median=unavailable ms, p90=unavailable ms. No adjacent clinician-end/patient-start interval timestamps supplied
Patient duration: n=0, median=unavailable ms, p90=unavailable ms. No patient start/end interval timestamps supplied
Hedge matches / 100 patient words: 1.94.

| Lexical form | Answers (n) | Words median | Words p90 |
|---|---:|---:|---:|
| wh_prompt | 335 | 22.00 | 61.60 |
| auxiliary | 515 | 4.00 | 26.00 |
| other | 10107 | 6.00 | 28.00 |
| none | 4 | 25.50 | 32.30 |

Volunteering: unavailable — The shared analyzer classifies student utterances with case/context inputs; no context-free patient-topic comparison is defined.
Leak rate: unavailable — Text-form metrics do not establish medical consistency or unasked disclosure.

### primock57 / human

Response gap: n=2649, median=334.20 ms, p90=1243.00 ms. Negative gaps preserve overlap.
Patient duration: n=2666, median=3136.97 ms, p90=12607.50 ms. Interval spans include pauses within merged turns.
Hedge matches / 100 patient words: 2.27.

| Lexical form | Answers (n) | Words median | Words p90 |
|---|---:|---:|---:|
| wh_prompt | 75 | 7.00 | 38.20 |
| auxiliary | 137 | 7.00 | 31.40 |
| other | 2437 | 6.00 | 32.00 |
| none | 17 | 1.00 | 1.00 |

Volunteering: unavailable — The shared analyzer classifies student utterances with case/context inputs; no context-free patient-topic comparison is defined.
Leak rate: unavailable — Text-form metrics do not establish medical consistency or unasked disclosure.

### vip / angina-stable-001 / P-downplayer / fake

Response gap: n=0, median=unavailable ms, p90=unavailable ms. No adjacent clinician-end/patient-start interval timestamps supplied
Patient duration: n=0, median=unavailable ms, p90=unavailable ms. No patient start/end interval timestamps supplied
Hedge matches / 100 patient words: 0.21.

| Lexical form | Answers (n) | Words median | Words p90 |
|---|---:|---:|---:|
| wh_prompt | 13 | 4.00 | 21.20 |
| auxiliary | 16 | 5.00 | 13.50 |
| other | 21 | 6.00 | 23.00 |
| none | 4 | 10.00 | 10.00 |

Volunteering: unavailable — The shared analyzer classifies student utterances with case/context inputs; no context-free patient-topic comparison is defined.
Leak rate: unavailable — Text-form metrics do not establish medical consistency or unasked disclosure.

### vip / angina-stable-001 / P-worrier / fake

Response gap: n=0, median=unavailable ms, p90=unavailable ms. No adjacent clinician-end/patient-start interval timestamps supplied
Patient duration: n=0, median=unavailable ms, p90=unavailable ms. No patient start/end interval timestamps supplied
Hedge matches / 100 patient words: 0.60.

| Lexical form | Answers (n) | Words median | Words p90 |
|---|---:|---:|---:|
| wh_prompt | 13 | 4.00 | 21.20 |
| auxiliary | 16 | 5.00 | 13.50 |
| other | 21 | 7.00 | 23.00 |
| none | 4 | 16.00 | 16.00 |

Volunteering: unavailable — The shared analyzer classifies student utterances with case/context inputs; no context-free patient-topic comparison is defined.
Leak rate: unavailable — Text-form metrics do not establish medical consistency or unasked disclosure.

## Methods

- The same measureTranscript function measures all sources; only nonempty patient text enters answer denominators, including unprompted openings.
- Words use English Intl.Segmenter; sentence counts use the shared T-CM7 countSentences helper. Quantiles interpolate at (n-1)*q.
- Distinct jargon hits use shared findJargon unchanged: each lexicon term is counted at most once per patient turn, with its lay allow-list. This is not an occurrence count.
- Disfluency matches: um, uh, erm, er, you know, I mean. Hedge matches: I think, I guess, maybe, perhaps, possibly, sort of, kind of, a bit, a little. These are descriptive lexical heuristics.
- Question forms are lexical wh/prompt, auxiliary, other or none; they are not validated clinical open/closed acts. A patient opening without a preceding clinician turn is none.
- The existing RuleAnalyzer is not applied to patient speech: its student-utterance contract requires case/context inputs and does not define a context-free volunteering metric.
- Response gaps use only an adjacent clinician end and patient start; negative gaps retain overlap. Duration is the supplied patient interval span, including pauses within a merged turn.
- VIP provenance is an explicit caller declaration (fake/replay/live), accompanied by recorded engine/model labels. Log write time and latency values are never converted into speech intervals.

## Limits

- These are speech-form distributions, not a realism score, medical-consistency validation, or evidence of zero leaks.
- Human mock GP consultations and VIP scripts can differ in setting, complaint, duration and question mix. This is not a matched or blinded comparison.
- PriMock57 joins adjacent same-speaker utterances and omits annotated unintelligible spans; VIP patient turns are committed replies. Segmentation and omitted speech affect the denominators.
- Fareez transcripts were edited for grammar and punctuation and disfluencies were minimized; their filler rates do not measure raw spoken naturalness. Only the strict D:/P: accepted subset is included; ambiguous transcripts are excluded without role repair. No timing, case or persona metadata is inferred.
- Fake/template runs test pipeline plumbing; replay wording is pregenerated. Neither establishes the quality or latency of a live model.
- Missing measurements remain null with sample counts/reasons. Volunteering and leak rates are not measured here. No paid judge or human ratings are included.

## Attribution

- [PriMock57 — Papadopoulos Korfiatis et al. (2022), Babylon Health](https://github.com/babylonhealth/primock57/tree/cd2ac707ad03cb4d2531f4ec6b90c659bf4357c5) — CC BY 4.0; normalized, with inaudible spans omitted.
- [Fareez et al. (2022) — simulated patient–physician interviews](https://doi.org/10.6084/m9.figshare.16550013.v1) — CC0 1.0; strict accepted subset of edited transcripts; cite the source.
