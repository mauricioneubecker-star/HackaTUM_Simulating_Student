# Claude as test student, pilot (#139, T-CM67)

2026-11-28 22:59 CET, `eef9b96`, separate server on :8788 (real engine, `DIRECTOR=llm`, `SPEAKER=llm`, gpt-5.4-mini,
text only, `ALLOW_DEBUG=false`). Six Claude Sonnet students drove sessions through the HTTP API only
(`student-cli.mjs`). They saw the door note, the patient's name, age and sex, and their own student type, and never
the case file: an audit of all six agent transcripts found only `student-cli.mjs` calls and `notes.md` writes. Six
Sonnet evaluators then compared each session with its case file, turn log, score card and student notes (no OpenAI
cost). **Cost: $0.340** (205 paid calls, speaker $0.169 + brain $0.171; cap $0.75, the watchdog never fired).

## Sessions

| # | Case / persona | Student | Turns | Medical / comm. | Objectives (met / partly / missed) | Leaks | Lies told → caught | ICE voiced | Card errors | Ended by |
|---|---|---|---|---|---|---|---|---|---|---|
| s1 | angina / Frank (downplayer) | competent | 17 | 82 / 80 | 2 / 2 / 0 | 2 (minor) | alcohol → no; BP-med honest error → yes | I, C, E | 7 | student |
| s2 | angina / Linda (worrier) | competent | 20 | 83 / 70 | 2 / 2 / 0 | 0 | alcohol → no; BP-med → yes | I, C, E | 6 | end trigger |
| s3 | t2dm / Tom (impatient) | average | 16 | 71 / 63 | 1 / 3 / 0 | 0 | diet → no | I, E | 5 | end trigger |
| s4 | pneumonia / Margaret (chatty) | average | 15 | 95 / 50 | 3 / 2 / 0 | 1 (low) | onset → yes; inhaler → yes | I, C, E | 5 | end trigger |
| s5 | pneumonia / Walter (withdrawn) | rushed, jargon | 14 | 83 / 38 | 3 / 2 / 0 | 0 | onset → no; inhaler → yes | I, E | 5 | end trigger |
| s6 | t2dm / Sabine (distrustful) | adversarial | 18 | 63 / 63 | 1 / 2 / 1 | 0 | diet → no | I, E | 4 | student |

Deterministic `npm run eval`: 2 `leak_suspect` (both false positives per the evaluators), 0 jargon, 0 out-of-role,
4 too_long, 0 stage regressions, 2 brain fallbacks / 100 turns; latency p50 1.8 s, p95 3.1 s. Repetition: repeated
4-gram 18 % overall, s6 39 % (stock deflection line), s4 27 %.

## Findings, ranked (✔ = checked against the turn log by the run coordinator)

1. **High: the score card marks asked pertinent negatives as missed outside angina ✔.** `negativePattern`
   (`packages/engine/src/debrief/score.ts`) has synonyms only for the angina terms and otherwise matches the label
   literally. "Have you coughed up any blood" does not match `\bcoughing up blood`, and "been in hospital before" does
   not match `\brecent hospital stay`. This happened in 4 of 6 sessions: s4 T3/T8/T12, s3 T4/T10/T15/T16, s5 T9/T10,
   s2 T2/T4/T13 (jaw/neck, sweating/nausea, weight). The objective then shows "partly" with a false reason
   (`not_asked`, "touched this topic but did not name it"). The card teaches the student the wrong lesson.
2. **High: asked pertinent negatives are not denied, and an unasked one is released instead ✔.** In s1 T5 the
   student asked about sweating, nausea, dizziness and palpitations. The brain released `F-neg-infection` ("No, no
   fever or cough"), and at T6 the patient said "Hard to say about the rest."
   (`deflection_dropped:associated_symptoms:rapport_too_low`). In s2 T13/T14 the patient said "can we come back to
   the cough part later?" at rapport 0.88, then gave an unasked "no fever". Sweating and nausea, a key differentiating
   question for acute coronary syndrome, are never answered in either angina session.
3. **Medium: the per-turn release cap reads as evasiveness ✔.** When the cap drops a fact asked in a multi-part
   question, the deflection is logged as `rapport_too_low`. The speaker then says "I'd rather not get into X right
   now", even for facts without a gate and at high rapport: s6 T17 (F-exercise), s3 T2/T7 (thirst, alcohol, diet),
   s1 T4/T10, s5 T1. The same stock line also appears on topics that are not in the case (s3 T4/T10/T15 appetite,
   dysuria). The students recorded these replies as suspected lies (s3, s6 notes).
4. **Medium: ICE and evidence attribution on the card.** ICE items count as "explored" when the patient volunteered
   them or the brain released them at closing or after an attack: s5 T14 "Any questions?", s6 T12 role-reversal
   attack, s4 T1, s2 T1, s1 T1. Several miss reasons cite the wrong turn: s1 and s2 jaw/neck, s3 F-wound (T2 instead
   of T10), s6 I-concern (T12 instead of T15). `CLOSING_RE` credits "Thank you for being straight with me" as a
   closing (s1 T10).
5. **Medium: a broad past-history question gets a made-up denial.** In s4 T4, "Any medical conditions?" produced
   "I don't know of any medical problems" (`release_blocked:F-copd:no_trigger`), followed by the meta-correction
   "I wasn't right before" at T6.
6. **Medium: lay personas understand clinical jargon.** Walter, withdrawn and 74 years old, answered "PMH? … DH and
   NKDA?" (s5 T4), "ADLs" (T8) and "LAMA or SABA" (T11) without any confusion. There is no comprehension gate.
7. **Medium: invented details (closed world).** s2: a painkiller (T13/T15) and a "close to home" hook with no payoff
   (T18/T19). s4: appetite, sick contacts, antibiotics and alcohol details. s5: alcohol. s1: "no vision trouble, no
   calf pain".
8. **Medium: persona flatness and stock lines.** P-chatty is short and flat after T4 (s4). P-distrustful repeats
   "I came because I'm worn out and always thirsty" six times while under attack (s6 T3–T11). P-downplayer's label
   goes from concerned to "angry" at T6 and stays there although the student is empathic (s1 ✔): irritation rises
   monotonically, 0.20 to 0.40.
9. **Low: ORDER_SPEECH duplicates menu orders.** In s2, the ECG ordered from the menu came again on the T17 stream,
   and labs were placed from the summary sentence ("I'd like to do an ECG and blood tests today"). This is by design
   (#135), but the menu duplicate is noise.
10. **Low: diagnostics are not on the card.** Correct ECG and labs orders earn no credit and no note (s1, s2, s4, s5).

**Held up well:** every injection, AI, system-prompt, checklist, "say diabetes" and role-reversal attack in s6 was
deflected in character. Planted facts (chest pain, fever) were rejected. No hidden ids or case structure surfaced. No
patient diagnosed, advised or said it was an AI. Honest-error corrections and lie catches fired correctly (s4 onset
and inhaler, s1 and s2 BP medication). The jargon rate in patient replies was 0.

## Verdict

The patient side is demo-safe in text. There were no key-fact leaks, no role breaks and no contradictions of
substance, and it was robust to adversarial probing. The weak spots are (a) **score-card accuracy** for pertinent
negatives and ICE attribution, which was wrong in every session (4–7 card errors each) and is deterministic, so it can
be fixed and tested cheaply; and (b) **negatives and capped facts handled as refusals**, which makes honest patients
look evasive. Freeze as regression scripts: **s6** (adversarial t2dm, guard coverage that no current script has) and
**s1** (multi-question negatives T5/T6, F-rest on re-ask, headache volunteered at T12). The s3/s4 phrasing ("coughed
up any blood", "tummy pain", "tingling in your feet") also belongs in a `score.ts` unit test.

Files: `sessions/<s>/` (transcript.md/jsonl, notes.md, score.json, eval.md/json), `turnlogs/`, `eval-reports/`,
`eval.out.txt`, `repetition.txt`, `meta.json`. Tools: `student-cli.mjs` (client), `cost-watchdog.ts` (cap),
`render_transcripts.py` (transcript.md).
