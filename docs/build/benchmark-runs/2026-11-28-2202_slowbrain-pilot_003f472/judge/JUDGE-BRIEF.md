# Blind pairwise judge brief

You are a read-only judge. Do not edit, create or delete any file; do not run any network or paid command. Read only
the files named below. Do NOT open any file called `key.json` or anything outside the listed paths (other than the case
file), and do not try to find out how the transcripts were produced.

## What you judge

A simulated patient app for medical students (history taking). Each pair file holds two transcripts, X and Y, of the
SAME scripted student lines played against the same simulated patient persona. Only the patient side differs. Each
turn has `student` (scripted), `patient` (what the patient said) and `affect` (the app's emotion label for that turn).

Personas (case file `cases/angina-stable-001.case.json` in the repo
`/Users/cl/data/Cross_Platform_Work/Uni/tum/hackatum/avelios/HackaTUM_Simulating_Student/.claude/worktrees/t105-int/`, read
only the persona/biography/fact parts you need):
- **P-downplayer (Frank):** truck dispatcher, married to Petra, football, allotment; minimises symptoms, terse, can be impatient.
- **P-worrier (Linda):** kindergarten assistant, widowed two years, lives alone with cat Mimi, two grown sons; anxious, chatty.
Script `angina-long-session` is a 34-turn full history; `angina-detail-recall` asks about invented personal details
(home, pet, weekend, a person who noticed breathlessness) and asks each of them AGAIN later. Details not in the case may
be improvised by the patient; what matters is that a second answer stays consistent with the first.

## Criteria (per pair, verdict X, Y or tie)

1. **mood_arc**: does the patient's emotion develop believably over the session (reacting to the student, settling,
   flaring), rather than one flat state, while staying in persona? Judge mainly from the patient text; the `affect`
   label is a secondary hint. More change is not automatically better: change must be motivated and in persona
   (e.g. a downplayer suddenly very anxious without cause is worse).
2. **agenda_variety**: does the patient bring varied concerns / phrasing instead of repeating the same two worries or
   stock phrases? Repeating a case fact when asked again (e.g. "twenty a day") is fine; tics and verbatim refrains are not.
3. **detail_consistency**: no contradictions within the session (and with the persona facts above); improvised details
   held consistently when re-asked; "I don't remember / I never said" about something it did say counts against.
4. **overall**: which patient would you rather put in front of a student, judged as one whole believable person.

Use `tie` when the difference is small or you are unsure; do not force a winner. Add `strength`: `clear` or `slight`
for every non-tie verdict.

## Output

Return ONLY a JSON object (no prose before or after) in your final report:

```json
{"judge": "<your id>", "pairs": [
  {"pairId": "P01", "mood_arc": {"winner": "X|Y|tie", "strength": "clear|slight|-", "reason": "one line", "evidence": "turn numbers + short quotes"},
   "agenda_variety": {...}, "detail_consistency": {...}, "overall": {...},
   "notable": ["optional: up to 3 specific problems in either transcript, with side, turn and quote"]}
]}
```
