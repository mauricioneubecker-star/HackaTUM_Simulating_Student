# Latency analysis (T-CM109, D-CM92, D-CM86)

> Source: turn logs 2026-11-28 and 2026-11-29 (removed from the repo by D-CM111, still in git history before it), aggregated with
> [`scripts/latency-agg.py`](../../scripts/latency-agg.py) (`python3 scripts/latency-agg.py logs`; prints numbers only, never
> transcripts). Live real-engine sessions only (`ENGINE=real`, `DIRECTOR=llm`, `SPEAKER=llm`, `LLM_MODE=live`).
> Per-run baselines and the table protocol: [`latency-baseline.md`](latency-baseline.md). Target: ~1 s end of speech to first sound
> ([ideas backlog](../vip-design/ideas-backlog.md), research 15).

> **2026-11-29 note:** every number in §1 was measured **before** the end-of-turn changes of the same night: `ENDPOINT_FLOOR_MS` 300 (D-CM94), `MAX_ENDPOINTING_MS_CAP=1000` (D-CM95, not 1500 as suggested below), `VAD_MIN_SILENCE_MS=300` and `STT_VAD_SILENCE_MS=200` (D-CM98), all in `.env.shared`. No re-measurement is committed yet. The 1500 mentions below are kept as history. Overview: [`docs/ARCHITECTURE.md` §3.4](../ARCHITECTURE.md); roadmap: [`docs/FUTURE.md` §1](../FUTURE.md).

## 1. Measured per hop (ms)

| Hop | p50 | p90 | Source field |
|---|---|---|---|
| Spoken voice, t0 (end of speech) to first audio | 4572 | 5779 | `latency.firstAudioMs` (voice turns) |
| Endpointing (end-of-turn wait) | 1328 | 3000 | `latency.endpointingMs` |
| STT final | 1001 | n/a | `latency.sttMs` |
| Brain (Director) | 931 | n/a | `latency.brainMs` |
| Speaker first sentence | 654 | n/a | `latency.firstSentenceMs` |
| TTS first audio | 1054 | n/a | `latency.ttsFirstAudioMs` |
| Text chat, request to first text delta | 1545 | n/a | `latency.firstAudioMs` (text turns; first delta) |

Endpointing: on 46% of turns the text turn detector says "not finished", so LiveKit waits the persona's full
`maxEndpointingMs` (1500 to 4000 ms uncapped; the demo cap now limits them to 1000 ms; `packages/engine/src/persona/presets.ts:63-149`). That is the biggest single hop and the
only one that is a setting rather than a model.

Text chat had no sign of life for those 1.5 s (no typing indicator); voice showed "thinking" only after the endpointing wait.

## 2. The avatar is not measured

`AVATAR` was not in `SWITCH_ALLOWLIST`, so no turn log says whether a run used the avatar. The Anam plugin also stamps
`firstAudio` when audio is sent to Anam, not when it plays (no `waitPlaybackStart`), so avatar sessions understate the real
delay. Every number above is therefore the no-avatar path. T-CM109 adds `AVATAR`, `TURN_DETECTOR` and
`MAX_ENDPOINTING_MS_CAP` to the allowlist (they appear in the session start line from now on); the playback stamp is still open
(post-hackathon rows of the §3 table).

## 3. Strategies

| Strategy | Real or perceived | When | Status |
|---|---|---|---|
| Cap max endpointing (`MAX_ENDPOINTING_MS_CAP=1500`, *now 1000 per D-CM95*) | real (cuts up to 1.5 to 2.5 s on slow-detector turns; risk: cuts hesitant students) | demo | done (T-CM109); verify with the paid check |
| Lower end-of-turn floor and VAD silences (`ENDPOINT_FLOOR_MS` 300, `VAD_MIN_SILENCE_MS=300`, `STT_VAD_SILENCE_MS=200`) | real (~250 ms less wait per turn from VAD alone, per D-CM98; risk: more mid-question cut-offs) | demo | done (D-CM94, D-CM98) |
| Thinking / typing state at once | perceived | demo | done (T-CM109): typing dots (text and voice), thinking at end of speech via local active-speaker |
| Filler choice (#85, #213, D-CM101) | perceived | demo | done (T-CM112): the sound follows the topic of the final transcript (sensitive: hesitant, open: thinking, yes/no: quick, stirred patient: emotional, greeting/closing: none), always one when the end-of-turn wait is at least `FILLER_SLOW_MS` (800); clips prepared in parallel before the session starts; the turn log has `filler`; replaces the random 45% rate (D-CM92); *offline eval: [`filler-eval.md`](filler-eval.md), fixes in D-CM105 / b03b5f6 (`FILLER_SLOW_MS` 1500, baseline-relative mood, no filler on social turns, max 2 in a row)* |
| Streaming STT | real (~0.1 s final instead of ~1 s) | post-hackathon | needs a streaming provider |
| Faster TTS (first audio ~1 s) | real | post-hackathon | provider choice (ElevenLabs dropped, D-MN3) |
| Speculative speaker (start the reply before the brain is final) | real | post-hackathon | engine change *(#218 / D-CM113: built behind `SPECULATIVE_SPEAKER=on`, default off; offline hit-rate estimate in §6; live A/B pending (needs a human yes))* |
| Preemptive generation on interim transcripts | real | post-hackathon | off today: `llmNode` must not be speculative |
| Avatar early filler (blink / nod at end of speech) | perceived | post-hackathon | needs avatar control channel |
| Make the avatar measurable (allowlist done; `waitPlaybackStart` stamp) | measurement | post-hackathon | partly done |

## 4. Proposed paid measurements (need the human's yes each)

| Run | Cost | Purpose |
|---|---|---|
| Avatar A/B (`AVATAR=none` vs `anam`) | ~$0.10 plus 3 Anam minutes | first real avatar delta |
| Endpointing-cap check (`MAX_ENDPOINTING_MS_CAP=1500`; *should now measure the 1000 demo setting with the D-CM98 VAD values*) | ~$0.15 | confirm the p50/p90 drop and watch for cut-off turns |
| Venue baseline (#173) | ~$0.15 | per-hop numbers on venue network for the pitch deck |

## 5. The cap in practice

`MAX_ENDPOINTING_MS_CAP` (ms, 500 to 10000, unset = presets unchanged) lowers every persona's `maxEndpointingMs` to at most the
value, never below the persona's own minimum delay. Invalid values warn and apply no cap. Suggested demo value: `1500` *(superseded, kept: the demo value is 1000, D-CM95)*. It is
recorded in the turn logs' session switches.

D-CM94: the endpointing floor `ENDPOINT_FLOOR_MS` now defaults to 300 ms and accepts 200 to 5000 (was 500); other fixed waits are Silero `VAD_MIN_SILENCE_MS` 550 and OpenAI STT server VAD 350 ms (`STT_VAD_SILENCE_MS`). *(Those are the code / plugin defaults; D-CM98 sets 300 and 200 in `.env.shared`.)*

## 6. Speculative speaker: offline agreement replay (#218, T-CM114)

How often would the speaker request built from the **rule** Director's plan equal the one built from the brain's guarded plan?
That is the hit rate of the speculative speaker (start the speaker on the rule plan while the brain runs; keep the text only on
equality). Measured offline and free with [`scripts/spec-agreement.ts`](../../scripts/spec-agreement.ts)
(`npx tsx scripts/spec-agreement.ts`, default inputs `docs/build/benchmark-runs/` and `logs/scenarios/`; counts only, never
transcripts): every tracked brain session is replayed along its logged path, today's rule Director plans each logged
utterance, and the plan is compared field by field with the logged brain plan (ICE via heard ICE, orders via the `order:*`
events, affect via the rendered affect lines after the cue step). Copies of a session in two folders count once (eval runs
reuse fixed session ids, so the key includes the dialogue). Run 2026-11-29 on branch `t-cm114-brain-speaker-overlap`:

Sessions: 99 (skipped: 0); compared brain turns: 1523.

| Rule plan vs logged brain plan | Turns | Share |
|---|---|---|
| Releases equal (id + stage) | 1254 | 82% |
| … of which both release nothing | 642 | 42% |
| Deflections equal | 1336 | 88% |
| ICE equal (heard ICE as proxy) | 1429 | 94% |
| End equal | 1500 | 98% |
| Orders equal | 1522 | 100% |
| Affect lines equal | 1165 | 76% |
| No non-neutral brain direction | 1364 | 90% |
| Content equal (releases + deflections + ICE) | 1082 | 71% |
| **Hit, neutral direction ignored (recommended)** | 781 | 51% |
| Hit, strict (any kept direction misses) | 510 | 33% |
| Hit if affect lines were ignored too (upper bound) | 973 | 64% |

| Run folder | Brain turns | Hit, neutral ignored | Hit, strict |
|---|---|---|---|
| 2026-11-28-1535_voice-demo_5c93065 | 21 | 38% | 38% |
| 2026-11-28-1604_text-scenarios-llm_3a6f473 | 115 | 43% | 43% |
| 2026-11-28-1640_text-scenarios-llm-after71_cd69064 | 110 | 56% | 56% |
| 2026-11-28-1734_text-scenarios-llm-after80_65bfe1e | 114 | 54% | 54% |
| 2026-11-28-1851_text-scenarios-llm-brain-ctx_5abc6d9 | 136 | 49% | 21% |
| 2026-11-28-1941_text-scenarios-llm-fixes_bb8a5ab | 136 | 52% | 26% |
| 2026-11-28-2259_claude-students_eef9b96 | 98 | 24% | 16% |
| 2026-11-29-0107_calibration_164fec6 | 158 | 22% | 3% |
| 2026-11-29-0441_showcase-text_eddad83 | 24 | 21% | 13% |
| 2026-11-28-2323_lie-check-a | 35 | 60% | 26% |
| 2026-11-28-2324_lie-check-b | 68 | 62% | 12% |
| sb-A-r1 | 101 | 74% | 49% |
| sb-A-r2 | 102 | 68% | 48% |
| sb-C1-r1 | 101 | 64% | 47% |
| sb-C2-r1 | 102 | 59% | 37% |
| sb-D-r1 | 102 | 66% | 41% |

Reading: the overall 51% (neutral direction ignored) and 33% (strict) sit at the low end of the plan's estimate (52 to 74% /
26 to 49%, from a first draft of this replay without de-duplication). **The newest runs, with free-phrasing students and the current
prompts (claude-students, calibration, showcase), agree on only 21 to 24% (3 to 16% strict)**: the brain and the rule plan
differ there mostly in deflections, releases and the affect lines. The breaker (speculation off in a session when fewer than
3 of the last 8 speculated turns hit) bounds the cost on such sessions; the live hit rate is unverified until the paid A/B
(checkpoint 5 of #218).

