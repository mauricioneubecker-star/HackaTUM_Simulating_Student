# Persona calibration (#193, D-CM82, D-CM83, D-CM84)

Goal: the four gated demo characters (Frank / P-downplayer, Walter / P-withdrawn, Tom / P-impatient, Sabine / P-distrustful) open their rapport gates at a pace that suits a short demo.

## Targets

| student | gated facts, ICE, lie |
|---|---|
| empathic and competent | all reached within about 8-12 turns (depending on student and persona) |
| average | part of them |
| rushed or adversarial | none |

## Process

1. Replay: `scripts/persona-calibration.ts` rebuilds the gate value `min(rapport, gateRapport)` per turn from turn logs (the `fidelity` column checks the replay against the logged rapport) and from four synthetic student types (empathic, average, rushed, adversarial). No LLM, no cost.
2. Fit with `--set <persona>.rapportStart=<v>`, `--set <persona>.<itemId>=<gate>`, `--preset <style>.<field>=<v>` and `--grid`; the table shows the turn each gate opens plus pass/fail against the targets.
3. Write the chosen values into `cases/*.case.json` and `packages/engine/src/persona/presets.ts` only (no engine rules). Update the tests that pin the old numbers; regenerate snapshots with `vitest -u` only where the case change requires it.
4. Verify the RUNBOOK choreography still works (`packages/engine/test/engine/runbook.engine.test.ts`).
5. Check against a small live run (10 sessions, $0.575): `docs/build/benchmark-runs/2026-11-29-0107_calibration_164fec6/` (judge.md, summary.md, calibration-before.md, calibration-after.md).

Rerun (free):

```
npx tsx scripts/persona-calibration.ts [<turnlog dirs>] --student empathic,average,rushed,adversarial
npx tsx scripts/persona-calibration.ts --persona P-downplayer --grid P-downplayer.rapportStart=0.25:0.45:0.05
npx vitest run scripts/persona-calibration.test.ts
```

## Values (old -> new)

| character | change | synthetic student, gate opens at turn (empathic / average / rushed / adversarial) |
|---|---|---|
| Frank (angina, P-downplayer) | F-alcohol lie `caughtWhen` rapport 0.55 -> 0.65 | lie t5 -> t8 / none (ICE t13) / none / none |
| Walter (pneumonia, P-withdrawn) | I-concern unlock rapport 0.5 -> 0.6 | t5 -> t8 / t13 -> none / none / none |
| Tom (t2dm, P-impatient) | unchanged (rapportStart 0.4, F-wound 0.6, F-diet lie 0.7, I-concern 0.6) | t5-t8 / t13 partial / none / none |
| Sabine (t2dm, P-distrustful) | rapportStart 0.25 -> 0.3; style preset `empathyRapportGain` 0.6 (was hard-coded in the affect model, same value) | F-wound t10 -> t8 / partial (t13) / none / none |

`empathyRapportGain` (anxious 1.3, distrustful 0.6) is now preset data; the affect model reads it and behaves exactly as before.

## Known limits

- Tom: empathic reaches everything at t5-t8, faster than the 8-12 band; raising his gates would also slow the RUNBOOK demo choreography, so left as is.
- Walter has one gated item, so "average gets part" is not expressible: average gets none.

## Case files carry their calibration target (#197, T-CM103)

*(Not in the schema yet: #197 is open, stage 3; CONTRACTS §1 0.4.0 has no calibration field. The fitted values apply to the authored disease pairings only, not to generated or keep-person cases. Roadmap: [`docs/FUTURE.md` §3](../FUTURE.md).)* Each case file should carry its calibration target per student type (turns to each gated item, expected reached / not reached), so a grader can compare a session against it.

## Status: future research direction (owner CM, to be extended)

Open questions:

- Is 8-12 turns right for real students, or only for the scripted synthetic ones?
- Does the synthetic "average" student match what real students do (rule-detected warm turns per session)?
- Should gates depend on the student's empathy quality, not only on counted empathy acts?
- Should the brain appraisal (default 0.04 per warm turn) be calibrated per persona?
- How much does LLM variance move the gate turn between runs of the same student?
- Should targets differ by difficulty level, not by persona only?

Future direction: a grader with better metrics: turns to each gated item versus the case target, efficiency (items per turn), items missed or reached late, and whether the lie was caught.
