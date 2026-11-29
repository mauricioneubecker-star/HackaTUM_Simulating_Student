# Latency analysis (T-CM109, D-CM92, D-CM86)

> Source: turn logs 2026-11-28 and 2026-11-29 (gitignored `logs/`), aggregated with
> [`scripts/latency-agg.py`](../../scripts/latency-agg.py) (`python3 scripts/latency-agg.py logs`; prints numbers only, never
> transcripts). Live real-engine sessions only (`ENGINE=real`, `DIRECTOR=llm`, `SPEAKER=llm`, `LLM_MODE=live`).
> Per-run baselines and the table protocol: [`latency-baseline.md`](latency-baseline.md). Target: ~1 s end of speech to first sound
> ([ideas backlog](../vip-design/ideas-backlog.md), research 15).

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
`maxEndpointingMs` (1500 to 4000 ms; `packages/engine/src/persona/presets.ts:63-149`). That is the biggest single hop and the
only one that is a setting rather than a model.

Text chat had no sign of life for those 1.5 s (no typing indicator); voice showed "thinking" only after the endpointing wait.

## 2. The avatar is not measured

`AVATAR` was not in `SWITCH_ALLOWLIST`, so no turn log says whether a run used the avatar. The Anam plugin also stamps
`firstAudio` when audio is sent to Anam, not when it plays (no `waitPlaybackStart`), so avatar sessions understate the real
delay. Every number above is therefore the no-avatar path. T-CM109 adds `AVATAR`, `TURN_DETECTOR` and
`MAX_ENDPOINTING_MS_CAP` to the allowlist (they appear in the session start line from now on); the playback stamp is still open
(post-hackathon list below).

## 3. Strategies

| Strategy | Real or perceived | When | Status |
|---|---|---|---|
| Cap max endpointing (`MAX_ENDPOINTING_MS_CAP=1500`) | real (cuts up to 1.5 to 2.5 s on slow-detector turns; risk: cuts hesitant students) | demo | done (T-CM109); verify with the paid check |
| Thinking / typing state at once | perceived | demo | done (T-CM109): typing dots (text and voice), thinking at end of speech via local active-speaker |
| Filler choice (#85, #213, D-CM101) | perceived | demo | done (T-CM112): the sound follows the topic of the final transcript (sensitive: hesitant, open: thinking, yes/no: quick, stirred patient: emotional, greeting/closing: none), always one when the end-of-turn wait is at least `FILLER_SLOW_MS` (800); clips prepared in parallel before the session starts; the turn log has `filler`; replaces the random 45% rate (D-CM92) |
| Streaming STT | real (~0.1 s final instead of ~1 s) | post-hackathon | needs a streaming provider |
| Faster TTS (first audio ~1 s) | real | post-hackathon | provider choice (ElevenLabs dropped, D-MN3) |
| Speculative speaker (start the reply before the brain is final) | real | post-hackathon | engine change |
| Preemptive generation on interim transcripts | real | post-hackathon | off today: `llmNode` must not be speculative |
| Avatar early filler (blink / nod at end of speech) | perceived | post-hackathon | needs avatar control channel |
| Make the avatar measurable (allowlist done; `waitPlaybackStart` stamp) | measurement | post-hackathon | partly done |

## 4. Proposed paid measurements (need the human's yes each)

| Run | Cost | Purpose |
|---|---|---|
| Avatar A/B (`AVATAR=none` vs `anam`) | ~$0.10 plus 3 Anam minutes | first real avatar delta |
| Endpointing-cap check (`MAX_ENDPOINTING_MS_CAP=1500`) | ~$0.15 | confirm the p50/p90 drop and watch for cut-off turns |
| Venue baseline (#173) | ~$0.15 | per-hop numbers on venue network for the pitch deck |

## 5. The cap in practice

`MAX_ENDPOINTING_MS_CAP` (ms, 500 to 10000, unset = presets unchanged) lowers every persona's `maxEndpointingMs` to at most the
value, never below the persona's own minimum delay. Invalid values warn and apply no cap. Suggested demo value: `1500`. It is
recorded in the turn logs' session switches.

D-CM94: the endpointing floor `ENDPOINT_FLOOR_MS` now defaults to 300 ms and accepts 200 to 5000 (was 500); other fixed waits are Silero `VAD_MIN_SILENCE_MS` 550 and OpenAI STT server VAD 350 ms (`STT_VAD_SILENCE_MS`).
