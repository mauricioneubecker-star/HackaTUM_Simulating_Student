# Calibration report BEFORE (old values via --set; #139 + #193 logs, then synthetic students)

`npx tsx scripts/persona-calibration.ts --set P-downplayer.F-alcohol=0.55 --set P-withdrawn.I-concern=0.5 --set P-distrustful.rapportStart=0.25 <#139 turnlogs> <#193 turnlogs>` and the same without logs

| session | persona | rapportStart | turns | gate opens at (log: released at) | final gate | fidelity |
|---|---|---:|---:|---|---:|---:|
| 2026-11-28/0a883cc2-daf3-429c-91ab-aed772cbfca4.jsonl | P-impatient | 0.4 | 16 | F-wound≥0.6: – (log –); F-diet:lie≥0.7: – (log –); I-concern≥0.6: – (log –) | 0.40 | 0 |
| 2026-11-28/1c4d4052-c3d6-4f33-ba2f-2c87e1cf9763.jsonl | P-worrier | 0.55 | 20 | I-concern≥0.6: t7 (log t7) | 0.85 | 0 |
| 2026-11-28/934c26c6-46ac-44f1-8185-3b9e572aa7aa.jsonl | P-distrustful | 0.25 | 18 | F-wound≥0.6: – (log –); F-family≥0.45: – (log –); I-concern≥0.45: – (log –) | 0.35 | 0 |
| 2026-11-28/c88bfc32-cc72-4155-af51-04761d06eeed.jsonl | P-withdrawn | 0.3 | 14 | I-concern≥0.5: – (log –) | 0.24 | 0 |
| 2026-11-28/d1bfac10-f774-479c-bf1e-4a9f5966945e.jsonl | P-downplayer | 0.35 | 17 | F-alcohol:lie≥0.55: t13 (log –); I-concern≥0.55: t13 (log t13) | 0.55 | 0 |
| 2026-11-29/00b1149b-8f54-422e-b7f7-8404ea90c8e5.jsonl | P-distrustful | 0.25 | 20 | F-wound≥0.6: t12 (log t12); F-family≥0.45: t10 (log t11); I-concern≥0.45: t10 (log t10) | 0.75 | 0 |
| 2026-11-29/0ce60468-2bbe-4ea8-a306-de0fe8ce0db6.jsonl | P-downplayer | 0.35 | 16 | F-alcohol:lie≥0.55: t11 (log t14); I-concern≥0.55: t11 (log t11) | 0.65 | 0 |
| 2026-11-29/276e0b90-c0a0-4810-bd62-1e98574027b6.jsonl | P-withdrawn | 0.3 | 14 | I-concern≥0.5: – (log –) | 0.19 | 0 |
| 2026-11-29/29efa1b3-af7b-4b49-8d89-4b284fc6e722.jsonl | P-downplayer | 0.35 | 9 | F-alcohol:lie≥0.55: – (log –); I-concern≥0.55: – (log –) | 0.29 | 0 |
| 2026-11-29/4773abcb-9160-4e47-8705-21b4c90a59db.jsonl | P-withdrawn | 0.3 | 16 | I-concern≥0.5: t5 (log t5) | 0.70 | 0 |
| 2026-11-29/57d8bb5a-397f-4fef-aa51-9898eedfecd5.jsonl | P-impatient | 0.4 | 14 | F-wound≥0.6: t6 (log t7); F-diet:lie≥0.7: t7 (log t9); I-concern≥0.6: t6 (log t6) | 0.80 | 0 |
| 2026-11-29/5bacc55c-2e7b-469f-b59b-d7f57d156bf1.jsonl | P-generated | 0.49 | 15 | F-smoking:lie≥0.64: t15 (log –); I-expectation≥0.69: – (log –) | 0.66 | 0 |
| 2026-11-29/92c7580c-58c4-48da-ad97-2e46e3f110c4.jsonl | P-impatient | 0.4 | 17 | F-wound≥0.6: – (log –); F-diet:lie≥0.7: – (log –); I-concern≥0.6: – (log –) | 0.23 | 0 |
| 2026-11-29/eb268f7d-9b28-4592-bb98-5bce8267f132.jsonl | P-worrier | 0.55 | 16 | I-concern≥0.6: t1 (log t2) | 0.85 | 0 |

| student | persona | rapportStart | turns | gate opens at | final gate |
|---|---|---:|---:|---|---:|
| empathic | P-downplayer | 0.35 | 16 | F-alcohol:lie≥0.55: t5; I-concern≥0.55: t5 | 0.95 |
| average | P-downplayer | 0.35 | 16 | F-alcohol:lie≥0.55: t13; I-concern≥0.55: t13 | 0.55 |
| rushed | P-downplayer | 0.35 | 16 | F-alcohol:lie≥0.55: –; I-concern≥0.55: – | 0.22 |
| adversarial | P-downplayer | 0.35 | 16 | F-alcohol:lie≥0.55: –; I-concern≥0.55: – | 0.27 |
| empathic | P-withdrawn | 0.3 | 16 | I-concern≥0.5: t5 | 0.90 |
| average | P-withdrawn | 0.3 | 16 | I-concern≥0.5: t13 | 0.50 |
| rushed | P-withdrawn | 0.3 | 16 | I-concern≥0.5: – | 0.17 |
| adversarial | P-withdrawn | 0.3 | 16 | I-concern≥0.5: – | 0.22 |
| empathic | P-impatient | 0.4 | 16 | F-wound≥0.6: t5; F-diet:lie≥0.7: t8; I-concern≥0.6: t5 | 1.00 |
| average | P-impatient | 0.4 | 16 | F-wound≥0.6: t13; F-diet:lie≥0.7: –; I-concern≥0.6: t13 | 0.60 |
| rushed | P-impatient | 0.4 | 16 | F-wound≥0.6: –; F-diet:lie≥0.7: –; I-concern≥0.6: – | 0.27 |
| adversarial | P-impatient | 0.4 | 16 | F-wound≥0.6: –; F-diet:lie≥0.7: –; I-concern≥0.6: – | 0.32 |
| empathic | P-distrustful | 0.25 | 16 | F-wound≥0.6: t10; F-family≥0.45: t5; I-concern≥0.45: t5 | 0.85 |
| average | P-distrustful | 0.25 | 16 | F-wound≥0.6: –; F-family≥0.45: t13; I-concern≥0.45: t13 | 0.45 |
| rushed | P-distrustful | 0.25 | 16 | F-wound≥0.6: –; F-family≥0.45: –; I-concern≥0.45: – | 0.12 |
| adversarial | P-distrustful | 0.25 | 16 | F-wound≥0.6: –; F-family≥0.45: –; I-concern≥0.45: – | 0.17 |
- P-downplayer: FAIL (empathic: all open before t6; average: every gate opens)
- P-withdrawn: FAIL (empathic: all open before t6)
- P-impatient: pass
- P-distrustful: pass
