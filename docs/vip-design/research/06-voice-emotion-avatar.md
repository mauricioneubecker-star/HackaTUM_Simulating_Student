# 06 - Voice, emotion, turn-taking and avatar (R22, R8)

Research date: Sat 2026-11-28. Method: web search plus page fetches, no paid calls, no sign-ups.
Confidence key: **[P]** primary source (vendor docs, paper) read by me; **[S]** secondary (blog, aggregator, news); **[?]** conflicting or unverified.
Most latency and price numbers are vendor-stated. I found almost no independent end-to-end measurements. Measure time-to-first-audio yourself on the demo network before trusting any figure.

---

## 1. Summary

- **Recommended spine: a cascaded pipeline on LiveKit Agents (or Pipecat) with our own streaming role-play LLM in the middle.** Streaming STT -> role-play LLM (emits inline emotion tags) -> low-latency expressive TTS. It is the only family where the controlled text step (medical consistency, persona, lying rules) stays fully ours. Realistic time-to-first-audio is roughly 0.8-1.3 s (my estimate from vendor numbers: turn detection ~0.3 s + LLM first token 0.3-0.6 s + TTS ~0.1-0.2 s).
- **Fastest weekend path: ElevenLabs Agents with a Custom LLM** (an OpenAI-compatible endpoint we host). It brings a prosody-aware turn-taking system, "expressive mode" with tags `[sighs] [laughs] [whispers] [slow]`, Eleven v4 Turbo at ~100 ms median TTS, and costs $0.08/min plus LLM [P: ElevenLabs docs]. Caveat: Custom LLM cannot be combined with ElevenLabs "Realtime models" [P].
- **Speech-to-speech APIs are good but cost control.** gpt-realtime-2.1 (Jul 2026), Gemini 3.8 Live and Nova 2.5 Sonic are the current ones. Their persona and facts live in the system prompt and tool calls, not in our controlled text step. The only published precedent for a voice virtual patient (Nova Sonic, IWSDS 2026, 20 students) reported **role confusion, oversharing and latency/audio glitches** as the top complaints. Those are exactly our judging criteria.
- **Hume EVI and Octave TTS are shut down: access ended 2026-11-13** [S x3, one quoting Hume's own docs; verify]. Google hired Hume's CEO and engineers in Jan 2026 [S: TechCrunch]. Do not plan on Hume.
- **Backchannels from the patient and the patient talking over the student are not built-in features of the big frameworks.** LiveKit has *adaptive interruption handling*, which filters **the student's** backchannels ("mhm") so the patient is not wrongly cut off [P]. LiveKit has no native patient-side backchannel, and its community thread says it is in progress [S, undated]. Pipecat has a community package `pipecat-backchannel` that plays cached "mhm/yeah" clips in the bot's own voice while the user is still speaking [P: Pipecat docs, community-maintained, needs Pipecat >=1.6]. Patient "talking over" is something we build: a per-persona policy on interruption plus proactive `say()` or `generate_reply()` calls.
- **Full-duplex open models are real now but not controllable enough for a medical case.** NVIDIA PersonaPlex-7B (open weights, Moshi-based, text role prompt plus voice prompt, 0.17-0.24 s turn latency and natural backchannels in NVIDIA's own benchmark) is the strongest candidate. It has no tool calling, no user transcript, about 2.5 min of memory, English only, and was trained on assistant and customer-service roles [P]. Verdict: a pitch/demo extra on the H100, not the core.
- **Avatar (R8): evidence that facial expressions improve learning with virtual patients is thin and indirect.** There is evidence that embodied virtual humans can improve communication training (MPathic-VR RCT, 206 students) and that realism mismatches cause an uncanny valley. No study I found isolates "face vs voice-only" for history taking. Recommendation: **voice-first; at most a cheap stylised face (or Simli) as a stretch goal; an avatar must never add latency or lip-sync glitches to the voice path.**
- **Ready Player Me is dead** (public service ended 2026-01-31 after the Netflix acquisition) [S]. A Three.js plus RPM plan needs another avatar source. Stylised 2D or a vendor face API are safer.
- **Biggest risks for the live demo:** echo and self-interruption (use headset or echo cancellation), over-eager turn detection cutting students off, STT mishearing medical terms, and the Gemini Live 15-minute audio session cap [P].

---

## 2. Answers per research question

### 2.1 R22 - Full-duplex dialogue and emotional voice

#### 2.1.1 Speech-to-speech realtime APIs

| Service | What it is / status | Latency | Emotion control | Interruption / turn-taking | Price | Own LLM in the loop? | Maturity / verdict |
|---|---|---|---|---|---|---|---|
| **OpenAI gpt-realtime-2 / 2.1 / 2.1-mini** | GPT-Realtime-2 released 2026-05-08 [S: TNW]; 2.1 and 2.1-mini released 2026-07-06 [S]. 128K context; reasoning effort minimal..xhigh (default low) [S]. | No official time-to-first-audio found. OpenAI says p95 latency down >=25% in 2.1 [S]. | Prompt-level tone steering ("calmer", "upbeat") [S]. No tag syntax found. | Semantic VAD with `eagerness` low/medium/high, or server VAD; `interrupt_response` flag [P: LiveKit docs]. Barge-in handling "improved" in 2.1 [S]. | gpt-realtime-2: $32/M audio in, $0.40/M cached, $64/M audio out [S: TNW]. mini ~$10/$20 [?, one source]. Per-minute cost not verified. | Partly. The realtime model *is* the LLM. Options: (a) text-only modality plus our own TTS in LiveKit (hybrid) [P: LiveKit docs]; (b) tools such as `get_case_fact()`. One forum report says text-only did not behave as expected [S]. | Mature, best tooling. **Maybe** (as the "alternative stack" or comparison). |
| **Gemini Live (3.8 Live, 3.8 Live extended thinking, 3.1 flash live preview, 2.5 native audio)** | Native audio models [P: Google docs]. 2.5 GA discontinues 2026-12-13 [S]. | No official figure. NVIDIA's PersonaPlex benchmark measured an older "Gemini Live" at 1.18-1.30 s turn latency [P, NVIDIA's own test]. | "Affective dialog" exists only on 2.5; **removed on 3.8, unsupported on 3.1** [P]. So emotion is prompt-driven only. | Automatic VAD, silence_duration 500-800 ms recommended; hybrid client/server VAD; interruption cancels generation and discards pending tool calls [P]. "Proactive audio" is **always on in 3.8** (model may choose not to answer input it deems irrelevant) [P]. This is risky for a patient who must always answer. LiveKit's adaptive interruption is not compatible with Gemini Live [P]. | ~$3/M audio in, ~$12/M audio out; 25 tokens per second of audio, so about $0.005/min in plus $0.018/min out [S: aggregators]. Cheapest S2S. | Same as OpenAI: persona in system prompt, facts via async function calls. | Audio-only sessions limited to 15 min [P]. **Maybe** (cheap, fast to try). |
| **Amazon Nova 2.5 Sonic** (Nova 2 Sonic, Dec 2025) | Bedrock bidirectional streaming; regions US-East/West, Tokyo, Stockholm [S]. | AWS release notes: p50 down 150 ms in May 2026; absolute figures not found [S]. | Prompt-level. Voices have expressive styles [?]. | Barge-in plus low/medium/high pause sensitivity [S]. | ~$3/M in, $12/M out speech tokens [?, third-party]. | Same limits. | **Only published voice virtual-patient study** (IWSDS 2026, N=20): realism 4.55/7, naturalness 4.35/7, 65% rated it less valuable than human SPs, praised vocal inflection; complaints: role confusion, oversharing, latency/audio glitches [P]. **Maybe/Don't**: needs AWS account and Bedrock model access, no advantage over Gemini/OpenAI. |
| **Hume EVI 3 / EVI 4-mini** | EVI 4-mini needs an external LLM. **TTS and EVI APIs sunset 2026-11-13** [S x3; one citing Hume docs]. | n/a | Was the best emotional voice. | n/a | n/a | n/a | **Don't use.** |
| **ElevenLabs Agents "Eleven Realtime"** | New: every ElevenAgents workspace has it; OpenAI-Realtime-compatible WebSocket [S: voiceaispace 2026-11-08] | n/a | n/a | n/a | n/a | Custom LLM not usable with Realtime models [P] | Too new; skip. |

#### 2.1.2 Streaming speech-to-text

| STT | Latency | Price | Notes |
|---|---|---|---|
| **Deepgram Flux** | Eager end-of-turn; median EOT <300 ms, p95 1.5 s [S, vendor] | ~$0.0065/min English (~$0.39/h); sources vary $0.36-0.47/h [?] | Built-in turn detection (EOT events), works with LiveKit and Pipecat. Strong default. |
| **AssemblyAI Universal-3.x streaming** | 256-335 ms P50/median time-to-complete-turn [S, vendor claim] | $0.12-0.45/h, sources conflict [?] | Has a Pipecat mode with Smart Turn and presets. Good medical vocabulary options (keyterms) unverified. |
| **ElevenLabs Scribe v2 Realtime / v3 Live** | ~150 ms median to committed transcript, 90+ languages [P] | bundled in Agents | Used by ElevenLabs' prosody-aware turn taking. |
| **OpenAI gpt-realtime-whisper** | "low-latency" [S] | $0.017/min [S] | Streaming transcription. |
| **Speechmatics** | 495 ms vs AssemblyAI 335 ms (AssemblyAI's own comparison) [S, biased] | from $0.24/h [S] | Not independently checked. |
| **Whisper variants (faster-whisper etc.)** | Not researched. Not streaming-native. | Free on our GPUs | Don't use for the live path. Fine for offline evaluation transcripts. |

Medical terms (drug names, "paracetamol", "angina") are a known STT error source. I did not find a benchmark. Test with 10 scripted utterances early.

#### 2.1.3 Emotional / controllable TTS

| TTS | Latency | Emotion control | Price | Notes |
|---|---|---|---|---|
| **ElevenLabs Eleven v4 Turbo** | ~100 ms median (excl. network) [P] | Inline tags `[laughs] [whispers] [sighs] [slow] [excited]`; each tag affects ~4-5 words [P]. Expressive mode adapts tone to context. | Agents $0.08/min + LLM [S: multiple, consistent]; API per-character plans | Best fit for "sighs, hesitations". Agents-platform model. |
| **Eleven v3 Conversational** | ~165 ms [P] | Full audio tags, 70+ languages | same | Docs call it both "most expressive realtime" and "previous generation". v3 (non-realtime) is not for live use: 758 ms in the Vapi table [S]. |
| **Eleven Flash v2.5** | ~100 ms [P] (197 ms measured by Vapi incl. network [S]) | No tags | 50% cheaper per char | Fallback if tags misbehave. |
| **Cartesia Sonic 3 / 3.5 / 3.6** | 166 ms median incl. network (Vapi, June 2026) [S]; Cartesia states ~190 ms [S] | Emotion parameter plus laughter tag [S]; exact tag syntax: check docs | ~$50 per 1M chars on Pro [S, Vapi] | Strong LiveKit/Pipecat plugins, fast. Humanness score 67-71 vs ElevenLabs v3 98 on Vapi's index [?, snapshots disagree]. |
| **OpenAI gpt-4o-mini-tts** | no official TTFB found [?] | Free-text `instructions` ("anxious, short of breath, whispers") [P: OpenAI docs] | $0.60/M text in, $12/M audio out (~1.5 cents/min) [S] | Cheap and easily steerable per sentence. Good fallback, quality below ElevenLabs. |
| **Open models** (Orpheus 3B, Chatterbox Turbo, Sesame CSM-1B, Kokoro-82M) | All claim 100-200 ms or better on good GPUs [?]; no independent same-hardware benchmark | Orpheus: 8 emotion tags; Chatterbox Turbo: [laugh] [cough] tags plus emotion exaggeration; CSM: context-conditioned, no tags; Kokoro: fast, flat [S] | Free; run on 4090/H100 | Chatterbox was retired as a *commercial* product in Aug 2026 by Resemble; code stays MIT [S: Resemble]. Orpheus listed at humanness 88 on Vapi's homepage [?]. Conflicts with "cloud APIs" decision. **Maybe** only as GPU-side fallback. |
| **Hume Octave 2** | - | - | - | Shut down 2026-11-13. **Don't use.** |

Vapi's Humanness Index (blind listening, voted) has inconsistent snapshots (one page shows ElevenLabs v3 at 98 and Speechify Simba 3.2 at 97; another dated Nov 27 shows Cartesia Sonic 3.6 at #12 with 71). Use it only as a rough guide. Higher-ranked models often have latency 300-760 ms, not suitable live.

#### 2.1.4 Orchestration frameworks

| Framework | Turn detection and interruption | Backchannels | Notes |
|---|---|---|---|
| **LiveKit Agents** (Python SDK >=1.5; docs mention 1.8) | Turn-detector model (semantic plus acoustic, on top of VAD) is the recommended default [P]. **Adaptive interruption handling** (audio model that separates barge-in from "uh-huh") is on by default on LiveKit Cloud; self-hosted usage counts against a development allowance [P]. `backchannel_boundary` default (1.0, 1.0) s. Works with OpenAI Realtime if server turn detection is off; not with Gemini Live [P]. | No native patient-side backchannel [S: community]. Can be built with `session.say()` triggered from our own logic (not verified in docs I read). | Plugins for STT/TTS/LLM, OpenAI Realtime, Gemini Live, PersonaPlex (experimental, Python only) and Simli. Best documented. |
| **Pipecat** (>=1.0; 1.6+ for backchannel plugin) | Silero VAD plus Smart Turn model (BSD-2, ONNX, runs locally) [P]; user turn strategies; interruptions on by default [P]. | `pipecat-backchannel` community package (cached "mhm/yeah/right" clips, fires on pauses >=0.2 s after >=0.7 s speech, cooldown 2.5 s, probability 0.8, plays at 0.6 volume, no LLM context pollution; roughly doubles VAD/turn inference load) [P]. Not officially supported. | Very flexible pipelines (good for mixing our LLM, a consistency checker and TTS). NVIDIA's NeMo voice-agent (Pipecat-based) has a backchannel *suppression* list of 78 phrases [P]. |
| **ElevenLabs Agents (managed)** | Prosody-aware turn taking from Scribe v2 Realtime (can tell "yeah" as acknowledgement vs. lead-in) [P: ElevenLabs docs]. | Not documented as patient-side proactive. | Least code. Custom LLM = OpenAI-compatible SSE endpoint, supports streaming filler phrases ending in "... " [P]. $0.08/min. |
| **Vapi / Retell** | Not researched | - | Skip: more black-box. |

#### 2.1.5 Full-duplex research models

| Model | Status | Evidence | Fit |
|---|---|---|---|
| **NVIDIA PersonaPlex-7B** (Feb 2026; arXiv 2602.06053) | Open weights (NVIDIA Open Model License), code MIT; Moshi architecture; 18 preset voices; text prompt for role plus voice prompt; LiveKit plugin; needs separate server (default localhost:8998) [P] | NVIDIA's own benchmark: turn latency 0.170 s, interruption latency 0.240 s; pause handling only 60.6%; contextual backchannels ("oh okay", "yeah") [P: NVIDIA page]. Trained only on assistant and customer-service roles plus Fisher conversations. Service-Duplex-Bench not yet released, so no independent check. | **Pitch / H100 demo.** No tool calling, no user transcript (add STT), no history, ~2.5 min sliding window, English only; no controlled text step. |
| **NVIDIA Nemotron VoiceChat 11B** (2026-08-03) [S] | Open weights, research-use licence (OpenMDW-1.1), needs an 80 GB GPU; English; 2 min context; turn latency 448 ms, yield when interrupted ~480 ms; **cannot handle backchanneling** [S: NYU summary of NVIDIA materials] | | **Don't use.** |
| **Moshi / Kyutai RL variants** | CC-BY-NC for RL variants; weak instruction following (task adherence 1.26/5 in NVIDIA test) [P] | | **Don't use** (superseded by PersonaPlex). |
| **FLM-Audio, BayLing-Duplex, F-Actor** | Research code | BayLing-Duplex claims 92% turn-taking, 100% interruption success on its own benchmark [S, preprint] | Ignore for the weekend. |
| **Microsoft RESPOND** (2026) | Research paper on timely backchannels and proactive turn claiming with tunable intensity [S] | | Useful as a citation for the pitch; no code found. |

#### 2.1.6 Can we keep our own role-play LLM in the loop?

| Option | Own LLM? | How |
|---|---|---|
| Cascade (STT -> LLM -> TTS) in LiveKit or Pipecat | **Yes, fully** | Case file in system prompt, optional second async LLM "consistency guard" that checks the draft or fixes the next turn. |
| ElevenLabs Agents + Custom LLM | **Yes** (OpenAI-compatible endpoint) | Tags pass through if our LLM emits them (docs do not say explicitly [?]). Not with Realtime models. |
| OpenAI Realtime text-only + separate TTS (LiveKit hybrid) | Partly: GPT-realtime is the brain, TTS is ours | Still not our own LLM. |
| Any S2S model + function tools | Only as lookup tools | e.g. `get_case_fact(question)` backed by our structured case file. Adds a tool-call round trip. Gemini 3.8 calls are asynchronous by default; Nova/OpenAI behaviour unverified. |
| PersonaPlex / Moshi | No | Text prompt only. |

Medical consistency therefore pushes toward the cascade. S2S models give faster, more natural voice but the persona is "soft".

### 2.2 The patient interrupting or overlapping the student

What exists today (for a cascaded stack):

1. **Student interrupts patient (barge-in):** solved. Silero VAD plus turn detector; LiveKit adaptive interruption and Pipecat interruption frames. Make sure TTS playback is flushed and the LLM context keeps only the words actually spoken (LiveKit/Pipecat do this; Gemini notes "only content delivered to client stays in history" [P]).
2. **Student says "mhm" while patient talks:** solved by LiveKit adaptive interruption [P] (Cloud, or dev allowance) or by backchannel suppression lists (NeMo/Pipecat style, AssemblyAI guidance) [P/S].
3. **Patient makes backchannels while student talks ("mhm", "yeah", "hmm"):** possible with the Pipecat community package [P]. In LiveKit, build by hand: second lightweight task that plays cached clips from the patient's voice when VAD sees a long enough student pause. This is a **tuned parameter per persona** (A5): talkative patients get higher fire probability and shorter cooldown. Backchannel clips must be pre-synthesised in the same voice (reuse caching idea). Use appropriate volume.
4. **Patient talks over the student / refuses to yield (chatty or irritated persona):** no framework feature. Implementable as policy: (a) ignore short student interruptions when persona `assertiveness` is high (LiveKit/Pipecat both have options for minimum interruption duration or words; exact parameter names from memory, verify), (b) start answering earlier at low turn-detection eagerness, (c) let the persona LLM start a "tangent" turn proactively after N seconds of student silence via a timer calling `say()`/`generate_reply()`. Because we control the pipeline, this is a few hours of work and will look impressive in a demo.
5. **True simultaneous overlap (both audibly speaking, mixed output):** only full-duplex models (PersonaPlex, Moshi) do this natively. The cascade fakes it by sequencing short clips.

Evidence that this matters: judges score "naturalness"; and the Nova Sonic VSP study found students struggled when they paused (the VSP broke character and asked about symptoms instead of answering) [P], so turn-detection tuning is a first-order issue, not polish.

### 2.3 R8 - Avatar and facial expressions

> **2026-11-28 update (#63, D-CM41):** [report 18](18-live-avatar-options.md) supersedes the technical-option, pricing and integration assumptions below with current primary documents and exact JS 1.11.0 artifact checks. This dated material is kept. In particular, “LiveKit plugin” must not imply JS support, and a frame-rate / first-frame claim is not added end-to-end voice latency. Report 18 also checks synthetic appearance, emotion mapping, data terms, session limits and permission to publish benchmarks. No avatar provider is adopted and no trial was run.
>
> **Evidence correction:** the opened MPathic-VR paper's 206 students are its **intervention-arm secondary analysis**, not the total RCT sample; the reported OSCE difference belongs to the bundled intervention. It does not isolate face versus voice-only history taking (report 18 §5). Earlier snippet-only uncanny-valley claims remain unverified in that follow-up.

#### 2.3.1 Evidence (read with caution: no study isolates face versus voice-only for history taking)

- **Embodied virtual humans can improve communication training.** MPathic-VR (JMIR 2019): 206 second-year students at three US medical schools; the virtual-human group scored higher on OSCE (0.806 vs 0.752); trained students said they were more aware of facial expressions (eyebrows, nodding, smiling) [S: search summary of JMIR paper; self-report; gain attributed to the whole intervention]. https://www.jmir.org/2019/11/e15459
- **Virtual patients can reduce empathy and rapport** relative to real patients (Raij et al. 2007) [S via search summary].
- **Uncanny valley is real in virtual consultations** (Dai and MacDorman 2018, 738 participants): inconsistent realism features induce eeriness; later work found adherence intention comparable to real-person video [S]. Another mixed-reality deteriorating-patient study found *lower* negative affect for realistic over stylised patients; other work notes photorealism improves social presence but not empathy [S]. Net: not clear-cut; a mismatch (realistic face, robotic lips) is the danger.
- **Pain expression is a trainable cue:** virtual-human pain expressions coded with FACS action units have been used with healthcare trainees; clinicians' pain judgments vary with demographic and facial cues [S]. Relevant to bias (H1) and to "in pain" demos, but a hospital-bed 2D face can show it too.
- **Voice-only LLM virtual patients are already acceptable but flawed:** Nova Sonic VSP, N=20: realism 4.55/7, 50% "forgot it was an AI" at least once, but 65% rated it less valuable than human SPs; top issues were role confusion, oversharing, latency/audio [P: https://aclanthology.org/2026.iwsds-1.16]. A JMIR Med Educ 2025 feasibility study concluded an LLM virtual patient with natural voice is "not yet as authentic as human SPs" but usable [S].
- **Implication:** the realism gap in current evidence is dominated by behaviour (persona, disclosure, timing), not by absence of a face. Spend effort there.

#### 2.3.2 Technical options (2026)

| Option | What | Latency | Price | Control over our LLM/TTS | Verdict |
|---|---|---|---|---|---|
| **Simli** | Face-only streaming avatar over WebRTC; plugins for LiveKit (Python) and Pipecat; optional `emotion_id` [P: LiveKit/Pipecat docs] | "<300 ms" vendor claim [S, unverified] | ~$0.05/min [S] | Full: we feed our TTS audio | **Maybe** (stretch, 1-2 h to integrate if the pipeline already runs on LiveKit/Pipecat). Risk: added latency, and mouth/voice sync issues in a live demo. |
| **HeyGen LiveAvatar** | Lite mode (avatar only, bring own LLM/voice) 1 credit/min, Full mode 2 credits/min, ~$0.10/credit [S] | none published; 720p lower latency than 1080p [P: help centre] | ~$0.10/min Lite; free plan 150 credits | Lite: yes | **Maybe/Pitch**. Photoreal faces increase uncanny risk. |
| **Tavus CVI (Phoenix-4, Feb 2026)** | Full conversational video stack | ~600 ms claimed [S] | $0.32-0.37/min [S] | BYO LLM/TTS not confirmed | **Don't use**: bundled stack conflicts with our controlled role-play LLM. |
| **D-ID, Anam, LemonSlice, Runway, Synthesia** | Alternatives | not researched in depth; a LiveKit forum thread reports a Runway avatar via LiveKit as "too slow" [S] | - | - | Not evaluated. |
| **NVIDIA Audio2Face-3D** | Open-sourced Sept 2025: SDK (C++/CUDA, MIT), models (NVIDIA Open Model License), training framework (Apache), Maya and Unreal 5.x plugins; audio -> blendshapes, streaming capable [S: NVIDIA blog and news; model version numbers conflict] | Real time on GPU (no number found) | Free | Full | **Pitch only**: needs UE5/C++ pipeline; too much for a weekend. |
| **Three.js with TalkingHead.js and viseme blendshapes** | Browser 3D head, Oculus/ARKit visemes (e.g. from audio via HeadAudio, or TTS visemes) [S: GitHub READMEs] | Runs client side, so adds almost no network latency | Free | Full | **Maybe** if someone on the team has Three.js experience. **Ready Player Me avatars are no longer obtainable** (service ended 2026-01-31) [S]; use Avaturn/Avatar SDK/MetaPerson or any GLB with ARKit blendshapes (not verified). |
| **Stylised 2D face** (SVG/Canvas: amplitude-driven mouth, eyebrows, blink, small emotion states: pain, anxious, sad) | Simple client-side animation driven by TTS audio level and emotion tag from the LLM | ~0 added latency | Free | Full | **Use if any face at all.** Low uncanny risk, 3-5 h work, reinforces emotion tags visibly, helps the demo. |

### 2.4 Weekend cost sketch (assumes 10 hours of voice testing = 600 min; very rough)

| Stack | Estimate | Basis |
|---|---|---|
| ElevenLabs Agents + custom LLM | ~$48 platform + LLM tokens + free-tier minutes (15 min/mo free [S]) | $0.08/min |
| Cascade: Deepgram Flux + LLM + Cartesia or ElevenLabs TTS | STT ~$4; TTS: Cartesia ~$50/1M chars (≈ 15 chars/s speech ≈ $0.04/min of patient speech, my arithmetic) | all [S] |
| Gemini 3.8 Live | ~$14 (0.023 $/min) | [S] |
| gpt-realtime-2.1 | not computed: per-minute rate not verified; use token rates ($32/$64 per M audio) | [S] |
| PersonaPlex on our H100 | $0 (own GPU) | [P] |

---

## 3. Comparison table of voice-stack options

| # | Stack | Time to first audio (realistic) | Emotion | Student barge-in | Patient backchannel / overlap | Own role-play LLM | Weekend effort | Cost (weekend) | Risk | Verdict |
|---|---|---|---|---|---|---|---|---|---|---|
| A | **LiveKit or Pipecat cascade**: Flux/AssemblyAI -> our LLM -> ElevenLabs v4 Turbo or Cartesia | ~0.8-1.3 s (estimate) | Tags from our LLM | Yes (adaptive on LK Cloud; Smart Turn on Pipecat) | Pipecat plugin or custom code | **Yes** | Medium (1 dev, ~1 day for first version) | ~$10-60 | Turn tuning, glue code | **Use now** |
| B | **ElevenLabs Agents + Custom LLM endpoint** | ~0.7-1.2 s (estimate) | Expressive mode, tags | Yes, prosody-aware | Not documented | **Yes** (not with Realtime models) | Low (hours) | ~$50 | Black box, tag passthrough unverified, vendor lock-in | **Use now** (as fast path or fallback of A) |
| C | **Gemini 3.8 Live** | ~1 s (older Gemini Live measured 1.2-1.3 s by NVIDIA [P]) | Prompt only (affective dialog removed) | Yes | No | Persona in prompt; facts through tools | Low | ~$14 | Proactive audio always on; 15 min cap; persona drift | **Maybe** (comparison / fallback) |
| D | **gpt-realtime-2.1 (+ optional own TTS via LiveKit text-only mode)** | not verified | Prompt only | Yes (semantic VAD, `interrupt_response`) | No | Partly | Low | $$ (unverified) | Cost; persona in prompt | **Maybe** |
| E | **Nova 2.5 Sonic** | not verified | Prompt only | Yes | No | No | Medium (AWS setup) | $$ | Only study shows role confusion | **Don't use** unless AWS credits |
| F | **PersonaPlex-7B on H100** | ~0.2 s (NVIDIA's own test) | Prosodic, from training; no tags | Native | **Native backchannels** | **No** (text prompt) | High (self-host, wrap, no STT/tools) | $0 | No tools, English, 2.5 min memory, off-domain roles, not a cloud API | **Pitch only** / optional wow demo |
| G | **Hume EVI + Octave** | - | - | - | - | - | - | - | Shut down 2026-11-13 | **Don't use** |

---

## 4. Already solved vs. open

**Solved (usable now):**
- Streaming STT (150-350 ms to final turn, vendor numbers); low-latency TTS (~100-200 ms); student barge-in; filtering student backchannels; inline emotion tags with sighs/laughs; cached filler clips; stable managed Agents platforms.
- Prompt-level emotional tone in S2S APIs.

**Partly solved:**
- Patient-side backchannels (community Pipecat plugin; hand-built elsewhere; no robust framework feature).
- Turn-taking under pauses (hesitant medical students, patients who "think aloud"): NVIDIA reports even PersonaPlex reaches only 60.6% on pause handling; students in the Nova Sonic study triggered role breaks by pausing.
- Emotion consistency across a whole conversation: tags last only 4-5 words (ElevenLabs), so the LLM must re-emit them each sentence; no persistent "mood state" in the API.
- Open full-duplex models with usable personas (PersonaPlex), but not for non-assistant domains and without tools.

**Open (our differentiation space):**
- A controlled medical-consistency layer around a voice model with low latency (fact-check without adding a round trip). Ideas: preload the whole case file in the prompt; async verifier that patches the next turn.
- Persona-parameterised turn-taking (talkative vs reserved, assertive vs yielding) as first-class settings. Nobody ships this.
- Patient proactively talking over or "claiming the turn" in a measured way (research: RESPOND, Microsoft 2026; no product).
- Evidence that avatars add learning value beyond voice for history taking.
- Independent latency and naturalness benchmarks for realistic, hesitant student speech.

---

## 5. Recommendations for this project

### Use now
1. **Cascaded pipeline on LiveKit Agents or Pipecat** (pick the one the team knows; Pipecat if the patient backchannels are important because of `pipecat-backchannel`; LiveKit if adaptive interruption and managed Cloud matter). STT: Deepgram Flux (built-in end-of-turn) or AssemblyAI. LLM: our role-play LLM streaming with inline emotion tags and a short, natural-disfluency style. TTS: ElevenLabs v4 Turbo (tags, ~100 ms) as primary; Cartesia Sonic 3.x as backup; gpt-4o-mini-tts as cheap third. *Why:* the only way to keep the controlled text step (consistency, lying rules, persona); every part is streaming.
2. **ElevenLabs Agents with Custom LLM endpoint as the fast fallback** (hours of work, prosody-aware turn taking, expressive mode). Build the OpenAI-compatible endpoint once and both A and B can use it.
3. **Per-persona turn-taking parameters** as a visible feature: `talkativeness` (backchannel probability, tangent frequency), `assertiveness` (min interruption length/words before the patient yields), `hesitancy` (filler "um", sighs), `speech_rate`. Maps directly to A5 and to the "same disease, different feel" criterion.
4. **Latency tricks:** prompt the LLM to start with a short reaction ("Hmm... well,") and stream it first; cached filler clips; keep the LLM output to short sentences; place the server in the EU close to the providers; test on venue Wi-Fi.
5. **Anti-failure settings:** headset or echo cancellation; tune VAD stop time ~0.5-0.8 s (Gemini guidance [P]) and use semantic turn detection so a hesitant student is not cut off; hard rule "never ask the doctor questions about symptoms" in the prompt (the observed Nova Sonic failure).

### Maybe
- **Pipecat `pipecat-backchannel`** or a hand-built equivalent for "mhm" while the student talks (needs voice-matched cached clips). 2-4 h. Adds a lot of perceived naturalness; risk: wrong timing sounds worse than silence, so ship it with low probability and a kill switch.
- **Gemini 3.8 Live or gpt-realtime-2.1** as an A/B comparison for a demo slide ("S2S versus controlled pipeline"): cheap and quick, but not as the main stack.
- **Simli avatar** (LiveKit/Pipecat plugin) or a **stylised 2D face with emotion states** driven by the LLM's emotion tags. Only after the voice stack is stable (Sunday morning at the earliest). Prefer the 2D face.
- **Open TTS (Orpheus, Chatterbox Turbo MIT) on the 4090/H100** as a no-cost fallback if API quotas or rate limits bite; conflicts with the "cloud APIs" decision, so only a plan B.
- **Three.js TalkingHead** if the team has a frontend developer with spare time; avatars must not be Ready Player Me.

### Pitch only
- **PersonaPlex-7B** full-duplex on the H100: "the next generation"; show a 60-second prerecorded or live clip with a generic persona to illustrate overlapping speech and native backchannels, and explain why we chose the controlled pipeline (no tools/transcripts, 2.5 min window, no medical grounding).
- **Audio2Face-3D** with Unreal or MetaHuman for a clinical-grade face.
- **Photoreal talking-head services** (HeyGen LiveAvatar) as future work, with the uncanny valley and latency as honest caveats.
- RESPOND-style proactive turn claiming as research direction.

### Don't use
- **Hume EVI / Octave** (shut down 2026-11-13).
- **Tavus CVI** (bundled brain, no clear way to control the LLM).
- **Nemotron VoiceChat** (cannot backchannel, research licence, 80 GB GPU) and **Moshi** (weak instruction following, non-commercial RL variants).
- **Ready Player Me** (service ended).
- **Eleven v3 (non-realtime) and other high-fidelity, 300-760 ms TTS** for live turns.
- **Whisper (non-streaming)** for the live path.

---

## 6. Sources

Primary or near-primary (read):
- OpenAI gpt-realtime-2 launch coverage (2026-05-08): https://thenextweb.com/news/openai-gpt-realtime-2-voice-models [S]
- gpt-realtime-2.1 / mini (2026-07-06): https://letsdatascience.com/news/openai-releases-gpt-realtime-21-voice-models-with-lower-late-0fd2f599 [S]
- LiveKit OpenAI Realtime plugin docs (semantic VAD, text-only + TTS): https://docs.livekit.io/agents/models/realtime/openai/
- LiveKit adaptive interruption handling: https://docs.livekit.io/agents/logic/turns/adaptive-interruption-handling.md and https://livekit.com/blog/adaptive-interruption-handling
- LiveKit PersonaPlex plugin: https://docs.livekit.io/agents/models/realtime/plugins/personaplex
- LiveKit Simli plugin: https://docs.livekit.io/agents/models/avatar/plugins/simli ; Pipecat Simli: https://docs.pipecat.ai/api-reference/server/services/video/simli
- Pipecat backchannel extension: https://docs.pipecat.ai/api-reference/server/extensions/pipecat-backchannel (PyPI: https://pypi.org/project/pipecat-backchannel/)
- Pipecat user turn strategies: https://docs.pipecat.ai/api-reference/server/utilities/turn-management/user-turn-strategies.md
- NVIDIA NeMo voice agent backchannel docs: https://docs.nvidia.com/nemo/labs-voice-agent/about/core-concepts/speech-pipeline/turn-taking-backchannels
- Gemini Live API capabilities: https://aistudio.google.com/docs/live-api/capabilities ; Vertex 2.5 native audio: https://docs.cloud.google.com/vertex-ai/generative-ai/docs/models/gemini/2-5-flash-live-api
- Gemini 3.8 Live pricing aggregator: https://vercel.com/ai-gateway/models/gemini-3.8-live ; https://www.cekura.ai/blogs/gemini-live-api-pricing [S, inconsistent naming]
- ElevenLabs models: https://elevenlabs.io/docs/overview/models ; expressive mode: https://elevenlabs.io/docs/eleven-agents/customization/voice/expressive-mode ; custom LLM: https://elevenlabs.io/docs/eleven-agents/customization/llm/custom-llm ; Agents pricing: https://elevenlabs.io/pricing/agents and https://elevenlabs.io/blog/weve-lowered-api-agents-pricing-and-introduced-pay-as-you-go
- Vapi Humanness Index: https://humannessindex.vapi.ai/ and https://humannessindex.vapi.ai/models/cartesia-sonic-3
- Cartesia Sonic 3: https://docs.cartesia.ai/build-with-cartesia/sonic-3
- Amazon Nova 2 Sonic: https://aws.amazon.com/blogs/aws/introducing-amazon-nova-2-sonic-next-generation-speech-to-speech-model-for-conversational-ai ; model cards: https://docs.aws.amazon.com/bedrock/latest/userguide/model-card-amazon-nova-2-5-sonic.md
- Nova Sonic virtual standardized patient (IWSDS 2026): https://aclanthology.org/2026.iwsds-1.16 (PDF: https://aclanthology.org/2026.iwsds-1.16.pdf)
- PersonaPlex: https://research.nvidia.com/labs/adlr/personaplex ; https://github.com/NVIDIA/PersonaPlex ; https://arxiv.org/abs/2602.06053 ; https://huggingface.co/nvidia/personaplex-7b-v1
- Nemotron VoiceChat summary: https://rits.shanghai.nyu.edu/ai/nvidia-releases-nemotronlabs-voicechat-an-open-full-duplex-voice-model [S]
- Deepgram Flux: https://deepgram.com/flux ; https://deepgram.com/blog/introducing-flux-conversational-speech-recognition
- AssemblyAI pricing/latency: https://www.assemblyai.com/pricing.md ; https://www.assemblyai.com/compare/speechmatics-vs-assemblyai [vendor-biased]
- OpenAI gpt-4o-mini-tts: https://developers.openai.com/api/docs/models/gpt-4o-mini-tts
- Chatterbox Turbo: https://huggingface.co/ResembleAI/chatterbox-turbo ; retirement note: https://www.resemble.ai/chatterbox-turbo/
- Open TTS comparisons (secondary, numbers disagree): https://codersera.com/blog/orpheus-3b-tts-vs-sesame-csm-1b-ai-speech-synthesis-for-emotion-conversational-depth/
- Hume shutdown and Google hire: https://www.voiceaispace.com/news/voice-ai-news-2026-10-04-w40 ; https://www.stork.ai/blog/hume-ai-alternatives-2026 ; https://techcrunch.com/2026/01/22/google-reportedly-snags-up-team-behind-ai-voice-startup-hume-ai ; https://dev.hume.ai/docs/speech-to-speech-evi/overview (the page I could fetch now only shows Audio Decisions; sunset text quoted by search summary, not seen by me directly)
- Voice AI news, ElevenLabs Realtime and Inworld/Ultravox: https://www.voiceaispace.com/news/voice-ai-news-2026-11-08-w45
- Microsoft RESPOND (proactive backchannels): https://www.microsoft.com/en-us/research/?p=1166807
- Avatar vendors: HeyGen LiveAvatar help: https://help.heygen.com/en/articles/10060327-heygen-api-liveavatar-pricing-subscriptions-explained ; Tavus pricing: https://www.tavus.io/pricing ; Simli roundups: https://lemonslice.com/i/best-avatar-api [S]
- NVIDIA Audio2Face open source: https://developer.nvidia.com/blog/nvidia-open-sources-audio2face-animation-model ; https://github.com/NVIDIA/Audio2Face-3D-SDK
- TalkingHead.js: https://github.com/met4citizen/TalkingHead (npm @met4citizen/talkinghead)
- Ready Player Me shutdown: https://techcrunch.com/2025/12/19/netflix-acquires-gaming-avatar-maker-ready-player-me ; https://avatarsdk.com/blog/2026/08/31/avatar-platforms-2026-whos-alive-whos-gone/
- Virtual patient evidence: MPathic-VR https://www.jmir.org/2019/11/e15459 ; scoping review https://pmc.ncbi.nlm.nih.gov/articles/PMC9166208 ; communication training review https://arxiv.org/pdf/2104.00316 ; Frontiers embodied VP overview https://www.frontiersin.org/journals/virtual-reality/articles/10.3389/frvir.2022.827312/pdf ; uncanny valley in virtual consultations https://pmc.ncbi.nlm.nih.gov/articles/PMC7924424 ; avatar stylization and trust (IEEE VR 2024) https://www.cs.ucdavis.edu/~neff/papers/Avatar_Stylization_and_Trust_IEEE_VR_2024.pdf ; pain-expression avatar/robot study https://www.ncbi.nlm.nih.gov/pmc/articles/PMC8913843/ ; LLM VP feasibility JMIR 2025 https://pubmed.ncbi.nlm.nih.gov/41135055/

Known gaps (not researched or not verified): Vapi/Retell internals; D-ID/Anam latency; Speechmatics independent numbers; Sesame CSM real latency; exact LiveKit/Pipecat parameter names for minimum interruption duration/words (from memory); OpenAI per-minute realtime cost; independent time-to-first-audio benchmarks for any S2S API; Whisper-variant streaming options; JMIR 2016 "Using virtual patients to teach empathy" (not read).
