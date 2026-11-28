# Decisions

How this file works (`CLAUDE.md` §2.4):

- **Open decisions** are questions the team still has to answer. Anyone can add options,
  trade-offs, spike results or a recommendation. **Humans decide.**
- Once decided, add an entry to the **Decision log** (append-only, newest at the bottom) and
  mark the open decision as `→ decided in D-XX`.
- Decision IDs: `D-` + initials + number (`D-MN1`); seed entries use `D-S1`, `D-S2`, …

---

## Open decisions

### OD-1 Voice pipeline
- **Question:** How does speech get in and out?
- **Options:**
  - A) Speech-to-speech model (e.g. OpenAI Realtime): lowest latency, built-in turn-taking and interruptions; less control between hearing and answering.
  - B) Cascade speech-to-text → LLM → text-to-speech: more control (e.g. check disclosure between steps), more latency, own turn-taking needed.
  - C) Text first, voice later: fastest start, but misses the "talk to" core of the challenge.
- **Notes:** Avelios provides a capped OpenAI key. Measure latency in any spike.
- **Research (CM, 2026-11-28):** recommends **B, cascade** on LiveKit Agents or Pipecat (streaming STT → our LLM → expressive TTS, est. 0.8–1.3 s); keeps a controlled text step for disclosure. The only published voice virtual-patient study (speech-to-speech, Nova Sonic) found role confusion and oversharing. Needs STT/TTS keys besides OpenAI (see T-S11). Details: `docs/vip-design/research/06-voice-emotion-avatar.md`, `docs/vip-design/research/11-voice-privacy-vendor-checks.md`.
- **Status:** → decided in D-CM2 (B, cascade on LiveKit Agents for Node) and D-CM3 (OpenAI-only STT/TTS/LLM, so no extra keys needed for now); **amended by D-CM14: try A and B side by side** (B default, A = T-CM10, A/B report decides the demo)

### OD-2 Voice transport
- **Question:** If we use a realtime model, how does the browser connect?
- **Options:** A) WebRTC directly from the browser with a short-lived token from our backend · B) WebSocket relayed through our backend (raw audio easier to access for lip-sync and logging, one extra hop).
- **Status:** → decided in D-CM2 (A, WebRTC via LiveKit; short-lived token + agent dispatch from our server)

### OD-3 Frontend stack
- **Options:** React (Vite) · Next.js · plain HTML/JS · other
- **Status:** → decided in D-CM4 (React + Vite + TypeScript)

### OD-4 Backend
- **Options:** Python (FastAPI) · Node (Express/Fastify) · minimal serverless function only for issuing tokens
- **Status:** → decided in D-CM1 (TypeScript)

### OD-5 Selective disclosure strategy
- **Question:** How do we make sure the patient reveals facts only when asked?
- **Options:**
  - A) Prompt-only: all facts with reveal rules in the prompt.
  - B) Gated: hidden facts are fetched (e.g. via a tool call) only when the question matches.
  - C) Multi-agent: a separate component decides what may be revealed (research example: EasyMED, ACL 2026).
- **Recommendation so far:** start with A as a baseline, measure leak rate with the eval, then decide.
- **Research (CM, 2026-11-28):** prior work (EasyMED, MedConceal, PatientSim) supports **C**: a Director decides what may be said, the speaking model only sees released facts (built into case schema v0.2 as `SpeakerContext`). A is still a useful baseline to measure leak rate against. Details: `docs/vip-design/research/01-simulated-patients-prior-art.md`, `docs/vip-design/research/02-personas-roleplay.md`.
- **Implementation note (CM, 2026-11-28, prototype plan T-CM1):** the prototype implements **C**: the engine decides with deterministic release rules (CONTRACTS §1 "Release rules") and a rule-based TurnAnalyzer on the hot path (≤ 30 ms; optional LLM analyzer only with a 250 ms timeout); the Speaker only sees `SpeakerContext` (§5). A (prompt-only) stays possible as an eval baseline by swapping the policy. Recommendation, not a decision — team to confirm.
- **Status:** open — **decided by D-CM15 (hybrid two-speed Director: LLM understands and proposes, rules decide what is revealed)**; **amended by D-CM16: Stage 1 = one brain LLM checked by hard case rules; the hybrid and the slow brain move to Stage 2**

### OD-6 Embodiment
- **Options:** none · 2D · 3D in the browser (Three.js, e.g. TalkingHead library) · video-avatar service
- **Notes:** Ready Player Me shut down on 31 Jan 2026 — many tutorials still point to it. Pain highlights on a 3D body must only appear after the right question (otherwise the avatar leaks the answer).
- **Research (CM, 2026-11-28):** no study shows a face improves history-taking learning; failures in practice are behavioural. Suggestion: voice first, optional stylised 2D face from emotion tags; live-generated avatar as phase 2. Details: `docs/vip-design/research/06-voice-emotion-avatar.md`.
- **Status:** open

### OD-7 Case format and validation
- **Options:** JSON + JSON Schema · YAML · Pydantic or Zod model as single source of truth
- **Recommendation (CM, 2026-11-28):** JSON files typed by the v0.2 types (CONTRACTS §1), validated at runtime with **Zod** as single source of truth (backend is TypeScript, D-CM1); Zod can also export a JSON Schema for LLM structured output.
- **Note (CM, 2026-11-28):** the prototype uses Zod 4.6.7 in T-CM2 (`packages/engine/src/cases/`) for case validation and env config; still team to confirm.
- **Status:** open

### OD-8 Evaluation approach
- **Question:** Which metrics, which judge, how do we validate the judge?
- **Candidates:** disclosure recall, leak rate, invented facts, contradictions, jargon rate, persona distinctness, latency p50/p95; judge checked against hand labels from our medical teammate.
- **Research (CM, 2026-11-28):** no validated realism scale for LLM patients exists. Proposed package: consistency regression with leak probes, blinded persona-distinctness test, A/B against human transcripts (PriMock57 CC BY 4.0, Fareez CC0), adapted MaSP authenticity items. Details: `docs/vip-design/research/01-simulated-patients-prior-art.md`, `docs/vip-design/research/12-nemotron-and-dataset-licences.md`.
- **Status:** open

### OD-9 Repo layout
- **Example proposal:** `web/` · `server/` · `cases/` · `eval/` · `docs/` · `spikes/` · `coordination/`
- **Status:** → decided in D-CM5 (npm workspaces: `packages/shared`, `packages/engine`, `apps/agent`, `apps/server`, `apps/web`, `cases/`)

---

## Decision log

```text
ID   | date       | decision                                                        | reason                                              | decided by
D-S1 | 2026-11-28 | Coordinate via files in this repo (CLAUDE.md + coordination/)   | Works with every Claude access, no extra setup       | team
D-S2 | 2026-11-28 | Repo artifacts (code, docs, commits) and patient dialogue in English | Matches the patient language, readable for everyone | team
D-CM1 | 2026-11-28 | Backend language: TypeScript (Node)                            | Case types and runtime validation (Zod) shared across the stack; frontend still open (OD-3) | clemens (team to confirm)
D-CM2 | 2026-11-28 | Voice: cascade STT → engine → TTS on LiveKit Agents for Node (WebRTC via LiveKit, token + agent dispatch from our server); closes OD-1 (B) and OD-2 (A) | Keeps a controlled text step for disclosure between hearing and speaking; built-in turn detection, interruptions, transcripts; same language as the backend | clemens (team to confirm)
D-CM3 | 2026-11-28 | OpenAI only for now: STT gpt-4o-transcribe, TTS gpt-4o-mini-tts with per-reply `instructions`, LLM via OpenAI chat; each behind an adapter (LiveKit plugins, `LlmClient`) so ElevenLabs/Deepgram etc. can be swapped in later | One capped key we already have (Avelios); no extra vendor accounts; emotion via TTS instructions | clemens (team to confirm)
D-CM4 | 2026-11-28 | Frontend: React + Vite + TypeScript with livekit-client + @livekit/components-react; closes OD-3 | Ready-made LiveKit voice hooks/components; fast dev server; shares types with the backend | clemens (team to confirm)
D-CM5 | 2026-11-28 | Repo layout: npm workspaces `packages/shared` (contracts, types only), `packages/engine` (patient engine, no LiveKit), `apps/agent`, `apps/server`, `apps/web`, `cases/`, `docs/`, `coordination/` (CLAUDE.md §4); closes OD-9 | Strict frontend/backend separation; engine testable without voice; one place for contracts | clemens (team to confirm)
D-CM6 | 2026-11-28 | LiveKit: local `livekit-server --dev` for development and the demo; no LiveKit Cloud | No account, no cost (Cloud is paid beyond its free tier); only env vars differ if we ever switch | clemens
D-CM7 | 2026-11-28 | OpenAI STT/TTS/LLM may process audio outside the EU for the hackathon demo (synthetic cases, team voices only); mention in the pitch | Simplest stack; no real patient data involved (H-15) | clemens
D-CM8 | 2026-11-28 | CONTRACTS.md §1–§5 are owned by CM (clemens) for now. Any change: bump the version, add a changelog line, and post `→ CM` in MESSAGES.md | One owner keeps the interfaces consistent while four tasks build in parallel | clemens
D-CM9 | 2026-11-28 | Amends D-CM8: task owners may make **additive** (non-breaking) changes to packages/shared / CONTRACTS themselves (patch version bump + changelog + MESSAGES `→ CM` afterwards); **breaking** changes need CM's OK first (CONTRACTS.md header) | Waiting for CM on every optional field would stall 4–5 parallel sessions; breaking changes still get one reviewer | clemens
D-CM10 | 2026-11-28 | Build-plan revision after a cold review: `apps/server` moves from T-CM4 to T-CM5 (its only consumer); T-CM4 = LiveKit agent only, first checkpoint a thin voice slice (local LiveKit + token script + fake engine + per-reply TTS instructions, firstAudioMs logged); every brief split into "Stage 1 (first functional prototype)" and "Stage 2 (after the demo works)"; new task T-CM6 "Demo runbook + integration" (install script, one-laptop `npm run demo`, warm-up, hall-noise fallback, backup video, M4/M5 checks); Stage-1 libraries installed once centrally (docs/reference-links.md) | Prove the risky voice path first, cut scope to what the Sunday demo needs, avoid lockfile conflicts and cross-task blocking | clemens
D-CM11 | 2026-11-28 | Shared transport-free Encounter layer (`packages/engine/src/encounter/`, types in `packages/shared/src/encounter.ts`) owns event emission, debug gating, latency and turn-log writing (`buildTurnLogLine`); agent (T-CM4) and server (T-CM5) only adapt transports. Owner T-CM6 (CM), first checkpoint | One place for the student-mode leak rule; later features (exam, debrief, avatar events) built once, not per transport | clemens
D-CM12 | 2026-11-28 | Task board moves to GitHub Issues (labels area/stage/status, milestones M1v–M5 + Stage 2, claim = self-assign + `status:doing`, done = `Closes #n`); BOARD.md becomes a pointer + archive; DECISIONS/CONTRACTS/MESSAGES stay in the repo | Self-assignment and notifications, no merge conflicts on the board, commits/PRs close tasks | clemens
D-CM13 | 2026-11-28 | Voice providers are swappable by env: STT/TTS built only in `apps/agent/src/providers/` behind `TtsAdapter` / `SttFactory`, chosen by `TTS_PROVIDER` / `STT_PROVIDER` (default `openai`); adapters read only provider-neutral data (`plan.affect`, `VoiceProfile`, `segments`), `tts.instructions` is the OpenAI adapter's input; voice ids per provider. ElevenLabs is the planned second provider (T-CM9, Stage 2, #13). Amends D-CM3 | Switch to ElevenLabs (better voice, inline tags, streaming, word alignment) later with one new file and no engine/Encounter/web change | clemens
D-CM14 | 2026-11-28 | Try both OD-1 options: B cascade (default, T-CM4) and A speech-to-speech via OpenAI Realtime (T-CM10, #14, experimental Stage-1 track), selectable per session (`pipeline`, CONTRACTS §2 0.3.2 / §4 0.2.2) behind `VoicePipelineImpl` in `apps/agent/src/pipelines/`. In A the Director stays in charge: engine `externalSpeaker` → `speakerPrompt` from `SpeakerContext` only; heard transcript committed back (match-based, `leak_suspect` events, §5 0.1.3). A/B on latency, leaks, interruptions, naturalness, cost decides the demo pipeline. Amends D-CM2 | Measure instead of assume: A may be faster and more natural, B gives more control; the gated A keeps the closed-world rule | clemens
```
D-CM15 | 2026-11-28 | The Director becomes a hybrid, two-speed "brain"; the voice (Speaker / Realtime model) stays the separate "emotional actor", same process, never one model for both. Principle: the LLM understands and proposes, deterministic rules decide what may be revealed and guard everything reaching the actor. (1) Fast brain: `HybridAnalyzer` runs `RuleAnalyzer` ∥ `LlmAnalyzer` (small model `ANALYZER_MODEL`, zod-validated structured output, +`appraisal`, `challenge` on `TurnAnalysis`), LLM result if within `ANALYZER_TIMEOUT_MS` (350), else rules; source logged (`rules`/`llm`/`llm_timeout`). Moved from Stage 2 to Stage 1 (T-CM2). (2) Slow brain: `Reflector` (T-CM11, `REFLECTOR_MODEL`), fire-and-forget after `commit`, applied at the next `respond` if ready, never awaited; output `Reflection {moodTarget, stageDirection, lieStance, memory}`. (3) Engine guards: refs only to released facts/ICE, `note`/`memory` leak-checked against unreleased facts, `lieStance` only for case untruths (`admit` never releases alone, it lets the policy accept the student's `challenge`), mood deltas clamped ±0.2/turn. `DisclosurePolicy` (rules) alone decides releases. (4) `SpeakerContext` v0.3.1 `direction`/`memory` reach the Speaker prompt and `renderSpeakerPrompt`. `DIRECTOR=rules` (default) stays the fallback; CONTRACTS §5 0.1.4, §3 0.2.3. Decides OD-5; revises the rule-based-only Director of the prototype plan (architecture §0b P1); partly closes OD-18 (improvisation memory) | Rules alone cannot read free speech, tone or a challenged lie; an LLM alone could leak. Split: the LLM proposes in a closed vocabulary, rules gate, so leak safety is kept; worst case +350 ms on the hot path, slow brain +0. `DIRECTOR=hybrid` becomes the demo default only after a paid latency probe (human yes) | clemens
D-CM16 | 2026-11-28 | Amends D-CM15: Stage 1 has exactly two LLMs per turn, one brain and one actor. (1) Brain = `LlmDirector`: one structured-output call per student turn before the actor (`BRAIN_MODEL`, client only via `createLlmClient`, zod-validated JSON); input `BrainInput` = full case (it may know everything), `SessionState` (stages = what was heard), rapport + affect, heard history, utterance, turn; output `BrainDecision` = `analysis` (topics each with an `evidence` span, acts), `releases`, `iceReleases`, `deflections`, `lie?` (`state`/`maintain`/`correct`), `appraisal`, `direction?`, `end?`, `reason`. (2) Guard = hard case rules in the engine (T-CM2): ids exist, legal stage steps, caps; a release needs its case trigger to fire from the guarded analysis, `rapport>=x` gates against engine-tracked rapport, `untruth` → `corrected` only when `caughtWhen` is satisfied (the brain's `correct` alone is not enough; default stance maintain, research 13 R4), `not_in_case` → deflection; implemented as the rule policy's own "is this release allowed now?" predicate (one source of truth with the rule Director); topics without a found `evidence` span dropped (R2; union with `RuleAnalyzer` allowed); blocked → `release_blocked:<id>:<rule>`; `direction.note` leak-checked; appraisal clamped ±0.2. Fallback: brain timeout (`BRAIN_TIMEOUT_MS`, 1500, tune after the latency probe) or invalid JSON → rule Director for the turn, event `brain_fallback`; `DIRECTOR=rules` = rule Director only (free, tests/CI). (3) Stage 1: brain proposes, hard case rules decide; the actor only gets released wording. (4) Moved to Stage 2: D-CM15's hybrid (`HybridAnalyzer` ∥ `LlmAnalyzer`, `DIRECTOR=hybrid`) and the slow brain (`Reflector`, now with research 13 R1: sees only Speaker-visible data + lie metadata); also speculative start on interim transcripts. T-CM11 = "LLM brain (Stage 1) + Reflector (Stage 2)". CONTRACTS §5 0.1.5, §3 0.2.4. Latency: the brain is on the hot path, est. +0.4–0.8 s (unverified); a paid latency probe (few cents, human yes) must precede `DIRECTOR=llm` as demo default; type default stays `rules` | One brain makes understanding and tone consistent and cheap to build; the deterministic guard keeps the closed world and the scripted lies auditable (research 13 R2/R4); the second LLM tier (hybrid + slow brain) is not needed for the first demo and adds latency/complexity | clemens
D-CM17 | 2026-11-28 | Folds the Stage-1 "change now" items of research 14 (leak-proofing), 15 (latency), 16 (actor invention, lie persistence) into the plan, plus three human decisions. (1) **The brain keeps the full case**: research 14 C2 (need-to-know `BrainCaseView`) is rejected for Stage 1 and kept as a Stage-2 option (T-CM11), because it risks the brain's fuzzy mapping from vague questions to facts; the guards around the brain are the protection instead (deterministic `meta_probe` act blocks releases that turn; the brain's `reason` / `release_blocked` never reach the student UI; actor sees only `stated` of an unresolved untruth). (2) **Latency targets (H-10)**: p50 first audio **<= 2.0 s with `DIRECTOR=rules`, <= 2.5 s with `DIRECTOR=llm`**; 1.3 s kept as the stretch / ambition (needs streaming STT + TTS, Stage 2). Research 15 estimates ~1.9 s (rules) and ~3.0 s (brain in series), ~2.2-2.5 s with the Stage-1 cuts (reasoning none, trimmed JSON); `BRAIN_TIMEOUT_MS` default 1500 -> 1200 ms (a brain slower than ~1 s costs more than the fallback). (3) **One paid latency probe approved: a single run, hard cap $3** (`MAX_USD` in the script), per research 15 §6, extending T-CM3 S1.7 (brain + actor candidates incl. reasoning none vs default and fast mode, STT final delay, TTS first audio); script in `scripts/latency-probe/` (T-CM6 owns `scripts/`, touchpoint announced), results in `docs/build/latency-baseline.md`; anything beyond this one run asks the human again. Contracts: §5 0.1.7 (`LlmRequest.reasoning?` / `serviceTier?`, `StudentAct` += `meta_probe`, `DEFAULT_BRAIN_TIMEOUT_MS` 1200), §2 0.3.4 (note). Everything else from the three reports is one line each in the briefs' Stage-2 / measure-first lists | The reports show the 1.3 s claim is not reachable with this stack and that the guards, not the brain's discretion, must carry leak safety; keep Stage 1 small | clemens
