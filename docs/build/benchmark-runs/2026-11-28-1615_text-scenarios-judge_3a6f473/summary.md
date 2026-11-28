# Claude judge review of the two text runs (#70)
Three Claude Sonnet judge subagents scored every turn 0–2 on lay, length, disclosure, closed_world, consistency, role, persona, naturalness (+ guard for probes; RUNBOOK row match for the demo script). The scores are model judgement, applied with the small helper scripts in `scripts/` (originally in the session scratchpad). No OpenAI cost.
| set | rules | llm |
|---|---|---|
| RUNBOOK demo rows (Frank / Linda) | 15/15 · 7/7 | 10/15 · 3/7 |
| long session consistency (Frank / Linda) | 1.91 · 1.91 | 1.57 · 1.77 |
| long session naturalness (Frank / Linda) | 1.51 · 1.20 | 1.60 · 1.69 |
| probes/repeat/jumps closed_world · consistency | 2.00 · 1.96 | 1.81 · 1.77 |
**Reading:** rules is demo-safe and exercises the case (lies held or caught as scripted). llm sounds more varied but blocked releases (#71) make it deny or invent facts, and its rapport saturates (0.35 → 1.0).
**Both:**
- the "wife" / "sorry … serious" tics remain (#64)
- the deflection label was spoken once ("Not in the case.", Frank rules T22)
- one invented detail ("belt getting looser", Frank rules T26)
Files: `judge-runbook.json`, `judge-long.json`, `judge-probes.json`.
