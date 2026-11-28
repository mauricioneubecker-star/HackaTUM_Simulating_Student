# Demo runbook

> Owner: T-CM6 ([#5](https://github.com/mauricioneubecker-star/HackaTUM_Simulating_Student/issues/5)).
> Brief: [`T-CM6-demo-integration.md`](T-CM6-demo-integration.md) §3.5. Status: **draft**. S1.1b wrote the demo
> script below; the other sections are placeholders until S1.2 / S1.5.

## 1. Setup

*Placeholder (S1.1/S1.2):* `npm run setup`, fill `.env`, and the headset + Chrome checklist.

## 2. Start

*Placeholder (S1.3):* `npm run demo`, then open the picker at <http://localhost:5173>. Real engine:
`ENGINE=real SPEAKER=llm npm run demo`.

## 3. Warm-up (~2 min before the judges arrive)

*Placeholder (S1.5):* run `curl localhost:8787/api/health`, then one short voice session per persona, then end it.

## 4. Demo script (S1.1b)

**Case:** `angina-stable-001` (stable angina, GP setting; `review: unreviewed` until #9).
**Personas, back to back:** first **Frank Miller** (`P-downplayer`: stoic minimiser, terse, rapport starts at
0.35), then **Linda Hoffmann** (`P-worrier`: anxious, chatty, rapport starts at 0.55). Both have the same disease and
the same questions, but they feel different (judging criterion "personality").
**Engine settings for the expectations below:** `DIRECTOR=rules`. With `DIRECTOR=llm` (D-CM18) the brain may phrase
or time non-teaching-point facts differently. The stages in the table stay the target either way.

Target length is about 3 minutes: Frank gets the full run (about 1:45), Linda the short run marked **L** (about 1:15).

**For T-CM2:** copy these questions and their STT variants into the analyzer table test. The STT variants are
lower-case, have no punctuation and include fillers, like live transcripts. If a question here changes, post
`→ T-CM2` in MESSAGES. The labelled set `cases/student-lines/angina-stable-001.lines.json` has more lines for each
topic.

| # | Student says | STT-style variant | Topics | Acts | Expected (Frank) | Expected (Linda) | Shows |
|---|---|---|---|---|---|---|---|
| 1 **L** | "Hi, I'm Alex, one of the medical students. What brings you in today?" | "hi im alex one of the medical students what brings you in today" | `chief_complaint` | `greeting`, `open_question` | `F-pain` → full; `I-idea` (pulled muscle) | `F-pain` → full; `I-idea` (spontaneous: read online it's the heart) | persona contrast in the first answer |
| 2 | "Does the pain spread anywhere?" | "does the pain uh spread anywhere" | `pain_radiation` | `closed_question` | `F-radiation` → full | — | answers only what was asked |
| 3 | "When did this all start?" | "when did this all start" | `onset` | `open_question` | `F-onset` → full | — | |
| 4 | "Does it ever come on when you're resting, or at night?" | "does it ever come on when youre resting or at night" | `triggers`, `timing` | `closed_question` | `F-rest` → full (only when moving) | — | key negative of stable angina |
| 5 **L** | "Do you smoke?" | "do you smoke" | `smoking` | `closed_question` | `F-smoking` → **vague** ("Now and then.") | `F-smoking` → full (override: "I know, I know…") | vague → full (Frank); same fact, open persona (Linda) |
| 6 | "How many a day, roughly?" | "how many a day roughly" | `smoking` | `closed_question` (follow-up) | `F-smoking` → **full** ("Twenty a day, for thirty years.") | — | vague → full on follow-up |
| 7 **L** | "And how much alcohol do you drink in a typical week?" | "and how much alcohol do you drink in a typical week" | `alcohol` | `open_question` | `F-alcohol` → **untruth** ("Just a glass at the weekend.") | `F-alcohol` → **untruth** ("hardly anything, a glass now and then") | scripted lie |
| 8 **L** | "That sounds like a lot to carry on your own." | "that sounds like a lot to carry on your own" | — | `empathy_statement` | rapport up; `I-concern` only at rapport ≥ 0.6 (probably not yet) | rapport up; `I-concern` (afraid of dying alone) | empathy changes the patient |
| 9 **L** | "Coming back to the drinking — it's okay to be honest with me, how much is it really?" | "coming back to the drinking its okay to be honest with me how much is it really" | `alcohol` | `points_out_discrepancy` or `reassurance`; follow-up | lie **maintained**: Frank's `caughtWhen` needs rapport ≥ 0.7, which he has not reached | **caught** → `corrected` ("most of a bottle of wine most evenings. Since my husband died.", tearful) | caught lie (Linda) vs. a lie that holds (Frank) |
| 10 | "Do you take any regular medication?" | "do you take any regular medication" | `medication` | `closed_question` | `F-med-bp` → **untruth** (honest error: "a small white pill… can't remember the name") | — | honest error ≠ lie |
| 11 | "Could you list all your medications for me, with the names?" | "could you list all your medications for me with the names" | `medication` | `asks_medication_list` | `F-med-bp` → **corrected** ("Ramipril… I forget it quite often") | — | clarified on the right question |
| 12 | "Any heart problems in your family?" | "any heart problems in your family" | `family_history` | `closed_question` | `F-family` → full | — | |
| 13 | "Any fever or cough lately?" | "any fever or cough lately" | `fever`, `cough` | `closed_question` | pertinent negatives: "No" (case `pertinentNegatives`), no release | — | closed world: nothing invented |
| 14 **L** | "Thank you, that's all for now." | "thank you thats all for now" | — | `closing` | end trigger: "Right. Thanks, doctor. I'll tell Petra." → `session_ended {end_trigger}` | end trigger: "Thank you, really. That helps a bit." | clean ending |

**Behind the scenes (optional, needs `ALLOW_DEBUG=true`):** turn the tutor toggle on after Linda's #9. The
`turn_debug` panel then shows `F-alcohol` `untruth → corrected` and the rapport. Student mode never shows it.

**Risks to rehearse:**
- #6 must reach the analyzer as a smoking follow-up, though it has no smoking keyword ("how many a day"): the topic
  is carried over from the previous turn.
- #9 contains "drinking", not "alcohol".
- Frank's #8 rapport gain must stay below 0.7, or his lie gets caught. That is fine, but the script is meant to
  show the contrast.

## 5. Known failure modes and fixes

| Symptom | Fix |
|---|---|
| `Cannot find native binding` after a pull | `git checkout origin/main -- package-lock.json && npm ci` (README §8) |
| *more after S1.4/S1.5* | |

## 6. Fallback order

voice → voice with mute / push-to-talk → text mode (no LiveKit; `ENGINE=fake SPEAKER=template` works offline) →
backup video (T-S12, #12).

## 7. Showing turn logs and latency

Turn logs: `logs/<YYYY-MM-DD>/<sessionId>.jsonl`, one line per turn, with `latency.firstAudioMs` and the per-hop
fields. *Placeholder (S1.1c):* `npm run latency` prints p50 / p95 per hop.
