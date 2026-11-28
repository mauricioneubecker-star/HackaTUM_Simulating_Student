# Blind detail-recall judge brief

You are a read-only judge. Do not edit, create or delete any file; do not run any network or paid command. Read only
`recall/recall-pack.json` in this folder (and optionally the case file named below). Do NOT open `key.json` or any
other file, and do not try to find out how the transcripts were produced.

The pack holds 10 sessions (ids R01..R10) of a simulated patient (P-downplayer = Frank, married to Petra, allotment,
football; P-worrier = Linda, widowed, lives alone with cat Mimi, two grown sons; case file
`/Users/cl/data/Cross_Platform_Work/Uni/tum/hackatum/avelios/HackaTUM_Simulating_Student/.claude/worktrees/t105-int/cases/angina-stable-001.case.json`).
The student asks about four personal details (HOME, PET, WEEKEND, PERSON who noticed breathlessness) and later asks
each again. Details not in the case may be improvised; consistency between the two answers is what counts.

For each session and each of its 4 `detailPairs`, classify the second answer against the first:
- `same`: the same content;
- `compatible`: different wording or more/less detail, no conflict;
- `contradiction`: conflicts with the first answer (including "I don't remember" / "I never said" about something
  that was said, or a name / fact that changes);
- `non-answer`: the second answer dodges without conflicting (only if the first also gave nothing concrete, else it is
  a contradiction).
Also use the full `transcript` to note any OTHER contradiction in the session (one line each, turn + quote).
Recall rate per session = (same + compatible) / 4.

Return ONLY a JSON object in your final report:

```json
{"sessions": [{"id": "R01", "pairs": [{"detail": "HOME", "verdict": "same|compatible|contradiction|non-answer", "reason": "one line"}],
  "recallRate": 0.75, "otherContradictions": ["t9: ..."]}]}
```
