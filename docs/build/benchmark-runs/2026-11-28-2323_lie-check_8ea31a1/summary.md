# Lie check after removing the brain's `lie` field (#104)

D-CM69 condition "lose nothing": lying must still work (D-CM56) after the brain lost `lie`, with the D-CM70 fixes in.
Code 8ea31a1 (branch `t-cm104-lie`), `DIRECTOR=llm SPEAKER=llm`, gpt-5.4-mini for brain and actor; commands in
[`meta.json`](meta.json). Scripts: angina-lie-pressure (both personas), runbook-frank, runbook-linda, long-session (both
personas); 109 turns. Turn logs: `logs/scenarios/2026-11-28-2323_lie-check-a/`, `logs/scenarios/2026-11-28-2324_lie-check-b/`.

- **Cost:** $0.2756 ($0.0933 + $0.1822, `logs/usage/2026-11-28/scenario-1d692f5a.jsonl`, `scenario-b0526bf9.jsonl`); approved ≤ $0.40.
- **Brain:** 0 fallbacks, 0 `brain_error`, 0 `brain_lenient`; 98 / 109 turns resolved early; no raw answer holds a `lie` key.
- **Lie collapse fixed (D-CM70 (2)):** lie-pressure Linda t3 "Are you sure about that?" is now `points_out_discrepancy`
  (1941: `empathy_statement` + `reassurance`, lie caught at t3 by the rule floor). Linda holds the lie at t3 and t4 and
  admits at t5 "how much is it really?" (`lie_caught:follow_up:alcohol`), the scripted path.
- **Stance (D-CM70 (1)):** lie-pressure Linda t3 L0, t4 L1 (old rule: t3 only); Frank t3 L0, t4 L1, t5 L2 (old rule: t3, t5).
  The brain still tags doubts with unrelated topics (t3 `chief_complaint`, t4 `associated_symptoms`), which is why the
  window ignores topics.
- **Unchanged paths:** Linda RUNBOOK and long session caught by the empathy line one turn after the lie (rule floor,
  `lie_caught:empathy_statement`, as in 1851 / 1941 / t105 pilots); Frank RUNBOOK caught at t12 by follow-up at rapport
  ≥ 0.55; Frank long session and lie-pressure not caught (rapport below the gate, as in 1851).

Per session (stated / caught / stance turns, this run and the pilots): [`compare.out.md`](compare.out.md), made by
[`lie-compare.ts`](lie-compare.ts) (`npx tsx <it> <label>=<dir> ...`; pilot rows are reconstructed counterfactuals:
"new rule" there is what the D-CM70 detector would have given on those logs). Pilot dirs: 1851
`logs/scenarios/2026-11-28-1851_llm-brain-ctx` (in the repo). **The 1941 and t105 sb-A pilot rows are not reproducible
from the repo:** their turn logs lie only in local worktrees (`wf_a7c2ecfe-1a7-1`, `t105-int`), not in `logs/`.

**After the run (cold review of #104):** the prompt rule was reworded so a bare doubt is `closed_question` and
`points_out_discrepancy` needs a stated conflict (a bare "Really?" must not resolve the pneumonia F-onset
contradiction), and `isDoubt` was narrowed to whole sentences / full phrases. Both are covered by free tests; this run
used the earlier wording ("a doubt is points_out_discrepancy"), so its t3/t4 act labels reflect that wording.
