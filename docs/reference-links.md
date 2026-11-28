# Reference links (libraries and versions in use)

Rule (CLAUDE.md §4 "Libraries first"): record every library you use with its pinned version and
the docs for that version. Versions below are from `package-lock.json` (2026-11-28) unless marked
**stage 2** (named in a brief for after the demo works; not installed: check npm, then install with
the lockfile workflow in [`docs/build/README.md`](build/README.md) §8 and update this row).
All **Stage-1** libraries are installed (CM, 2026-11-28 revision); no session needs to touch the
lockfile for Stage 1.

| Library | Version | Used by | Docs |
|---|---|---|---|
| TypeScript | 5.9.3 | all | https://www.typescriptlang.org/docs/handbook/2/objects.html#extending-types |
| vitest | 5.1.2 | all (tests, projects) | https://vitest.dev/guide/projects |
| tsx | 4.23.15 | engine CLI, agent, server dev | https://tsx.is |
| @types/node | 26.6.11 | all | https://www.npmjs.com/package/@types/node |
| zod | 4.6.7 | engine, agent, server | https://zod.dev (JSON Schema: https://zod.dev/json-schema) |
| openai | 6.49.0 (same version as the LiveKit plugin) | engine (LlmClient, analyzer) | https://github.com/openai/openai-node (`prompt_cache_key` on chat completions, `completions.d.ts` ~:1769; prompt caching guide https://developers.openai.com/api/docs/guides/prompt-caching, #120) |
| undici (bundled in Node, not an npm dep) | 7.16.0 on Node 24.9 (`process.versions.undici`) (#83) | engine (`llm/keepAlive.ts`: a keep-alive `Agent` of the bundled undici, passed to the openai SDK as `fetchOptions.dispatcher`) | https://github.com/nodejs/undici/blob/v7.16.0/docs/docs/api/Client.md (`keepAliveTimeout` default 4e3 ms, overridden by server keep-alive hints; `keepAliveMaxTimeout` 600e3) · https://github.com/nodejs/undici/blob/v7.16.0/lib/global.js (`Symbol.for('undici.globalDispatcher.1')`, global Agent installed on load) · openai 6.49.0 verified in `node_modules/openai/internal/shims.js` (`getDefaultFetch` = global fetch), `client.js` (:172 `fetchOptions`, :642 merged into every request), `resources/models.js` (:16 `models.retrieve` = GET `/models/{model}`, no tokens) |
| openai Structured Outputs (`response_format: {type:"json_schema", json_schema:{name, strict:true, schema}}`, `seed`, `reasoning_effort`) + zod `z.toJSONSchema(schema,{target:"draft-7"})` | openai 6.49.0, zod 4.6.7 (#128 case-factory spike) | spikes/case-factory (`src/llm.ts`) | https://developers.openai.com/api/docs/guides/structured-outputs (strict subset: all fields required, `additionalProperties:false`, optional = union with null) · verified in `node_modules/openai/resources/chat/completions/completions.d.ts` (:1823 `response_format`, :1840 `seed`), `resources/shared.d.ts` (:226 `ResponseFormatJSONSchema.JSONSchema`); zod JSON Schema https://zod.dev/json-schema |
| dotenv | 18.0.10 | agent, server | https://github.com/motdotla/dotenv |
| @livekit/agents | 1.11.0 | agent | https://docs.livekit.io/agents/ · https://github.com/livekit/agents-js (verified in `node_modules/@livekit/agents/dist/voice/`: `turn_config/*.d.ts`, `agent_session.d.ts`, `room_io/room_io.js`) |
| @livekit/agents metrics (`metrics.AgentMetrics`: `STTMetrics.audioDurationMs`, `TTSMetrics.charactersCount/audioDurationMs/inputTokens/outputTokens`, `RealtimeModelMetrics.*TokenDetails`) | 1.11.0 (T-CM41 #72) | agent (`apps/agent/src/usageMetrics.ts`) | https://docs.livekit.io/agents/ · verified in `node_modules/@livekit/agents/dist/metrics/base.d.ts`, `dist/tts/tts.js` (:428-470), `dist/stt/stt.js` (:263) |
| @livekit/agents aligned transcripts (`USERDATA_TIMED_TRANSCRIPT`, `voice.createTimedString`; session TTS `tts.StreamAdapter` has `capabilities.alignedTranscript`, so the transcription node reads the frames' timed transcripts, not the reply text) | 1.11.0 (#92) | agent (`pipelines/cascade/segmentAudio.ts`) | https://github.com/livekit/agents-js · verified in `node_modules/@livekit/agents/dist/tts/stream_adapter.js` (:23, :163-172), `dist/voice/agent_activity.js` (:3118-3149, :3313, :3348), `dist/voice/generation.js` (:765-769 timed texts from frame userdata, :814-877 `forwardText` / `forwardedTextFor`), `dist/voice/transcription/synchronizer.js` (:192-276, :766-777 flush skips `endTextInput` when nothing was captured) |
| @livekit/agents-plugin-openai | 1.11.0 | agent (STT, TTS) | https://github.com/livekit/agents-js |
| @playwright/test | 1.65.1 (T-CM5 UI loop; Chromium only; after `npm ci` run `npx -w @vip/web playwright install chromium` once) | web (e2e try-out, screenshots) | https://playwright.dev/docs/screenshots · https://playwright.dev/docs/test-webserver |
| @axe-core/playwright | 4.14.1 (**optional**, T-CM5 UI loop) | web (a11y check) | https://playwright.dev/docs/accessibility-testing |
| @livekit/agents-plugin-elevenlabs | 1.11.0 (**stage 2**, T-CM9; types checked via `npm pack` 2026-11-28) | agent (TTS adapter) | https://github.com/livekit/agents-js/tree/main/plugins/elevenlabs · https://elevenlabs.io/docs/overview/models |
| @livekit/agents realtime (`openai.realtime.RealtimeModel`, `voice.Agent.onUserTurnCompleted` + `voice.StopResponse`, `session.generateReply({instructions})`, `user_input_transcribed`) | 1.11.0 (T-CM10, pipeline A) | agent (`pipelines/realtime/`, `providers/openaiRealtime.ts`) | https://docs.livekit.io/agents/models/realtime/plugins/openai/ · https://docs.livekit.io/agents/build/turns/ · verified in `node_modules/@livekit/agents/dist/llm/openai_realtime/realtime_model.js` (:709 per-turn instructions are appended to session instructions, :1850 `response.create`), `dist/voice/agent_activity.js` (:2470 `userTurnCompletedImpl`, :1493 realtime input transcription, :4214 realtime `generateReply`), `dist/voice/room_io/room_io.js` (:33 default text input callback) |
| @livekit/agents-plugin-silero | 1.11.0 | agent (VAD) | https://github.com/livekit/agents-js |
| @livekit/agents-plugin-silero `VAD.load({activationThreshold, minSpeechDuration, minSilenceDuration})` (ms; defaults 0.5 / 50 / 550; `VADOptions` not exported from the index, so `Parameters<typeof VAD.load>[0]`) | 1.11.0 (#98) | agent (`vadOptions.ts`, `main.ts` prewarm) | https://github.com/livekit/agents-js/tree/main/plugins/silero · verified in `node_modules/@livekit/agents-plugin-silero/dist/vad.d.ts` (:5-20, :60), `dist/vad.js` (:12-21 defaults) |
| @livekit/agents-plugin-openai `STT` options `noiseReductionType` (`'near_field' \| 'far_field'`, sent as `audio.input.noise_reduction`), `prompt`, `language`, `turnDetection` (server VAD, replaces the plugin default `{threshold 0.5, prefix_padding_ms 600, silence_duration_ms 350}` whole); realtime transcripts carry `confidence: 1` (no usable confidence) | 1.11.0 (#98) | agent (`providers/openai.ts` `openaiSttOptions`) | https://github.com/livekit/agents-js/tree/main/plugins/openai · verified in `node_modules/@livekit/agents-plugin-openai/dist/stt.d.ts` (`STTOptions`), `dist/stt.js` (:43-48 server VAD default, :74-85 prompt/language, :171-182 `session.update`, :791-804 `confidence: 1`), `node_modules/@livekit/agents/dist/llm/openai_realtime/api_proto.d.ts` (:45-68) |
| @livekit/agents `voice.Agent.sttNode` / `Agent.default.sttNode` (override to filter final transcripts; an empty or missing final never starts a user turn) | 1.11.0 (#98) | agent (`PatientAgent.sttNode`, `sttJunkFilter.ts`) | https://docs.livekit.io/agents/build/nodes/ · verified in `node_modules/@livekit/agents/dist/voice/agent.js` (:238, :317-380), `dist/voice/audio_recognition.js` (:939-1010 final transcript handling, :1188 and :1417 EOU skipped without transcript) |
| LiveKit enhanced noise cancellation (`@livekit/noise-cancellation-node`, Krisp / BVC) | **not used** (#98) | — | https://docs.livekit.io/transport/media/enhanced-noise-cancellation/ (read 2026-11-28): "available when you use LiveKit Cloud for realtime transport"; the demo runs self-hosted `livekit-server --dev`. The self-hosted path named there (ai-coustics) needs its own licence key |
| OpenAI realtime transcription session (`audio.input.noise_reduction` near_field = close-talking mics / far_field = laptop or room mics, `null` = off; `transcription.prompt` free text for gpt-4o-transcribe, not for gpt-realtime-whisper; `turn_detection.threshold` 0.0–1.0, default 0.5, higher helps in noisy rooms) | API, read 2026-11-28 (#98) | agent (OpenAI STT) | https://developers.openai.com/api/reference/resources/realtime/client-events · https://developers.openai.com/api/docs/guides/realtime-transcription |
| @livekit/agents-plugin-livekit | 1.11.0 | agent (turn detector) | https://github.com/livekit/agents-js |
| @livekit/agents-plugin-livekit text EOU model files (`download-files`; where the runner looks) | 1.11.0 (#155) | agent (`modelFiles.ts` startup check, `npm run agent:models` = `tsx src/main.ts download-files`) | https://github.com/livekit/agents-js/tree/%40livekit/agents-plugin-livekit%401.11.0/plugins/livekit/src · verified in `node_modules/@livekit/agents-plugin-livekit/src/`: `index.ts` (`downloadFiles()`: for both `MODEL_REVISIONS` `AutoTokenizer.from_pretrained` + `onnx/model_q8.onnx` + `languages.json`), `hf_utils.ts` (`getHFHubCachePath` = `homedir()/.cache/huggingface/hub`, no `HF_HOME`/`HF_HUB_CACHE`; `localFileOnly`: `snapshots/<rev>/` or `refs/<rev>` → `snapshots/<hash>/`), `turn_detector/base.ts` (runner `initialize()`: no `cacheDir` passed, tokenizer `local_files_only`), `turn_detector/constants.ts` (repo `livekit/turn-detector`, `v1.2.2-en`, `v0.4.1-intl`), `turn_detector/index.ts` (registers both runners); `node_modules/@livekit/agents/src/ipc/inference_proc_executor.ts` (:72-79 runners initialise in a forked process that imports only the plugin module, so an in-process `env.cacheDir` from main.ts would not reach it), `src/download.ts` + `src/bin/livekit-agents.ts` (standalone `npx livekit-agents download-files`), `src/cli.ts` (:282 deprecated `download-files` subcommand of `cli.runApp`) |
| @huggingface/transformers `env.cacheDir` / `env.localModelPath` (turn-detector tokenizer) | 4.2.0 (transitive via the LiveKit plugin; #155) | agent (`modelFiles.ts`) | https://github.com/huggingface/transformers.js/blob/4.2.0/packages/transformers/src/env.js · verified in `node_modules/@huggingface/transformers/src/env.js` (`DEFAULT_CACHE_DIR` = `<package>/.cache/`, `localModelPath` = `<package>/models/`: both inside `node_modules`; set only in-process, no env var; `utils/hub.js` reads only `HF_TOKEN`/`HF_ACCESS_TOKEN`), `utils/hub.js` (:126-146 cache key `<repo>/<revision>/<file>` for a non-`main` revision), `utils/model_registry/get_tokenizer_files.js` (`tokenizer.json` + `tokenizer_config.json`; metadata probe without revision → may HEAD huggingface.co at agent start) |
| @livekit/agents-plugin-anam `AvatarSession({personaConfig: {name, avatarId, avatarModel}, apiKey})` → `start(session, room)` before `session.start`; sets `session.output.audio = DataStreamAudioOutput` (waits for the avatar's video track) only after Anam accepted the session; `waitForJoin({timeout})`, `aclose()` from `voice.AvatarSession` | 1.11.0 (**stage 2**, #93, D-CM48) | agent (`avatar/anam.ts`) | https://docs.livekit.io/agents/models/avatar/plugins/anam/ · https://anam.ai/docs/integrations/livekit/configuration (public `LIVEKIT_URL`, Director Notes via `lk.transcription`) · https://anam.ai/docs/api-reference/avatars/list-avatars.md (stock avatar IDs) · verified in `node_modules/@livekit/agents-plugin-anam/src/avatar.ts`, `node_modules/@livekit/agents/dist/voice/avatar/avatar_session.js` |
| @livekit/agents `AgentSession.output` (`AgentOutput.audio` = prototype get/set accessor; setting it detaches the old sink and attaches the new one) and `RoomIO.start` (keeps a pre-set `output.audio` as external, else installs its own) | 1.11.0 (#126) | agent (`avatar/anam.ts` `guardAudioOutput`: instance-level `audio` accessor ignoring a late `DataStreamAudioOutput`) | verified in `node_modules/@livekit/agents/dist/voice/io.js` (`class AgentOutput`, ~l.270-345), `voice/agent_session.js` (`get output`, ~l.389), `voice/room_io/room_io.js` (~l.427-478), `node_modules/@livekit/agents-plugin-anam/src/avatar.ts` (~l.81); https://github.com/livekit/agents-js/tree/main/agents/src/voice/io.ts |
| @livekit/rtc-node | 1.2.3 | agent (room, text streams) | https://github.com/livekit/node-sdks |
| livekit-server-sdk | 2.20.1 (declared in `apps/server` and `apps/agent`) | server (T-CM5), agent token script (T-CM4) (AccessToken, RoomConfiguration, RoomAgentDispatch) | https://github.com/livekit/node-sdks |
| livekit-server (binary) | 1.13.11 (brew, via `npm run setup` = `scripts/install.sh`, T-CM6; checked 2026-11-28) | local dev + demo | https://github.com/livekit/livekit · https://docs.livekit.io/home/self-hosting/local/ |
| fastify | 5.12.8 | server (T-CM5) | https://fastify.dev/docs/latest/ |
| @fastify/cors | 11.4.3 | server (T-CM5) | https://github.com/fastify/fastify-cors |
| @fastify/sse | 0.6.2 (exact) | server (text-mode SSE, T-CM5) | https://github.com/fastify/sse#readme (POST route: `{ sse: 'manual' }` or `'only'`; `reply.sse.send(asyncIterable)`) |
| fastify-sse-v2 | not used | — | rejected: depends on `fastify-plugin` ^4 (Fastify 4 era) + old `it-*` streams, last release 2026-01; `@fastify/sse` is the official Fastify-org plugin, peer `fastify ^5`, releases monthly (0.6.2 on 2026-11-20) |
| pino | 10.4.0 (engine; LiveKit uses its own 8.x) | engine (turn logs) | https://getpino.io |
| fuse.js | 7.5.0 | engine (fuzzy keywords) | https://www.fusejs.io |
| compromise | stage 2 (14.x), lemmatisation | engine (normalisation, questions) | https://github.com/spencermountain/compromise |
| wink-nlp | stage 2, alternative to compromise | engine | https://www.npmjs.com/package/wink-nlp |
| pure-rand | stage 2 (8.x), only if needed | engine (seeded choice) | https://github.com/dubzzz/pure-rand |
| fast-check | stage 2, property tests | engine | https://fast-check.dev |
| react / react-dom | 19.3.1 | web | https://react.dev |
| @huggingface/transformers | 4.3.2 (**stage 2**, flagger embedder, research 17; npm version checked 2026-11-28; Node backend unverified; note #61: lockfile has 4.2.0 installed transitively, not a direct dep) | engine (local embeddings / classifier) | https://github.com/huggingface/transformers.js · models: https://huggingface.co/Xenova/all-MiniLM-L6-v2 · https://huggingface.co/Xenova/multilingual-e5-small |
| onnxruntime-node | 1.31.1 (**stage 2, only if used directly**; npm version checked 2026-11-28; note #61: lockfile has 1.24.3 installed transitively) | engine | https://onnxruntime.ai/docs/get-started/with-javascript/node-js.html (page not read) |
| Llama Prompt Guard 2 (22M/86M) | **stage 2 option** (Llama 4 Community licence, gated) | flagger `jailbreak` signal | https://huggingface.co/meta-llama/Llama-Prompt-Guard-2-22M |
| @types/react / @types/react-dom | 19.3.3 / 19.3.0 | web | https://www.npmjs.com/package/@types/react |
| vite | 8.4.0 | web | https://vite.dev/guide/ (proxy: https://vite.dev/config/server-options#server-proxy) |
| @vitejs/plugin-react | 6.3.0 | web | https://github.com/vitejs/vite-plugin-react |
| livekit-client | 2.25.0 | web | https://docs.livekit.io/reference/client-sdk-js/ · https://github.com/livekit/client-sdk-js |
| livekit-client `AudioCaptureOptions` (`echoCancellation`, `noiseSuppression`, `autoGainControl`, experimental `voiceIsolation`) via `localParticipant.setMicrophoneEnabled(enabled, options)` | 2.25.0 (#98; its `audioDefaults` already set all four true) | web (`voice/micCapture.ts`, `voice/livekitTransport.ts`) | https://docs.livekit.io/reference/client-sdk-js/interfaces/AudioCaptureOptions.html · https://w3c.github.io/mediacapture-extensions/#voiceisolation-constraint · verified in `node_modules/livekit-client/dist/src/room/track/options.d.ts` (:227-268), `dist/src/room/participant/LocalParticipant.d.ts` (:105), `dist/livekit-client.esm.mjs` (`audioDefaults`) |
| @livekit/components-react | 2.9.26 | web | https://docs.livekit.io/reference/components/react/ · https://github.com/livekit/components-js |
| @livekit/components-styles | 1.2.0 | web | https://github.com/livekit/components-js |
| @microsoft/fetch-event-source | 2.0.1 (exact) | web (SSE over POST, text mode) | https://github.com/Azure/fetch-event-source#readme (`fetchEventSource(url, {method:'POST', body, signal, onmessage, openWhenHidden: true})`) |
| eventsource-parser | not used | — | alternative to fetch-event-source |
| jsdom | 29.1.1 (exact, devDep of @vip/web) | web component tests (`// @vitest-environment jsdom`) | https://github.com/jsdom/jsdom/tree/29.1.1 (31.x needs Node ≥ 24.15; 29.x runs on Node ^22.13 / ≥ 24) |
| @testing-library/react · /dom · /user-event | 16.3.3 · 10.4.2 · 14.6.13 (exact, devDeps of @vip/web) | web component tests | https://testing-library.com/docs/react-testing-library/intro · https://testing-library.com/docs/dom-testing-library/intro (`@testing-library/dom`, peer of /react) · https://testing-library.com/docs/user-event/intro (`@testing-library/user-event`) |
| concurrently | 10.0.7 (exact, root devDep) | `npm run demo` one-laptop start (T-CM6) | https://github.com/open-cli-tools/concurrently#readme (`concurrently -n server,agent,web -c auto "…" "…"`, `--kill-others-on-fail`) |
| npm 12 (via `npx npm@12.2.3`) | 12.2.3, lockfile edits only | adding/updating deps (README §8) | https://docs.npmjs.com/cli/v12/commands/npm-install — npm 11.6 drops the platform entries of `rolldown`/`lightningcss` from the lockfile on any `npm install`, which breaks vitest and vite ("Cannot find native binding") |
| Intl.Segmenter | built in (Node 22, browsers) | engine (sentences) | https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/Intl/Segmenter |
| node:util parseArgs | built in (Node 22) | engine CLI | https://nodejs.org/api/util.html#utilparseargsconfig |
| node:readline | built in (Node 22) | engine CLI | https://nodejs.org/api/readline.html |
| OpenAI API (TTS `instructions` ≤ 4096 chars; voices incl. verse / marin / cedar, marin / cedar recommended, #75, read 2026-11-28; STT models) | API | agent | https://developers.openai.com/api/docs/guides/text-to-speech · https://developers.openai.com/api/reference/resources/audio/subresources/speech/methods/create · https://platform.openai.com/docs/guides/text-to-speech · https://platform.openai.com/docs/guides/speech-to-text |
| OpenAI deprecations / latency / caching / fast mode (research 15, D-CM17) | API docs, read 2026-11-28 | brain, actor, probe | https://developers.openai.com/api/docs/deprecations (gpt-5-nano/-mini 2026-12-11; gpt-4.1* 2027-01-14; gpt-4o-mini-tts 2027-01-06; gpt-4o-transcribe 2027-02-26) · https://developers.openai.com/api/docs/guides/latency-optimization · https://developers.openai.com/api/docs/guides/prompt-caching · https://developers.openai.com/api/docs/guides/fast-mode · https://developers.openai.com/api/docs/models/gpt-6-luna (default `reasoning_effort` medium; `none` accepted) |
| OpenAI API pricing (standard tier, per 1M tokens: gpt-5.4 $2.50 in / $0.25 cached / $15 out, <=272K context; gpt-5.4-mini $0.75 / $0.075 / $4.50) (#105 slow brain arm C2 = gpt-5.4, same family and params as the fast brain) | API docs, read 2026-11-28 | `packages/shared/src/pricing.ts`, slow brain | https://developers.openai.com/api/docs/pricing |
## PriMock57 transcript ingestion (T-CM8, #7)

PriMock57 text transcripts and provenance are pinned to upstream commit `cd2ac707ad03cb4d2531f4ec6b90c659bf4357c5`:
[dataset repository](https://github.com/babylonhealth/primock57),
[CC BY4.0 licence](https://github.com/babylonhealth/primock57/blob/cd2ac707ad03cb4d2531f4ec6b90c659bf4357c5/LICENSE.md),
[Praat TextGrid format](https://praat.org/manual/TextGrid_file_formats.html).
The scoped text parser and bounded downloader use Node22 built-ins; no dependency was added. Existing npm parser
candidates were old or untyped (details in the benchmark brief). Dataset/derived text stays in gitignored `data/`;
the generated attribution and source hashes accompany analysis artifacts.

## Fareez transcript ingestion (T-CM8, #7)

[Figshare version 1](https://doi.org/10.6084/m9.figshare.16550013.v1),
[official metadata](https://api.figshare.com/v2/articles/16550013/versions/1),
[source paper](https://pmc.ncbi.nlm.nih.gov/articles/PMC9203765/).
The CC0 archive (file 30598530) is pinned to 1,034,153,474 bytes, MD5
`9c79f2050dbdaf13fb1c2c5d38587d60`, and SHA-256
`20ef65540768d49ab6368672994aaef6acb21117d139e5d91e76a32432da951e`.
The offline adapter uses Node built-ins and the installed system `unzip` through `execFile`; no npm dependency was
added. Only whitelisted text members are read; source audio is not extracted. The primary paper's edited-text /
minimized-disfluency caveat accompanies the strict accepted subset and every comparison report that includes it.

## Live avatar research (#63, D-CM41; checked 2026-11-28)

Research only; no avatar dependency installed. The [comparison and full primary-source audit](vip-design/research/18-live-avatar-options.md)
distinguishes installed LiveKit Agents JS **1.11.0**, matching published plugin artifacts, Python-only guidance,
marketing latency, unknown runtime results and vendor terms. API options were checked from the exact artifact:
[Anam 1.11.0](https://registry.npmjs.org/@livekit/agents-plugin-anam/-/agents-plugin-anam-1.11.0.tgz),
[Tavus 1.11.0](https://registry.npmjs.org/@livekit/agents-plugin-tavus/-/agents-plugin-tavus-1.11.0.tgz),
[LiveAvatar 1.11.0](https://registry.npmjs.org/@livekit/agents-plugin-liveavatar/-/agents-plugin-liveavatar-1.11.0.tgz),
[LemonSlice 1.11.0](https://registry.npmjs.org/@livekit/agents-plugin-lemonslice/-/agents-plugin-lemonslice-1.11.0.tgz).

- [LiveKit avatar worker overview](https://docs.livekit.io/agents/models/avatar/), [Anam guide](https://docs.livekit.io/agents/models/avatar/plugins/anam/), [Tavus guide](https://docs.livekit.io/agents/models/avatar/plugins/tavus/), [LiveAvatar guide](https://docs.livekit.io/agents/models/avatar/plugins/liveavatar/), [Simli guide](https://docs.livekit.io/agents/models/avatar/plugins/simli/).
- [Anam own-TTS protocol](https://anam.ai/docs/javascript-sdk/examples/custom-tts.md), [Director Notes](https://anam.ai/docs/personas/director-notes), [LiveAvatar LITE events](https://docs.liveavatar.com/docs/lite-mode/events.md), [Simli audio format](https://docs.simli.com/api-reference/audio-info).
- [Audio2Face SDK](https://github.com/NVIDIA/Audio2Face-3D-SDK), [MuseTalk](https://github.com/TMElyralab/MuseTalk), [TalkingHead](https://github.com/met4citizen/TalkingHead), [HeadAudio](https://github.com/met4citizen/HeadAudio).
- [Anam terms](https://anam.ai/terms-of-service), [HeyGen terms](https://www.heygen.com/terms), [LemonSlice terms](https://lemonslice.com/terms): benchmark/publication restrictions must be resolved before a future public measured spike; research does not approve one.

## Case-factory spike (#128)

| Source | Version | Used by | Link |
|---|---|---|---|
| DEGAM S3 guideline "Brustschmerz" (AWMF 053-023), (c) DEGAM, excerpts only | 2.2 (revised 06/2024), accessed 2026-11-28 | `spikes/case-factory/guidelines/degam-brustschmerz.excerpts.md` (disease module for stable angina) | https://register.awmf.org/assets/guidelines/053-023l_S3_Brustschmerz%E2%80%93primaeraerztliche-Versorgung_2025-07.pdf · https://www.degam.de/leitlinien |
| zod `z.toJSONSchema` (schema for the drafter's structured output; no API call in part B) | 4.6.7 | `spikes/case-factory/src/disease/prompt.ts` | https://zod.dev/json-schema |

## Datasets

| Dataset | Version / licence | Used by | Link |
|---|---|---|---|
| Nemotron-Personas-Germany (`nvidia/Nemotron-Personas-Germany`, 10 Parquet shards, 27 columns) | CC BY 4.0, ungated; read 2026-11-28 (shards 0 and 1) (#101) | persona demographics in `cases/*.case.json` (`person.personaSource`), 6 rows in `cases/sources/nemotron-personas-germany.rows.json`, matcher `scripts/nemotron-match.py`; the shards are never committed. Attribution: "Nemotron-Personas-Germany, (c) NVIDIA Corporation, CC BY 4.0" | https://huggingface.co/datasets/nvidia/Nemotron-Personas-Germany · https://creativecommons.org/licenses/by/4.0/ |
| Wikimedia Commons (image source of the image bank, #133 / #134, D-LM4) | per file: only public domain, CC0, CC BY or CC BY-SA, read from the file page (Commons API `imageinfo` / `extmetadata`: `LicenseShortName`, `Artist`); real images only, no AI-generated ones; read 2026-11-28 | `cases/images/*` + `cases/images/CREDITS.md` (title, page URL, author, licence, changes per file), table `packages/engine/src/diagnostics/imageBank.ts`; resized / cropped with Pillow 12.1.1 (local Python, not a repo dependency), EXIF stripped, at most 400 kB each. The student sees author + licence only (a file title can name the diagnosis) | https://commons.wikimedia.org/wiki/Commons:Reusing_content_outside_Wikimedia · https://commons.wikimedia.org/w/api.php?action=help&modules=query%2Bimageinfo |
| pyarrow (Python, `scripts/nemotron-match.py` only, not an npm dep) | 21.0.0 (local) | read Parquet (`pyarrow.parquet.read_table(path, columns=[...])`) | https://arrow.apache.org/docs/21.0/python/parquet.html |
| pandas (Python, same script) | 2.3.3 (local) | filter / rank rows | https://pandas.pydata.org/pandas-docs/version/2.3.3/ |
| mulberry32 PRNG (hand-written, ~10 lines, no dep) | n/a | `spikes/case-factory/src/persona/prng.ts` (#128 seeded persona sampler) | https://gist.github.com/tommyettinger/46a874533244883189143505d203312c (public domain; not cryptographic) |

## OpenAI models (#105)

- [gpt-5.4 model page](https://developers.openai.com/api/docs/models/gpt-5.4), read 2026-11-28: "Reasoning.effort supports: none (default), low, medium, high and xhigh." So `SLOW_BRAIN_REASONING=medium` is valid for gpt-5.4 (arm C2). The same check for gpt-5.4-mini rests on the live 2026-11-28 runs (#59: `none` accepted, `minimal` rejected; `low` is used by arm B and verified by the first live call).
