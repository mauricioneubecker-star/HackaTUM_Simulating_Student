# Paid text check, migraine showcase on the live LLM path (eddad83, #200 #214)

Real path: `DIRECTOR=llm SPEAKER=llm LLM_MODE=live` (gpt-5.4-mini brain and speaker), text mode, no voice, no avatar, no Anam. Separate server on :8797 (vite :5183 only for the screenshot), watchdog cap $0.25. Case `migraine-noaura-001`, persona `P-overthinker` (Nina). **Cost: $0.0864** (50 calls: brain $0.0373, speaker $0.0491; `watchdog.txt`), cap not reached. Data: `sessions/`, `turnlogs/`, `score-a.json`, `score-b.json`, `scorecard-a.png`, `scorecard-b.png`. Scripts: `student-cli.mjs`, `run-a.mjs`, `shot.mjs`, `cost-watchdog.ts`.

## Run (a): scripted 12 turns (s1)
Lines `mig-01..09`, MRI order (`/order mri head`), `mig-10`, `mig-11`. Turn numbers below are engine turns (order does not count; the demo's #10 is the order, so demo #11 = engine turn 10).

| Demo # | Engine turn | Releases (turnlog) | Lie / deflection | Affect (anxiety / embarrassment, rapport) | Expected | OK |
|---|---|---|---|---|---|---|
| 0 | 0 | - | - | 0.60 / 0, 0.40 | opener | ok (adds "Is that bad? Be honest.") |
| 1 | 1 | F-headache; I-idea | - | 0.58 / 0, 0.42 | F-headache + I-idea | ok |
| 2 | 2 | F-nausea, F-light | - | 0.58 / 0 | both | ok |
| 3 | 3 | F-onset | - | 0.59 / 0 | F-onset | ok |
| 4 | 4 | - | deflect `stress:rapport_too_low` | 0.59 / 0, 0.44 | deflection | ok |
| 5 | 5 | F-analgesics:untruth | lie told ("Just a paracetamol now and then.") | 0.59 / 0 | untruth + F-pill | **F-pill not released** |
| 6 | 6 | - | stress deflected again | 0.47 / 0, rapport 0.62 | rapport 0.44 to 0.54 | rapport jump larger (0.62) |
| 7 | 7 | F-analgesics:corrected | lie caught (`lie_caught:asks_medication_list`) | 0.50 / 0.61 | corrected, embarrassment +0.5 | ok |
| 8 | 8 | I-concern | brain tumour fear voiced | 0.52 / 0.31, rapport 0.84 | I-concern | ok |
| 9 | 9 | F-impact (rapport 0.80) | sick days ("called in sick three times") | 0.57 / 0.15, rapport 1.0 | F-impact + F-work | **F-work not released** |
| 10 (order) | - | MRI head result, bank image ib-e58b, normal | - | - | mri/head | ok |
| 11 | 10 | I-expect | patient asks for a scan anyway | 0.38 / 0.08, rapport 0.98 | reassurance, relieved | ok (anxiety 0.22 below baseline) |
| 12 | 11 | - | closing line "I feel a lot better just having said all that" | 0.31 | closing | ok |

Matches: gated release after rapport (F-impact only at turn 9), lie told at 5 and caught at 7, brain-tumour fear at 8, sick days at 9, MRI order, no leaks, no out-of-role turns, no 4xx/5xx or error-level log lines. Zone labels are computed in the UI, not logged (the log label stays "concerned" throughout); the numbers are consistent with stirred at #7 and relieved at demo #11.

Deviations: F-pill ("combined pill, 8 years") not released at demo #5 and never later (expected `F-pill:full`); F-work not released at #9 (only F-impact); the patient volunteers I-expect ("I'd really like a scan anyway") unprompted at engine turn 10 and the engine gave the act `points_out_discrepancy` to the reassurance line; at #6 the patient says "I'd rather not go into the stress part" (stress deflection repeated after an empathy line, fine); rapport reaches 1.0 by turn 9 (faster than the free path's 0.78).

### Score card (a)
Medical 42, communication Solid/90, lie caught at turn 7, efficiency 11 turns, 9 items, rapportEnd 0.98. Objectives: headache partly, red flags partly, meds partly, impact partly, family missed, ICE partly, imaging not assessable. Expected "obj-meds met" is **partly** here because F-pill was not released ("asked at turn 5, but the answer was not heard").

## Run (b): Claude student, empathic (s2)
Played by the Sonnet agent as an empathic student (greets warmly, validates, open then specific questions, catches the lie with a medication-list question, asks about red flags, sick days, family, contraception, offers reassurance), 13 student turns. Result: medical 62, communication 70, **lie caught at turn 7**, headline **7 of 8 key facts, 17 of 36 checklist items**, rapportEnd 1.0, objectives: family met, headache/red flags/meds/impact/ICE partly, imaging not assessable. Only key fact missed: pain severity (the patient gave "7 out of 10" at turn 2, but F-severity was not marked released; likely the severity answer came through the pain channel, to check). The contraceptive question got "I'd rather not go into the other tablets right now" at rapport 1.0, so F-pill stayed held back again. Red-flag negatives were answered in one turn (turn 9).

## Score card check (end screen rendered with a temporary page against :8797, `scorecard-a.png`, `scorecard-b.png`)
- Headline: "6 of 8 key facts" (a), "7 of 8 key facts" (b), with "N of 36 checklist items" next to it. OK.
- Untruth pill: "Untruth caught at turn 7" in both. OK (the not-caught variant was not exercised).
- Efficiency tile: "Efficiency (not scored)  9 items in 11 turns", neutral, no rating word. OK. Rapport shown as "How the patient felt about you (not scored): 98%".
- Objectives capped: 2 missed items shown, then "+N more" (e.g. "+2 more", "+9 more"). OK.
- Persona notes: no "(Nina: ...; Lea: ...)" in any label. OK.
- Negative labels: partly fixed. "Asked whether it gets worse on coughing, sneezing or straining (it doesn't)" and "Asked whether the patient is pregnant (they are not)" read well, but the default branch still gives "Asked about fever (the patient has none)", "Asked about sudden worst-ever headache (the patient has none)", "Asked about new kind of headache waking her from sleep (the patient has none)", "Asked about weakness, numbness or trouble speaking (the patient has none)". The "(the patient has none)" wording the brief wanted gone is still in `packages/engine/src/debrief/labels.ts` (`negativeLabel`) for every "no X" negative.
- Hints: sentence style ("Next time, ask about fever."), but the topic-derived hint for negatives is odd: "Asked about sudden worst-ever headache ... Next time, ask about associated symptoms." (hint = the item's topic, not the negative).
- Sentence "Asked at turn 7, but the question did not reach it" for F-pill in (a): the card says turn 7, the turnlog says the medication question was turn 5 (turn 7 is the second medication question); wording is acceptable.

## Screenshot
Yes: `scorecard-a.png`, `scorecard-b.png`. Made with a temporary EndScreen page (not committed) on vite :5183 proxied to :8797, Playwright, full page, 1100 px wide.

## Problems during the run
- No errors, no 4xx/5xx, no fallbacks in `server.log`; cap never reached; watchdog `killed:false`.
- `/score` returns `{pending:true}` until the session is ended (`/end`); the first fetch of (a) was before the end call. Not a bug, but the CLI does not end the session by itself in `run-a.mjs`.
- `?preview=end&score=1` uses a static sample card, so a real card needed the temporary page; a dev route that loads a real session's card would make this check repeatable.
- Process: `run-a.mjs` does not end the session; ended by hand with `student-cli.mjs end s1`.
