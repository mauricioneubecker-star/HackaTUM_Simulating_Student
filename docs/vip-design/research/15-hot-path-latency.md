# 15 · Hot-path latency: budget, brain cost, and what to do about it

Research date: 2026-11-28. Method: web search plus fetches of primary pages (OpenAI docs, Artificial Analysis (AA), LiveKit docs and forum, Hugging Face blog) and a read of the installed `@livekit/agents` 1.11.0 and `@livekit/agents-plugin-openai` sources. **No paid API call was made.** Nothing below is a measurement of our stack; the probe in §6 is.

Evidence tags: **[3P]** measured by a third party (method known), **[3P?]** third-party number with unclear method, **[V]** vendor-stated, **[A]** anecdotal (forum post, single run), **[L]** read from the installed source code, **[U]** unverified or my estimate. Reports 05, 06 and 13 are not repeated; where this report changes one of their numbers, it says so.

## 1. Summary

- **1.3 s (H-10) is not reachable at p50 with this stack, with or without the brain.** Third-party end-to-end numbers for a LiveKit cascade are 1.4 s p50 with a tiny local LLM [3P, HF playbook] and 1.83 s with a hosted LLM (EOT 0.59 + LLM first token 0.85 + TTS first byte 0.38) [A, LiveKit forum]. Our stack has a slower STT path (OpenAI, not Flux or Nova-3) and TTS (`gpt-4o-mini-tts`, 380 ms first byte [3P?]).
- **Expected end-to-end p50 (student stops to first patient audio), my estimate [U] built from the measured parts in §2:**
  - **Rules only, no brain (`DIRECTOR=rules`):** about **1.9 s** (range 1.6–2.3 s), p95 about 3 s.
  - **Brain in series as designed (full JSON, then actor):** about **3.0 s** (range 2.6–3.6 s), p95 about 4.5 s. This is +1.0–1.5 s, not the +0.4–0.8 s in README §2 and T-CM11. The 1500 ms `BRAIN_TIMEOUT_MS` sits right on the brain's p50, so expect a fallback on a large share of turns. Each fallback pays the whole timeout and then uses the rules result anyway.
  - **Brain with the Stage 1 cuts in §5 (small schema, `reasoning none`, resolve on the needed prefix, warm connection, speculative actor):** about **2.2–2.5 s**.
  - Suggested restatement of H-10 for the pitch and the plan: "**≤ 2.0 s p50 without brain, ≤ 2.5 s with brain; 1.3 s only with a streaming STT and a streaming TTS**", to be confirmed by the probe.
- **Four findings that change the plan, none of them in reports 05/06/13:**
  1. **GPT-6 Luna defaults to `reasoning_effort: medium`** [V: model page]. AA first-token time for Luna: none 0.74 s, low 1.59 s, medium 5.28 s, high 6.69 s [3P, AA, 10k-token workload]. If we forget to send `none`, the brain and the actor are 5+ s. `LlmRequest` has no reasoning field today (`packages/shared/src/runtime.ts` l. 514–520).
  2. **Several models named in our docs are being retired.** `gpt-5-nano` and `gpt-5-mini` shut down **2026-12-11**; `gpt-4.1-nano` (2026-10-23, already past), `gpt-4.1` and `gpt-4.1-mini` on 2027-01-14; `gpt-4o-mini-tts` 2027-01-06; `gpt-4o-transcribe` 2027-02-26 [V: OpenAI deprecations page]. Fine for a weekend demo, but the probe must use live models: `gpt-6-luna`, `gpt-6.1-terra`.
  3. **The brain's JSON order and size matter more than its model.** The actor only needs the plan, so the brain can resolve as soon as the decision fields are complete. Dropping `reason` and `appraisal` from the hot path removes an estimated 50–80 output tokens.
  4. **LiveKit Agents 1.11 turns preemptive generation on by default** [L: `defaultPreemptiveGenerationOptions.enabled = true`], and starts it on the final or "preflight" transcript, before end-of-turn is confirmed. T-CM4 §"keep it off" is right for now; the explicit `enabled: false` must be in our session options.
- **Top recommendations:** (1) send `reasoning none` explicitly and pick the model by probe (Luna, Terra, optionally fast mode); (2) reorder and trim the brain JSON and resolve on the prefix, inside `createBrain` (no interface change); (3) hold the actor's first sentence behind a speculative start on the rule plan, and measure the plan-agreement rate before building it. Warm the connection and the prompt cache at turn start.

## 2. Budget table: one turn, student stops to first patient audio

Our path: LiveKit VAD + turn detector → OpenAI STT → rules (≤ 30 ms) → brain (full JSON) → guard → actor (stream, first sentence ≤ 8 words) → sentence tokenizer → `gpt-4o-mini-tts` (non-streaming per sentence, audio chunks stream back) → WebRTC.

| # | Hop | p50 | p95 | Evidence and notes |
|---|---|---|---|---|
| 1 | End of speech to "turn is over and final transcript in hand" (VAD silence + turn detector + STT finalisation) | 0.55–0.6 s with a fast streaming STT; **0.8–1.0 s estimated for us** | 0.9 s fast STT; ~1.4 s est. for us | 554 / 858 ms (p50 / p95, Deepgram Nova-3) [3P, HF playbook, 36 turns]; 588 ms of which 534 ms is STT final [A, LiveKit forum]. LiveKit staff: the turn detector and `min_delay` control only ~55 ms of it; the rest is waiting for the STT final [A]. `audio turn detector` defaults to `min_delay` 0.3 s, `max_delay` 2.5 s [V: LiveKit docs]. Our personas run 300–900 ms (R7: floor 500 ms). |
| 1a | ...STT part for OpenAI | **not found** | **not found** | AA's June 2026 streaming benchmark: time from end of speech to first final transcript: Deepgram Flux 0.02 s, Nova-3 0.06 s, ElevenLabs Scribe v2 Realtime 0.14 s, Cartesia Ink-2 0.09–0.21 s [3P, AA]. OpenAI's values are in a chart only; the text has none. OpenAI itself says `gpt-4o-transcribe` is for non-streaming accuracy and points to `gpt-realtime-whisper` / `gpt-live-transcribe` for low latency [V]. |
| 1b | ...what our plugin does with `gpt-4o-transcribe` | | | [L] `@livekit/agents-plugin-openai` opens a realtime transcription session with OpenAI **server VAD, `silence_duration_ms: 350`**, because the model is not "realtime-only". So OpenAI commits after 350 ms of silence and then transcribes. Whether `gpt-4o-transcribe` emits useful interim deltas there is unclear (a forum post says it is not supported in realtime mode [A]). The probe measures it. |
| 2 | Rule analyzer | ≤ 0.03 s | | Design figure (README §2). |
| 3 | **Brain, full JSON** (~1–2k-token prompt, ~150-token structured output) | **1.0–1.5 s** [U] | **2.5 s+** [U] | Luna `none`: first token 0.74 s at a 10k-token workload [3P, AA, one source, average over 5 days, no p95]; expect ~0.4–0.6 s at 1–2k tokens [U]. Output speed for Luna: not found; at 100–200 tokens/s, 150 tokens add 0.75–1.5 s [U]. Terra: 1.83 s first token, ~91 tokens/s [3P?, a price site quoting AA; AA's own page shows none]. Hosted small-model first token in a LiveKit agent: 0.85 s [A]; 0.57 s p50 / 2.2 s p95 for a 3B local model [3P, HF]. Structured outputs: first call with a new schema is slow (typically < 10 s, up to 1 min), cached afterwards [V, 2024 launch notes]; some report a steady overhead [A]. |
| 4 | Guard + plan | ≤ 0.02 s | | Design figure. |
| 5 | **Actor first token, then first sentence** (~2k tokens incl. 40-turn history) | **0.6–0.8 s** [U] | **1.5 s** [U] | Same model class as the brain. First sentence ≤ 8 words ≈ 10–12 tokens: +0.1 s. |
| 6 | **TTS first audio** (`gpt-4o-mini-tts`, one short sentence) | **0.4–0.5 s** | **0.8 s** [U] | 380 ms streaming first byte, US-East origin, 40-char prompt, 50 calls [3P?, Codesota, Apr 2026]. Other stacks: 0.38 s [A, LiveKit forum], 243 / 296 ms p50 / p95 for a local TTS [3P, HF]. `wav` or `pcm` is fastest (no decoding) [V]. The Speech API streams audio chunks over HTTP; "non-streaming" in LiveKit only means the text is sent whole per sentence [V; L `streaming: false`]. |
| 7 | WebRTC to the browser, playout | 0.05–0.15 s | | [U]. |
| | **Total, rules only** | **~1.9 s** | ~3 s | 0.9 + 0.03 + 0.7 + 0.45 + 0.1 |
| | **Total, brain in series** | **~3.0 s** | ~4.5 s | + brain 1.2 |
| | Reference points | 1.39 s p50 / 3.38 s p95 [3P, HF, small local LLM]; 1.83 s [A, LiveKit forum] | | |
| | OpenAI Realtime, first sound | **1.02 s p50** [3P?, Speko via gradually.ai, 2026-10-28, method not stated]; GPT-Realtime-2 audio generation 1.12 s (minimal effort) to 2.33 s (high) [3P?, DeepLearning.AI]; "p95 down at least 25%" in 2.1 [V] | | Pipeline A is not faster once gated: the brain (≥ 1 s) must finish before `response.create`, so A-gated ≈ 0.9 (VAD/STT inside the model, ~0.4) + 1.2 + ~1.0 ≈ 2.5 s [U]. Only ungated A reaches ~1.0–1.4 s, and that gives up the leak guard (report 13 §3.4). |

Changes to earlier numbers: report 05's "fast-model TTFT 0.35–0.6 s" [unverified] and report 06's "0.8–1.3 s time to first audio" are optimistic for our stack. The measured parts say first token ~0.6–0.85 s, TTS first byte ~0.4 s, end of turn ~0.55–0.6 s even with a fast STT. The only way to get near 1.3 s is a streaming STT with ~0.1 s final (Flux, Nova-3, Scribe) and a ~0.1 s TTS (ElevenLabs Flash, 75 ms [3P?, Codesota]); that is T-CM9 / Stage 2.

## 3. Brain cost: techniques

Brain = one structured-output call, actor waits for the full JSON (README §2, T-CM11 S1.4). Savings are per turn at p50 and are estimates [U] unless stated.

| # | Technique | Expected saving | Risk / cost | Evidence |
|---|---|---|---|---|
| T1 | **`reasoning none`, small model, explicit** | **−4 s or more vs. Luna's default (medium)**; none vs low: −0.85 s first token | Request field missing in `LlmRequest`. `gpt-5.4-mini` is not deprecated but its `none` support is unchecked. | [3P, AA] Luna none 0.74 / low 1.59 / medium 5.28 s. [V] Luna default `medium`; Luna and Terra accept `none`; Astra and Sol do not. |
| T2 | **Fast mode** (`service_tier: "fast"`, formerly "priority") | Up to 2.5× faster output claimed for GPT-5.6 Sol [V]; **unknown for Luna and Terra** | 2× price on Sol; may silently downgrade (`service_tier: "default"` in the response). Luna is cheap enough to test. | [V] OpenAI fast-mode page. No Luna/Terra multiplier found. |
| T3 | **Prompt caching, prefix order** | Saves input processing; OpenAI promises "faster", not a number, and "does not guarantee" lower latency [V]. Plausible −0.1–0.3 s on a 2k prompt [U] | Prefix must match exactly: case file + persona + rules + schema first, turn data last (already in T-CM11). The schema is part of the cached prefix, so changing it breaks the match. Minimum 1,024 tokens. Cache TTL 30 min default on GPT-5.6+ models. Keep the actor's history append-only so its prefix also hits. | [V] OpenAI prompt-caching page: cached reads 0.1× price; `prompt_cache_key` optional on 5.6+. Log `usage.input_tokens_details.cached_tokens`. |
| T4 | **Field order + streaming partial-JSON parse; resolve when the decision fields are complete** | Removes the tail: `reason` (~30–50 tokens) and `appraisal` (~20–30) → −0.3–0.6 s at 100–200 tokens/s | Guard needs `analysis.topics` (with evidence) to approve releases, so `analysis` must come first, then `releases`, `iceReleases`, `deflections`, `lie`, `direction`, `end`. `appraisal` moves behind them and applies one turn late, or is dropped from the hot path. `reason` becomes log-only or is dropped. Partial JSON can be wrong until a key closes: act only on closed keys. | openai-node `chat.completions.stream()` + `zodResponseFormat` emits `content.delta` with `snapshot` and a partial-parsed `parsed` [A: community example, source `partialParse` in `ChatCompletionStream.ts`]. Our `LlmClient.stream()` already yields text deltas, so any partial-JSON parser also works. |
| T5 | **Smaller output** | ~0.5–1 s per 100 tokens saved | `evidence` spans are required by R2: cap at ≤ 6 words. Fewer fields = less audit data (put it in the offline T-CM7 replay instead). | Target ≤ 60–80 tokens. |
| T6 | **Speculative actor on the rule plan, in parallel with the brain**; hold the actor's first sentence until the brain's guarded plan is known; same plan → release it, different plan → cancel and restart | If the plans agree: saves about the actor's first-sentence time, **−0.7 s** (hot path becomes max(brain, actor) instead of the sum). If they differ: no worse than serial | Hit rate unknown: `direction` / appraisal differences will often make the plans differ, unless the comparison ignores `direction` and keeps only the release set (then tone may lag). Cost: a second actor call on misses. Not a leak risk: the rule plan only contains rule-allowed releases, and the first sentence is held until the verdict. Needs the engine to expose "rule plan now, brain plan later". | Logic only; no source. **Measure the agreement rate offline first** (§6, P6, free once brain outputs are logged). |
| T7 | **Brain on interim / preflight transcripts** | Up to the endpointing wait, 0.3–0.5 s, when the interim equals the final | The utterance can change; rerun on mismatch (LiveKit already compares `transcriptsEquivalent`); up to 3 retries per turn; multiplies brain calls and cost; OpenAI STT gives interim text only on the realtime path | [L] preflight and final transcripts trigger `onPreemptiveGeneration`. Stage 2 (README §9 already lists it). |
| T8 | **Predicted outputs** | Small: the JSON is mostly novel | Chat Completions only, model-dependent; compatibility with structured outputs not confirmed | [V] latency-optimisation page; no more found. Ignore. |
| T9 | **Merge brain and actor into one call** (structured prefix, then the spoken text) | −0.5–0.7 s (one first token and one round trip less) | **Why we decided against it still holds:** the merged call must see the whole case, so the actor is no longer closed-world, and the guard can only cut the stream after the model has "seen" the truth (report 13 R1, §2.1). A guard abort after the prefix means a restart anyway. | Design reason (D-CM16), not latency data. |
| T10 | **Warm connection + warm prompt cache** | Saves a TCP + TLS handshake (about 2 round trips, 100–250 ms from the EU to a US endpoint [U]) when the HTTP pool dropped the connection between turns; also pays the schema compile once | openai-node v6 uses `fetch`; Node's built-in client closes idle sockets after about 4 s (from memory, **verify**), shorter than a typical gap between turns. Fix: a custom `undici` `Agent` with `keepAliveTimeout` ~60 s passed via `fetchOptions.dispatcher`; plus a `max_tokens: 1` call with the brain prefix at session start and when the student starts speaking (cost ≈ $0.0002 per call on Luna). | [U] mechanism; [V] OpenAI notes WebSocket reuse only for multi-step agent loops. |
| T11 | **Regional endpoint** (`eu.api.openai.com`) | **Unknown; no measurement found** | +10% price for models released after 2026-03-05; Luna, Terra, Sol support EU residency [V: data-residency page]. It is a compliance feature, not a speed feature. What matters is **where the agent process runs relative to OpenAI**: test it. | [V] docs; no latency data. |
| T12 | **Smaller actor history and context** | TTFT rises with conversation length | 40 turns (README) may be more than needed; cap the actor at 16–20 turns for latency, keep the brain's own compact state | [3P, HF] advice; [U] size. |
| T13 | Filler audio / "hmm, well..." | Hides 0.5–1 s | **Team decided against it for now.** Not evaluated here. | Decision. |

## 4. What fits LiveKit Agents Node 1.11 and our `llmNode` design

| Technique | Fit | Where it lands | Big rewrite? |
|---|---|---|---|
| T1 reasoning `none`, T2 fast mode | **Fits** | additive fields on `LlmRequest` (`reasoning?`, `serviceTier?`) in `packages/shared/src/runtime.ts`; mapped in T-CM3 `createLlmClient`; set per call in `createBrain` and the Speaker | No |
| T3 caching, T12 history cap | **Fits** | prompt builders in T-CM11 S1.2 and T-CM3 S1.4b; log `cached_tokens` through `LlmStreamItem` usage | No |
| T4 partial JSON, T5 trimmed schema | **Fits** | inside `createBrain` (`packages/engine/src/brain/`): consume `LlmClient.stream()`, resolve `decide()` when the last needed key closes, abort the stream. `LlmDirector.decide` stays `Promise<BrainDecision>`. Optional fields `appraisal?` and `reason?` already exist in the type. Guard must accept a decision without them | No, a few hours inside T-CM11 S1.1/S1.3 |
| T10 keep-alive, warm-up | **Fits** | `createLlmClient` (dispatcher) and one warm-up call from `PatientAgent` on `user_state_changed` (speaking) via an Encounter hook; no engine change | No |
| T6 speculative actor | **Fits with moderate work** | `llmNode` already returns a `ReadableStream` whose `cancel()` aborts the turn; the hold-and-compare logic belongs in the Encounter/engine (`encounter.turn`): start rule plan + actor, await brain, compare, release or cancel. Needs `engine.respond` to be side-effect-free until `commit` (it already commits only after playback, but T-CM4 notes an "autocommit" path: check) | Medium (engine owner T-CM2, 0.5–1 day) |
| T7 interim transcripts, LiveKit `preemptiveGeneration` | **Poor fit now** | LiveKit would call `llmNode` once per attempt (up to `maxRetries` 3) and discard on mismatch; each call hits `encounter.turn` and the brain. Only viable after `llmNode` is idempotent/pure and the OpenAI STT emits preflight transcripts [U]. T-CM4's rule stays: pass `preemptiveGeneration: { enabled: false }` explicitly, because the 1.11 default is `true` [L] | Stage 2 |
| Switch STT to a faster model | **Fits** (provider module `SttFactory`) | `gpt-realtime-whisper` (the Node plugin's default since 1.4.1 [A/L]) and `gpt-live-transcribe` with `delay: minimal` [V] are in the installed plugin; both need a VAD [L]. Deepgram or ElevenLabs Scribe need another plugin and key | No (T-CM4 §S1.2 "STT model comparison") |
| T9 merge, T8 predicted outputs | Do not | | |

## 5. Ranked recommendations

### Change now (Stage 1)

| Rank | What | Where it lands | Why | Effort |
|---|---|---|---|---|
| **L1** | Send `reasoning none` on every brain and actor call; add `reasoning?` and `serviceTier?` to `LlmRequest`. Use `gpt-6-luna` (none) as the first brain and actor candidate and `gpt-6.1-terra` (none) as the second. Do not use the deprecated `gpt-5-nano/-mini`, `gpt-4.1*`; replace the `gpt-4.1-mini` placeholder in T-CM4 | `runtime.ts` (additive, announce in MESSAGES), T-CM3 `createLlmClient`, T-CM4 note l. 289, README §6 `BRAIN_MODEL` | Luna defaults to `medium` = 5 s first token [3P, V]. Retirement dates [V]. | 0.5 h |
| **L2** | Reorder and trim the brain JSON (`analysis`, `releases`, `iceReleases`, `deflections`, `lie`, `direction`, `end` first; `appraisal` last; `reason` log-only or removed; evidence ≤ 6 words); `createBrain` resolves on the last needed key (T4, T5). Target ≤ 80 output tokens | T-CM11 S1.1 schema, S1.3 `createBrain`; guard accepts missing `appraisal` (T-CM2 S1.2c) | Estimated −0.3–0.6 s, no interface change | 3–4 h |
| **L3** | Warm connection (`undici` `keepAliveTimeout` ~60 s) and warm cache: one tiny call per session start and at "student starts speaking" | `createLlmClient`; Agent hook (T-CM4 S1.4) | Saves a handshake per turn when the pool was idle (verify the 4 s default) | 1 h |
| **L4** | Log per-stage timings on every `TurnLogLine`: `sttFinalMs`, `brainFirstKeyMs`, `brainTotalMs`, `brainFallback`, `cachedTokens`, `actorTtftMs`, `firstSentenceMs`, `ttsFirstAudioMs`, `firstAudioMs` | T-CM4 S1.4 `latencyFrom(events)`, `TurnLogLine` (additive) | The probe in §6 and every later decision need these numbers; the budget is otherwise unverifiable | 1 h |
| **L5** | Explicit `preemptiveGeneration: { enabled: false }` and a unit assertion that the session options contain it | T-CM4 S1.4 test (already lists the assertion) | 1.11 default is on [L] | 5 min |
| **L6** | Treat `BRAIN_TIMEOUT_MS` as a hot-path deadline, not a safety net: a brain that finishes after ~1.0 s costs more than a fallback. Provisional 1000–1200 ms; set from the probe (use about the p85 of `brainFirstKeyMs`). On timeout, use the rule plan now and keep the late brain result for the next turn's state (tone/appraisal only, never releases) | README §6, T-CM11 abort rule | A 1500 ms deadline at a 1.0–1.5 s p50 burns the full wait on many turns | 0.5 h to set, the "late result" part is Stage 2 |
| **L7** | Restate H-10 in README / pitch as "≤ 2.0 s without brain, ≤ 2.5 s with brain; 1.3 s needs streaming STT + TTS" until the probe says otherwise | README §1, §9; pitch hygiene (R8) | Avoid claiming a number the stack does not reach | 10 min |

### Measure first (the probe in §6 decides)

| # | Measure | Decision rule (proposal) |
|---|---|---|
| M1 | Brain: Luna vs Terra, `none`, default vs fast mode, full vs trimmed schema | Pick the model with the best p90 of `brainFirstKeyMs` that keeps release precision acceptable on the gold set (R3). If p50 first-key ≤ 0.7 s: keep serial. If > 0.7 s: build T6 |
| M2 | STT: `gpt-4o-transcribe` (as wired) vs `gpt-realtime-whisper` vs `gpt-live-transcribe` (`delay minimal`), end of speech to final | Choose the lowest p50 whose WER on the venue-noise clips is no worse; this is the largest single hop we control (hop 1a) |
| M3 | Actor first token and first sentence, same models, history 40 vs 16 turns | Cap history at the smaller value if first-sentence p50 drops by ≥ 0.15 s |
| M4 | TTS first audio: `pcm` vs `mp3`, with and without `instructions`, 8-word sentence | Use `pcm` if it is ≥ 0.1 s faster and the demo audio path accepts it |
| M5 | Brain-vs-rules plan agreement rate on the gold utterance set | If ≥ 70%: build T6; if < 50%: skip T6 and rely on L1–L3 |
| M6 | Network: round-trip time and handshake to `api.openai.com` and `eu.api.openai.com` from the venue and from the host | Run the agent on the side with the smaller time; EU endpoint only if the numbers do not hurt |
| M7 | Pipeline A (gated) first sound vs B, 10 turns | Already T-CM10's job; keep it, but expect A-gated ≈ B (§2) |

### Stage 2

- T7: brain on interim/preflight transcripts, together with an idempotent `llmNode` and LiveKit `preemptiveGeneration` (README §9 already lists it).
- Streaming STT with ~0.1 s final (Deepgram Flux/Nova-3, ElevenLabs Scribe v2 Realtime) and a ~0.1 s TTS (ElevenLabs Flash, T-CM9). Together these are the only route to ~1.3 s p50 [3P, AA; 3P?, Codesota].
- "Late brain result for the next turn" (tone/appraisal) and the Reflector (T-CM11 Stage 2).
- Hybrid fast path (D-CM15) only if the probe shows the brain's first-key p50 > 1 s on every candidate; it adds a fixed 350 ms wait.
- Self-hosted tiny model for the brain on the H100: only if hosted first-key p50 stays above 0.8 s; accuracy risk (report 05: ≤ 8B models contradict more).

### Ignore

- Predicted outputs (T8), merging brain and actor (T9), filler audio (team decision), `eu.api.openai.com` as a latency fix (T11, compliance only), `prompt_cache_key` tuning (optional on 5.6+ models), more reasoning for the brain (AA: 1.6–150 s).

## 6. Measurement plan for the paid latency probe

Needs the human's yes. Run nothing until then. One script, saved in the project at `scripts/latency-probe/` (not in the scratchpad), reading the real brain prompt and `BrainDecisionSchema` JSON schema so the numbers match production. It records, per call: time to first token, time until each key of the decision JSON closes (`analysis`, `releases`, ... `end`), total time, output tokens, `cached_tokens`, `service_tier` in the response, errors. It enforces a hard `MAX_USD` stop from the reported usage and prints p50, p90 and p95. Warm up with 2 calls per config before counting. Calls are sequential, with a 3–5 s gap so the HTTP pool goes idle once, like a real turn gap; every 5th call uses a fresh connection to see the handshake cost. Run from the venue network, and once from the intended host.

| Probe | What | Configs | Calls | Est. cost |
|---|---|---|---|---|
| P0 (free) | `curl -w` timing (DNS, TCP, TLS, first byte of a 401) to `api.openai.com` and `eu.api.openai.com`; no key, no billing | 2 hosts × 20 | 40 | $0 |
| P1 Brain | ~1.5k-token real prefix + one turn, ~150-token schema output, plus a trimmed schema (~70 tokens). A: Luna `none`; B: Luna `none` + fast; C: Terra `none`; D: `gpt-5.4-mini` `none` (record the error if unsupported); E: Luna `low` (confirms the AA gap); F: Luna `none` + trimmed schema | A, B, C, D, F × 20; E × 5 | ~105 + warm-ups | Luna ≈ $0.0003 per call; Terra ≈ $0.003 per call. **≈ $0.15–0.25** |
| P2 Actor | ~2k-token persona + history (10 and 40 turns), reply of 1–2 sentences, stream; first token and first full sentence | Luna `none` × 2 history sizes, Terra `none`, Luna fast | 4 × 20 = 80 | ≈ $0.10–0.15 |
| P3 TTS | `gpt-4o-mini-tts`, 8-word sentence, `pcm` vs `mp3`, with and without `instructions`; first-chunk time | 4 × 20 | 80 | audio ≈ 3 s each; **≈ $0.05–0.10** (price from memory, **verify** against the pricing page; the script prints the usage) |
| P4 STT | 5 recorded student utterances (3–8 s, including a hesitant one and background noise), each 10 times; end of speech to final transcript | `gpt-4o-transcribe` (via the LiveKit plugin as wired), `gpt-realtime-whisper`, `gpt-live-transcribe` (`delay minimal`) | 150 | ≈ 12 min of audio in total, **≈ $0.10–0.25** (STT prices from the model pages: `gpt-live-transcribe` $0.017/min, `gpt-realtime-whisper` $0.017/min [V]; `gpt-4o-transcribe` price not re-checked) |
| P5 End-to-end | The T-CM11 S1.5 10-turn angina scenario with the real agent, three settings: `DIRECTOR=rules`; brain serial; brain with L2 + L3. Reads `firstAudioMs` and the per-stage fields from the turn log | 3 × 10 turns | 30 turns | ≈ $0.20–0.40 (STT, TTS, LLM) |
| P6 Agreement (free after P5) | Offline: rule plan vs guarded brain plan per turn on the logged and the gold set; write `planAgreementRate` ignoring `direction` and with it | | 0 | $0 |
| P7 optional | `gpt-realtime-2.1` (gated, A) 10 turns, `firstAudioMs` | | 10 turns | ≈ $0.3–0.6 (audio in $32/M, out $64/M tokens [V, report 06]; skip if the budget is tight) |

**Total estimate: about $1 with P7, about $0.7 without; hard cap $3** via `MAX_USD`. Models and prices are checked at run time against the pricing page; if any live price is more than 2× the above, the script stops and asks.

Decision outputs the probe must produce (posted on the T-CM11 S1.5 issue and the README §10 items 1, 3):
1. `BRAIN_MODEL`, with `reasoning none` confirmed, fast mode yes/no, trimmed-schema yes/no.
2. `BRAIN_TIMEOUT_MS` from p85 of `brainFirstKeyMs`, and the expected fallback rate at that value.
3. STT choice (M2) and TTS format (M4).
4. Whether T6 is built (M5, agreement rate) and what H-10 becomes (L7).
5. Whether `DIRECTOR=llm` is the demo default: only if p50 with brain ≤ 2.5 s and the fallback rate ≤ 15%.

## 7. Open points

- No independent number for OpenAI STT final latency, for Luna or Terra output speed or p95, for `gpt-4o-mini-tts` beyond one 50-call page, or for EU vs US endpoints. AA's Luna figure is a 5-day average at a 10k-token workload, not our prompt size.
- AA pages are inconsistent on model naming (the deprecation page points `gpt-4.1-nano` to `gpt-5.6-luna` and the rest to `gpt-6-luna`; the model list shows `gpt-6-luna`). Use the API id from the models page at run time.
- The Node `undici` keep-alive default (about 4 s) is from memory; check it in the installed `openai` 6.49.0 / Node version before building L3.
- Whether `gpt-4o-transcribe` emits interim deltas on the realtime transcription path is unclear (forum reports conflict); P4 answers it.

## 8. Sources

- LiveKit forum, EOT / TTFT / TTS numbers and staff answer: https://community.livekit.io/t/eot-value-leads-to-around-30-of-e2e-latency-tried-reducing-min-max-endpointint-in-turn-delay-plugin-but-no-luck/1450
- Voice agent latency playbook (p50/p95 per stage, LiveKit): https://huggingface.co/blog/dvalle08/voice-agent-latency-playbook
- LiveKit turn handling options: https://docs.livekit.io/reference/agents/turn-handling-options/
- AA streaming speech-to-text benchmark (2026-06-01): https://artificialanalysis.ai/articles/new-streaming-speech-to-text-benchmark-aa-wer-streaming
- AA Luna non-reasoning provider page (0.74 s): https://artificialanalysis.ai/models/gpt-6-luna-non-reasoning/providers ; other efforts: https://artificialanalysis.ai/models/gpt-6-luna-low/providers
- OpenAI model list and deprecations: https://developers.openai.com/api/docs/models ; https://developers.openai.com/api/docs/deprecations ; Luna: https://developers.openai.com/api/docs/models/gpt-6-luna
- OpenAI latency optimisation, prompt caching, fast mode, data residency, TTS: https://developers.openai.com/api/docs/guides/latency-optimization ; https://developers.openai.com/api/docs/guides/prompt-caching ; https://developers.openai.com/api/docs/guides/fast-mode ; https://developers.openai.com/api/docs/guides/data-residency ; https://developers.openai.com/api/docs/guides/text-to-speech
- OpenAI realtime transcription (`gpt-live-transcribe`, delay settings): https://developers.openai.com/api/docs/guides/realtime-transcription ; https://developers.openai.com/api/docs/models/gpt-live-transcribe
- TTS first-byte table (`gpt-4o-mini-tts` 380 ms): https://codesota.com/speech/best-for-realtime
- Realtime 2.1 first sound (Speko, via aggregator): https://www.gradually.ai/en/ai-audio-model-comparison/gpt-realtime-2.1-vs-gpt-live-1/ ; announcement: https://community.openai.com/t/new-realtime-models-on-the-api-gpt-realtime-2-1-and-gpt-realtime-2-1-mini/1385896
- Structured outputs first-request latency: https://community.openai.com/t/structured-outputs-tokens-and-latency/900927
- openai-node streaming helper (`partialParse`): https://github.com/openai/openai-node/blob/main/helpers.md ; https://cdn.jsdelivr.net/npm/openai@6.29.0/src/lib/ChatCompletionStream.ts
- Local sources read: `node_modules/@livekit/agents/dist/voice/turn_config/preemptive_generation.js`, `agent_activity.js` (l. 1765–1810), `audio_recognition.js` (preemptive triggers), `node_modules/@livekit/agents-plugin-openai/dist/stt.js`, `tts.js`.
