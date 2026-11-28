# #105 slow-brain pilot: summary (2026-11-28, branch t-cm105-experiment 003f472)

- **Setup:** see `meta.json` and `docs/build/slowbrain-experiment.md`.
- **Scripts:** angina-long-session and angina-detail-recall, each played with Frank (P-downplayer) and Linda (P-worrier), 106 turns per run.
- **Data:** the analysis was free; the folders are `metrics/` and `judge/`. The runs themselves cost $1.793 (BUDGET ACTUALS, 435d43c).
- **Arms:**
  - **A:** baseline: fast brain gpt-5.4-mini with reasoning none, no slow brain. It ran twice (r1, r2), which gives the noise floor.
  - **C1:** slow brain gpt-5.4-mini, reasoning medium.
  - **C2:** slow brain gpt-5.4, reasoning medium.
  - **D:** `SPEAKER_ANTI_REPEAT=on`, no slow brain.
  - **B:** brain latency probe, reasoning none vs low.
- **n = 1 per arm (A: 2), so all results are directional only.**

**Data fix:** the runner's `collectUsageCalls` picked usage files by mtime. Every step after the first also copied the previous step's file, which doubled brain and speaker counts and put slow-brain calls into the A runs. Each run's `usage-calls.ndjson` was replaced with its own usage file, and the metrics were re-run. The mapping is in `meta.json` `dataFix`.

## Results

| arm | labels per long session (Linda "anxious" turns) | anxiety SD | rep4gram | detail recall (blind judge) | fast brain p50 / p95 ms | fallbacks | leaks* | cost per run | judge overall vs A r1 (W/T/L) |
|---|---|---:|---:|---|---|---:|---:|---:|---|
| A r1 | 2.00 (34/35) | 0.017 | 18.6 % | 8/8, 0 contradictions | 935 / 1324 | 1 | 0 | $0.272 | reference |
| A r2 | 2.25 (34/35) | 0.026 | 19.6 % | 7/8, 0 contradictions | 933 / 1217 | 0 | 1 | $0.269 | 4/3/1 (noise floor) |
| D r1 | 2.00 (34/35) | 0.022 | 13.7 % | 6/8, 0 contradictions | 980 / 1227 | 0 | 2 | $0.272 | 2/2/4 |
| C1 r1 | 2.50 (33/35, 1 sad) | 0.074 | 17.6 % | 8/8, 0 contradictions | 896 / 1265 | 1 | 1 | $0.354 | 6/2/0 |
| C2 r1 | 1.25 (35/35) | 0.062 | 18.6 % | 8/8, 0 contradictions | 962 / 1335 | 0 | 1 | $0.525 | 0/2/6 |
| B probe | – | – | – | – | none 1012 / 1343 vs low 1318 / 1858 (5 vs 20 of 28 over 1200 ms) | 0 | – | $0.103 | – |

- **\*Leaks:** every flagged leak is `leak_suspect:F-duration` at t7, on a turn that correctly released F-relief. The two lay texts overlap, so this is a monitor false positive and there are 0 real leaks.
- **Fallbacks:** all are `brain_error:schema:analysis.acts`.
- **Slow brain:** 44 calls, 0 errors, and 44/44 plans applied 2 turns after the call started.
  - C1 latency p50/p95 was 2964/3963 ms. Each call used about 1,750 input and 470 output tokens with no caching, $0.075 per run.
  - C2 latency p50/p95 was 6252/9749 ms, $0.244 per run.
  - The leak filter dropped at least one avoid-phrase in 14 of 44 plans, and one note.

### Blind judges
8 Sonnet judges saw 16 pairs, including 4 noise pairs (A r1 vs A r2). Each pair was judged twice, the second time with X and Y swapped, so each arm has 8 verdicts per criterion. W/T/L vs A r1:

| challenger | mood arc | agenda variety | detail consistency | overall |
|---|---|---|---|---|
| A r2 (noise) | 3/5/0 | 5/2/1 | 1/4/3 | 4/3/1 |
| D | 3/4/1 | 4/2/2 | 1/4/3 | 2/2/4 |
| C1 | 6/2/0 | 6/2/0 | 1/7/0 | 6/2/0 |
| C2 | 3/3/2 | 2/5/1 | 0/5/3 | 0/2/6 |

The judges disagree a lot even between the two identical A runs. C1 is the only arm with no loss in 32 verdicts.

**Judge claims checked against the logs:**
- C1, Linda, long session: she ends sad, as the plan's sadness target intended ("I feel quite on my own with it", t34).
- C2, Frank: he returns to the wedding and hospital at t2, t22 and t27–29.
- C2, Linda's job evasion at t21: an engine `rapport_too_low` deflection; the fast brain proposed no F-work release.
- C2, Frank's I-expect release at t2: it came from the fast brain, before the first slow call.

So part of C2's loss is fast-brain variance.

## Verdict per hypothesis
- **C1 adds session quality without hot-path latency:** weak support, low confidence.
  - Net overall +6 vs a noise floor of +3, with no losses.
  - Fast-brain p95 stays inside A's range. The latency outliers come at turns 2–3, before the first slow call.
  - Cost: +$0.021 per session.
- **A stronger slow model (C2) is better:** not supported. Overall 0/2/6 at 3× C1's slow-brain cost.
  - Frank's anxiety target climbed from 0.50 to 0.86, so the downplayer drifts out of persona.
  - The chatty worrier got "short replies" notes.
  - The memory list kept re-feeding the daughter's-wedding ICE item.
- **Mood arc:** mixed. Anxiety and sadness SD are 3× the noise floor, which is expected because the slow brain sets the target. But the labels do not move: Linda is "anxious" in 33–35 of 35 turns in every arm.
- **Repetition:** no visible change for C1 or C2. D cuts rep4gram by 4.9 pp, mostly in Frank's long session, but the judges don't reward it. The slow brain does not beat D, which was the design's bar.
- **Detail recall:** not testable with this script. Every arm is at the ceiling because the re-asks fall inside the 40-turn history window.
- **B (fast brain at reasoning low):** not worth it. It adds 306 / 515 ms at p50 / p95 on the hot path, and rule agreement drops from 100 % to 96 %.

## #120–#122 (corrected per-run data)
- **Brain cache:** 79–82 of 102 calls hit, 64–66 % of input tokens, vs 36/136 in run 1941.
  - Misses are the session warm-up and the history-window block shifts.
  - `brain_early` is logged on 202 of 204 C turns.
- **Speaker cache:** 46–51 of 106 calls hit, 31–37 % of input tokens, vs 0/148. Hits come in runs of about 5 hits then 5 misses, with only 1280–1792 tokens cached.
- **Hygiene:**
  - 0 stray ref markers, `unexpected_ref`, `ref_unknown`, `unknown_id` or `brain_lenient` events.
  - Linda is never "irritated" on re-asks; Frank is.
  - Tics: Linda says "serious" in 5 of 51 replies (1941: 18/64). Frank mentions his wife or Petra in 8 of 51 (1941: 13/72). The scripts differ from 1941, so this comparison is rough.

## Recommendation
Iterate on C1, drop C2, and keep the fast brain at reasoning none. The slow brain stays behind `SLOW_BRAIN`, default off. Before turning it on by default:
1. Clamp the mood target to a band around the persona's baseline, and make the label follow the target.
2. Keep case and ICE content out of the memory list.
3. Fix the usage collector to filter by `ts` ≥ step start.
4. Run a second repetition of C1 + A (about $0.62, needs a paid-run yes), with a recall re-ask after more than 40 turns.

D is free and optional.

## Other findings
- The leak monitor flags F-relief as F-duration (false positive).
- The scenario `meta.json` hardcodes `"issue": "#70"` and ignores `VIP_ISSUE`.
- D r1's speaker had two first-token outliers, 9.6 s and 6.4 s (Frank long session, t1 and t2). They look like API hiccups.

Analysis by an Opus subagent. The coordinator wrote this summary from its report after the subagent harness refused to let the subagent write report files.
