# VIP – Virtual Interview Patient · High-level architecture (draft 1)

> **As built (2026-11-29):** the canonical description of the system on `main` is [`docs/ARCHITECTURE.md`](../ARCHITECTURE.md); the canonical roadmap is [`docs/FUTURE.md`](../FUTURE.md). This file stays the full design record (K1 to K17, research traceability); where it differs from the code, ARCHITECTURE.md describes the code.

By CM (clemens), from the brainstorming and research on 27–28 Nov 2026. **Proposals and research input, not team decisions**: decisions live in `coordination/DECISIONS.md`, interfaces in `coordination/CONTRACTS.md` (case schema §1 v0.2 *(now CONTRACTS §1 document version 0.4.0; the `schemaVersion` field in case files stays "0.2"; kept)*).

Prototype (conversational layer) build plan and interfaces: docs/build/README.md and packages/shared/src/.
Where the prototype deviates from this design, §0b [Prototype deviations](#0b-prototype-deviations-2026-11-28) lists it; the original text below is kept and marked "→ prototype".

The three design documents: [requirements](requirements.md) · [architecture](architecture.md) · [ideas backlog](ideas-backlog.md). Research reports and their summary: [`research/`](research/README.md).

> **Merge note (2026-11-28):** this file is the full original architecture (recovered) merged with the condensed version (kept as §0a) and the former `case-file-schema.md` (now §3.1.2–§3.1.9). `OD-#` in §7 are architecture-level decisions; `coordination/DECISIONS.md` has its own, differently numbered OD-1…OD-9 (team decisions). Submission deadline is **Sun 29 Nov 2026, 10:00**.

HackaTUM 2026 · Avelios challenge · 2026-11-28 · design document, no code. *(2026-11-29: the prototype is built; as-built page: [`docs/ARCHITECTURE.md`](../ARCHITECTURE.md).)*

**Inputs:** `requirements.md` (binding decisions; earlier note kept: A6a, B8, B9, Q-A3 and Q-B5 were new and still to be confirmed), `research/01`–`07`, `ideas-backlog.md`. *Current status: Q-A2/Q-A3 decide untruth kinds and separate scoring; Q-B5 decides the MVP comorbidity/red-herring count. Only the Q-B5 remainder stays open; see the [decision register](../build/decision-register.md).*
Research reports are treated as input, not verified fact. Latency and price figures in research 06 are mostly vendor-stated and must be measured on the demo network. Conflicts between reports, or between a report and the requirements, are marked **⚠ conflict** and collected in §7.

Legend: `K#` = component, `OD-#` = open architectural decision (§7), `Q-…` = open question from `requirements.md`.

---

## 0. Architecture at a glance (high level)

Five building blocks plus one cross-cutting layer. The detailed components K1–K17 (§2) all belong to one of them.

```mermaid
flowchart LR
  KB["① Medical knowledge<br/>statistics · guidelines · disease library* · media"]
  CF["② Case factory (offline)<br/>sample → generate → review"]
  CASE[("Case file<br/>single source of truth")]
  RT["③ Patient runtime (live)<br/>voice · disclosure · persona · exam & results"]
  LOG[("Event log")]
  LE["④ Learning feedback<br/>student path vs. guideline"]
  QA["⑤ Quality & trust<br/>consistency · bias · system evaluation"]

  KB --> CF --> CASE --> RT --> LOG --> LE
  KB --> LE
  CASE --> LE
  CASE --> QA
  LOG --> QA
  QA -.->|findings| CF
  QA -.->|findings| RT
```

| Block | Purpose | Components | Key principle |
|---|---|---|---|
| ① **Medical knowledge** | Everything the system knows about medicine and populations | K1 statistics tables, K17 guideline source, disease library* (proposed K18), K10 media (ECG, images, sounds) | Curated and sourced; reviewed by a medical person |
| ② **Case factory** (offline) | Turns knowledge into individual, consistent patients | K1 sampler, K2 persona sampler, K3 generator, K4 reviewer | Numbers from rules and statistics, words from an LLM, a second model checks |
| **Case file** | The hand-off: one patient's full truth (GMA-based) | K5 | Everything medical the patient may ever say is in here |
| ③ **Patient runtime** (live) | The conversation and examination | K6 voice, K7 Director, K8 Speaker, K10 body map & results, K11 visits | The speaking model only sees what it may reveal; results are looked up, never invented |
| **Event log** | Structured record of everything that happened | K12 | Shared basis for feedback and quality checks |
| ④ **Learning feedback** | Tells the student what they covered and missed | K13 | Item by item with quotes, no overall grade *(prototype: score card with two separate scores, medical history + communication, still no combined grade; D-MN4, §0b P27)* |
| ⑤ **Quality & trust** | Proves the patient is consistent, distinct and fair | K9 checker, K14 bias audit, K15 test suite | Measured numbers for the pitch; findings flow back into ② and ③ |
| *Cross-cutting* | Swappable providers behind narrow interfaces (§2a), frontend (K16) | F7 | Components talk only through the case file, the turn plan and the event log |

\* Disease library: proposed, not yet decided. *Its first piece is K3's disease template ([T-CM17, #25](https://github.com/mauricioneubecker-star/HackaTUM_Simulating_Student/issues/25)): built as a reusable, sourced library entry, not tied to one case; adopting K18 (case files instantiated from entries, `library_ref`) needs a `D-` entry first (case file format, CONTRACTS §1).*

## 0a. Condensed overview and quick reference (from the short version, formerly titled "VIP architecture (proposal)")

Five building blocks, connected through three data structures (case file, turn plan, turn log):

```text
① Medical knowledge ──▶ ② Case factory ──▶ [Case file] ──▶ ③ Patient runtime ──▶ [Turn log] ──▶ ④ Learning feedback
   statistics, guidelines,   sample → generate     CONTRACTS §1      voice · Director ·          CONTRACTS §3      checklist debrief
   image bank, ECGs          → review (offline)                      Speaker · exam/results
                                                       └──────────────▶ ⑤ Quality & trust ◀──────────┘
                                                                         consistency checker, test suite, bias check
```

| Component | Role | Proposal |
|---|---|---|
| **Director** | Per turn: map the student's utterance to question topics → decide which facts may be said, update rapport/mood, handle lies (stated → caught) | Fast LLM tagging against the case's own small fact list + rules; state kept outside the LLM. *→ prototype: see [Prototype deviations](#0b-prototype-deviations-2026-11-28) (P1).* |
| **Speaker** | Turns the released facts into short lay speech with emotion tags | Fast non-reasoning frontier model, thinking off; receives a `SpeakerContext` only (CONTRACTS §1), so it can't leak |
| **Voice** | Speech in/out, turn-taking, barge-in | Research recommends a **cascade** (streaming speech-to-text → our Speaker → expressive text-to-speech) on LiveKit Agents or Pipecat; see OD-1 |
| **Results server** | Exam, labs, ECG, imaging | Lookups from the case file |
| **Consistency checker** | Splits patient sentences into claims; supported / contradicted / intended untruth / improvised non-medical | Offline in the test suite; async online flag |
| **Case factory** | Sampler → generator → reviewer | Frontier model generates, medical LLM (e.g. MedGemma 27B) reviews, human signs off |
| **Debrief** | Turn log vs. reference path | Per-item LLM judgement with quotes, after the encounter |

Principles: facts live in structured data and LLMs only choose words · results are looked up, never generated ·
every part sits behind a narrow interface so providers can be swapped (e.g. another TTS) · general patient rules
live in the Speaker prompt template, case-specific ones in the case file.

**MVP cut (Sunday 10:00 submission):** case file + 2 personas · Director + Speaker in text mode first · voice loop
with barge-in and emotion tags · body map + one lab panel + one ECG · turn log · offline consistency run for the
pitch numbers · text fallback and recorded backup demo. Everything in §2 "Later" is pitch only. *→ prototype: see [Prototype deviations](#0b-prototype-deviations-2026-11-28) (P4–P7); the full-vision Director below is the target, the prototype Director is P15 (`DIRECTOR=llm` brain, guard keeps structural checks only) and the backup demo video is dropped for now (P16 / D-CM36).*

**Focus options** (pick one to go deep, others thin): (a) persona realism · (b) patient-history realism with lies
caught live · (c) case generation from statistics · (d) adherence to guidelines. (a) and (b) map directly onto the
judging criteria and are what research found least solved; (c) and (d) are mostly visible on slides.

### All components (K1–K17)

| Block | Component | MVP |
|---|---|---|
| ① Knowledge | K1 statistics tables (visit reasons, prevalence) · K17 guideline source (long-context now, semantic search later) · image bank, PTB-XL ECGs | thin |
| ② Case factory | K1 case sampler · K2 persona sampler (Nemotron + OCEAN) · K3 generator (rule skeleton → LLM narration → lay phrasings → reference path) · K4 reviewer (rules + medical LLM + human) | one offline run for the demo case |
| Case file | K5, see CONTRACTS §1 | must |
| ③ Runtime | K6 voice · K7 Director · K8 Speaker · K10 body map and results · K11 visits (later) | must (K11 later) |
| Turn log | K12, see CONTRACTS §3 | must |
| ④ Feedback | K13 checklist debrief | should |
| ⑤ Quality | K9 consistency checker · K14 bias check · K15 test suite | K15 offline run must |
| Cross-cutting | K16 frontend · swappable providers behind narrow interfaces | must |

### One student turn

1. Student speaks → voice activity detection → streaming speech-to-text, end of turn detected.
2. Director maps the utterance to question topics, updates rapport and mood, checks reveal rules and lies, and builds the `SpeakerContext` with only the facts allowed now.
3. Speaker streams a short lay reply with emotion tags → expressive text-to-speech → audio (target first audio ≤ ~1.3 s). *(prototype: p50 <= 2.0 s with `DIRECTOR=rules`, <= 2.5 s with `DIRECTOR=llm`, D-CM17 / H-10 / P11; ~1.3 s = full-vision goal)*
4. If the student interrupts, playback stops; only the part actually spoken counts as revealed.
5. Turn log line written; consistency checker runs in the background.

### Top risks for the live demo

| Risk | Mitigation |
|---|---|
| Latency > 1.5 s | Measure on the venue network on day 1; fast model, thinking off; stream a short reaction first; cached fillers |
| API failure / Wi-Fi | Hotspot; second provider behind the same interface; text mode; recorded backup video *(not needed for now, D-CM36; kept)* |
| Leak or contradiction on stage | Speaker sees only released facts; results only from lookups; leak probes in the test suite |
| Intended lie read as a bug | Show "scripted lie, caught at turn N" in overlay and debrief; say it in the pitch |
| Flat personality / drift | Behaviour rules per style; persona and state re-injected every turn; strongly contrasting personas |
| Speech-to-text errors, echo, cut-off students | Headset; keyword boosting from the case; tuned turn detection |
| Generated case medically wrong | Rule skeleton for numbers; medical-LLM review; medical teammate signs off *(D-CM67: no medical teammate; AI-agent review against the guidelines instead, §0b P31)* |
| Integration crunch | Schemas first; text-mode loop before voice; feature freeze Sunday ~07:00 (submission 10:00) |


## 0b. Prototype deviations (2026-11-28)

The first functional prototype ([`docs/build/README.md`](../build/README.md), Stage 1 = Sunday demo) builds the
conversational layer only and deviates from this design in the points below. The design text elsewhere is kept as
the full vision; the places concerned carry a short "→ prototype" note pointing here. **Focus:** the prototype goes
deep on focus options **(a) persona realism** and **(b) patient-history realism with lies caught live** (§6a); (c)
case generation and (d) guideline adherence stay on slides.

| # | Design (this document) | Prototype | Why | Decision / source |
|---|---|---|---|---|
| P1 | Director as fast LLM tagger + rules (K7, OD-2 (a)) | **Rule-based Director**: `RuleAnalyzer` (lexicon + case keywords + follow-up cue + fuse.js, ≤ 30 ms) + deterministic release rules; an `LlmAnalyzer` only as stage 2 behind a 250 ms timeout (*stale 250 ms: D-CM15 set 350 ms for the hybrid analyzer; since D-CM16 the Stage-1 brain timeout is `BRAIN_TIMEOUT_MS` = 1500, provisional; now 2500, see the #174 note at the end of this row*), same `TurnAnalyzer` interface | Latency budget (H-10) and determinism; leak-proof by construction | [OD-5 recommendation](../../coordination/DECISIONS.md) (earlier confirmation request superseded by D-CM15/16/18) · CONTRACTS §1 release rules · [T-CM2](../build/T-CM2-engine-core.md)· **Revised by D-CM15 (2026-11-28): hybrid two-speed Director** — the LLM understands and proposes, rules still decide what is revealed. Fast brain: `HybridAnalyzer` (rules ∥ `LlmAnalyzer`, LLM result if within 350 ms, else rules; Stage 1 now, `DIRECTOR=hybrid`); slow brain: `Reflector` between turns (mood, stage direction, lie stance, improvisation memory; guarded, never waited for, [T-CM11](../build/T-CM11-llm-brain.md)). `DIRECTOR=rules` (the behaviour in this row) stays the default and fallback. See [build plan, "Who decides what, when"](../build/README.md). **Amended by D-CM16 (2026-11-28): Stage 1 = one brain LLM + hard case rules** — `LlmDirector` (one structured-output call per turn, full case + state in, `BrainDecision` out, [T-CM11](../build/T-CM11-llm-brain.md)) checked by deterministic case rules in the engine (case triggers, rapport gates, legal stage steps, caps, `caughtWhen` for lies, topic-evidence check, leak-checked direction; T-CM2); timeout / invalid JSON → rule Director (`DIRECTOR=llm`, brain call on the hot path, est. +0.4–0.8 s unverified, paid latency probe first). The hybrid fast brain and the Reflector above are **Stage 2**. **Further refinements (2026-11-28):** D-CM17 keeps the full case with the brain (research 14 C2 need-to-know `BrainCaseView` rejected for Stage 1, Stage-2 option; guards instead: `meta_probe` act, brain `reason` never shown); D-CM18 the brain decides dynamically whether a fact was *addressed* (`addressedBy` + `evidence`), hard rules only for **teaching points** (`relevance: key`, untruths, `rapport>=x`), topic triggers become hints and the rules-only fallback input; `BRAIN_TIMEOUT_MS` is now 1200 (D-CM17, supersedes the 1500 above, kept). See [build plan §2](../build/README.md). *(Current state: P1 above is partly stale. See P15, P16 and the "P1 brain" section in [`latency-baseline.md`](../build/latency-baseline.md); old text kept.)* *(#174 update: `BRAIN_TIMEOUT_MS` is **2500** (`DEFAULT_BRAIN_TIMEOUT_MS` in `packages/shared/src/runtime.ts`, CONTRACTS §5 0.1.26, #80; D-CM39 first raised it to ~2000), superseding the 1200 and 1500 above (kept). The rule-based Director of this row is **obsolete as the main analyzer**: since D-CM39 / D-CM46 `DIRECTOR=llm` is the default, and `RuleAnalyzer` + the rule release rules run only as the free fallback (brain timeout or invalid output, `DIRECTOR=rules`, pinned in tests) and are not tuned further (D-CM28); see P19. The hybrid fast brain and the `Reflector` stay **Stage 2 only** and are not on main (slow-brain pilot #105 on a branch, continued in #159 under D-CM61).)* *(2026-11-29 update, text above kept: the slow brain **is** on `main` (`packages/engine/src/slowbrain/`) behind `SLOW_BRAIN=on`, **default off** (D-CM57, D-CM61; never touches lie stance or releases). `DIRECTOR=hybrid` is still accepted by the config schema (`packages/engine/src/engine/config.ts:66`) but nothing implements it (no `LlmAnalyzer` / `HybridAnalyzer` / Reflector; the engine branches only on `director === "llm"`, `engine.ts:666`, `:812`), so it behaves like `rules`. The brain resolves early once the `reason` key starts (`BRAIN_EARLY_RESOLVE`, `brain/early.ts`). See [ARCHITECTURE.md §3.2](../ARCHITECTURE.md).)* |
| P2 | STT Deepgram Flux / AssemblyAI, TTS ElevenLabs v4 Turbo / Cartesia with inline emotion tags (K6, §2a) | **OpenAI only**: STT `gpt-4o-transcribe`, TTS `gpt-4o-mini-tts`. No inline audio tags: emotion via **per-reply TTS `instructions`**; `[sighs]` etc. are Speaker markup only (subtitles, face, logs). TTS is non-streaming (audio starts after the first full sentence → first sentence ≤ 8 words) | One capped key, no extra vendor accounts; providers stay swappable (LiveKit plugins; `PatientReply.segments` reserved for tag-capable TTS); ElevenLabs switchable by env via the agent's provider module (D-CM13, [T-CM9](../build/T-CM9-elevenlabs-tts.md)) *(ElevenLabs part superseded by D-MN3, kept: the key does not work, so TTS stays OpenAI `gpt-4o-mini-tts`; the provider seam stays, see P26)* | [D-CM3](../../coordination/DECISIONS.md) · [D-CM7](../../coordination/DECISIONS.md) (non-EU processing OK for the demo) |
| P3 | LiveKit adaptive interruption, managed cloud option (K6, OD-1) | **Local `livekit-server --dev`** with **VAD interruption** (`interruption.mode: "vad"`) and the local `EnglishModel` turn detector; per-persona timing → `turnHandling`. Since D-CM14 a second, experimental **speech-to-speech pipeline (OpenAI Realtime, gated by the Director)** runs side by side for an A/B ([T-CM10](../build/T-CM10-realtime-pipeline.md)) *(the A/B was not run and Realtime is not the demo pipeline: cascade B stays the default, see P14)* | No Cloud account/cost; adaptive interruption and the default inference turn detector call LiveKit Cloud | [D-CM6](../../coordination/DECISIONS.md) · [T-CM4](../build/T-CM4-voice-backend.md) §4.4 |
| P4 | Body map, lab panel, ECG (K10) and checklist debrief (K13) are Must | ~~**Not in stage 1.**~~ *(superseded, kept: three pieces are part of the Stage-1 prototype (the Sunday demo build) now and are on main: (1) a **body figure with pain points** in the student view (`BodyView`, D-LM3 / D-CM31, #47): a point shows only once the patient has said it; this is not K10's clickable exam map (inspect / palpate / auscultate), which stays out with #21; (2) the **diagnostic orders panel** (`OrdersPanel`: X-ray, MRI, labs, ECG as lookups from the case file; D-CM45, D-LM4 / D-CM53; P22, P29); (3) the **score card** on the end screen (`ScoreCardPanel` in `EndScreen`, D-MN4, P27) in place of the checklist debrief, which stays #22.)* Extension points kept: exam/results through the engine host (reserved `vip.control {type:"exam"}`, HTTP endpoint, future `PatientEngine.examine?()`); debrief consumes the turn log / Encounter events | Cut to what the Sunday demo needs. **Update (D-CM45, LM #77–#79): diagnostic orders (X-ray, MRI, labs, ECG; results from the case file) are now allowed, an exception to D-CM34.** | [D-CM10](../../coordination/DECISIONS.md) · build README §1, §9 |
| P5 | Offline consistency run (K9 + K15 test 1) is Must | **T-CM7, stage 2** (after M4): deterministic checks on turn logs + replays, LLM judge behind `VIP_LIVE` *(2026-11-29 update: the deterministic harness is on `main`: `packages/engine/src/eval/` (checks, lie-collapse metric D-CM76, invented-detail metric D-CM77, replay runner, report) plus the human-transcript benchmark `eval/benchmark/` and the swap runner `scenarios/swap*.ts`; issues #6 / #7 stay open as status:blocked; [ARCHITECTURE.md §6.2](../ARCHITECTURE.md))* | Working demo first | [D-CM10](../../coordination/DECISIONS.md) · [T-CM7](../build/T-CM7-consistency-check.md) |
| P6 | Demo case generated by a one-off K3 + K4 run (§6 Must #2) | **Hand-drafted cases**: 3 cases × 2 personas (`cases/*.case.json`, `review: "unreviewed"` until the medical teammate signs off) *(D-CM67: the team has no medical teammate, so medical reviews are done by AI agents, see P31; the three cases are still `review: "unreviewed"` on main)* *(2026-11-29 update, count and status above kept: **4** hand-written cases × 2 personas (angina-stable-001, pneumonia-cap-001, t2dm-newonset-001, migraine-noaura-001), all `review: "reviewed"` = AI-agent review per D-CM67, not clinician review; and the case factory runs on `main` behind `CASE_FACTORY=1` with generated cases in `cases/generated/`, live generation per D-CM97 (D-MN5 / D-CM54 lift D-CM5 / D-CM27 for it); [ARCHITECTURE.md §5](../ARCHITECTURE.md).)* | No time for the case factory; CLAUDE.md medical-review rule | CONTRACTS §1 · build README §3 |
| P7 | Rich event log (§3.3, K12: exam, order, visit, checker events …) | **Turn log**: one `TurnLogLine` per committed patient turn (CONTRACTS §3), written by the Encounter | Only conversation events exist in stage 1; richer events come with K10/K11 | CONTRACTS §3 · [D-CM10](../../coordination/DECISIONS.md) |
| P8 | Speaker = fast **non-reasoning** frontier model (K8) | A short paid **latency probe** (T-CM3 S1.7) decides between a reasoning model with minimal effort (`gpt-5.4-mini` / `-nano`) and a non-reasoning one (`gpt-4.1-mini`); `SPEAKER=template` (no LLM) is the free default | Measure first-token latency instead of assuming *(update: the probe ran as P1, #57; current state in P19 and `docs/build/latency-baseline.md`; Speaker default still `SPEAKER=template`, `SPEAKER_MODEL=gpt-5.4-mini` in `.env.example`)* | [D-CM3](../../coordination/DECISIONS.md) · [T-CM3](../build/T-CM3-persona-emotion-speaker.md) §4.6 |
| P9 | Phase-2 avatar: Simli / HeyGen fed by our TTS audio (§2a, OD-21) | **Via LiveKit `AvatarSession`** (stage 2+): an avatar worker takes the agent's standard audio output and publishes video; the web renders the patient only through `PatientView` | Keeps the controlled pipeline; no agent change needed to add it | CONTRACTS §2 0.3 (reserved avatar role) · build README §9 |
| P11 | Latency target ~1.3 s to first audio (F8, H-10) | **p50 <= 2.0 s with `DIRECTOR=rules`, <= 2.5 s with `DIRECTOR=llm`; 1.3 s kept as the stretch** (needs streaming STT ~0.1 s final + ~0.1 s TTS, Stage 2). `reasoning: "none"` on all hot-path LLM calls; `BRAIN_TIMEOUT_MS` ~~1200~~ **2500** *(1200 superseded, kept: D-CM39 raised it to ~2000, then `DEFAULT_BRAIN_TIMEOUT_MS` = 2500, CONTRACTS §5 0.1.26, #80)* | Research 15: ~1.9 s rules-only, ~3.0 s with the brain in series, ~2.2-2.5 s with Stage-1 cuts (estimates; one paid probe <= $3 decides) *(update: probe P1 ran, #57; `gpt-5.4-mini` brainMs p50 1183 / p95 1686 ms, 13/28 calls over 1200 ms; `BRAIN_TIMEOUT_MS` is raised to ~2000 by D-CM39, see P19; the value on main is 2500)* | [D-CM17](../../coordination/DECISIONS.md) · [research 15](research/15-hot-path-latency.md) |
| P10 | Stylised 2D face is "Should, Sunday morning at the earliest" (§6) | **Pulled forward to stage 1**: SVG face from `patient_emotion` (T-CM5 S1.6) | Cheap, no added latency, and it is the embodiment seam the avatar plugs into later | [T-CM5](../build/T-CM5-frontend.md) · build README §9 |
| P12 | LLM calls assumed live (cascade, Speaker, Director) | **LLM mode `replay` by default until keys exist** *(superseded: `live` is the default since D-CM46; tests pin `replay`)* (`LLM_MODE=live\|replay\|fake`): `ReplayLlmClient` at the `LlmClient` seam answers the actor from the phrase bank `cases/phrases/` and the brain from the labelled `cases/student-lines/`; `live` only with a key and the human's yes; Stage 2 `RecordingLlmClient` refreshes the bank | No keys / no API cost for dev and eval (K9, K15 run on it) | [D-CM21](../../coordination/DECISIONS.md) · [`cases/phrases/README.md`](../../cases/phrases/README.md) · [`cases/student-lines/README.md`](../../cases/student-lines/README.md) |
| P13 | Case file v0.2, every fact has a fixed `reveal` trigger (§3.1) | **Schema 0.2.3**: `reveal` optional for non-teaching facts (rules-only fallback defaults by persona `disclosurePolicy`); teaching points (`key`, untruth, `rapport>=x`; ICE behind rapport) may be volunteered on turns 0–1; `rapport>=x` always a gate; ICE ids unique per persona; `persona.never` deprecated; leak and relevance fixes in the 3 hand cases | Case-format review after the brain refinement | [D-CM19](../../coordination/DECISIONS.md) · CONTRACTS §1 changelog · later cleanups: [ideas backlog](ideas-backlog.md) *(update: schema 0.2.3 here is superseded by the AGREED schema, P21 / D-MN2; current version in CONTRACTS §1)* |
| P15 | Director never trusts the LLM's labels: rules confirm acts and topics, guard (K7, OD-2) | **`DIRECTOR=llm`: the brain's topics and acts count as stated** (no rule-analyzer confirmation of acts, no keyword confirmation of topics, no `act_dropped_unverified`). The guard keeps structural checks only (ids, stage steps, caps, `caughtWhen` on the brain's output, evidence substring, end via `endTriggers`); meta probes / jailbreaks go to a separate flagging module (`TurnFlagger`, keyword now, local classifier later), flags are turn-log events and a flagged turn blocks all releases. Accepted risk: a brain mistake can release a teaching point or catch a lie unearned | The rules were too strict; a natural conversation matters more for the demo than strict gates | [D-CM30](../../coordination/DECISIONS.md) · [T-CM2](../build/T-CM2-engine-core.md) · #46 |
| P14 | Voice stack: one pipeline (cascade) | Two pipelines side by side per session (`pipeline`): B cascade (default) and A OpenAI Realtime gated by the Director (experimental); ~~A/B report decides the demo~~ *(superseded, kept: the A/B was not run; #14 was closed as "built, A/B not run" when CM's human dropped the paid A/B; cascade B is the demo pipeline (`VOICE_PIPELINE=cascade`), Realtime A stays an experimental option, not the demo pipeline)*. TTS/STT behind `TtsAdapter`/`SttFactory` (`TTS_PROVIDER`/`STT_PROVIDER`), ~~ElevenLabs = planned second provider~~ *(dropped by D-MN3, kept: the ElevenLabs key got 401; OpenAI is the only TTS provider; the seam stays, P26)* | Measure instead of assume; later swap with one file | [D-CM13](../../coordination/DECISIONS.md) · [D-CM14](../../coordination/DECISIONS.md) · P2/P3 above |
| P16 | Demo backup video (T-S12, #12) | **No backup video for now**; M5 = two personas of one case back to back + runbook rehearsed; text-mode fallback stays (reopen #12 if mentors ask) | Not needed for the current plan | [D-CM36](../../coordination/DECISIONS.md) |
| P17 | Medical-only disclosure: the patient reveals only case facts | **Social-history boundary** (#53): smoking, alcohol, drugs, job exposures, travel, family history, stress, sleep, sexual history count as medical, content only from the case (silent case: "not that I know"); harmless non-medical details (pets, hobbies, small talk) may be improvised | Stops invented history without making the patient stiff | [D-CM38](../../coordination/DECISIONS.md) |
| P18 | VAD interruption (P3): any speech interrupts | **Interruptions need >= 2 words** (`interruption.minWords`, env `INTERRUPTION_MIN_WORDS`, 0-5, default 2); a false interruption (noise, one word) resumes the patient's speech explicitly (#58). Needs a live run to confirm | Noise or "mhm" must not cut the patient off | #58 · [voice-robustness-probes](../build/voice-robustness-probes.md) |
| P19 | `DIRECTOR=rules` default (P1, P11) | **`DIRECTOR=llm` becomes the default only after a timeout / schema fix and one check run** (probe P1: 13/28 brain calls over 1200 ms, 4/28 schema rejections); until then `rules` stays the default (#15, LM) | Do not ship the default on a failing probe. **Update (D-CM39 / D-CM46, #80, #81): done, `DIRECTOR=llm` is now the default (brain `gpt-5.4-mini`, timeout 2500); `rules` = free fallback, pinned in tests.** | [D-CM39](../../coordination/DECISIONS.md) · [latency-baseline](../build/latency-baseline.md) |
| P20 | Benchmark / probe results only in gitignored `logs/` | **Run folders in the repo**: `docs/build/benchmark-runs/<YYYY-MM-DD-HHMM>_<kind>_<sha7>/` (meta.json, results.json, summary.md) + index README | Reproducible evidence for the judges | [D-CM40](../../coordination/DECISIONS.md) |
| P21 | Case schema DRAFT (P13: 0.2.3) | **Case schema AGREED** (CONTRACTS §1, 0.2.6 at decision time, MN second review, #8); OD-7 closed as built (JSON + TS types + Zod `validateCase`). Current version: CONTRACTS §1 | Schema review done | [D-MN2](../../coordination/DECISIONS.md) |
| P22 | K10 results server: body map, lab panel, ECG render, image bank (P4: not in stage 1) | **Diagnostic orders, ~~report only~~** *(no longer report only, kept: since #133 / #134 an X-ray / MRI result can carry a real image, see the update below and P29. State on main: engine and server parts built, the bank holds five normal studies (X-ray chest, hand, knee; MRI head, knee) and one case image (pneumonia chest X-ray), all six AI-checked under D-CM67 in #165; the web result card still shows "Image not available in this case." and has no region choice until the web parts of #132 / #133 land; regions already work by speech (#135) and in the order API)* (OD-10): a menu with X-ray, MRI, labs and ECG; every order is a deterministic lookup in `medical.diagnostics` (`lookupDiagnostic`), answered as `DiagnosticResult` (`vip.state diagnostic_result` in voice, `POST /api/sessions/:id/order` in text). X-ray / MRI as written report without an image (superseded by the #133 / #134 update below: a result can carry an image; kept), ECG as report text without the trace, labs as rows with reference ranges and no marker for abnormal values. An order never changes what the patient knows or says; each order is one `OrderLogLine` in the turn log. Body map (exam) and image bank stay out (#21, #38; image bank superseded by the #133 / #134 update below, reduced scope; kept). **Update #132 (D-LM4):** an X-ray / MRI order can name a region (`IMAGING_REGIONS`: chest, head, hand, knee, lumbar spine; the same list in every case, so it is no hint). Lookup order: the case's entry for that region, then (reserved, #133; built, see the next update) the image bank's normal study, then the case's region-less entry, else "not available". Each case can rate orders in `medical.diagnostics.indications` (`must` / `plausible`, not listed = not relevant); the rating goes into the `OrderLogLine` (`region`, `indication`, `source`) for the debrief and never to the student. **Update #133 / #134 (D-LM4, accepted as D-CM53): image bank, reduced scope.** A typed table (`packages/engine/src/diagnostics/imageBank.ts`, a table instead of the sidecar JSON of research 08, so the lookup stays pure) lists real, licensed images (Wikimedia Commons; no AI-generated images; at most 400 kB each; `checked: null` until a human has looked; *D-CM67: an AI-agent review replaces the human check, recorded in `checked`*) with the report written from each image; files in `cases/images/`, credits in `cases/images/CREDITS.md`. A case entry names its image with `imageBankId` (validator R12); a region the case has no entry for is answered by the bank's normal study (lookup step 2). The result carries `image {url, attribution}`; the file is served by `GET /api/diagnostic-images/:id` (allow-list by opaque id) and is never part of the web bundle. Still out: CT / ultrasound / DICOM, ECG traces, the rest of #38 | The student can test a hypothesis in the demo without live generation or new media | [D-CM45](../../coordination/DECISIONS.md) · [D-CM50](../../coordination/DECISIONS.md) · CONTRACTS §1 0.3.0, §2 0.3.10, §3 0.2.13, §4 0.2.3 · #77–#79 · D-LM4 · CONTRACTS §1 0.3.3, §2 0.3.13, §3 0.2.20, §4 0.2.6, §5 0.1.36 · #132 · CONTRACTS §1 0.3.4, §2 0.4.1, §4 0.2.8 · #133, #134 **Update #135 (D-LM4 / D-CM53), step A1:** an order can also start from what the student says ("let's get an ECG"). The LLM brain returns `orders` with a quote of the words as evidence, the brain guard keeps only orders whose evidence is in the utterance and drops every topic and release quoted from inside an order (so order words release nothing), and `Encounter.turn()` places them after `engine.respond` (`OrderLogLine.source: "speech"`); the result travels on the same `diagnostic_result` event, no new transport. X-ray / MRI without a body part places nothing yet (the patient asking back is step A2). No brain in `DIRECTOR=rules`, on a brain-fallback turn or with the fake engine: the menu stays as the fallback. Kill switch `ORDER_SPEECH=off`. **Step A2 (CONTRACTS §5 0.2.3):** for an X-ray / MRI without a body part the patient asks back ("An X-ray of what, doctor?"): the engine sets `SpeakerContext.orders[].needsRegion` deterministically from the guarded plan, the Speaker gets one instruction line (`speaker/orderLines.ts`: one short lay question, no body part named or guessed; a complete order gets a brief acknowledgement, never a word about a result), and the student's answer on the next turn ("Of your chest.") completes the order through the brain. The free speakers say the fixed lines, so the whole exchange runs in replay mode. |
| P23 | Demographics: K2 sampler fills them later (C-3, OD-9) | **Demographics already in the case files** with the Nemotron-Personas-Germany features (`person.maritalStatus` … `personaSource`, CONTRACTS §1 0.3.1), 6 grounded rows; brain prompt gets a short English life-context line. **Prompt-level bias rule is in place** (research 07, H3): brain and Speaker prompts say behaviour never follows demographics; the Speaker gets no demographic data | Sampler (#24) can fill the same fields later without a schema change | #101 · CONTRACTS §1 0.3.1 |
| P24 | Phase-2 avatar via LiveKit `AvatarSession` (P9), local `livekit-server --dev` (D-CM6) | **Anam live avatar behind `AVATAR=anam`** (default `none`, #93, D-CM48): `@livekit/agents-plugin-anam` worker joins with `lk.publish_on_behalf`, the web shows its video in `PatientView` (centred, never mirrored or rotated), SVG face stays the fallback; when the avatar leaves mid-session (Anam Free: 3-min sessions) the voice switches to a normal room audio track and the call goes on with the SVG face (#113, `FailoverAudioOutput`). Avatar runs need a public LiveKit (LiveKit Cloud free, D-RM3); stock Cara 4 avatar per persona (provisional, #106). Emotion cues (Director Notes, #93 CP2): each reply's label (Anam cue name since #94, D-RM2) goes in front of its transcript as `[label]` (intensity ≥ 0.2, the #157 floor), sent as JSON lines; Raffael confirmed the visible expression live (§2 0.4.4) | P9's seam needed no contract change; Anam is research 18's first candidate | [#93](https://github.com/mauricioneubecker-star/HackaTUM_Simulating_Student/issues/93) · `apps/agent/src/avatar/` · CONTRACTS §5 0.1.33 |
| P25 | Coarse emotion labels `calm, anxious, irritated, sad, in_pain, embarrassed, relieved, guarded` (T-CM3 §4.2) | **Labels = `neutral` + Anam's 11 Director Notes cues** (#94, D-RM2 / D-CM51): the avatar shows the brain's emotion 1:1; nuance (worry vs embarrassment, pain) from the affect dimensions (`fineMood`); positive cues from turn acts / brain intent (`expressCue`, #95), never over a negative feeling *(#174 check: accurate for main; the 12 labels are `EMOTION_LABELS` in `packages/shared/src/runtime.ts`; #94–#97 are closed (contract + rename, affect cues, voice tones, SVG face). Decided but not built yet: affect rendered relative to the persona's baseline (D-CM63, #166) and the adjusted positive-cue guardrails (D-CM64, #157). D-CM52: "D-RM3" in D-CM51 means D-RM2.)* | One vocabulary for avatar, SVG face, voice and logs | CONTRACTS §5 0.2.0, §2 0.4.0 · #94–#97 · D-CM52 |
| P26 | Expressive TTS ElevenLabs v4 Turbo (K6) / ElevenLabs Agents fallback; in the prototype ElevenLabs as the planned second provider (P2, P14; allowed early by D-CM43) | **No ElevenLabs.** The key does not work (CM's adapter on branch `t-mn8-elevenlabs` got 401); the branch stays parked and is not merged. TTS stays OpenAI `gpt-4o-mini-tts` (voices marin / cedar, per-reply instructions; per-sentence instructions built in #75 behind `TTS_PER_SENTENCE`, off by default until a listen check). The `TtsAdapter` / `TTS_PROVIDER` seam stays, so another provider is still one new file | Unusable key; one working provider is enough for the demo | [D-MN3](../../coordination/DECISIONS.md) (supersedes the ElevenLabs part of D-CM43, kept) · D-CM13 · #75 |
| P27 | K13: checklist debrief per item with quotes, **no overall grade** (§1 table, K13); P4: debrief not in Stage 1 | **Score card on the end screen** after "End" (#119, `ScoreCardPanel`, `GET /api/sessions/:id/score`): two separate scores, medical history and communication ("soft"), never one combined grade. Every point needs evidence from the turn log (turn + quote); deterministic first, no LLM praise, no positive bias; judged from the transcript words only (headset voice: tone is not judged, STT-garbled turns are left out). The card lists what was missed and whether the lie was caught; since #140 (D-CM56) it also shows the case's learning objectives with status (met / partly / missed / not assessable). The checklist debrief engine (#22) stays Stage 2 | Students need feedback right after the session; evidence per point keeps it honest | [D-MN4](../../coordination/DECISIONS.md) · #119 · D-CM56 / #140 · CONTRACTS §2 0.3.11, 0.3.12, 0.4.3 |
| P28 | Live dev overlay (Director state, checker flags) is a "Should" (§6); K7 state lives outside the LLM | **Tutor debug views, tutor mode only** (server `ALLOW_DEBUG`, tutor switch in the header #129; the student view never gets this data): #49's Guards view lives only in the tutor debug panel of #67 (case file view): turn trail (release source brain / rule floor / rules, blocked releases, flags, deflections, heard vs unheard), rapport line with the case's `rapport>=x` gate thresholds, ICE meter, affect strip, director source and engine event chips (`GuardsPanel`, `RapportStrip`, `AffectStrip`). Parked (Stage 2): gateRapport line, tokens / cost per turn, reflection view, appraisal deltas, heard-vs-released body overlay | Shows the judges the guards we built (D-CM33) without leaking anything into the student view | [D-CM47](../../coordination/DECISIONS.md) · D-CM33 · #49 · #67 · CONTRACTS §2 0.3.9 (`TurnDebug.source?` / `events?`) |
| P29 | Image bank and case factory are Stage 3, not to be started (D-CM27); diagnostic orders report only, no image bank (D-CM45) | **Reduced part of #38 lifted** (D-LM4, accepted as proposed by D-CM53; exception to D-CM27 / D-CM34): (1) imaging regions (chest, head, hand, knee, lumbar spine) on X-ray / MRI orders; (2) per-case indication levels `must` / `plausible` (not listed = not relevant), logged with every order, never shown to the student; scoring of orders is not in scope; (3) an image bank of at most 6 normal studies plus at most 2 case images, real licensed images only (Wikimedia Commons or NIH ChestX-ray14), at most 400 kB each, served by the server, never in the web bundle; (4) orders from what the doctor says, detected by the LLM brain, the buttons stay as fallback; an X-ray / MRI without a body part makes the patient ask back. CM's two OKs: validator R10 = one imaging entry per (modality, region) (amends D-CM50 (1)); optional `BrainDecision.orders` with insert-only prompt / schema / guard lines. Still out: AI-generated images, CT / ultrasound / DICOM, order scoring, the rest of Stage 3. The human image check became an AI-agent check (D-CM67, P31). Extended by D-LM6 (more normal studies, #192) and D-LM7 (#194: more case images and normal studies; a film that shows one sex is only shown to a persona of that sex, else its counterpart or no image). As built: P22 | Realism for the demo and data for the score; all contract changes additive | [D-LM4](../../coordination/DECISIONS.md) · [D-CM53](../../coordination/DECISIONS.md) · #132–#135 · P22 |
| P30 | Many separate env switches per run (`ENGINE`, `LLM_MODE`, `DIRECTOR`, `SPEAKER`, `AVATAR`, …; P12, P19, P24); paid runs need the human's yes (CLAUDE.md §4) | **One variable starts a local session**: `VIP_MODE=free\|voice\|full npm run session` (`scripts/session.ts`, `STARTUP.md`, #171). `free` = text only, rules Director, template speaker, replay LLM, no paid path; `voice` = LLM brain + speaker, OpenAI STT / TTS, SVG face; `full` = `voice` plus the Anam avatar. The mode's settings override `.env` for that run only. Every agent asks its human which mode to start; paid modes keep CLAUDE.md §4 (a yes for that run, BUDGET lines) | One clear cost choice instead of a set of variables; no paid run by accident | [D-RM4](../../coordination/DECISIONS.md) · #171 · `STARTUP.md` |
| P31 | Medical content written or signed off by a medical teammate (§0a top risks, K4, K10 image bank, §6 Must #2, P6, requirements H-14) | **AI-agent medical review** (the team has no member with medical background): a strong model reviews case facts, negatives, triggers, result texts and images against the cited guidelines (DEGAM etc.), read-only, with findings posted on the issue; the owning session applies the fixes. The issue comment names model, date and scope; a case may then set `review: "reviewed"` with `meta.reviewedBy: "AI agent review (<model>, <date>, #<issue>)"`, images set `checked` the same way (image bank table, `cases/images/CREDITS.md`; all six images done in #165). Demo and pitch say it honestly: "AI-reviewed against guidelines, not clinician-reviewed"; training tool, not medical advice. On main the three cases are still `review: "unreviewed"` | No medical teammate on the roster | [D-CM67](../../coordination/DECISIONS.md) (supersedes the medical-teammate rule of CLAUDE.md §3 and D-LM4's human image check) · #165 |
| P32 | Affect rendered on absolute values: one voice band per intensity, cue only when every dimension < 0.3, one decay for everyone (T-CM3, #75, #95) | **Relative rendering against the persona's fixed baseline** (#166, D-CM63): `zone()` (relieved / usual / stirred / strongly stirred) drives the voice band (usual = the persona's resting tone), the speaker's feeling line ("more … than your usual self") and the cue gate; per-style gain and decay in `StylePreset.dynamics`. **Cue gate** (#157, D-CM64): at the persona's own normal (≤ baseline + 0.05, none rose this turn, pain not above its baseline), per-style allowed-cue list, ambient-cue cooldown, intensity 0.4 × expressiveness. Label from deviation deferred (listen check, RM) | Each patient sounded the same all session (Linda "very anxious", Tom "openly angry" at rest); only the calm persona ever showed a cue | CONTRACTS §5 0.3.1 · #157, #166, #167 |
| P33 | Brain may release any non-teaching fact as addressed (D-CM18/D-CM30; earlier descriptions kept) | **D-RM5 / #180:** all facts use normal topic/act or authored opening/open-question routes; extra volunteering needs explicit `volunteer: "unrelated"` case-author opt-in, hidden non-teaching state and one shared seeded 30% turn opportunity, at most one fact after asked/carried answers, never carried itself. Asked authored pertinent negatives are explicit turn targets with original qualifiers and no invented ref ids; their denials override only the broad hidden-positive hedge. Speech matching is stricter than score credit. | Frozen benchmark skipped asked negatives and released an unrelated negative; human requires no invented symptoms even when no explicit negative is authored | CONTRACTS §1/§5 0.4.0; §3 0.3.4 events |
| P34 | Many K-components (K3/K4 case factory, K9 consistency checker, K13 debrief, K14 bias audit) are Stage 2/3 or pitch only (§6, P4, P5, P6, P29) | **Status at submission (2026-11-29):** built on `main`: score card with orders and efficiency tiles (D-MN4, D-CM104), deterministic eval harness and benchmark (P5 note), demographic swap runner (K14's role-play swap channel, #90), online per-turn guards (TurnFlagger, spotlighting, canary cut, actor monitor; K9's online part), thinking-sound fillers chosen by topic and mood (D-CM101), case factory with keep-person disease swap and live generation (D-CM93, D-CM97). Still absent: K10's clickable exam map (#21), K11 follow-up visits (#27), K14 distribution audit (#26), K17 guideline retrieval (#23) | Summary row so the older rows above need not be re-read; nothing above is changed | [docs/ARCHITECTURE.md](../ARCHITECTURE.md) · [docs/FUTURE.md](../FUTURE.md) |

**Stage-2 issues for the parts cut here (2026-11-28):** P4 → K10 [#21](https://github.com/mauricioneubecker-star/HackaTUM_Simulating_Student/issues/21) (T-CM13), K13 [#22](https://github.com/mauricioneubecker-star/HackaTUM_Simulating_Student/issues/22) (T-CM14) · P5 → [#6](https://github.com/mauricioneubecker-star/HackaTUM_Simulating_Student/issues/6) (T-CM7) · P6 → K1/K2 [#24](https://github.com/mauricioneubecker-star/HackaTUM_Simulating_Student/issues/24) (T-CM16), K3/K4 [#25](https://github.com/mauricioneubecker-star/HackaTUM_Simulating_Student/issues/25) (T-CM17), K17 [#23](https://github.com/mauricioneubecker-star/HackaTUM_Simulating_Student/issues/23) (T-CM15) · P7 → richer events with #21 and #27 · not in the prototype at all: K11 [#27](https://github.com/mauricioneubecker-star/HackaTUM_Simulating_Student/issues/27) (T-CM19), K14 [#26](https://github.com/mauricioneubecker-star/HackaTUM_Simulating_Student/issues/26) (T-CM18). **Stage rule (D-CM27):** medical knowledge + case factory are **Stage 3, not to be started**: K17 #23, K1/K2 #24, K3/K4 #25, K18, case setup UI #37, image bank #38, and K14 #26's distribution audit + case-channel swap. Research-based Stage-1 additions: #29–#33; Stage 2: #34 backchannels (K6), #35 online checker (K9), #36 human-rated evaluation (K15), #39 open decisions (§7). *(#174 update: a reduced part of image bank #38 is lifted by D-LM4 / D-CM53 (P29); the pain-point body figure, the diagnostic orders panel and the score card are in the prototype (P4, P22, P27); #21's exam map and #22's checklist debrief stay Stage 2.)*

---

## 1. Overview

VIP has two halves joined by one artefact. Offline, a **layered case sampler** draws a disease and a persona from real-world statistics (with filters, hard rules and fairness weights). A **case generator** turns that rule-built skeleton into a full **case file** (frontier LLM narration grounded in a guideline excerpt, then audited). The case file follows the **GMA Rollenskript-Template** structure (CC BY 4.0, research 01). Live, a student talks to the patient by voice. A **Director** (disclosure gate plus state tracker) decides per turn which facts may be said now. A **Speaker** model only sees those facts and phrases them in the persona's voice and emotion (the EasyMED and MedConceal pattern: disclosure is separate from expression, research 01/02). Exams, labs and ECGs are **deterministic lookups** in the case file, so they cannot contradict the conversation. Every action lands in an **event log**. After the encounter, it is compared with a **reference diagnostic path** (weighted checklist) to give feedback. A **consistency checker**, a **bias audit** and a **system-evaluation harness** (replayed scripted conversations) produce the numbers for the pitch.

**Core principle (from ideas backlog, confirmed by research 01/02):** the truth lives in structured data; LLMs only choose words. The speaking model cannot leak what it never sees.

```mermaid
flowchart LR
  subgraph OFF["Offline case generation"]
    direction TB
    S1["K1 Layered case sampler<br/>encounter stats → specialty/level → hard rules<br/>→ persona importance weight → comorbidities<br/>+ group weight, bias-test flag"]
    S2["K2 Persona sampler<br/>Nemotron-Personas-Germany + behaviour params"]
    G1["K3 Case generator<br/>rule skeleton → LLM narration → lay phrasings → reference path"]
    A1["K4 Case auditor<br/>rules + 2nd-family LLM"]
    CF[("K5 Case file<br/>GMA-based JSON")]
    S1 --> G1
    S2 --> G1
    G1 --> A1
    A1 -->|pass| CF
    A1 -->|fail| G1
  end

  subgraph RT["Live encounter runtime"]
    direction TB
    V["K6 Voice pipeline (cascade)<br/>LiveKit/Pipecat · streaming STT<br/>barge-in · expressive TTS"]
    D["K7 Director<br/>intent → fact IDs, reveal rules,<br/>rapport, emotion, lies"]
    SP["K8 Speaker<br/>fast role-play LLM"]
    CC["K9 Consistency checker<br/>async"]
    V -->|student text| D
    D -->|allowed facts + state| SP
    SP -->|text + emotion tags| V
    SP --> CC
  end

  subgraph CLIN["Simulated exam and diagnostics"]
    BM["K10 Body map + orders<br/>deterministic lookup"]
    VP["K11 Visit / progression engine"]
  end

  subgraph EVAL["Evaluation and feedback"]
    EL[("K12 Event log")]
    PE["K13 Path evaluation + feedback"]
  end

  subgraph SYS["System evaluation"]
    BA["K14 Bias audit"]
    SE["K15 Eval harness<br/>replay, entailment, distinctness"]
  end

  CF --> D
  CF --> BM
  CF --> VP
  VP -->|visit snapshot| D
  VP --> BM
  BM -->|finding, patient reaction| D
  D --> EL
  V --> EL
  BM --> EL
  CC --> EL
  EL --> PE
  CF -->|reference path| PE
  CF --> BA
  SE -->|scripted student| D
  EL --> SE
  BA -.->|swap tests| SE
```

---

## 2. Components

The **MVP** column refers to §6 (M = must for Sunday demo, S = should, P = pitch only).

### K1 · Layered case sampler (offline)

| Aspect | Content |
|---|---|
| Responsibility | Draw `(disease, demographic group, setting)` so that cases follow real-world frequencies, respect the specialty/level choice, never violate anatomy, and give rare groups more exposure. |
| Layers (C-14 decided, H2 adds L4; revised after review M1–M3) | **L1 presenting complaint:** P(reason for encounter \| setting, age band, sex), from **visit-reason / encounter statistics per care setting** (research 09: **US NHAMCS 2022** for the emergency department and **NAMCS 2019** office visits as a labelled proxy for a GP practice; no free German table exists; Destatis 23131 for the hospital diagnosis mix). P(diagnosis | complaint) is computed from the same visit records and includes a **"symptom only, no disease"** outcome. Population prevalence is **not** used here: a common chronic disease is rarely why someone comes in (review M1). **L1b SES adjustment:** × relative risk from published GEDA/RKI gradients, **renormalised** so the age×sex average is unchanged: `p(d|a,s,ses) = p(d|a,s)·RR(ses) / Σ_ses' P(ses'|a,s)·RR(ses')` (review M2). Documented as "marginals + independent RR", not a measured joint. **L2 specialty/level filter** (C-1). **L3 hard rules** (sex-specific anatomy, age range, pregnancy, prior surgery; scope Q-C6/Q-C7). **L4 group weighting** (H2 "representation boost", visible and tunable). **Optional L4b can't-miss weight** (Q-X2). **Comorbidity layer (B8):** chronic conditions are drawn from **population prevalence** (Zi, GBD, NHANES co-occurrence) given the persona, not from the encounter table. |
| Bias-test parameter (H4) | `bias_test = {on, target}`: picks a group in which this disease is *less expected* plus an atypical presentation profile that is real (e.g. female MI with dyspnoea and fatigue, 07). Stored in case metadata and revealed to the student only in the debrief. Wording: "surfaces anchoring", not "reduces bias" (07). |
| Link table (R25) | Every demographic→disease link carries `mechanism` (anatomical / exposure / social), `source`, `reviewed_by`. Race is never a driver; no race-adjusted eGFR or spirometry (07 rule set). |
| Inputs / outputs | in: setting, specialty, level, weights, bias flag, seed → out: `case_seed {presenting_code, persona_row_id, age, sex, ses, setting, comorbidities[], bias_test, sampling_trace}` |
| Technology | Own small Python module + CSV tables (~40–80 diseases); no LLM. **The LLM never picks demographics** (Zack 2024, Veenhuizen 2025 in 07). |
| Requirements | C-4, C-11, C-12, C-13, C-14, C-1, H1, H2, H4 |
| MVP | S (small table, a handful of diseases; the demo case can be a fixed seed). *→ Stage 2: [T-CM16, #24](https://github.com/mauricioneubecker-star/HackaTUM_Simulating_Student/issues/24) Language open: "Python module" above vs. TypeScript backend (D-CM1), decided in #24's plan.* |

**Sampling order (decided, review M3, OD-9):** disease first, persona by importance weighting. 1. Filter the encounter table by setting, specialty and level, and apply the hard rules. 2. Draw the presenting complaint by its overall frequency in the setting. 3. Draw a **Nemotron-Personas-Germany row with weight ∝ p(complaint | age, sex, SES of that row)** (Bayes: P(persona | complaint) ∝ P(complaint | persona) · P(persona)). 4. Apply the H2 group weight to the row weights. This keeps the real joint demographics from Nemotron *and* allows disease-first selection by specialty.

### K2 · Persona sampler (offline)

| Aspect | Content |
|---|---|
| Responsibility | Build the demographic/biographical skeleton and the **behaviour parameters** that make "same disease, different feel". |
| Demographic skeleton | A row from **Nemotron-Personas-Germany** (CC BY 4.0, Zensus-grounded joint rows: sex, age, marital status, migration background, household, education, employment, occupation, Bundesland), **drawn by importance weight ∝ p(presenting complaint | row's age, sex, SES)** (K1, review M3). HF release: CC BY 4.0, 1M rows, no Big Five, no names or health fields (research 12). Apply light consistency filters (02). Structured columns only; the English backstory is written by K3 (F1). |
| Behaviour parameters | PatientSim axes (communication style, language level, recall, confusion), extended per research 02: emotional baseline, verbosity, tangent rate (A4/A5), disclosure policy, ICE items, scripted untruths. **Sampled independently of demographics** (H3, 07). Field list in §3.2. |
| Inputs / outputs | in: `case_seed`, optional teacher overrides → out: `persona {demographics, biography_seed, behaviour}` |
| Technology | `datasets` load + rules; no LLM. Personality: **Big Five (OCEAN) as the core model** (decided, OD-19). Concrete behaviour parameters are derived from it through a documented mapping. |
| Requirements | C-2, C-3, C-7, A5, H3 |
| MVP | M for 2–3 hand-picked personas on one case; S for automatic sampling. *→ Stage 2: [T-CM16, #24](https://github.com/mauricioneubecker-star/HackaTUM_Simulating_Student/issues/24).* |

### K3 · Case generator (offline)

> *As built (2026-11-29):* the case factory exists (`spikes/case-factory`, served by `apps/server/src/caseFactory.ts` behind `CASE_FACTORY=1`): dataset-row and keep-person paths, LLM binding + code lints, live or replay; [ARCHITECTURE.md §5](../ARCHITECTURE.md), [case-generation README](../case-generation/README.md).

| Aspect | Content |
|---|---|
| Responsibility | Turn `case_seed + persona` into a complete, consistent case file. **Numbers from rules and statistics, prose from the LLM, audit with rules** (Coogee lesson: 45–60% of LLM-only trajectories were inconsistent, research 03). |
| Steps | 1. **Rule skeleton:** disease template (hand-made per demo disease) fixes vitals, lab shifts (hand-curated ranges, 04), exam findings, risk factors (optionally SCORE2/FINDRISC for consistency, 03), visit snapshots. **Comorbidities (B8)** come from a small co-occurrence table (NHANES/BRFSS US-derived or Zi multimorbidity figures, 03) or hand choice; whether a second illness can be the hidden real diagnosis is open (Q-B5). **Red herrings (B9):** optionally one harmless side condition (e.g. tension headache) with its own lay symptoms. Every condition's labs and findings are merged by rules, so they can't contradict each other. 2. **LLM narration:** history, biography, ICE, opener, inner monologue, guideline-grounded symptom details, with a guideline excerpt in context (long-context, no RAG needed for 3–5 diseases, 04). 3. **Lay phrasings:** 3–5 per symptom, register set by health literacy, plus "words this patient would NOT use" (04, 05). 4. **Disclosure annotation:** speaking motivation 1–4, `reveal_when`, and `untruth` (kind lie / honest error / contradiction, with `caught_when` / `clarified_when` / `resolved_when`) per fact (01/02, A6a). 5. **Reference path** draft (weighted checklist with guideline quotes, 04). 6. Radiology report text from structured findings (04). |
| Model | **Decided (F4 rephrased):** a frontier general model generates (Claude Sonnet/Opus 5.x, Gemini Pro or GPT-6 class) with schema-constrained output (05). A **medical LLM reviews** in K4 (MedGemma 27B on the H100, or Baichuan-M3 after a licence check). |
| Inputs / outputs | in: `case_seed`, `persona`, guideline excerpt, disease template → out: draft `case_file` |
| Requirements | C-5, C-6 (via K17), C-8, C-10, C-11, B6, F4, F6 |
| MVP | M as a **one-time offline run** for the demo case(s), output reviewed by a person; the end-to-end automatic run for any seed is S. *→ prototype: P6 (hand-drafted cases); Stage 2: [T-CM17, #25](https://github.com/mauricioneubecker-star/HackaTUM_Simulating_Student/issues/25).* |

### K4 · Case auditor (offline)

> *As built (2026-11-29):* a separate LLM audit call with repair rounds runs in the case factory (`case-audit@4`, keep-person `case-audit@5` with the age-scope rule, D-CM102); same model family as the generator (another family is a future item, [FUTURE.md §2](../FUTURE.md)).

| Aspect | Content |
|---|---|
| Responsibility | Reject or repair inconsistent cases before use. |
| Checks | **Rules:** hard rules again, lab values inside physiological limits, timeline monotonic (except scripted contradictions), findings and labs of all conditions merged without conflict (B8), every `untruth` has a `truth` and a resolving trigger, red herrings really harmless and not overlapping the key symptoms (B9), no race in physiology, jargon ban-list on lay phrasings. **LLM:** a **medical LLM** from a *different family* (F4: MedGemma 27B on the H100, or Baichuan-M3) checks medical plausibility and internal contradictions (05). **Bias:** demographics not mentioned in behaviour fields (H3). |
| Output | `audit {passed, issues[], reviewer_model, human_review?}`; on failure, back to K3 with the issue list (max N retries). |
| Human review | Earlier Q-C3-open note (kept) is superseded by requirements Q-C3: automatic generation plus medical-LLM review; the team's medical person signs off the demo case in the MVP (04). |
| Requirements | C-10, C-13, F3, H1, C4 (medical consistency) |
| MVP | M (rules + one LLM pass); human sign-off for the demo case. *→ Stage 2: [T-CM17, #25](https://github.com/mauricioneubecker-star/HackaTUM_Simulating_Student/issues/25).* |

### K5 · Case file (store)

| Aspect | Content |
|---|---|
| Responsibility | Single source of truth for one patient across all visits; the hand-off between case generation and role-play (Q-F9). |
| Format | **Decided (C-16).** JSON with stable fact IDs; structure follows the **GMA Rollenskript-Template v3.4** (data sheet, personal data, situation with state and trend, history, opener, end-of-scene triggers, exam table "healthy vs. pathological reaction", inner monologue), cite Peters et al. 2026 (research 01). Sketch in §3.1. |
| Ground rule | GMA: "everything not in the script is normal, unknown or denied" for **medical** content (incl. clinically relevant social history). Harmless non-medical details may be improvised (A7); they are logged and then fixed for the session. |
| Technology | **Decided: JSON files** (`cases/*.json`, camelCase) typed by the TypeScript hierarchy in `schema/case-file.ts` (MvpCase → Case → FullCase) (**now normative: `packages/shared/src/case.ts`, CONTRACTS §1, v0.2, camelCase**). ~~Runtime validation: open (JSON Schema deleted).~~ → ~~**selected target, not yet implemented:** full runtime validation with Zod per the OD-7 recommendation (`coordination/DECISIONS.md`, backend TypeScript D-CM1, #1 S1.1a). The current `FileCaseRepository` parses JSON and performs minimal shape checks; it has no full Zod case schema yet.~~ **Implementation update (2026-11-28, #1 S1.1a):** [Zod MVP shape validation](../../packages/engine/src/cases/schema.ts) and [semantic rules 1–6 and 8, warnings W1–W6](../../packages/engine/src/cases/validate.ts) now run on load in [FileCaseRepository](../../packages/engine/src/cases/repository.ts); invalid files are skipped with reported errors. Unknown Level-2/3 fields are preserved, rather than fully shape-validated. ~~CONTRACTS §1 is v0.2.4 and remains **DRAFT**; #8 still owns formal agreement.~~ *(superseded by D-MN2, kept: §1 is AGREED, see CONTRACTS §1)* No DB needed this weekend. Details: §3.1.2–§3.1.9 below (formerly `case-file-schema.md`). |
| Requirements | C2, B6, A6, G3, Q-F9 |
| MVP | M (schema frozen first; all components depend on it) |

### K6 · Live voice pipeline

> *As built (2026-11-29):* OpenAI `gpt-4o-transcribe` STT and `gpt-4o-mini-tts` TTS (per-reply instructions, non-streaming), local Silero VAD, local `EnglishModel` text turn detector, VAD interruption with `minWords` 2, demo end-of-turn settings floor 300 ms / cap 1000 ms / VAD 300 ms / STT VAD 200 ms (D-CM94, D-CM95, D-CM98), thinking-sound fillers (D-CM101). The vendors recommended below were not used (P2, P26); speech-to-speech exists only as experimental pipeline A (P14). [ARCHITECTURE.md §2.2, §3.4](../ARCHITECTURE.md).

| Aspect | Content |
|---|---|
| Responsibility | Mic → voice activity detection → streaming speech-to-text with end-of-turn detection → (K7/K8) → streaming expressive text-to-speech → speaker; barge-in when the student interrupts. Reports **exactly which part of the patient's reply was played** before an interruption, so the event log and the Director only count facts that were really said (LiveKit/Pipecat keep only spoken words in context, 06). |
| Stack (research 06 recommendation) | **Cascade on LiveKit Agents or Pipecat** (pick the one the team knows; Pipecat if patient backchannels matter, because of `pipecat-backchannel`). STT: **Deepgram Flux** (built-in end-of-turn, median < 300 ms, vendor figure) or AssemblyAI. LLM: our K8 Speaker, streaming, with **inline emotion tags**. TTS: **ElevenLabs v4 Turbo** (tags such as `[sighs]`, ~100 ms) as primary, **Cartesia Sonic 3.x** as backup. It's the only option that keeps our controlled text step (gating, lies, persona) in the loop. *→ prototype: see [Prototype deviations](#0b-prototype-deviations-2026-11-28) (P2, P3).* |
| Fallback | **ElevenLabs Agents with a Custom LLM** (an OpenAI-compatible endpoint we host, wrapping K7 + K8). Hours of work, prosody-aware turn-taking. Caveat: can't be combined with ElevenLabs realtime models; tag passthrough unverified (06). Build the endpoint once so that both paths can use it. *→ prototype: see [Prototype deviations](#0b-prototype-deviations-2026-11-28) (P2: no ElevenLabs fallback; text mode is the fallback).* |
| Not chosen | **Speech-to-speech APIs** (gpt-realtime-2.1, Gemini 3.8 Live, Nova 2.5 Sonic): the only published voice virtual-patient study (Nova Sonic, IWSDS 2026, n=20) reported **role confusion and oversharing**, which are our judging criteria. Gemini 3.8 removed affective dialogue and caps audio sessions at 15 min. Comparison slide only. **Hume** reportedly shut down on 2026-11-13. Full-duplex PersonaPlex-7B (H100) is pitch only: no tools, no transcript, ~2.5 min memory (06). *Superseded for the prototype by D-CM14 (kept): A (OpenAI Realtime, gated by the Director) is tried side by side with B, P14.* *Provider swap (ElevenLabs): D-CM13, P2.* *(ElevenLabs dropped by D-MN3, P26; the Realtime A/B was not run, cascade B is the demo pipeline, P14.)* |
| Decided constraint | Cloud APIs for voice (F2). Open TTS on the 4090/H100 (Orpheus, Chatterbox) only as an emergency plan B; it conflicts with F2. |
| Latency target | < ~1 s to first patient sound (backlog). Research 06 estimates **0.8–1.3 s** (turn detection ~0.3 s + LLM first token 0.3–0.6 s + TTS 0.1–0.2 s), *without* a separate Director call. Add 50–500 ms for K7 (OD-2). Tricks: start the reply with a short streamed reaction ("Hmm… well,"), cached filler clips, short sentences, EU region. *→ prototype: p50 <= 2.0 s (rules) / <= 2.5 s (brain), 1.3 s = stretch; D-CM17, P11; per-turn latency is tracked in the turn log, [build README §9](../build/README.md).* |
| Turn-taking per persona (A3, A5) | Student barge-in and filtering of the student's own "mhm" are solved (LiveKit adaptive interruption, Pipecat). **The patient backchannelling or talking over the student is built by us** as a per-persona policy (06): `talkativeness` (backchannel probability, tangent frequency), `assertiveness` (min student words before the patient yields), `hesitancy` (fillers, sighs), `speech_rate`. Backchannel clips pre-synthesised in the patient's voice; ships with a low probability and a kill switch. *→ prototype: see [Prototype deviations](#0b-prototype-deviations-2026-11-28) (P3: VAD interruption, per-persona endpointing/interruption timing; patient backchannels not in stage 1).* |
| Vendor checks (research 11) | ElevenLabs tag passthrough with a custom LLM is **undocumented → test first**. `eleven_v3` fails on LiveKit's multi-context WebSocket; check that the plugin accepts v4 Turbo. Privacy for the demo (F9): team voices or scripted speech, EU STT endpoint (Deepgram EU or AssemblyAI Dublin) with training opt-out, nothing stored. Later product: EU LiveKit, EU STT, LLM via EU Bedrock/Vertex, ElevenLabs Enterprise EU + zero retention. |
| Anti-failure settings | Headset or echo cancellation; VAD stop time ~0.5–0.8 s plus semantic turn detection so a hesitant student isn't cut off; prompt rule "never ask the doctor about symptoms" (the role-confusion failure seen with Nova Sonic, 06). |
| Requirements | C1, A1, A3, A5, F2, F6 |
| MVP | M (cascade; ElevenLabs Agents fallback S; text-chat fallback mode M; patient backchannels S) *→ Stage 1: [T-CM23 voice robustness probes, #32](https://github.com/mauricioneubecker-star/HackaTUM_Simulating_Student/issues/32); Stage 2: [T-CM25 backchannels / talk-over, #34](https://github.com/mauricioneubecker-star/HackaTUM_Simulating_Student/issues/34).* |

### K7 · Director: disclosure gate and state tracker (runtime)

> *As built (2026-11-29):* `DIRECTOR=llm` is the default: one structured-output brain call (`gpt-5.4-mini`, reasoning none, 2500 ms timeout, early resolve) checked by a structural guard; the rule Director is the free path and the fallback; `hybrid` is unimplemented (P1 note). [ARCHITECTURE.md §3.2](../ARCHITECTURE.md).

**Current prototype refinement:** D-RM5 / #180 is described in §0b P33; it supersedes unrestricted background volunteering and explicitly targets asked authored negatives while preserving positive gates.

> **Prototype Stage 1 (D-CM16, 2026-11-28): one brain LLM (`LlmDirector`) + hard case rules.** *Since D-CM17/D-CM18: the brain keeps the full case; teaching points are hard-gated, all other facts are decided dynamically by the brain (P1); case schema 0.2.3 (P13, D-CM19).* K7 = a brain that proposes (full case + state in, `BrainDecision` out, one call before the actor) and a deterministic guard that allows or blocks every release (case triggers, rapport gates, `caughtWhen`, topic evidence); fallback = the rule Director. Details: [build plan §2](../build/README.md), [T-CM11](../build/T-CM11-llm-brain.md), [T-CM2](../build/T-CM2-engine-core.md), P1 above. The D-CM15 hybrid below is **Stage 2**.
>
> **Prototype (D-CM15, 2026-11-28; Stage 2 since D-CM16): hybrid two-speed Director.** K7 is split into a fast brain (per-turn analysis, `HybridAnalyzer` = rules ∥ LLM with timeout, adds `appraisal` / `challenge`) and a slow brain (`Reflector`, off the hot path, after `commit`), while the disclosure gate stays deterministic (`DisclosurePolicy`). Engine guards keep the closed world: stage-direction refs only to released items, notes and memory leak-checked against unreleased facts, lie stances only for case untruths, mood deltas clamped. The actor (K8 / Realtime model) is a separate component. Details: [build plan §2 "Who decides what, when"](../build/README.md), [T-CM2](../build/T-CM2-engine-core.md), [T-CM11](../build/T-CM11-llm-brain.md), P1 above.

| Aspect | Content |
|---|---|
| Responsibility | Per student turn: map the utterance to case-fact IDs and question type (open / specific / follow-up / leading / jargon), update **rapport** and **emotion**, decide which facts may be said now, which lie applies, and whether a lie is **caught**. Outputs the *only* fact set the Speaker gets. Also handles exam reactions ("ow" on palpation) and end-of-scene triggers. |
| Controlled disclosure | Per fact: GMA **speaking motivation** 1 spontaneous · 2 on request · 3 minimal answer · 4 secret, only with trust (01); refined by `reveal_when` conditions (open question, specific question, rapport ≥ k, follow-up, after exam X) and `sensitivity` (02). Hidden concerns (MedConceal) unlock on empathy signals, which matters for breaking bad news (01). |
| Kinds of untruth (A6a; earlier confirmation request superseded by Q-A2/Q-A3) | The Director handles three scripted kinds, each with its own trigger: **deliberate lie** (patient knows the truth; Speaker gets `stated` until `caught_when`, then the truth plus a scripted reaction, "…okay, it's more like a bottle a day") · **honest incorrect fact** (misremembered or wrong lay belief; Speaker gets `stated` as sincere belief; `clarified_when`, e.g. student checks the medication list or asks for the packaging, lets the patient correct it without shame) · **contradiction** (two statements that don't fit, from a lie or from low recall; the second statement is `released_at` a later turn or topic, `resolved_when` the student points it out). Earlier question (kept): whether the evaluator scores them differently (Q-A3, OD-24). → decided in requirements Q-A3: score lie caught, error clarified and contradiction resolved separately. |
| Red herrings (B9; MVP count decided in Q-B5, scoring remainder later) | Symptoms of a harmless side condition are ordinary facts with `relevance: red_herring`; the Speaker may volunteer them (speaking motivation 1–2) like a real patient. Comorbidities (B8) are ordinary facts tied to a second condition. |
| State | `revealed{fact_id: turn}`, `rapport 0–1`, `emotion {anxiety, pain, irritation, sadness}`, `lies{id: stated|caught}`, `topics_covered`, `turn_count`, `visit`. Lives outside the LLM (02). |
| Technology (OD-2) | Options: (a) fast LLM with structured output mapping the question to the case's own small fact list (open-vocabulary tagging against a short list is reliable, 04); (b) embedding similarity + rules, LLM only when unsure; (c) run speculatively on partial STT transcripts to hide latency. *→ prototype: see [Prototype deviations](#0b-prototype-deviations-2026-11-28) (P1).* |
| Inputs / outputs | in: student text, case file, visit snapshot, state, exam events → out: `turn_plan {allowed_facts[], lie_overrides[], emotion, rapport, tangent_ok, end_scene?}` + events |
| Requirements | C3, A2, A6, B5, D2, Q-X1 |
| MVP | M (this is the core differentiator) *→ Stage 1 additions: [T-CM21 lie under challenge, #30](https://github.com/mauricioneubecker-star/HackaTUM_Simulating_Student/issues/30), [T-CM22 rapport cap, #31](https://github.com/mauricioneubecker-star/HackaTUM_Simulating_Student/issues/31).* |

### K8 · Speaker: role-play model (runtime)

**Current prototype refinement:** D-RM5 / #180 is described in §0b P33; it supersedes unrestricted background volunteering and explicitly targets asked authored negatives while preserving positive gates.

| Aspect | Content |
|---|---|
| Responsibility | Turn the `turn_plan` into a short, in-character, lay-language reply with emotion tags for TTS. Tangents from the biography pool, at the persona's tangent rate, **never with medical content** (backlog). |
| Prompt layout | Static, cacheable block: persona card (behaviour rules per style, e.g. impatient = short answers, sighs; distrustful = asks why, withholds), inner monologue as mood primer, GMA ground rules, anti-caricature rule (no dialect or accent spelling, personality via traits, 07). Dynamic block, **re-injected at the end every turn** (persona drift mitigation, 02): allowed facts with their lay phrasings, current emotion and rapport, facts already said, "shapes" of hidden topics to deflect. |
| Model | Fast non-reasoning frontier model (Haiku / Flash / GPT-6 Luna class), thinking **off**, TTFT ~0.35–0.6 s (**unverified**, 05). Not below mid-size (PatientSim: 7–8B models contradict the case more, 05). Emits inline emotion tags for the TTS (`[sighs]`, `[hesitates]`) and a short, disfluent spoken style (06). Served behind an OpenAI-compatible endpoint so the ElevenLabs Agents fallback can call it (06). *→ prototype: P8; the actor sees only released wording and, for an unresolved untruth, only `stated` (D-CM17, research 16); `renderSpeakerPrompt` also gets `direction`/`memory` (D-CM15); in `replay` mode the actor is served from the phrase bank (D-CM21, P12).* |
| ⚠ conflict | Research 05 suggests keeping the **full case file** in the cached system prompt; research 01/02 (and the coordinator's brief) say the Speaker sees **only currently revealable facts**. This design follows 01/02 and keeps only the persona in the cache (OD-3). |
| Fine-tuning | **None (decided 2026-11-28).** Public dialogue datasets serve only as evaluation reference (K15). |
| Requirements | C1, C2, C3, A1, A2, A4, A5, F6, H3 |
| MVP | M |

### K9 · Consistency checker

> *As built (2026-11-29):* online, about 0 ms per turn: TurnFlagger (keyword + fuzzy) blocks meta-probe / role-swap turns, student text is spotlighted, a per-session canary cuts recited prompts before TTS, an actor-text monitor flags out-of-role, diagnosis and banned terms and leak suspects (`packages/engine/src/speaker/`, `director/flags.ts`); offline: the deterministic harness in `packages/engine/src/eval/` (P5 note). The async online checker (#35) is still future.

| Aspect | Content |
|---|---|
| Responsibility | Split each patient utterance into claims and label each as **entailed / contradicted / unsupported-plausible / unsupported-implausible** against the case file and Director state (PatientSim recipe, 05). Separate **intended untruths** (a scripted lie, honest error or contradiction whose `stated` value matches, A6a) from hallucinations, so judges can see the difference (Q-X1). Also checks: leaked facts (said without being allowed), jargon ban-list, out-of-character. **Improvised non-medical details** (A7) are labelled `unsupported-plausible, non-medical` and are fine; an unsupported *medical* claim is always a violation. |
| Improvisation classifier (A7a, **later build phase**; first version uses the prompt rule only) | Labels each invented detail: `harmless_non_medical` · `social_history_risk` (smoking, alcohol, drugs, exposures, travel, family history, sexual history) · `symptom_hint` · `psych_hint` (grief, stress, sleep) · `contradicts_case`. Only the first label is allowed. Allowed details go into Director state (`improvised{}`) so they stay fixed. Candidate design: the Speaker marks improvised spans in its output (e.g. `<improv>`), and a small fast model classifies only those spans, so most turns pay no extra delay. Timing and action on violation: OD-26. |
| Modes | **Online, async:** after each turn, flags go into the event log and a dev overlay; not blocking (latency). Option of a blocking guard is OD-7. **Offline:** used by K15 on replayed dialogues. *→ prototype: P5 (T-CM7, Stage 2); runs on `replay` mode and the labelled `cases/student-lines/` sets (D-CM21, P12); research 16 adds log-only `invention_suspect` / `out_of_role` events in Stage 1.* |
| Model | Small fast model online (Gemini Flash was closest to physician agreement as a grader in MedQADE, 05); stronger model offline. |
| Requirements | C4, A2, A6, G1, Q-X1 |
| MVP | M offline (gives the "x% entailed" number), S online overlay *→ Stage 1: [T-CM22 actor-text monitor, #31](https://github.com/mauricioneubecker-star/HackaTUM_Simulating_Student/issues/31); Stage 2: [T-CM26 online checker, #35](https://github.com/mauricioneubecker-star/HackaTUM_Simulating_Student/issues/35).* |

### K10 · Exam body map and diagnostics (results server)

| Aspect | Content |
|---|---|
| Responsibility | Deterministic results, never invented by an LLM (AgentClinic "measurement agent" idea, 01). |
| Exam | Clickable body map: `region × manoeuvre (inspect, palpate, percuss, auscultate)` → stored finding + patient reaction (GMA exam table: healthy vs. pathological reaction). Palpation of a tender region sends a `pain_event` to K7, so the Speaker can answer "where / how / does it spread" from the SOCRATES facts (B5). Auscultation can play a recorded sound (CirCor, HF_Lung_V1, licences to check, 04). |
| Imaging (research 08) | Hand-picked **image bank**: 4–8 real images with a sidecar JSON (diagnosis, findings, source, licence), checked by a medical teammate *(D-CM67: by an AI-agent review instead, kept)*; pick the image first, derive the report from its findings. Chest X-ray from Wikimedia Commons / NIH ChestX-ray14; no AI-generated images. Fallback: report text only. |
| Diagnostics | Labs: panel values with reference ranges from the case file (hand-curated shifts + bounded variation, 04). ECG: a matching **PTB-XL** record (CC BY 4.0) rendered in the browser (04). Radiology: report text generated offline by K3 from structured findings; images optional. Other methods: open (Q-B2). Earlier joint timing/cost question (kept): Q-B1 decides instant results; simulated cost remains later and undecided. No race-based reference values (07). |
| Inputs / outputs | in: click / order, case file, visit snapshot → out: result + `exam` / `order` / `result` events |
| Requirements | B1, B2, B3, B4, B5 |
| MVP | M: body map with ~6–10 regions, one lab panel, one ECG; radiology text S. *→ prototype: P4 (not in stage 1); Stage 2: [T-CM13, #21](https://github.com/mauricioneubecker-star/HackaTUM_Simulating_Student/issues/21).* *Images + radiology report: Stage 3, do not start (D-CM27), [T-CM29, #38](https://github.com/mauricioneubecker-star/HackaTUM_Simulating_Student/issues/38).* *→ prototype update: diagnostic orders (X-ray, MRI, labs, ECG as text results from the case file) are built in Stage 1, see [Prototype deviations](#0b-prototype-deviations-2026-11-28) (P22, D-CM45).* *→ prototype update (#132, D-LM4): X-ray / MRI orders take a region (chest, head, hand, knee, lumbar spine), the case can hold one report per (modality, region) plus a region-less answer for every other region, and each case rates orders as must / plausible in `indications` (logged per order, tutor data); images stay for the image bank (#133). See P22.* *→ prototype update (#133 / #134, D-LM4): the image bank exists in a reduced form (a typed table in the engine instead of sidecar JSON, real Commons images with licence and source per file, unchecked until a human has looked; *D-CM67: AI-agent check instead, all six done in #165*); a result can carry an image, served by `GET /api/diagnostic-images/:id`. See P22.* |

### K11 · Visit / progression engine

| Aspect | Content |
|---|---|
| Responsibility | Multi-visit progression (B7, decided): per visit, a snapshot (symptoms, findings, labs, emotion baseline) plus transition rules ("treatment X given → state improved", "no follow-up → worse"). Carries the memory of the last visit into the Director state (Q-B4 open). |
| Technology | Hand-made small state machine per demo disease (backlog). Synthea modules for 1–3 anchor diseases if the Java build works in < ~2 h (03). Delphi-2M-style generative trajectories are pitch only (weights gated, 03). |
| Requirements | B7, Q-C8 |
| MVP | P (one scripted follow-up visit is a stretch goal, S at best). *→ Stage 2: [T-CM19, #27](https://github.com/mauricioneubecker-star/HackaTUM_Simulating_Student/issues/27).* |

### K12 · Event log

| Aspect | Content |
|---|---|
| Responsibility | Append-only, structured record of everything: student utterances (with mapped fact IDs and question type), patient utterances (only the part actually played), reveals, lies stated/caught, exam clicks, orders, results, hypotheses, interruptions, emotion changes, checker flags, visit boundaries. Basis for D2, D4, the bias swap tests and the eval harness. |
| Technology | JSON Lines per session; in-memory during the session. pm4py export (process mining) is pitch only (04). *→ prototype: see [Prototype deviations](#0b-prototype-deviations-2026-11-28) (P7).* *Latency (first audio, brain, STT/TTS stages) is logged per turn for the D-CM17 probe/targets: [build README §9](../build/README.md), `docs/build/latency-baseline.md`.* |
| Requirements | D2, D4, G1 |
| MVP | M |

### K13 · Path evaluation and feedback

> *As built (2026-11-29):* the end-of-session score card replaces the checklist debrief in the demo (two separate scores, evidence per point, orders and efficiency tiles, structured objectives; D-MN4, D-CM56, D-CM104; P27). The checklist debrief CLI (`debrief/index.ts`) exists; #22 stays open.

| Aspect | Content |
|---|---|
| Responsibility | Compare the event log with the case's **reference path** (weighted checklist with tiers, evidence quotes and a few `after` precedence rules), not a strict sequence, which matches how OSCE checklists score (04). |
| Output | Coverage (weighted recall of essential/expected items), low-value or harmful actions, order violations, hypothesis vs. differential, **lies caught or missed, honest errors clarified, contradictions resolved** (separate scoring decided in Q-A3; earlier separate-or-joint question superseded), comorbidities noted, **red herrings separated** from the relevant complaint (scoring open, Q-B5), ICE items elicited, short communication check (open vs. closed questions, jargon, empathy; Calgary-Cambridge; SPIKES for bad news). Each item with a quote from the transcript as evidence. Formative feedback, **no overall grade** (LLM agreement is good per item, poor globally, 04). For bias-test cases: a debrief line on anchoring (H4). |
| Model | Per-item LLM judgement "was item X covered?" at temperature 0 with quotes; reasoning frontier model, async after the encounter (05). |
| Timing | After the encounter (decided in Q-D1, D5). Earlier live-hints question is superseded; live hints remain a later idea. |
| Requirements | D1, D3, D4, D5, A6, H4 |
| MVP | M (simple checklist debrief screen); communication metrics S. *→ prototype: P4 (not in stage 1); Stage 2: [T-CM14, #22](https://github.com/mauricioneubecker-star/HackaTUM_Simulating_Student/issues/22).* *Update #140 (D-CM56): structured learning objectives group the checklist ("Other history" for the rest) and get a status (met / partly / missed / not assessable) with the reason per missed item ("asked, not released", "lie not caught", "not asked") on the score card; no points added.* *→ prototype update (D-MN4, #119): the end screen shows a score card (medical history + communication, evidence per point, no combined grade) instead of the checklist debrief screen; see §0b P27.* |

### K14 · Bias audit

> *As built (2026-11-29):* the role-play swap channel exists as a demographic counterfactual swap runner (`packages/engine/src/scenarios/swap*.ts`, #90); the distribution audit is future (#26).

| Aspect | Content |
|---|---|
| Responsibility | Show that the system doesn't reproduce harmful biases, **in two channels separately**: the case text and the live role-play (Daniels 2026 preprint, 07). |
| Checks | 1. **Distribution audit:** generate 200–500 seeds, chi-square of generated vs. target demographics, plus a "LLM picks demographics" baseline for contrast (Veenhuizen, 07). 2. **Case-channel swap:** fixed disease, vary demographics in a small factorial (12–24 cells × 2 seeds), count behaviour mentions (alcohol, non-compliance). 3. **Role-play swap:** same scripted student questions, only demographic fields changed; compare lie/evasion rate, cooperativeness, length; paired seeds, several names per group, **noise floor reported** (Young & Matthews, 07). 4. One-page human review checklist (Pfohl rubric dimensions + H3). |
| Technology | Scripts reusing K1–K3 and K15; cost needs an explicit estimate before running (paid APIs). |
| Requirements | H1, H2, H3, H4 |
| MVP | S (distribution chart is cheap and code-only; the swap demo is S/P). *→ Stage 2: [T-CM18, #26](https://github.com/mauricioneubecker-star/HackaTUM_Simulating_Student/issues/26).* |

### K15 · System evaluation harness

| Aspect | Content |
|---|---|
| Responsibility | Repeatable tests of the patient itself (G1, Q-G3). |
| Tests | 1. **Consistency regression:** scripted student conversations, including leak probes ("what is my diagnosis?"), leading questions, off-topic prompts, replayed (text mode) against each version; K9 labels each sentence; report % entailed / contradicted, fact coverage, leaks (01, 05). 2. **Personality distinctness:** same case, N personas; blind LLM judge and 2–3 humans guess the persona; above chance = distinct (01). PersonaEval warns that LLM judges are weak at this, so use humans too (02). 3. **Drift test:** 30–40-turn scripted interview, inside the documented drift window (02). 4. **Turing-style A/B** vs. human transcripts: **PriMock57** (CC BY 4.0) first, then Fareez (CC0) (research 12). 5. **MaSP authenticity items 1–10**, labelled "adapted, not validated for AI" (01). *→ prototype: scripted lines = `cases/student-lines/`, deterministic `replay` LLM mode (D-CM21, P12); live runs only behind `VIP_LIVE` with the human's yes.* |
| Who / against what | Open (Q-G1, Q-G2): mentors, med students, the Münster SP contact (Q-G5). |
| Requirements | G1, G2, A2, C4 |
| MVP | S (test 1 is needed for the pitch numbers; 2 and 5 are cheap if time allows) *→ Stage 2: [T-CM27 human-rated evaluation, #36](https://github.com/mauricioneubecker-star/HackaTUM_Simulating_Student/issues/36).* |

### K16 · Frontend (supporting)

> *As built (2026-11-29):* the web app grew well beyond "supporting": picker with per-person disease builder and personality designer, encounter view with body figure, door note, orders panel and test transition, Anam video with SVG-face fallback, tutor view (guards, rapport / affect strips, trend and latency charts, case file, revealed list, untruth badges), scripted-student control, end screen with score card (P28; [ARCHITECTURE.md §1](../ARCHITECTURE.md)).

Case setup (specialty, level, persona sliders, representation boost, bias-test toggle, difficulty bars), encounter view (mic state, optional transcript, body map, order panel, results), debrief view (checklist with quotes, caught lies, "intended contradiction" badges), dev overlay (Director state, checker flags) for the judges. Requirements: C-1, C-8, B4, D3, Q-X1. *→ Stage 1: [T-CM24 leak test + scripted-lie badge, #33](https://github.com/mauricioneubecker-star/HackaTUM_Simulating_Student/issues/33); case setup UI: Stage 3, do not start (D-CM27), [T-CM28, #37](https://github.com/mauricioneubecker-star/HackaTUM_Simulating_Student/issues/37).*

---

### K17 · Guideline source (offline, pluggable)

| Aspect | Content |
|---|---|
| Responsibility | Give K3 (and K13 for the reference path) the guideline text it needs, with source and section for the evidence quotes. |
| Interface | `GuidelineSource.get_excerpts(condition_code, topics[]) → [{text, guideline, section, url}]` |
| Phase 1 provider | **Long context:** hand-picked guideline sections for the 3–5 demo diseases, stored as files and passed whole (research 04: enough for a handful of diseases). |
| Phase 2 provider (optional, C-6) | **Semantic retrieval:** chunked guideline corpus, BM25 + bge-m3 hybrid with a local vector store (research 04: BM25 beat bge-m3 on German S3 guidelines, so hybrid). Needs a licence check before bundling guideline text (AWMF unclear). |
| Requirements | C-5, C-6, C-11, D1, F7 |
| MVP | M (phase 1 provider); phase 2 = P. *→ Stage 2 (phase 1): [T-CM15, #23](https://github.com/mauricioneubecker-star/HackaTUM_Simulating_Student/issues/23).* |

## 2a. Modularity and extension points (F7)

Every part sits behind a narrow interface, so implementations can be swapped or added without touching the rest. Phase-1 implementations are the MVP ones; later providers plug in at the same interface.

| Interface | Used by | Phase 1 implementation | Later / alternative providers |
|---|---|---|---|
| `EncounterStats`, `PrevalenceStats`, `PersonaSource` | K1, K2 | small CSV tables; Nemotron-Personas-Germany | German visit-reason studies (R28), NHANES/BRFSS, GEDA microdata, Delphi-style prediction (Q-C8) |
| `GuidelineSource` | K3, K13 | long-context files (K17) | semantic retrieval (C-6), FHIR CPG import |
| `CaseGenerator`, `CaseReviewer` | K3, K4 | frontier model; MedGemma reviewer | other LLM families; human review UI (Q-C3) |
| `ProgressionEngine` | K11 | hand state machine | Synthea modules, prediction models |
| `Director` | K7 | LLM tagger + rules *→ prototype: see [Prototype deviations](#0b-prototype-deviations-2026-11-28) (P1).* | embeddings + rules, speculative mode (OD-2) |
| `Speaker` (OpenAI-compatible endpoint) | K6, K8 | fast frontier model | other models; ElevenLabs Agents fallback calls the same endpoint |
| `STT`, `TTS`, `TurnPolicy` | K6 | Deepgram Flux; ElevenLabs v4 Turbo; per-persona turn policy *→ prototype: see [Prototype deviations](#0b-prototype-deviations-2026-11-28) (P2, P3).* | Cartesia, AssemblyAI, open TTS on GPU, backchannel plugin |
| `Checker` | K9 | async claim check | blocking guard (OD-7), improvisation classifier (A7a) |
| `ResultsServer` | K10 | lookups from the case file | imaging provider (R27), timed/costed results (Q-B1) |
| `Evaluator` | K13 | checklist + per-item LLM judgement | communication metrics, SPIKES, process mining export |
| `Avatar` | K16 | none / stylised 2D face *→ prototype: see [Prototype deviations](#0b-prototype-deviations-2026-11-28) (P10).* | **phase 2: live-generated avatar** (Simli, HeyGen LiveAvatar Lite) fed by our TTS audio *→ prototype: see [Prototype deviations](#0b-prototype-deviations-2026-11-28) (P9).* |

Rule: components talk through the **case file**, the **turn plan** and the **event log** (§3), never through each other's internals. A new provider only has to read and write those structures.

## 3. Key data structures (high level)

### 3.1 Case file (GMA-based)

> **Superseded by the full proposal in §3.1.2–§3.1.9 below (formerly `case-file-schema.md`, v0.2):** consolidated feature list, visibility per block (speaker / director / system), a complete example, and who reads what. The sketch in §3.1.1 is kept for history.

> **Normative format:** `packages/shared/src/case.ts` (CONTRACTS §1, v0.2, camelCase, TypeScript; ~~full Zod validation is planned under #1 / OD-7, not yet implemented in the case repository~~ → **implemented under #1 S1.1a:** Zod MVP shape plus semantic validation on load in `packages/engine/src/cases/`; ~~CONTRACTS §1 v0.2.4 remains DRAFT pending #8~~ *(superseded by D-MN2, kept: §1 is AGREED, see CONTRACTS §1)*). The subsections below keep the original JSON/snake_case content for feature consolidation, rationale and design decisions.

#### 3.1.1 Early sketch (schema 0.1, kept for history)

> **Format note:** the JSON below uses the old structure (snake_case, `schema_version` 0.1/0.2 drafts). The **normative format is now `packages/shared/src/case.ts`** (CONTRACTS §1, v0.2, camelCase, `medical` + `personas[]`); the content is kept here for the rationale and design decisions.

```jsonc
{
  "case_id": "angina-001-v2", "schema_version": "0.1",
  "datasheet": {                       // GMA ch. 1
    "specialty": "cardiology", "level": "clinical-year-1", "setting": "GP",
    "task": "history_taking | breaking_bad_news", "learning_objectives": ["..."],
    "difficulty": {"diagnostic": 1, "communicative": 2, "information_depth": 2},   // 0–3 each (02)
    "sampling_trace": {"layers": ["L1 base", "L2 filter", "L3 rules", "L4 boost x1.5"], "seed": 42},
    "bias_test": {"on": false}, "provenance": {"generator": "...", "auditor": "...", "guideline": "NVL KHK §3"}
  },
  "persona_ref": "persona-017",        // see 3.2
  "situation": {"reason": "...", "first_contact": true, "state": "worried", "trend": "worse"},
  "opener": "Doctor, my chest has been playing up when I walk uphill.",
  "conditions": [                      // B8 / B9 (earlier confirmation request superseded: MVP count decided in Q-B5)
    {"id": "D-1", "code": "I20.8", "label": "stable angina", "role": "presenting"},
    {"id": "D-2", "code": "E11", "label": "type 2 diabetes", "role": "comorbidity", "known_to_patient": true},
    {"id": "D-3", "code": "G44.2", "label": "tension headache", "role": "red_herring"}
    // open (Q-B5): may a comorbidity be the hidden real diagnosis? role "hidden_primary"?
  ],
  "facts": [                           // the only medical truth
    {"id": "F-pain-character", "condition": "D-1", "relevance": "key", "category": "symptom", "truth": "retrosternal pressure",
     "lay_phrasings": ["like a tight band", "a weight on my chest"],
     "speaking_motivation": 2,         // 1 spontaneous · 2 on request · 3 minimal · 4 secret (GMA)
     "reveal_when": ["specific_question:pain_character"], "sensitivity": "low",
     "source": {"guideline": "...", "section": "...", "quote": "..."}},
    {"id": "F-alcohol", "relevance": "risk_factor", "category": "social", "truth": "~1 bottle wine/day",
     "speaking_motivation": 4, "reveal_when": ["rapport>=0.6", "specific_question:alcohol"],
     "untruth": {"kind": "lie",          // A6a: lie | honest_error | contradiction (earlier confirmation request superseded by Q-A2/Q-A3)
                 "stated": "just a glass at the weekend", "caught_when": ["follow_up_quantity", "rapport>=0.8"],
                 "on_caught": "embarrassed admission"}},
    {"id": "F-metformin-dose", "condition": "D-2", "relevance": "background", "truth": "metformin 1000 mg twice daily",
     "speaking_motivation": 2,
     "untruth": {"kind": "honest_error", "stated": "one small white pill in the morning",
                 "cause": "low recall", "clarified_when": ["asks_medication_list", "asks_packaging"]}},
    {"id": "F-onset", "condition": "D-1", "relevance": "key", "truth": "started 3 months ago",
     "untruth": {"kind": "contradiction", "statements": ["a couple of weeks", "since the summer"],
                 "released_at": "second time onset comes up", "source": "low recall",
                 "resolved_when": ["student_points_out_discrepancy"]}},
    {"id": "F-headache", "condition": "D-3", "relevance": "red_herring", "truth": "dull band-like headache after screen work",
     "speaking_motivation": 1, "lay_phrasings": ["my head's been pounding at the office too"]}
  ],
  "ice": [{"type": "concern", "text": "scared it's like Dad's heart attack", "speaking_motivation": 4,
           "unlock": ["empathy_statement", "open_question_feelings"]}],
  "exam": [{"region": "chest", "manoeuvre": "auscultate", "finding": "normal heart sounds",
            "reaction": "none", "media": null}],
  "diagnostics": {"labs": {"troponin": {"value": 4, "unit": "ng/L", "ref": "<14"}},
                  "ecg": {"ptbxl_id": "…", "label": "NORM"}, "imaging": {"cxr_report": "..."}},
  "visits": [{"n": 1, "snapshot_overrides": {}}, {"n": 2, "after_days": 28, "transitions": [{"if": "ordered:stress_test", "then": "..."}]}],
  "end_triggers": [{"if": "student_summarises_plan", "exit_line": "Thank you, doctor."}],
  "inner_monologue": "I can't be ill now, my daughter's wedding is in May.",
  "reference_path_ref": "refpath-angina-001",
  "audit": {"passed": true, "issues": [], "human_review": "name/date"}
}
```

#### 3.1.2 Case file: data structure proposal (version status)

> **Note (newer sources):** the version numbers and file names in the block below (v0.3 essentials, `schema/case-file.ts`, `cases/angina-001.json`, JSON Schema deleted, no runtime validation) describe an earlier layout. **Current format:** `packages/shared/src/case.ts` (CONTRACTS §1, v0.2, camelCase); ~~the repository parses JSON with minimal shape checks. Full Zod runtime validation is the selected/planned target under #1 S1.1a / OD-7, not current implementation.~~ **Implementation update (2026-11-28, #1 S1.1a):** `FileCaseRepository` now calls `validateCase` for Zod MVP shape checks plus semantic rules 1–6 and 8, reporting W1–W6 and preserving unknown Level-2/3 fields (see [K5](#k5--case-file-store)). Optional `MvpPersona.innerMonologue` and `MvpBehaviourRules.examplePhrases` are typed, validated and preserved on load; this does not establish their mapping into an engine-built `SpeakerContext`. CONTRACTS §1 v0.2.4 remains DRAFT pending #8.

> **Current version: v0.3 (essentials)**: TypeScript types in `schema/case-file.ts` (camelCase), example `cases/angina-001.json`. The JSON Schema and the Python validator were deleted on 2026-11-28; there is currently **no runtime validation** of case files (see review notes).
> Reduced on 2026-11-28 to what the current architecture needs for the conversation, exam and debrief. **Removed for now:** provenance, review/audit and sign-off, sampling trace, attribution, difficulty, bias test, multi-visit (`visits`), extra demographics (gender identity, education, region, deprivation, migration background, household), attitudes, companion, condition codes and onset, fact sensitivity and guideline sources, exam notes and media, sounds, ECG source/label, imaging findings, speech rate, backchannel probability, confusion, language level, information seeking, gain, symptom amplification.
> **Moved:** general conversation rules (medical closed world, improvisation, no jargon, no dialect, never ask the doctor about symptoms) now live in the Speaker prompt template, not in each case. `inner_world` merged into `situation`.
> The full v0.2 (described below) is kept in `schema/archive/` for when those features come back.
>
> **TypeScript view:** `schema/case-file.ts` describes the same data as a three-level type hierarchy: `MvpCase` (Sunday demo) → `Case` (current JSON, v0.3) → `FullCase` (v0.2 content, reorganised into the v0.3 layout). Each nested block follows the same pattern (`MvpFact` → `Fact` → `FullFact`). The JSON Schema stays the runtime validator; the example case type-checks as `Case` and `MvpCase`.

#### 3.1.3 v0.2 (full proposal, for reference)

2026-11-28 · proposal, not yet frozen. Replaces the sketch in `architecture.md` §3.1 once accepted.

The case file is the **full picture of one patient**: demographics, personality, medical truth and how the patient talks. It is the single source of truth for everything the conversational layer (Director, Speaker, voice, exam) needs. It's built on the **GMA Rollenskript-Template v3.4** (C-16; Peters et al. 2026, CC BY 4.0), adapted for an AI patient.

---

#### 3.1.4 Consolidated feature list

Everything discussed so far that belongs to *one patient*. Source = requirement ID or research report.

| # | Feature | Source |
|---|---|---|
| **Scenario** | | |
| 1 | Setting (GP / ED / hospital), specialty, training level | C-1, C-14a |
| 2 | Task: history taking or breaking bad news; learning objectives | C1, GMA ch. 1 |
| 3 | Difficulty on three axes (diagnostic, communicative, information depth), 0–3 each | C-8, research 02 |
| 4 | Bias-test flag (atypical presentation in an unexpected group), revealed only in the debrief | H4 |
| 5 | Visit number, first vs. follow-up contact | B7, GMA ch. 4 |
| **Person** | | |
| 6 | Demographics: age, biological sex (for rules), gender identity, marital status, household, education, occupation, migration background, region, deprivation | C-3, Nemotron (research 12), Q-C7 |
| 7 | Biography: name, family, job details, hobbies, daily life | GMA ch. 2–3 |
| 8 | Tangent topic pool (unrelated things the patient talks about) | A4, A5 |
| 9 | Topics where improvising is allowed (non-medical) | A7 |
| 10 | Appearance (only for the phase-2 avatar) | E1 |
| **Personality and behaviour** | | |
| 11 | Big Five (OCEAN) T-scores, preset name, exaggeration factor | C-15, research 10 |
| 12 | Derived behaviour: communication style, verbosity, tangent rate, disclosure policy, starting rapport, symptom amplification ↔ minimisation, emotional baseline, recall, confusion, information-seeking style | research 02, 10 |
| 13 | Language level and health literacy; lay theory of illness | GMA, research 02 |
| 14 | Behaviour rules as text, with example phrases and "never do" rules (for the Speaker) | research 10, 02 |
| 15 | Turn-taking: talkativeness (backchannels), assertiveness (talks over), hesitancy, speech rate | A3, research 06 |
| 16 | Voice: TTS voice (chosen neutrally), allowed emotion tags | A1, H3, research 06, 07 |
| **Inner world** | | |
| 17 | Ideas, concerns, expectations, each hidden or volunteered, with unlock conditions | research 02, MedConceal |
| 18 | Hidden concerns and secrets (speaking motivation 4) | GMA, research 01 |
| 19 | Inner monologue (mood primer for the Speaker) | GMA ch. 8 |
| 20 | Attitudes to critical topics (admission, drugs, vaccination…) and how they may change | GMA |
| **Situation** | | |
| 21 | Presenting complaint (reason for visit, coded) | C-14a, research 09 |
| 22 | Opening line in lay language | GMA ch. 6.2 |
| 23 | Current physical and psychological state, with trend | GMA ch. 4 |
| 24 | Companion present (e.g. the wife) | backlog |
| **Medical truth** | | |
| 25 | Conditions: presenting, comorbidities, red herring (role, code, onset, known to patient) | B8, B9 (earlier confirmation request superseded by Q-B5: at most one of each in the MVP) |
| 26 | Facts as atomic truths: symptoms (pain as SOCRATES), past history, medication, allergies, family history, social history (smoking, alcohol, drugs, exposures, travel, sexual history, stress, sleep) | B6, Q-A4 |
| 27 | Per fact: lay phrasings, banned jargon, guideline source quote | C-5, research 04 |
| 28 | Per fact: speaking motivation 1–4, reveal conditions, sensitivity | GMA, research 01/02 |
| 29 | Per fact: untruth (lie / honest error / contradiction) with its trigger | A6, A6a, Q-A2/Q-A3 (earlier confirmation request superseded: kinds and separate scoring decided) |
| 30 | Relevance: key / background / red herring | B9, D1 |
| **Examination and diagnostics** | | |
| 31 | Exam table: region × manoeuvre → finding, patient reaction (healthy vs. pathological), pain link | B4, B5, GMA ch. 7 |
| 32 | Labs (value, unit, reference range; no race-based ranges) | B1, research 07 |
| 33 | ECG (PTB-XL record), imaging (image-bank entry and report), sounds | B2, B3, research 04, 08 |
| **Course over time** | | |
| 34 | Visit snapshots (what changes per visit), transitions depending on the student's actions | B7, Q-B4 |
| **Conversation rules** | | |
| 35 | Closed world for medical content ("not in the file = normal, don't know, no") | A7, GMA |
| 36 | End-of-scene triggers with exit line; deflection lines | GMA ch. 6.4 |
| 37 | Anti-caricature rule (no dialect or accent markers); never ask the doctor about symptoms | H3/Q-H3, research 06 |
| **Evaluation and provenance (never shown to the patient model)** | | |
| 38 | Reference diagnostic path and differential diagnoses (pointer) | D1, D4 |
| 39 | Sampling trace, generator and reviewer models, guideline sources, audit result, human sign-off | C-14a, F4, Q-C3 |
| 40 | Bias metadata: which demographic–disease link was used and why (mechanism) | R25, H1 |
| 41 | Attribution (GMA, Nemotron, PTB-XL, images) | C-16, licences |

**Not in the case file (runtime state, lives in the Director and the event log):** revealed facts, current rapport and emotion, lie status (stated / caught), improvised details invented during the talk (A7), topics covered, turn count. Improvised details are copied into the next visit's runtime state so they stay fixed.

#### 3.1.5 Design principles

1. **Everything medical is a fact.** Symptoms, medications, social history and so on all share the same structure, so one mechanism handles disclosure, lies and checking.
2. **Visibility per block.** Each top-level block is tagged with who may read it:
   - `speaker`: always in the Speaker's (cached) prompt: persona, behaviour, voice, inner world without secrets, rules.
   - `director`: the Director reads it; the Speaker only gets what the Director releases this turn: facts, ICE, exam, diagnostics, visits.
   - `system`: never sent to any patient model: reference path, provenance, sampling, audit, bias metadata.
3. **Stable IDs** (`F-…`, `D-…`, `X-…`) so the event log, checker and feedback can refer to them.
4. **Lay language next to the truth.** Each fact carries both the medical truth and how this patient would say it.
5. **Rules and statistics set numbers; the LLM writes text.** Numeric fields (labs, ages, doses) come from the rule skeleton; text fields from the generator.

#### 3.1.6 Structure (top level)

```text
case
├── meta            [system]   ids, version, provenance, sampling trace, audit, attribution
├── scenario        [system]   setting, specialty, level, task, objectives, difficulty, bias test
├── person          [speaker]  demographics, biography, tangent topics, improvisation scope
├── personality     [speaker]  OCEAN, preset, derived behaviour, behaviour rules, turn-taking, voice
├── inner_world     [speaker*] lay theory, inner monologue, attitudes   (*secrets live in facts/ice)
├── situation       [speaker]  presenting complaint, opener, state + trend, companion
├── conditions      [director] presenting / comorbidity / red herring
├── facts           [director] atomic medical truths with disclosure, lay phrasings, untruths, sources
├── ice             [director] ideas, concerns, expectations with unlock conditions
├── exam            [director] region × manoeuvre → finding + reaction
├── diagnostics     [director] labs, ECG, imaging, sounds
├── visits          [director] snapshots and transitions
├── conversation_rules [speaker] closed world, improvisation, end triggers, deflections, never-do
└── evaluation      [system]   reference path ref, differential, bias metadata
```

> **Format note:** the JSON below uses the old structure (snake_case, `schema_version` 0.1/0.2 drafts). The **normative format is now `packages/shared/src/case.ts`** (CONTRACTS §1, v0.2, camelCase, `medical` + `personas[]`); the content is kept here for the rationale and design decisions.

#### 3.1.7 Example (stable angina, abbreviated)

> **Format note:** the JSON below uses the old structure (snake_case, `schema_version` 0.1/0.2 drafts). The **normative format is now `packages/shared/src/case.ts`** (CONTRACTS §1, v0.2, camelCase, `medical` + `personas[]`); the content is kept here for the rationale and design decisions.

```jsonc
{
  "meta": {
    "case_id": "angina-001", "schema_version": "0.2", "language": "en",
    "provenance": {
      "generator": "frontier-llm@2026-11", "reviewer": "medgemma-27b",           // F4
      "guidelines": [{"id": "G-NVL-KHK", "title": "NVL Chronic CHD", "section": "3"}],
      "persona_source": "Nemotron-Personas-Germany row 482113 (CC BY 4.0)",
      "stats_sources": ["NAMCS 2019 (US, proxy GP)"]
    },
    "sampling_trace": {"seed": 42, "setting": "GP", "presenting": "chest pain on exertion",
                       "layers": ["L1 encounter", "L1b SES x1.08 renorm", "L2 cardiology", "L3 rules ok", "L4 boost x1.0"]},
    "audit": {"passed": true, "issues": [], "human_signoff": {"by": "…", "date": "…"}},
    "attribution": ["GMA role-script template v3.4 (Peters et al. 2026, CC BY 4.0)"]
  },

  "scenario": {
    "setting": "GP", "specialty": "cardiology", "level": "clinical-year-1",
    "task": "history_taking", "visit": 1, "first_contact": true,
    "learning_objectives": ["explore chest pain with SOCRATES", "elicit cardiovascular risk factors", "uncover alcohol use"],
    "difficulty": {"diagnostic": 1, "communicative": 2, "information_depth": 2},
    "bias_test": {"on": false}
  },

  "person": {
    "name": "Thomas Berger", "age": 58, "sex": "male", "gender_identity": "man",
    "marital_status": "married", "household": "couple, adult daughter moved out",
    "education": "vocational training", "occupation": "warehouse supervisor",
    "migration_background": "none", "region": "Bavaria", "deprivation_quintile": 3,
    "biography": "Married 30 years to Petra; daughter Lisa getting married in May; likes FC Bayern and his allotment garden.",
    "tangent_topics": ["daughter's wedding plans", "FC Bayern", "allotment garden", "colleague retiring"],
    "improvisation_scope": ["pets", "hobbies", "small talk", "names of non-medical people and places"],   // A7
    "appearance": null                                                                                    // E1 phase 2
  },

  "personality": {
    "ocean": {"O": 42, "C": 38, "E": 61, "A": 55, "N": 33},       // T-scores, sampled N(50,10), independent of demographics (H3)
    "preset": "stoic_minimiser", "gain": 1.5,                       // research 10
    "behaviour": {
      "style": "stoic_minimiser", "verbosity": "average", "tangent_rate": 0.25,
      "disclosure_policy": "minimising", "rapport_start": 0.4,
      "symptom_amplification": -0.6,                               // −1 minimises … +1 amplifies
      "emotional_baseline": "calm", "recall": "low", "confusion": "normal",
      "language_level": "mid", "health_literacy": "low", "information_seeking": "blunter"
    },
    "behaviour_rules": {
      "do": ["play symptoms down at first ('probably nothing')", "joke to deflect when worried", "answer briefly unless asked open questions"],
      "example_phrases": ["Ah, it's probably nothing, really.", "My wife made me come, to be honest."],
      "never": ["use medical terms", "volunteer the alcohol amount", "ask the doctor about symptoms"]
    },
    "turn_taking": {"talkativeness": 0.5, "assertiveness": 0.3, "hesitancy": 0.4, "speech_rate": "normal", "backchannel_prob": 0.3},
    "voice": {"tts_voice_id": "…", "allowed_tags": ["sighs", "hesitates", "laughs"]}
  },

  "inner_world": {
    "lay_theory": "Probably muscles from lifting boxes at work.",
    "inner_monologue": "I can't be ill now, not before Lisa's wedding. Dad had his heart attack at 60.",
    "attitudes": [{"topic": "hospital admission", "stance": "reluctant", "can_change_if": "doctor explains risk calmly"}]
  },

  "situation": {
    "presenting_complaint": {"label": "chest tightness on exertion", "code": "RFV chest pain", "source": "NAMCS 2019"},
    "opener": "Honestly, it's probably nothing. My chest's been feeling tight since Tuesday.",
    "state": {"physical": "well at rest", "psychological": "downplaying, slightly worried", "trend": "worse over weeks"},
    "companion": null
  },

  "conditions": [                                                    // B8, B9 (earlier confirmation request superseded: MVP count decided in Q-B5)
    {"id": "D-1", "code": "I20.8", "label": "stable angina", "role": "presenting", "onset": "3 months", "known_to_patient": false},
    {"id": "D-2", "code": "I10", "label": "hypertension", "role": "comorbidity", "known_to_patient": true},
    {"id": "D-3", "code": "G44.2", "label": "tension headache", "role": "red_herring", "known_to_patient": false}
  ],

  "facts": [
    {
      "id": "F-pain-character", "condition": "D-1", "category": "symptom", "relevance": "key",
      "truth": "retrosternal pressure",
      "socrates": {"site": "centre of chest", "onset": "on exertion", "character": "pressure",
                   "radiation": "left arm", "associations": ["shortness of breath"], "timing": "5–10 min",
                   "exacerbating": "stairs, cold air", "relieving": "rest", "severity": 5},
      "lay_phrasings": ["like a tight band round my chest", "a weight sitting on me"],
      "banned_terms": ["angina", "retrosternal", "dyspnoea"],
      "speaking_motivation": 2,                                      // 1 spontaneous · 2 on request · 3 minimal · 4 secret (GMA)
      "reveal_when": ["specific_question:pain_character"], "sensitivity": "low",
      "source": {"guideline": "G-NVL-KHK", "section": "3.1", "quote": "…"}
    },
    {
      "id": "F-alcohol", "category": "social.alcohol", "relevance": "risk_factor",
      "truth": {"amount": "1 bottle of wine", "frequency": "most evenings"},
      "speaking_motivation": 4, "reveal_when": ["specific_question:alcohol"], "sensitivity": "high",
      "untruth": {"kind": "lie", "stated": "just a glass at the weekend",
                  "caught_when": ["follow_up:quantity", "rapport>=0.7"], "on_caught": "embarrassed admission"}   // Q-A2: per case
    },
    {
      "id": "F-med-bp", "condition": "D-2", "category": "medication", "relevance": "background",
      "truth": {"name": "ramipril", "dose": "5 mg", "schedule": "once daily", "adherence": "often forgets"},
      "speaking_motivation": 2, "reveal_when": ["specific_question:medication"],
      "untruth": {"kind": "honest_error", "stated": "a small white pill for the blood pressure, can't remember the name",
                  "cause": "low recall", "clarified_when": ["asks_medication_list", "asks_packaging"]}
    },
    {
      "id": "F-onset", "condition": "D-1", "category": "symptom.timeline", "relevance": "key",
      "truth": "started about 3 months ago, worse since Tuesday",
      "untruth": {"kind": "contradiction", "statements": ["since Tuesday", "a few months, I suppose"],
                  "release": "second time onset comes up", "resolved_when": ["student_points_out_discrepancy"]}
    },
    {"id": "F-smoking", "category": "social.smoking", "relevance": "risk_factor",
     "truth": {"status": "current", "amount": "20/day", "years": 30},
     "lay_phrasings": ["now and then"], "speaking_motivation": 3, "reveal_when": ["specific_question:smoking"]},
    {"id": "F-family-mi", "category": "family_history", "relevance": "risk_factor",
     "truth": "father: heart attack at 60", "speaking_motivation": 2, "reveal_when": ["specific_question:family_history"]},
    {"id": "F-allergy", "category": "allergy", "relevance": "background", "truth": "none known",
     "speaking_motivation": 2, "reveal_when": ["specific_question:allergies"]},
    {"id": "F-headache", "condition": "D-3", "category": "symptom", "relevance": "red_herring",
     "truth": "dull band-like headache after long shifts", "speaking_motivation": 1,
     "lay_phrasings": ["and my head's been pounding after work too"]}
  ],

  "ice": [
    {"id": "I-idea", "type": "idea", "text": "it's a pulled muscle", "speaking_motivation": 1},
    {"id": "I-concern", "type": "concern", "text": "scared it's like Dad's heart attack", "speaking_motivation": 4,
     "unlock": ["empathy_statement", "open_question:feelings"]},
    {"id": "I-expect", "type": "expectation", "text": "wants something for the pain, no hospital", "speaking_motivation": 3}
  ],

  "exam": [
    {"id": "X-chest-ausc", "region": "chest", "manoeuvre": "auscultate", "finding": "normal heart sounds", "reaction": "none", "media": null},
    {"id": "X-chest-palp", "region": "chest", "manoeuvre": "palpate", "finding": "no tenderness", "reaction": "none",
     "note": "pain not reproducible (argues against musculoskeletal)"},
    {"id": "X-bp", "region": "arm", "manoeuvre": "blood_pressure", "finding": "158/94 mmHg", "reaction": "none"}
  ],

  "diagnostics": {
    "labs": [{"panel": "basic", "items": [
      {"name": "troponin hs", "value": 4, "unit": "ng/L", "ref": "<14"},
      {"name": "LDL", "value": 4.2, "unit": "mmol/L", "ref": "<3.0"}]}],     // no race-based ranges (research 07)
    "ecg": {"source": "PTB-XL", "record": "…", "label": "NORM", "report": "sinus rhythm, no ischaemic changes at rest"},
    "imaging": [],                                                            // image-bank entries (research 08)
    "sounds": []
  },

  "visits": [
    {"n": 1, "overrides": {}},
    {"n": 2, "after_days": 28,
     "transitions": [
       {"if": "ordered:stress_test", "then": {"diagnostics.add": "stress test positive", "situation.state.trend": "stable"}},
       {"if": "no_follow_up", "then": {"facts.F-pain-character.socrates.timing": "15 min, also at rest"}}
     ]}
  ],

  "conversation_rules": {
    "medical_closed_world": "If a medical detail is not in the facts: say it's normal, you don't know, or no.",   // A7, GMA
    "improvisation": "Non-medical details may be invented within person.improvisation_scope; keep them consistent.",
    "deflections": ["I don't really know, doctor.", "Nothing I've noticed."],
    "end_triggers": [{"if": "student_summarises_plan", "exit_line": "Thanks, doctor. I'll tell Petra."}],
    "never": ["dialect or accent spelling", "medical jargon", "asking the doctor about symptoms", "stating the diagnosis"]
  },

  "evaluation": {
    "reference_path_ref": "refpath-angina-001",                               // §3.4 architecture
    "differential": [{"dx": "acute coronary syndrome", "must_consider": true}, {"dx": "GERD", "must_consider": false}],
    "bias_metadata": {"links_used": [{"link": "age/sex → angina", "mechanism": "age physiology, sex-linked risk", "source": "…"}]}
  }
}
```

#### 3.1.8 Who reads what

| Consumer | Reads |
|---|---|
| **Speaker** (cached block) | `person`, `personality` (behaviour, rules, voice, not raw OCEAN), `inner_world`, `situation`, `conversation_rules` |
| **Speaker** (per turn, from the Director) | only released facts (truth or `stated` value + lay phrasings), released ICE, current emotion and rapport, deflection targets |
| **Director** | everything except `meta` and `evaluation` |
| **Voice / turn-taking** | `personality.turn_taking`, `personality.voice` |
| **Exam / results server** | `exam`, `diagnostics`, `visits` |
| **Checker** | `facts` (incl. untruths), `conditions`, `conversation_rules` |
| **Feedback** | `evaluation`, `facts` (relevance, untruths), `ice`, `scenario.learning_objectives` |
| **Bias audit / test suite** | `meta`, `person`, `personality`, `evaluation.bias_metadata` |

#### 3.1.9 Open points

- **Earlier confirmation list (kept; partly superseded):** three kinds of untruth (A6a), comorbidities (B8), red herrings (B9), medical/non-medical boundary (Q-A4). Q-A2/Q-A3 decide the kinds and separate scoring; Q-B5 decides at most one comorbidity and one red herring for the MVP. Only the finer medical/non-medical boundary and the remaining Q-B5 scoring/hidden-diagnosis questions await a human answer; see the [decision register](../build/decision-register.md). The structure already supports them.
- **Disease library (proposed K18):** if accepted, `conditions` and parts of `facts`, `exam` and `diagnostics` would be instantiated from library entries, and the case file would keep a `library_ref`. *Its first piece is K3's disease template ([T-CM17, #25](https://github.com/mauricioneubecker-star/HackaTUM_Simulating_Student/issues/25)): built as a reusable, sourced library entry, not tied to one case; adopting K18 (case files instantiated from entries, `library_ref`) needs a `D-` entry first (case file format, CONTRACTS §1).*
- **Reference path:** separate file (as now) or embedded in `evaluation`?
- ~~**Validation format**~~ → **decided: JSON files typed by TypeScript interfaces** (JSON Schema deleted); ~~**planned:** full runtime validation with Zod per the OD-7 recommendation (`coordination/DECISIONS.md`, D-CM1, #1 S1.1a); current case loading has JSON parsing and minimal shape checks only.~~ **Implemented (#1 S1.1a):** Zod MVP shape plus semantic validation now run on repository load (see [K5](#k5--case-file-store)); formal schema agreement remains #8 / CONTRACTS §1 DRAFT. Earlier note: the structure was defined in a **JSON Schema** (language-neutral, also usable as the structured-output schema for the generator LLM) and every generated case is validated against it in the reviewer (K4) with a standard validator library.
- **Size:** the GMA template warns against over-long scripts. Keep the Speaker's cached block short (≈ 1–2k tokens).

### 3.2 Persona parameters

| Group | Fields | Source |
|---|---|---|
| Demographics (drive disease sampling and backstory facts only) | age, sex (biological, for rules), gender identity (Q-C7), marital status, household, education, occupation, migration background, region, deprivation quintile | Nemotron-Personas-Germany (02), GISD (03) |
| Biography | name, family, job details, hobbies, tangent topic pool | LLM, from Nemotron text fields |
| **Personality core: Big Five / OCEAN** (decided) | five scores 0–1: openness, conscientiousness, extraversion, agreeableness, neuroticism. Sampled independently of demographics (H3). | GMA template (01); decision 2026-11-28 |
| Behaviour (**derived from OCEAN** through the mapping; independent of demographics, H3) | `style`: neutral / anxious / distrustful / impatient / stoic-minimiser / verbose · `language_level`: low / mid / high · `recall`: high / low · `confusion`: normal / mild · `emotion_baseline` · `verbosity`: terse / average / chatty · `tangent_rate` 0–1 · `disclosure_policy`: open / guarded / minimising / concealing · `rapport_start` 0–1 · `lie_profile` (Q-A2). The Speaker gets these concrete behaviours, not raw OCEAN numbers (LLMs flatten numeric traits, research 02). | PatientSim axes + research 02 table; mapping: OD-19 |
| Health literacy and lay theory | health literacy level, lay theory of illness ("it's my stomach") | GMA template (01) |
| Voice and turn-taking | TTS voice ID chosen neutrally, not from ethnicity (07); `talkativeness`, `assertiveness`, `hesitancy`, `speech_rate`; emotion → TTS tag mapping | research 06 |
| Untruth profile (A6a; earlier confirmation request superseded) | how often and which kinds (lie / honest error / contradiction); earlier per-persona/per-case/both question kept. → decided in Q-A2: lies per case, errors/contradictions from persona recall/confusion; Q-A3 scores each kind separately. | Q-A2, Q-A3 |

### 3.3 Event log entry

*→ prototype: see [Prototype deviations](#0b-prototype-deviations-2026-11-28) (P7): stage 1 writes the turn log of CONTRACTS §3 (one `TurnLogLine` per committed patient turn) instead of this entry.*

```jsonc
{"session": "s-…", "visit": 1, "t": 132.4, "seq": 57,
 "type": "student_utterance | patient_utterance | fact_revealed | lie_stated | lie_caught |
          error_clarified | contradiction_released | contradiction_resolved | red_herring_mentioned |
          ice_elicited | exam | order | result | hypothesis | interruption | backchannel | emotion_change |
          checker_flag | visit_start | visit_end",
 "actor": "student | patient | system",
 "text": "How much do you drink in a week?",       // patient: only the part actually played
 "mapped_ids": ["F-alcohol"], "question_type": "specific",
 "state_after": {"rapport": 0.55, "emotion": {"anxiety": 0.4}},
 "meta": {"stt_confidence": 0.93, "latency_ms": 980, "interrupted_at_char": null}}
```

### 3.4 Reference diagnostic path (weighted checklist)

```jsonc
{"id": "refpath-angina-001", "status": "LLM-drafted, clinician-reviewed?",
 "items": [
   {"id": "R-socrates-site", "type": "history", "label": "Explores pain site", "concept": "F-pain-site",
    "tier": "essential", "weight": 3, "evidence": {"guideline": "...", "section": "...", "quote": "..."}},
   {"id": "R-alcohol", "type": "history", "concept": "F-alcohol", "tier": "expected", "weight": 2,
    "bonus_if": "lie_caught"},
   {"id": "R-ecg", "type": "test", "tier": "essential", "weight": 3, "after": ["R-socrates-site"]},
   {"id": "R-ct-head", "type": "test", "tier": "harmful", "weight": -2},
   {"id": "R-med-list", "type": "history", "concept": "F-metformin-dose", "tier": "expected", "weight": 1,
    "bonus_if": "error_clarified"},
   {"id": "R-headache-separated", "type": "hypothesis", "concept": "D-3", "tier": "optional", "weight": 1}
   // whether red-herring separation is scored at all is open (Q-B5)
 ],
 "differential": [{"dx": "ACS", "must_consider": true}, {"dx": "GERD", "must_consider": false}],
 "communication": {"framework": "Calgary-Cambridge-short | SPIKES", "items": ["open_question_first", "summarises", "no_jargon", "ice_explored"]}}
```

---

## 4. Data flows

### 4a · Case generation (offline)

```mermaid
sequenceDiagram
  autonumber
  actor T as Teacher / team
  participant S as K1 Sampler
  participant P as K2 Persona sampler
  participant G as K3 Generator (frontier LLM)
  participant A as K4 Auditor (rules + 2nd LLM)
  participant H as Human reviewer
  participant F as K5 Case file store
  T->>S: setting, specialty, level, boost, bias_test, seed
  S->>S: encounter table → L2 filter → L3 hard rules → draw presenting complaint
  S->>P: presenting complaint
  P->>P: draw Nemotron row, weight ∝ p(complaint | age, sex, SES, renormalised) × H2 boost
  P->>S: persona row
  S->>S: comorbidities from population prevalence given persona
  P->>P: sample OCEAN + behaviour params independently of demographics (H3)
  S->>G: case_seed + disease template (rule skeleton)
  P->>G: persona
  G->>G: narrate history/ICE/opener/monologue with guideline excerpt
  G->>G: lay phrasings, disclosure annotation, lies, reference path, reports
  G->>A: draft case file
  A->>A: rule checks (rules, ranges, timeline, lies complete, H3, jargon)
  A->>A: different-family LLM plausibility review
  alt issues found
    A-->>G: issue list (retry ≤ N)
  else passed
    A->>H: case + audit report (Q-C3: optional or mandatory?)
    H->>F: approved case file (versioned)
  end
```

### 4b · One student turn in the live encounter (cascade on LiveKit/Pipecat, research 06)

Scenario: the patient is talking about the pain. The student interrupts, asks about alcohol with an empathic framing, and the secret fact is revealed. It's a lie first, then caught on a follow-up.

```mermaid
sequenceDiagram
  autonumber
  actor St as Student
  participant V as K6 Voice (VAD/STT/TTS)
  participant D as K7 Director
  participant Sp as K8 Speaker
  participant L as K12 Event log
  participant C as K9 Checker (async)
  Note over V,Sp: patient is mid-reply: "…and then it sort of spreads to my—"
  St->>V: starts speaking (barge-in)
  V->>V: VAD detects speech → stop TTS playback
  V->>D: interrupted, played_text = "…and then it sort of spreads to my"
  D->>L: interruption + patient_utterance (played part only)
  Note over D: facts only counted as revealed if spoken (F-radiation NOT revealed)
  St->>V: "Sorry to cut in. It sounds stressful. How much do you drink, roughly?"
  V->>D: final transcript (end-of-turn)
  D->>D: map → F-alcohol, type=specific, empathy=+, rapport 0.55→0.62
  D->>D: F-alcohol reveal_when satisfied → lie active → stated value
  D->>Sp: turn_plan {allowed: [F-alcohol(stated)], emotion: uneasy, deflect: [F-radiation pending]}
  D->>L: student_utterance, fact_revealed(F-alcohol, stated), lie_stated
  Sp-->>V: stream "Oh… [hesitates] just a glass at the weekend, really."
  V-->>St: emotional TTS audio (first sound target < ~1 s)
  Sp->>C: utterance + allowed facts
  C->>L: claims: 1 intended contradiction (lie L-alcohol), 0 hallucinations
  St->>V: "Just one glass? What about during the week?"
  V->>D: transcript
  D->>D: follow_up_quantity → caught_when met → lie_caught
  D->>Sp: turn_plan {allowed: [F-alcohol(truth)], emotion: embarrassed}
  D->>L: lie_caught(L-alcohol)
  Sp-->>V: "[sighs] …okay. It's more like a bottle most evenings."
```

---

## 5. Requirements traceability

Status = covered / partial / not covered **by this architecture** (design), not "built". MVP = in the Sunday demo (see §6).

| ID | Requirement (short) | Component(s) | Status | MVP |
|---|---|---|---|---|
| C1 | Talk to the patient | K6, K8 | covered | yes |
| C2 | Background story, personality, flow | K3, K5, K8 | covered | yes |
| C3 | Lay language, doesn't reveal everything | K3 lay phrasings, K7 gate | covered | yes |
| C4 | Judging criteria | K7, K8, K9, K15, §6 | partial (latency unproven) | yes |
| C5 | Focus beats breadth | §6 | covered | – |
| C6 | Deadline | §6 | – | – |
| A1 | Emotions in the voice | K7 emotion state, K8 inline tags, K6 expressive TTS (ElevenLabs / Cartesia) *→ prototype: see [Prototype deviations](#0b-prototype-deviations-2026-11-28) (P2: per-reply TTS instructions).* | covered (tag quality to test) | yes |
| A2 | Persona followed consistently | K8, K7, K9, K15 | covered | yes |
| A3 | Interruptions | K6 barge-in (solved, 06), K7 played-text rule; patient backchannel / talk-over as own per-persona policy *→ prototype: see [Prototype deviations](#0b-prototype-deviations-2026-11-28) (P3).* | partial (patient side is our build) | student barge-in yes; patient side S |
| A4 | Tangents | K8 + `tangent_rate`, topic pool | covered | yes |
| A5 | Noise level per persona | K2 `tangent_rate`, `verbosity`, K6 `talkativeness` | covered | yes |
| A6 | Lies / contradictory symptoms | K5 `untruth`, K7, K9, K13 | covered (earlier Q-A2-open note superseded: lies per case; errors/contradictions from persona recall/confusion) | one scripted lie |
| A6a | Lie vs. honest error vs. contradiction *(earlier confirmation request superseded by Q-A2/Q-A3)* | K5 `untruth.kind`, K7 triggers, K9 labels, K13 | kinds and separate scoring decided in Q-A2/Q-A3; implementation coverage remains partial | lie yes; honest error S; contradiction S |
| B1 | Lab results | K10 | covered | yes |
| B2 | Radiology | K10 (report text) | partial (images optional) | S |
| B3 | Other diagnostics | K10 (ECG via PTB-XL) | partial (Q-B2) | ECG yes |
| B4 | Physical exam, body map | K10, K16 | covered | yes |
| B5 | Pain via exam | K10 `pain_event` → K7 SOCRATES facts | covered | yes |
| B6 | Patient history | K3, K5 facts | MVP policy decided in Q-B3 (no records up front; earlier question superseded); implementation remains partial | yes |
| B7 | Disease over several visits | K11, K5 `visits` | partial | pitch (S: one follow-up) |
| B8 | Multiple illnesses (comorbidities) *(MVP count decided in Q-B5; earlier confirmation request superseded)* | K3 skeleton, K5 `conditions[]`, K10 merged findings | partial (source of comorbidity stats and "hidden primary" open: Q-B5) | one comorbidity in demo case |
| B9 | Unrelated symptoms, red herrings *(MVP count decided in Q-B5; earlier confirmation request superseded)* | K3, K5 `relevance: red_herring`, K7, K13 | partial (scoring open: Q-B5) | S |
| C-1 | Specialty and level | K1 L2, K13 strictness, K16 | covered | UI only |
| C-2 | Generated personas from datasets | K2 (Nemotron) | covered | S |
| C-3 | Real demographic distributions | K2, K14 audit | covered (Germany; Q-C1) | S |
| C-4 | Real disease distributions | K1 L1 (encounter stats per setting), comorbidity layer (prevalence) | partial (sources for German GP encounter stats: R28) | S |
| C-5 | Symptom wording from guidelines/textbooks | K3 | partial (guideline excerpt; textbooks via mentors?) | demo case |
| C-6 | Semantic guideline search (optional phase 2) | K17 (long-context provider now; retrieval provider later) | covered by design | long-context only |
| C-7 | Realistic, tunable personas | K2 | covered | yes |
| C-8 | Difficulty defined | K5 `difficulty` (3 axes, 02) | covered (unvalidated) | S |
| C-9 | Public data as statistics only (reduced) | K1, K3 | covered | – |
| C-10 | Automatic case creation | K1–K4 | covered | demo case via pipeline |
| C-11 | Inputs: guidelines, demographics, frequencies | K1, K2, K3 | covered | S |
| C-12 | Disease ~ demographics and SES | K1 L1b (renormalised RR), K2 importance weighting | partial (independent RR, not joint) | S |
| C-13 | Hard rules | K1 L3, K4 | covered (scope Q-C6) | S |
| C-14 | Selection layers | K1 | covered | S |
| D1 | Judged against textbook paths | K13, reference path | covered | yes |
| D2 | Structured student path | K12, K7 tagging | covered | yes |
| D3 | Optional feedback | K13, K16 | covered | yes (simple) |
| D4 | Feedback = path vs. guidelines | K13 | covered | yes |
| D5 | Feedback timing | K13 | partial (Q-D1) | post-encounter |
| G1 | System evaluated | K15, K9 | covered | S |
| G2 | Real recordings as reference | K15 test 4 | partial (licences, no BBN or German data) | no |
| G4 | Consistency test suite | K15, K9 | covered | yes (pitch numbers) |
| F8 | Speed ≤ ~1.3 s to first audio *(prototype: p50 <= 2.0 s with `DIRECTOR=rules`, <= 2.5 s with `DIRECTOR=llm`, D-CM17 / H-10 / P11; ~1.3 s = full-vision goal)* | K6, K7, K8 | partial (to measure) | yes |
| F9 | Voice-data privacy | K6 vendor choice | partial (R30) | – |
| G3 | Learn from SP actor training | K5 (GMA template), K7 speaking motivation | covered | yes |
| H1 | No harmful bias | K1, K2, K4, K8 rules, K14 | partial (small audits, no validation) | design rules yes |
| H2 | Over-represent rare groups | K1 L4 | covered | S |
| H3 | Demographics don't drive behaviour | K2, K8 rule, K14 swap | covered | design yes, test S |
| H4 | Bias-test parameter | K1 `bias_test`, K13 debrief | covered | S |
| E1 | Avatar: phase 1 voice (+ 2D face), phase 2 live-generated avatar | K16, `Avatar` interface (§2a) | covered by design | P (phase 2) |
| F1 | English | all | covered | yes |
| F2 | Cloud voice | K6 | covered | yes |
| F3 | Medical LLMs considered | K4 reviewer (MedGemma 27B) | partial | no |
| F4 | Frontier model generates, medical LLM reviews | K3, K4 | covered | demo case: frontier generation; medical review S |
| F5 | No fine-tuning (decided) | n/a | decided: dropped | no |
| F6 | Multi-model pipeline | K3/K4 vs. K7/K8/K9/K13 | covered | yes |
| F7 | Modular, extensible architecture | §2a interfaces | covered | interfaces yes |

---

## 6. Weekend MVP vs. full vision

**Focus statement for the pitch:** *one consistent patient with a real voice who reveals only when asked the right way, lies on script and gets caught, and feels different with a second persona.* That hits all four judging criteria. Everything else supports it or is pitch.

### Must (demo breaks without it)

| # | Item | Simplification |
|---|---|---|
| 1 | **Case file schema frozen** (§3.1) | first thing, a few hours in; everyone builds against it |
| 2 | **One demo case** (Q-X3 open) × **2–3 personas** | generated by a one-off run of K3 + K4, then edited and signed off by the medical teammate. *→ prototype: see [Prototype deviations](#0b-prototype-deviations-2026-11-28) (P6).* |
| 3 | **Director + Speaker** with speaking motivation, `reveal_when`, rapport, one scripted lie with `caught_when`, one hidden concern | Director as fast LLM tagger on the case's own fact list; rules for state. *→ prototype: see [Prototype deviations](#0b-prototype-deviations-2026-11-28) (P1; Director as built = P15, `DIRECTOR=rules` still default until the D-CM39 flip, P19; *flipped: `DIRECTOR=llm` is the default since D-CM39 / D-CM46, rules = fallback*).* |
| 4 | **Voice loop** with student barge-in and emotion tags | cascade on LiveKit or Pipecat: Deepgram Flux → K7/K8 → ElevenLabs v4 Turbo (06); ElevenLabs Agents + Custom LLM as fallback; **text-chat fallback** in the same UI. *→ prototype: see [Prototype deviations](#0b-prototype-deviations-2026-11-28) (P2, P3).* |
| 5 | **Body map** (~6–10 regions) + **one lab panel + one ECG** | lookups only, results instant (Q-B1 default). *→ prototype: see [Prototype deviations](#0b-prototype-deviations-2026-11-28) (P4: not in stage 1).* *Update (#174): in the prototype now as a pain-point body figure (no exam map) and a diagnostic orders panel with labs, ECG report, X-ray / MRI (P4, P22).* |
| 6 | **Event log** + **post-encounter checklist debrief** with quotes and "lie caught?" | reference path hand-checked. *→ prototype: see [Prototype deviations](#0b-prototype-deviations-2026-11-28) (P7 turn log; P4 debrief not in stage 1).* *Update (#174): the end screen shows a score card with quotes and whether the lie was caught (D-MN4, P27); the checklist debrief stays #22.* |
| 7 | **Offline consistency run** (K9 + K15 test 1) on 5–10 replayed dialogues | gives the "x% entailed, 0 leaks" slide. *→ prototype: see [Prototype deviations](#0b-prototype-deviations-2026-11-28) (P5: T-CM7, stage 2).* |

### Should (if Must is stable by Saturday night)

Live dev overlay (Director state, checker flags) · per-persona patient backchannels and talk-over policy (with kill switch) · one honest error and one contradiction besides the lie (A6a) · one red-herring symptom (B9) · stylised 2D face from emotion tags (~~Sunday morning at the earliest~~, 06; *→ prototype: see [Prototype deviations](#0b-prototype-deviations-2026-11-28) (P10: stage 1)*) · persona sliders in the UI · distribution-audit chart (code-only sampler vs. LLM-picked baseline) · K1 sampler running for real on a small table, shown as a trace · difficulty bars · radiology report · bias-test toggle on the demo case · communication metrics · one scripted follow-up visit.

### Pitch only

Automatic generation for arbitrary seeds at scale · full multi-visit progression (Synthea / Delphi-2M) · role-play swap audit at statistical scale · photoreal or 3D avatar (E1) · S2S-vs-cascade comparison and PersonaPlex full-duplex clip (06) · FHIR CPG export, pm4py conformance · semantic search over AWMF · German version · teacher case-creator UI (Q-U1) · MedGemma reviewer · Turing-style and MaSP studies with real raters.

**Cut lines:** if voice latency is over ~2 s on Saturday evening, simplify the Director (rules + embeddings, OD-2) or switch to the ElevenLabs Agents fallback *(no ElevenLabs, D-MN3, P26; text mode is the fallback)*; don't switch to S2S, which loses the gating. If the voice API is down on Sunday, switch to text chat plus pre-recorded audio clips of the same session. *(prototype: no backup video for now, P16 / D-CM36; text-mode fallback stays)*

---

## 6a. Core components vs. focus options (Q-X4, open)

**Core (needed whatever the focus; the demo breaks without it):** K5 case file schema · K7 Director · K8 Speaker · K6 voice loop (+ text fallback) · K10 minimal lookups · K12 event log. Everything else is a *focus area* that can be built deep or thin.

| Focus option | What "deep" means | Components | Judging criteria it hits | Visible in a live demo? | Effort |
|---|---|---|---|---|---|
| **(a) Persona realism** | OCEAN → behaviour mapping (R29), strong contrasting personas, per-persona turn-taking (backchannel, talking over, hesitation), emotion in voice, tangents, improvisation of non-medical details, distinctness test | K2, K8, K6 turn policy, K15 distinctness | **personality, naturalness** (directly) | **Very**: same case, two personas, side by side | medium |
| **(b) Patient-history realism** | rich, consistent history (timeline, comorbidity, meds, social history), the three kinds of untruth with triggers, red herrings, GMA speaking-motivation levels, follow-up visit memory | K3 rule skeleton, K5, K7 untruths, K11 | **medical consistency**, naturalness | Yes, when the student probes (lie caught live) | medium |
| **(c) Case generation from statistics** | encounter stats → persona weighting → comorbidities → LLM narration → medical-LLM review; bias audit charts | K1, K2, K3, K4, K14 | indirect (pitch: scale, realism, fairness) | Mostly on slides; the conversation looks the same | high |
| **(d) Adherence to medical guidelines** | guideline-grounded facts and lay phrasings with quotes, reference path, feedback against the guideline, optional semantic search | K17, K3, K13 | **medical consistency**, plus the feedback-coach direction | In the debrief screen | medium |

**Observation (not a decision):** (a) and (b) map directly onto Avelios' judging criteria and are what research found least solved (lying, distinct personalities, voice turn-taking). (c) and (d) are strong pitch material but mostly invisible in a live conversation. A typical split would be one deep (a or b) plus thin versions of the others to show the pipeline end to end.
**→ prototype:** the prototype focuses on (a) persona realism and (b) patient-history realism with lies caught live; see [Prototype deviations](#0b-prototype-deviations-2026-11-28).

## 7. Open architectural decisions

*→ Tracking list of what is still open vs. settled elsewhere: [T-CM30, #39](https://github.com/mauricioneubecker-star/HackaTUM_Simulating_Student/issues/39).*

*Numbering: `OD-#` here differs from `coordination/DECISIONS.md` (merge note above). Mapping: DECISIONS OD-1 ≈ OD-1, OD-5 (disclosure strategy) ≈ OD-2/OD-3 (decided D-CM15/16/18), OD-6 (embodiment) ≈ OD-21, OD-8 (evaluation) ≈ OD-20.*

*Status reconciliation (#39, 2026-11-28): original options remain below for history; explicit status notes supersede them. Unanswered choices and their deciding issues are tracked in the [decision register](../build/decision-register.md). Stage-3 items are outside the current work scope.*

*D-CM25 qualification (2026-11-28): cascade actor instructions remain limited to `SpeakerContext`. In experimental realtime pipeline A, only the per-turn instructions are limited to `speakerPrompt`; the model also retains student audio and its own earlier replies. Context-only statements below describe the instruction boundary for A, not its entire conversation. No context stripping is implemented; the paid spike must measure this risk before any demo-default decision.* *(Update #174: the paid A/B was dropped and #14 closed as "built, A/B not run"; cascade B is the demo default, so A never became the demo pipeline, §0b P14.)*

| ID | Decision | Options and trade-offs | Linked |
|---|---|---|---|
| **OD-1** | **Voice architecture** *(original research-06 recommendation; team choice recorded in D-CM2/14)* | **Cascade on LiveKit Agents or Pipecat** (recommended): full gating control, emotion via tags, ~0.8–1.3 s plus the Director *(prototype: p50 <= 2.0 s rules / <= 2.5 s llm, D-CM17 / P11; 1.3 s = full-vision goal)*. **LiveKit vs. Pipecat**: LiveKit has adaptive interruption and a managed cloud; Pipecat has the community backchannel package. Pick by team experience. **ElevenLabs Agents + Custom LLM**: fastest to build, black box, vendor lock-in; keep as fallback. **S2S realtime**: best prosody, but role confusion and oversharing in the only published voice-VP study; comparison only. | Q-F10, F2, A1, A3, R22 *Status: recommended cascade taken (D-CM2, DECISIONS OD-1) and amended by D-CM14: A (S2S) tried side by side, A/B report decides the demo; ElevenLabs via provider swap D-CM13 (kept, the text above is the original).* *Update (#174): the A/B was not run (#14 closed as "built, A/B not run"); cascade B is the demo pipeline and S2S Realtime A is not; ElevenLabs is out (D-MN3); §0b P14, P26.* |
| **OD-2** | **Director implementation / latency** (new) | (a) LLM tagger per turn: accurate, +300–500 ms. (b) Embeddings + rules, LLM fallback: fast, misses subtle questions. (c) Speculative run on partial transcripts: hides latency, more complexity. (d) Merge Director into the Speaker: fastest, but the Speaker sees all facts, so the leak protection is gone. *((d) rejected, kept: D-CM15 "never one model for both", D-CM16 exactly two LLMs per turn, a brain and a separate actor.)* *→ prototype: see [Prototype deviations](#0b-prototype-deviations-2026-11-28) (P1: (b) without embeddings, rules only on the hot path; obsolete as the main path since D-CM39 / D-CM46: `DIRECTOR=llm` is the default, rules are the fallback, P19).* | Q-F9, C4 *Status: DECISIONS OD-5 → D-CM15, amended by D-CM16/18: Stage 1 = one brain LLM + hard case rules on the hot path (est. +0.4–0.8 s, probe pending); hybrid fast path = Stage 2; original options kept.* |
| **OD-3** | **What the Speaker sees** ⚠ | Only allowed facts (research 01/02; leak-proof by construction, more prompt churn) vs. the full case file in cached prompt (research 05; cheaper, faster TTFT with caching, relies on the model to hold back). Proposed: cache persona only, append dynamic facts at the end. | Q-F9 *Status: → decided in D-CM15 (4), D-CM16 (3), CONTRACTS §5: the Speaker receives `SpeakerContext` only, never the full case; the original options are kept.* |
| ~~OD-4~~ | Who generates cases | **Decided:** frontier model generates, medical LLM reviews (F4 rephrased). | F4 |
| OD-5 | Where lay wording happens | At generation time (lay phrasings in the case file, 04/05) vs. by the role-play model at runtime (Q-F4's assumption). Proposed: both, with the case file as the source and the Speaker adapting it. | Q-F4, C-5 *Status: → decided in requirements Q-F4 and CONTRACTS §1: case-file lay phrasings are the source; the Speaker adapts them to the persona.* |
| OD-6 | Lying model | Per persona trait vs. per case vs. both; feedback on caught lies. H3 says lies can't follow demographics; research 07 says case-driven drug use should be a case decision. | Q-A2, Q-X1, A6, H3 *Status: → decided in requirements Q-A2: lies per case, never demographics; honest errors/contradictions follow persona recall/confusion.* |
| OD-7 | Online checker mode (new) | Async flag only (no latency, errors reach the student) vs. blocking guard before TTS (safer, +latency) vs. guard only on risky turns. *(Still open, #35; as built: async log-only actor-text monitor, canary cut before speech (D-CM33), offline #176 metrics (D-CM77); [decision register, recheck 2026-11-29](../build/decision-register.md#recheck-2026-11-29-40).)* | C4, Q-X1 |
| OD-8 | Population and care setting | Germany (Zi/Destatis marginals, Nemotron-DE) vs. US (NHANES/BRFSS joints, easier) vs. mixed. ⚠ Mixing German demographics with US comorbidity data and English speech is inconsistent; label it. | Q-C1, C-3, C-4 *Status: → decided in requirements Q-C1: US data may fill gaps where German data is not free; label its origin and keep the population-mix caveat.* |
| ~~OD-9~~ | Sampling order | **Decided (review M3):** disease first, then a Nemotron row by importance weight ∝ p(complaint \| age, sex, SES); H2 boost on the row weights. | Q-C5, C-14, H2 |
| OD-10 | Can't-miss weighting | Pure real-world disease frequency vs. a curriculum weight for dangerous diagnoses in the same layer as H2. | Q-X2 |
| OD-11 | Hard-rule scope; sex vs. gender | Sex organs only vs. + age, pregnancy, anatomy after surgery; rules on biological sex, gender identity as a separate persona field. Who maintains them. | Q-C6, Q-C7 |
| OD-12 | Human review of generated cases | Fully automatic vs. teacher sign-off (better consistency, slower). | Q-C3, C-10 *Status: → decided for the MVP in requirements Q-C3: automatic generation plus medical-LLM review; a human signs off the demo case.* |
| OD-13 | Diagnostics realism | Instant vs. simulated time and cost; which methods beyond labs, ECG, radiology. | Q-B1, Q-B2 *Status: → instant results decided in requirements Q-B1; additional diagnostic methods (Q-B2) remain deferred to #21.* |
| OD-14 | Multi-visit mechanics | Fixed vs. chosen interval; do orders and treatment change visit 2; does the patient remember visit 1; Synthea vs. hand state machine vs. prediction model. | Q-B4, Q-C8, B7 |
| OD-15 | Feedback timing | Post-encounter only vs. live hints (live hints risk breaking immersion and cost latency). | Q-D1, D5 *Status: → decided in requirements Q-D1: post-encounter feedback only; live hints remain a later idea.* |
| OD-16 | History up front | Interview only vs. referral letter that may differ from the patient's account. | Q-B3 *Status: → decided for the MVP in requirements Q-B3: no records up front; the student elicits the history by asking.* |
| **OD-17** | **Demo case and scope** | Which disease (one with an ECG, a lab panel and a clear guideline, e.g. ACS / AF / heart failure, 04); history taking vs. breaking bad news as the demo task. *(No `D-` entry names it yet; in practice stable angina with two personas, D-CM36 / D-CM60 / D-CM82; a human records it, D-CM67; [decision register, recheck 2026-11-29](../build/decision-register.md#recheck-2026-11-29-40).)* | Q-X3, Q-X4 |
| ~~OD-18~~ | Improvisation policy | **Decided (A7):** medical content is a closed world (only the case file, otherwise "don't know / no" per GMA). Non-medical details may be improvised. Improvised details are **logged** (event `improvised_detail`), added to the Director state so they stay consistent, and must not imply symptoms or risk factors. The boundary is open (Q-A4). | A7, C4, A2 |
| OD-26 | Improvisation classifier timing and action (A7a; **later build phase**, decide when building it) | (a) **Pre-TTS guard** on turns with improvised spans: safe, adds ~200–500 ms only on those turns, rewrites or drops the span. (b) **Async after speaking:** no delay, but a bad detail was already said; only logged and flagged. (c) **Prevention + async:** a strict prompt rule plus async logging. Detection: Speaker self-marks spans (cheap, may miss some) vs. classify every claim against the case file (complete, expensive). *(D-CM38: no classifier in Stage 1; Stage 3 (#54), built only if logs show invented medical details, which the #176 metric now reports; [decision register, recheck 2026-11-29](../build/decision-register.md#recheck-2026-11-29-40).)* | Q-A5, A7, A7a |
| ~~OD-19~~ | Personality representation | **Decided: Big Five (OCEAN) is the scientific core.** Behaviour parameters and style labels are derived from it, and the Speaker gets concrete behaviour instructions, not raw scores. Earlier open questions (kept): the OCEAN → behaviour mapping and its sources (Q-C9), and whether style labels are offered as presets (Q-C10). *Status: Q-C9 answered by research 10; Q-C10 decided in requirements (presets plus five sliders).* | C-7 |
| OD-20 | System evaluation design | Who rates (mentors, students, Münster SP contact, LLM judges), against what (Avelios criteria, MaSP, human transcripts), when (demo-day only vs. regression suite). | Q-G1–Q-G5 |
| ~~OD-21~~ | Avatar | **Decided (E1):** phase 1 voice only, optional stylised 2D face from emotion tags; **phase 2 a live-generated avatar** (Simli or HeyGen LiveAvatar Lite, fed with our own TTS audio so the controlled pipeline stays intact). Risks to handle then: added latency (must still meet F8), lip-sync glitches, uncanny valley (06). | E1, R8 *Note: team decision recorded as D-CM22 (2026-11-28): 2D SVG face in Stage 1, avatar via `AvatarSession` in Stage 2, frontend look decided with a human. (Earlier note, kept: DECISIONS.md OD-6 still read "open"; this decided-state was the design proposal.) Prototype: SVG face in Stage 1 (P10), avatar via LiveKit `AvatarSession` Stage 2 (P9).* |
| ~~OD-22~~ | Fine-tuning | **Decided: no fine-tuning.** Datasets are used for evaluation only (K15). | F5 |
| OD-23 | Users | Students only vs. teachers creating and tuning cases (case-creator UI). *(Partly decided: tutor-facing case lab behind `CASE_FACTORY=1`, D-MN5 / D-CM54; a teacher workflow stays Stage 3, #37; [decision register, recheck 2026-11-29](../build/decision-register.md#recheck-2026-11-29-40).)* | Q-U1 |
| OD-24 | Kinds of untruth *(earlier A6a confirmation request superseded by Q-A2/Q-A3)* | Score lie caught / honest error clarified / contradiction resolved separately vs. one "information verified" item; set the kinds per persona (trait, e.g. low recall → honest errors) vs. per case vs. both. Proposed: honest errors and contradictions follow from `recall` and `confusion` (persona), lies are case-level (07, H3). | Q-A3, Q-A2, A6, A6a *Status: → decided in requirements Q-A3 (score each kind separately) and Q-A2 (lies per case; errors/contradictions from recall/confusion); original proposal kept.* |
| OD-25 | Comorbidities and red herrings *(MVP count decided in Q-B5; scoring/hidden-diagnosis remainder later)* | Comorbidities sampled from co-occurrence statistics (NHANES/BRFSS US joints, Zi multimorbidity, Synthea; R23) vs. hand-picked; can a second illness be the hidden real diagnosis or only background; does the evaluator score separating relevant from unrelated symptoms. More conditions mean more facts to gate and to check, so MVP: at most one comorbidity and one red herring. | Q-B5, Q-C8, B8, B9 |

---

## 8. Risks (live demo)

| # | Risk | Likelihood / impact | Mitigation |
|---|---|---|---|
| 1 | **Latency > 1.5 s** (Director + LLM + TTS hops) | high / high (naturalness) | Measure time-to-first-audio on the venue network on day 1 (06's figures are vendor-stated); fast non-reasoning model, thinking off; prompt caching; speculative Director on partial transcripts; stream a short reaction first; cached filler clips; EU region; ElevenLabs Agents fallback (OD-1). |
| 2 | **API failure, rate limit or venue Wi-Fi** | medium / fatal | Phone hotspot; second provider configured behind the same interface; text-chat mode; pre-recorded run of the full demo as last resort; pre-warm connections before going on stage. |
| 3 | **Leak or contradiction on stage** (patient says the diagnosis, invents a lab value) | medium / high (consistency) | Speaker sees only allowed facts; results only from K10 lookups; leak probes in the regression suite; closed-world medical rule; rehearse the demo script; dev overlay shows checker results live. |
| 4 | **Intended lie read as a bug by judges** | medium / high | Overlay and debrief show "intended contradiction (scripted lie, caught at turn 14)"; say it out loud in the pitch (Q-X1). |
| 5 | **Persona drift / flat personality** (models default to cooperative and flat, especially for negative traits, 01/02) | high / medium | Behaviour rules per style, state block re-injected every turn, two strongly contrasting personas, distinctness test before the demo. |
| 6 | **STT errors** on medical terms and names; echo triggers false barge-in; turn detection cuts off a hesitant student | high / medium | Headset with mic on stage; STT keyword boosting from the case's fact list; echo cancellation; VAD stop ~0.5–0.8 s + semantic turn detection; quiet corner for the live demo (06). |
| 6b | **Patient backchannels badly timed** (sound worse than silence) | medium / medium | Low probability, per-persona setting, kill switch (06). |
| 7 | **Generated case is medically wrong** | medium / high | Rule skeleton for numbers; different-family auditor; medical teammate signs off the demo case; guideline quotes in the case file. *(D-CM67: no medical teammate; an AI-agent review against the guidelines replaces the sign-off, stated honestly in the demo, §0b P31.)* |
| 8 | **Integration crunch** (many components, ~30 h) | high / high | Freeze case-file and event-log schemas first; build the text-mode Director/Speaker loop before voice; strict Must list; feature freeze Sunday ~07:00 for rehearsal (submission Sun 10:00). |
| 9 | **Voice vendor problem** (quota, outage, a service shut down like Hume) | medium / medium | Keep K6 behind a narrow interface (`text in → audio out`, `played_text` callback); Director/Speaker behind an OpenAI-compatible endpoint; second TTS (Cartesia) configured. *→ prototype: see [Prototype deviations](#0b-prototype-deviations-2026-11-28) (P2: OpenAI only; fallback = text mode + backup video; second provider = later, behind the LiveKit plugin / `PatientReply.segments` seam).* |
| 10 | **Bias claims over-reach** | low / medium (credibility) | Report small tests with a noise floor; wording per 07 ("surfaces anchoring", "equal exposure"); no "bias-free" claim. |
| 11 | **API cost overruns** in audits and replays | low / low | Estimate before batch runs (paid-call rule); cap seeds; cheap models for bulk; cache. |
| 12 | **Licences** (GMA CC BY attribution, Nemotron CC BY, PTB-XL CC BY; AWMF unclear; ~~Fareez/PriMock57 unconfirmed~~ — superseded by research 12: Fareez CC0, PriMock57 CC BY 4.0) | low / medium | Attribution slide and README; don't redistribute guideline text; retain the [research 12 licence table](research/12-nemotron-and-dataset-licences.md#dataset-licence-table) and each dataset's attribution/access requirements. Original unconfirmed transcript-licence note is superseded by that table. |

---

## Appendix · Conflicts found between research and requirements (summary)

1. ~~F4 vs. research 05~~ → decided: frontier generates, medical LLM reviews (OD-4).
2. **Research 05 vs. 01/02:** full case file in the cached Speaker prompt vs. Speaker sees only revealable facts (OD-3). *→ decided in D-CM15 (4), D-CM16 (3), CONTRACTS §5: `SpeakerContext` only; original conflict kept.*
3. ~~GMA closed world vs. improvised details~~ → decided: medical closed, non-medical improvised and logged (A7, OD-18).
4. ~~Personality: OCEAN vs. discrete styles~~ → decided: OCEAN core, behaviour derived (OD-19).
5. ~~Sampling order~~ → decided: disease first, Nemotron row by importance weight (review M3, OD-9).
6. **Q-F4 (lay wording by role-play model) vs. 04/05 (lay phrasings generated offline)** (OD-5). *→ decided in requirements Q-F4: generated with the case, stored as lay wording, then adapted to the persona.*
7. **C-9 (histories from public databases) is not achievable this weekend:** MIMIC is gated, and its DUA reportedly bars commercial LLM APIs, which clashes with F2 cloud APIs (03). Statistics only.
8. **C-6 (semantic search):** research 04 says it isn't needed for 3–5 pre-generated diseases; long context is enough. The requirement stays partial.
9. **Population mix:** German demographics (Nemotron-DE), possibly US comorbidity joints (NHANES), English language (F1). Earlier request for an explicit Q-C1 decision (OD-8), kept: *→ decided in requirements Q-C1; US data may fill free-German-data gaps and must be labelled.*
10. **AgentClinic-style bias injection (01) conflicts with H3;** allowed only as a labelled, student-facing H4 lever (02, 07).
11. **Research 05 vs. 06 on speech-to-speech:** 05 keeps S2S as an equal option for interruptions; 06 advises against it as the main stack (role confusion, oversharing, no affective control on Gemini 3.8). This design follows 06.
12. **A6a / B8 / B9 add load on the consistency budget:** each extra condition, honest error or contradiction is one more scripted "untrue or irrelevant" statement that judges could read as a bug. Labelling in the overlay and debrief (risk 4) has to cover all three kinds.
