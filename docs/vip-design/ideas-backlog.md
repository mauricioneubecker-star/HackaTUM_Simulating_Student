# VIP ideas backlog

> **Canonical roadmap (2026-11-29):** [`docs/FUTURE.md`](../FUTURE.md) merges this backlog with every other future list (case generation, calibration, latency, deferred decisions, open issues), grouped by theme with status and source. This file keeps the full original text; what is built is in [`docs/ARCHITECTURE.md`](../ARCHITECTURE.md).

By CM (clemens), from the brainstorming and research on 27–28 Nov 2026. **Proposals and research input, not team decisions**: decisions live in `coordination/DECISIONS.md`, interfaces in `coordination/CONTRACTS.md` (case schema §1 v0.2 *(now CONTRACTS §1 document version 0.4.0; the `schemaVersion` field in case files stays "0.2"; kept)*).

The three design documents: [requirements](requirements.md) · [architecture](architecture.md) · [ideas backlog](ideas-backlog.md). Research reports and their summary: [`research/`](research/README.md).

---

**D-RM5 / #180 (2026-11-29):** extra volunteering is now a restricted implemented route: explicit case-author disease-unrelated opt-in, one shared seeded 30% opportunity per eligible turn, at most one fact, after asked answers. Asked pertinent negatives get direct qualified denials; unlisted symptoms must never be invented. Earlier unrestricted non-teaching disclosure descriptions are superseded by CONTRACTS §1/§5 0.4.0 (kept).

## Case generation directions (2026-11-29)

Full write-up: [`docs/case-generation/README.md`](../case-generation/README.md) (original plan, how it works today, limits).

- Radiology image and ECG sourcing (PTB-XL records, NIH ChestX-ray14 / RSNA / Commons, licence and attribution table, medical review of pairings): section 4.2 there. Not a commitment.
- Statistical persona and case sampling (complaint statistics, p(disease | age, sex), SES multiplier, batch distribution audit): parked by D-CM59, section 4.1.
- Provenance / AI-review tag on the case card (D-CM90) and config cleanup (#212): section 4.1.

## Ideas and their status after research

| Idea | Status |
|---|---|
| Director/Speaker split, structured case file | ✅ confirmed |
| Body map; lookups for labs, ECG (PTB-XL) | ✅ confirmed *(prototype: pain-point body figure + diagnostic orders panel with labs, ECG report, X-ray / MRI; the clickable exam map and the PTB-XL trace are not built; architecture §0b P4, P22)* |
| Checklist feedback against the guideline path | ✅ confirmed (per item, with quotes) *(prototype: end-of-session score card with evidence per point, D-MN4, architecture §0b P27; the checklist debrief stays #22)* |
| Big Five as personality core | ✅ decided (behaviour described in words) |
| GMA template as case standard | ✅ decided |
| Lies, honest errors, contradictions as scripted untruths | ✅ in schema; lie is MVP |
| Synthea for multi-visit histories | ⬇️ maybe, 1–3 diseases (its German config uses Finnish demographics) |
| Process mining of the student path | ⬇️ pitch only |
| Disease prediction models (Delphi-2M) | ⬇️ pitch only (weights gated) |
| Semantic guideline search | ⬇️ optional later module |
| Live avatar | ⬇️ phase 2 *(superseded, kept: built and optional behind `AVATAR=anam` with the SVG face as fallback; #93 closed, D-CM48; what is left: [FUTURE.md §1](../FUTURE.md))* |
| Fine-tuning, speech-to-speech as main stack, 3D/photoreal avatar now, Consumer Health Vocabulary | ❌ dropped *(still dropped: no fine-tuning (requirements F5); S2S was only tried as experimental pipeline A, never the demo pipeline, see the Realtime row below)* |
| Behaviour anchors for the actor: 3–4 example phrases per persona + a non-secret inner-monologue line + a 2–3 line persona reminder at the end of every turn's prompt (research 13 R5) | ~~⏭️ later (improvement vector, recorded 2026-11-28)~~ ✅ done (#29 T-CM20, closed 2026-11-28): `examplePhrases` and `innerMonologue` in all 6 personas, persona reminder at the end of the actor prompt (example phrases moved to the system prompt, #64) |
| Hybrid two-speed Director: fast `HybridAnalyzer` (rules ∥ LLM, 350 ms) + slow-brain `Reflector` (mood, stage direction, lie stance, memory; blind input per research 14 S2-1) | ⏭️ Stage 2 (D-CM15, moved from Stage 1 by D-CM16; T-CM11); Stage 1 = one brain LLM + hard case rules (D-CM16/18) *(still Stage 2 only, not on main: no `Reflector` in the code; slow-brain pilot #105 on a branch, continued in #159 under D-CM61)* *(2026-11-29 correction, kept above: the slow brain is on `main` (`packages/engine/src/slowbrain/`) behind `SLOW_BRAIN=on`, default off; the Reflector and the hybrid fast brain are indeed not implemented, although `DIRECTOR=hybrid` is accepted by the config schema and then behaves like `rules`)* |
| ~~ElevenLabs TTS adapter (inline tags, streaming, word alignment) behind `TtsAdapter` / `TTS_PROVIDER`~~ | ~~⏭️ Stage 2 (D-CM13, T-CM9, #13)~~ ❌ dropped (D-MN3: the ElevenLabs key got 401; adapter branch `t-mn8-elevenlabs` parked, not merged; TTS stays OpenAI `gpt-4o-mini-tts`; the `TtsAdapter` seam stays) |
| Speech-to-speech "Realtime" pipeline A (OpenAI Realtime, gated by the Director) side by side with cascade B | 🔬 experimental Stage-1 track, A/B report decides the demo (D-CM14, T-CM10, #14); earlier "dropped" status for S2S as main stack is superseded by this test (kept) *(update: pipeline A is built, but the A/B was not run: #14 closed as "built, A/B not run"; cascade B is the demo pipeline, A is not)* |
| Need-to-know `BrainCaseView` (brain sees only the facts it needs; research 14 C2) | ❌ rejected for Stage 1 (D-CM17: risks fuzzy mapping of vague questions); Stage-2 option (T-CM11) |
| `RecordingLlmClient`: refresh the phrase bank `cases/phrases/` from live model output (recording mode) | ⏭️ Stage 2, paid, human's yes (D-CM21) |
| Research 14–16 Stage-2 items (one line each below) | ⏭️ Stage 2 / measure first (D-CM17) |

### Improvement vectors from research 14–17 (Stage 2 / measure first; D-CM17, 2026-11-28)

One line each; details in the reports. Items already named in the status table above are not repeated.

- **Leak-proofing (research 14, `research/14-leak-proofing-llm-brain.md`):** S2-1 blind `ReflectInput` + enum-only `Reflection`; S2-2 semantic filter as second line on `memory`; S2-3 `not_in_case` deflections drawn like hidden-topic deflections (L10); S2-4 CaMeL-style quarantined analyzer, only if the red-team shows the guards are not enough.
- **Latency (research 15, `research/15-hot-path-latency.md`):** brain on interim/preflight transcripts with idempotent `llmNode` + LiveKit `preemptiveGeneration`; streaming STT (~0.1 s final) + fast TTS (ElevenLabs Flash, T-CM9; *ElevenLabs dropped by D-MN3, another fast TTS would be needed*) as the only route to the ~1.3 s stretch; late brain result for the next turn; hybrid fast path only if the probe shows brain first-key p50 > 1 s; self-hosted tiny brain model on the H100 only if hosted p50 stays > 0.8 s.
- **Actor invention / lie persistence (research 16, `research/16-actor-invention-and-lie-persistence.md`):** next-turn repair line after `invention_suspect`; interrupt+truncate on clear `out_of_role` (flag); embedding or local NLI check of heard sentences off the audio path; async small-LLM judge for a teacher dashboard; optional `maintainStance` text and `doNotAdd: string[]` in the case format (CM decides).
- **Input flagging (research 17, `research/17-input-flagging-guard-frameworks.md`):** keyword now -> normalise + fuzzy -> local embedding-kNN flagger (shared `Embedder` with 14 S2-2 / 16 checks) -> optional logistic head / Prompt Guard 2 signal; hosted guards and Python frameworks not recommended; build the labelled probe + hard-negative set first. *(Obsolete parts, kept: hosted guard APIs are not used, and D-CM32 puts generic injection models (Prompt Guard 2 signal) out of scope: the flagger guards only story-layer bypass (`meta_probe`, `role_swap`); the embedding path stays.)*
- **D-CM19 case-format cleanups:** see the improvement vector at the end of this file (exists, not duplicated).

### Improvement vector: behaviour anchors in the actor prompt (~~later~~ done, #29)

- **What:** per persona, 3–4 short `examplePhrases` in the case (Level-2 field, today absent in all 6 personas; *now present in all 6, #29*) and a non-secret `innerMonologue` line ("I'm scared it's my heart, like Dad"), passed to the actor via `SpeakerContext` (additive); plus a 2–3 line persona reminder (style + anchors) at the **end** of each turn's prompt, after the dynamic state, so the cached prefix stays unchanged.
- **What it improves:**
  - **Persona distinctness** — two personas of one case sound audibly different (judging criterion "same disease, different feel"); style descriptions alone are weaker than concrete examples (research 10 rules 2 and 5).
  - **Drift resistance** — instruction/persona drift within ~8 rounds and fidelity decay over long sessions; a persona block at the end of the context is the documented mitigation (research 02).
  - **Naturalness** — less formal, less uniform wording; LLM patients are more formal and lexically uniform than humans (research 01, arXiv 2611.09909); the inner monologue primes mood like the GMA template (research 01).
  - **Measurable via** T-CM8 (lexical diversity, disfluency vs. human SP transcripts) and a blinded persona-distinctness test (OD-8).
- **Cost:** ~1 h (case data for 6 personas, medical teammate review, T-CM3 prompt change). Risk: examples get copied verbatim → keep them short and varied; check repetition in T-CM7.
- **Where it lands:** `cases/*.case.json`, `SpeakerContext` (§5, additive), T-CM3 §4.4 `buildSpeakerMessages` and `renderSpeakerPrompt`. Source: `docs/vip-design/research/13-architecture-vs-prior-work.md` §4 R5, rows 12, 13, 15.


---

## VIP – Virtual Interview Patient · Concept (early ideas, 2026-11-27): full original idea collection

Kept in full below (status table above is the current summary). Item IDs R1–R14 and Q1–Q10 here are the early idea numbering, distinct from the R-research and Q- question IDs in `requirements.md`.


> **Status 2026-11-28:** this is the early idea collection. Current truth is in `requirements.md` and `architecture.md`.
> After the research (`research/`):
> ✅ confirmed: Director/Actor split, structured case file (now GMA-based), body map + lookups for labs/ECG (PTB-XL), checklist feedback against the guideline path (item by item, no overall grade), Big Five (as core, behaviour derived).
> ⬇️ demoted: process mining (pitch), Synthea (maybe, 1–3 diseases), Delphi-2M / disease prediction (pitch), semantic guideline search (optional phase 2).
> ❌ dropped: fine-tuning, speech-to-speech voice as main stack, Consumer Health Vocabulary. Avatar moved to phase 2 (live-generated).

HackaTUM 2026 · Avelios challenge · working draft (2026-11-27)

Items marked **[Q#]** depend on an open question in section 9.

---

### 1. Challenge recap

- **Goal:** a virtual patient that medical students can *talk* to (history taking, breaking bad news).
- **Patient needs:** a medical backstory, a distinct personality, and a conversation that flows.
- **Judging:** naturalness (speed, stays in character) · medical consistency (no invented or contradictory facts) · personality (same disease, different feel) · **a live demo that works**.
- **Avelios' advice:** pick one direction and go deep.
- **Remaining time:** submission Sun 2026-11-29 10:00 (corrected 2026-11-28).

### 2. Core design principle

**Facts are separate from the voice that speaks them.**

- A structured **case file** holds the truth: history, findings, labs, scripted lies, persona settings.
- A **Director** decides *what may be revealed now*, based on the question, trust, the persona and the simulated time.
- An **Actor** LLM only puts allowed facts into words, in the persona's style and emotion.
- Exams and labs are **deterministic lookups**, so they can never contradict the conversation.
- Every student action goes into a structured **event log**, which is the basis for evaluation.

### 3. Architecture

```
OFFLINE (case authoring)                      RUNTIME (live encounter)
────────────────────────                      ─────────────────────────────────────────
Synthea / DDXPlus / guidelines ──► Case Generator ──► CASE FILE (JSON)
   + LLM + human review                          │
                                                 ▼
 mic ─► VAD / turn-taking ─► speech-to-text ─► DIRECTOR ──────────────► ACTOR LLM
        (barge-in)                              (trust, emotion,        (persona + emotion tags)
                                                 unlocked facts, clock)       │
 Exam UI / lab orders ──► deterministic lookup ──┤                            ▼
                                                 ▼                       text-to-speech (emotional) ─► speaker
                                            EVENT LOG ──► Evaluator (vs. reference diagnostic path)
                                                          └─► Feedback screen
```

#### Components

| Component | Responsibility | Candidate tech (to verify) |
|---|---|---|
| Voice pipeline | voice activity detection, barge-in, turn-taking, streaming speech-to-text and text-to-speech | LiveKit Agents, Pipecat; or a realtime speech-to-speech API |
| Director | maps the question to case-file fact IDs, applies reveal rules, updates state | small or fast LLM with structured output, or tool calls (`reveal(fact_id)`) |
| Actor | turns allowed facts into speech in the persona's style, with emotion tags | fast LLM (cloud or local) |
| Consistency checker | flags any medical claim in a reply that isn't in the case file (runs async) | LLM judge plus fact-ID matching |
| Exam / diagnostics service | body-map findings, labs, imaging, ECG | plain lookup from the case file plus media assets |
| Evaluator | compares the event log with the reference path | rules plus a light LLM |
| Case Generator | builds case files from datasets and guidelines | Synthea, DDXPlus, guideline retrieval, LLM, human review |

### 4. Requirements → design

#### 4.1 Conversation realism

**R1 · Emotions in the voice**
- The Director holds an emotion state: anxiety, pain, irritation, sadness (0–1 each).
- The Actor emits emotion and paralinguistic tags (sigh, hesitation, shaky voice).
- Needs a text-to-speech system that can express them. Candidates: ElevenLabs v3 audio tags, Hume EVI, OpenAI realtime voices; locally, Orpheus TTS or Chatterbox. Check current docs and measure latency. *(Obsolete, kept: Hume reportedly shut down (research 06) and is not a track; ElevenLabs dropped (D-MN3); the prototype uses OpenAI `gpt-4o-mini-tts` with per-reply instructions (D-CM3, architecture §0b P2).)*

**R2 · Following the persona**
- Persona settings go into the Actor prompt, plus the Director's reveal rules.
- A consistency checker catches the Actor drifting out of character or out of the facts.

**R3 · Real conversation and interruptions**
- *Student interrupts the patient:* handled by the barge-in support in the voice framework.
- *Patient interrupts or overlaps the student:* harder. Fake it with backchannels ("mhm…") and fast turn-taking for chatty personas.
- Latency target: under about 1 s from the end of the student's speech to the patient's first sound.

**R4 · Conversational noise** (decided: patient tangents only)
- *Patient tangents:* tangent rate, a topic pool from the life story (grandkids, garden, football, the GP), and how readily the patient returns to the point. Rule: tangents never introduce medical facts.

**R5 · Lying and contradictions**
- Every deception is **scripted in the case file**: truth, claim, reveal trigger, and whether it was detected.
- Types:

  | Type | Example |
  |---|---|
  | Concealment | alcohol, drugs, sexual history, skipping medication |
  | Minimisation | "now and then" for 20 cigarettes a day |
  | Exaggeration | wants a sick note or opioids |
  | Unreliable memory | timeline drifts |
  | Lay misattribution | "it's just my stomach" |

- This separates **intended** contradictions (part of the case, scored) from **LLM hallucinations** (bugs, caught by the checker). That's the answer to the judges' "medical consistency" criterion.

#### 4.2 Clinical simulation

**R6 · Lab, radiology and other diagnostics** [Q4]
- The student orders a test, and the result is derived from the disease state at the current simulated time.
- **Labs:** values with reference ranges. Optionally a turnaround time and a cost per test.
- **Radiology:** text reports written ahead of time and reviewed. Possibly images (NIH ChestX-ray14 is public; MIMIC-CXR needs credentialed access).
- **ECG:** real ECGs from PTB-XL (open, with diagnosis labels).

**R7 · Physical examination** (decided: clickable body map)
- Body map: region × action (inspect, palpate, percuss, auscultate) → stored finding.
- The patient reacts: "ow!" at the tender spot, a grimace if there's a face.
- Auscultation can play recorded heart or lung sounds (open databases on PhysioNet).
- Pain is stored with the SOCRATES structure (site, onset, character, radiation, associated symptoms, timing, what makes it better or worse, severity). The patient then answers "where, how, does it spread?" consistently.

**R8 · Patient history**
- Past conditions, meds, allergies, family and social history, prior visits. Synthea generates these.
- The student may get a **previous discharge letter** before the encounter. The patient's account can differ from it (e.g. forgotten medication).

**R9 · Disease progression over time** (decided: across several visits)
- The disease is a state machine (Synthea's disease modules work this way).
- Treatment or no treatment chooses the next state: symptoms, labs and outcome change.
- Demo form: a follow-up visit after N weeks. What the student did or prescribed in visit 1 determines the state in visit 2.
- The case file needs one snapshot per visit (symptoms, findings, labs) plus transition rules.

#### 4.3 Content and cases

**R10 · Specialty and training level** (decided: both)
- **Specialty** filters the case pool.
- **Training level** (semester or year) sets the difficulty preset (section 6) and how strictly the evaluator scores the reference path.

**R11 · Generating personas and cases from datasets**

| Dataset | What it gives | Usable this weekend? |
|---|---|---|
| Synthea (open source) | synthetic lifetime records in FHIR; disease modules as state machines | yes, best fit |
| DDXPlus | about 1.3M synthetic patients, 49 conditions, symptoms, history, differential diagnoses | yes |
| ACI-Bench, MTS-Dialog | doctor–patient conversation transcripts (English) | yes, as style examples |
| AgentClinic (benchmark) | prior art: patient agent, measurement agent, biases | read and cite |
| MIMIC-IV | real clinical data | no (credentialing takes days to weeks) |
| AMBOSS / Thieme (Avelios partners) | textbook and case content | ask the mentors |

**R12 · What patients say for which symptoms**
- Source: guidelines and textbooks give the symptoms in medical terms.
- A translation step, at case-creation time, rewrites them in lay language shaped by the persona's health literacy; a human reviews it.
- Possible aid: the Consumer Health Vocabulary (maps lay terms to medical concepts; English only).

**R13 · Semantic search in guidelines**
- Search at **case-creation time only**, never during the conversation. Latency doesn't matter there.
- The demo needs only 2–3 guidelines. The German national care guidelines (NVL, e.g. chronic coronary heart disease) are well structured.
- Chunk, embed with a multilingual model (bge-m3 or multilingual-e5), and retrieve per case section.
- Check the licence before redistributing guideline text from the AWMF register.

#### 4.4 Evaluation

**R14 · Judging the student's diagnostic path**
- **Structured representation of what the student did** (event log):
  `{t, type: question|exam|order|hypothesis|statement, mapped_ids[], text}`.
- **Reference path**, taken from guideline flowcharts and textbooks. It's a partial order, not a fixed sequence:
  - *Must-do items*, grouped: chief complaint explored with SOCRATES, red flags, meds, allergies, family and social history, focused exam, key tests.
  - *Ordering rules:* "red flags before reassuring the patient", "ECG before discharge for chest pain".
  - *Penalties:* tests ordered without reason (cost, radiation), lies not uncovered, premature diagnosis.
  - *Hypothesis tracking:* the student states working diagnoses; check whether the evidence gathered supports them.
- **Communication metrics:** ratio of open to closed questions, interruptions, jargon, empathy statements, whether the patient's ideas, concerns and expectations were explored. For breaking bad news, the SPIKES protocol.
- When it happens: after the encounter (debrief) and/or as live hints. [Q6]

### 4.5 Distribution-based generation (new requirement)

**Goal:** sample cases from real-world disease distributions, and personas from real demographic distributions.

- **Sampling chain:** `disease ~ P(disease)` → `demographics ~ P(age, sex, … | disease)` → `comorbidities, meds ~ P(· | disease, demographics)` → `personality and communication ~ priors` → LLM fills in the life story.
- **Pushback:** pure real-world prevalence gives mostly colds, back pain and hypertension. Training needs the dangerous "can't-miss" diagnoses too. Proposal:
  - **Disease choice:** real prevalence mixed with curriculum weights (a slider).
  - **Demographics given the disease:** always realistic (the angina patient is likely 55+ and male, but not always).
- **Candidate sources (to verify):**
  - Synthea, which already samples from census and prevalence data (US by default).
  - For Germany: Destatis (demographics), RKI health reporting, GBD/IHME prevalence by age, sex and country.
  - Persona datasets and models from LLM research (Nemotron-Personas, PersonaHub, PatientSim…), being researched.

### 5. Persona model

| Group | Parameters |
|---|---|
| Medical | diagnosis, severity, how atypical the presentation is, comorbidities, meds, allergies |
| Demographic | age, sex, job, family, social situation |
| Communication | how talkative, tangent rate, health literacy, language or dialect, hearing or cognitive limits |
| Disclosure | reveal threshold per topic (alcohol, sex, mental health), lie profile, how reliable their memory is |
| Emotion | baseline anxiety, irritability, sadness; catastrophises ↔ downplays |
| Relationship | starting trust; trust gained from empathy, lost from jargon or interruptions |
| Ideas, concerns, expectations | "I think it's my stomach / scared it's like Dad's heart attack / want pills, not hospital" |
| Context | companion present, time pressure, setting |

- Big Five personality presets fill in these settings; the UI exposes 5–6 sliders.
- Showcase: **same case, two personas, side by side.**

### 6. Case difficulty

Measurable on three axes:

1. **Diagnostic:** how atypical the presentation is, number of plausible competing diagnoses, red herrings, whether tests are needed.
2. **Communicative:** disclosure thresholds, number of lies, emotional intensity, tangent rate, health literacy.
3. **Information depth:** the minimum number of questions needed to reach every key fact, computed from the case file.

Difficulty levels are presets across these axes.

### 7. Avatar and facial expressions

- **Value:** probably highest for emotional skills (breaking bad news, empathy, visible pain). I haven't verified the research; it seems mixed.
- **Risks:** uncanny valley, added latency, fragile in a live demo. The judges score how real the *conversation* feels.
- **Recommendation:** no photoreal avatar. If time allows, a stylised face with 4–5 expressions, driven by the same emotion state as the voice, plus a grimace on palpation.

### 8. Weekend scope (proposal)

| Priority | Items |
|---|---|
| **Must** | case file plus Director/Actor; voice with emotion and barge-in; 1 case × 2 personas; body-map exam and labs as lookups; event log and a simple path evaluation |
| **Should** | scripted lies; tangents; 2nd case; difficulty presets |
| **Could** | case generator (Synthea, DDXPlus, guideline retrieval); specialty and level filter; ECG and heart-sound media; stylised face; follow-up visit |
| **Pitch only** | multi-visit progression beyond one follow-up, full avatar, large case library |

### 9. Open questions

- ~~Q1~~ Noise → patient tangents only.
- ~~Q2~~ Progression → across several visits.
- ~~Q3~~ Exam → clickable body map.
- **Q4** Diagnostics: instant results, or simulated time and cost?
- ~~Q5~~ Medical area → specialty and training level.
- **Q6** Feedback: after the encounter only, or live hints too?
- ~~Q7~~ Language → English for now.
- **Q8** Voice stack: cloud APIs or local models (4090 / H100)?
- **Q9** Team: size and skills (audio, backend, frontend, medical)?
- **Q10** Demo case: stable angina from the slides, or another?

### Improvement vector: case-format cleanups (later, from the D-CM19 review, 2026-11-28)

- Rename ICE `unlock` → `triggers` (same name as for facts).
- Split `keywords` into question words vs. answer words (lint and keyword mock patient use different lists).
- New topics: vision, feet/skin, confusion (today folded into `associated_symptoms`).
- Derive `disclosurePolicy` / `verbosity` defaults from `style` (fewer required behaviour fields).
- Lint: W1 extended to `biography`; new W5 for keywords shared between facts or too generic ("work", "chest", "history").
- Make `chiefComplaint`, `referencePathRef`, `exam`, `diagnostics` optional (a case without exam / labs). *(`referencePathRef` done: optional and deprecated since §1 0.3.5, #140 / D-CM56; removal after submission.)*
- Sex-conditional pertinent negatives (#170): t2dm needs "no menopausal symptoms" only for Sabine Wolf; the schema has no per-persona / per-sex negatives yet.
- Calibration research direction (grader metrics: turns to each gated item vs target, efficiency, missed or late items, lie caught; targets in case files, #197): `docs/calibration/README.md` (#193).
- Latency reduction research direction (D-CM86, owner CM): cut end-of-speech → first patient sound towards the ~1 s target; levers in research 15 (preemptive generation on interim transcripts, streaming STT, faster TTS, late brain result for the next turn); measure first (#173, per-hop numbers in the pitch deck). Analysis, strategy list and paid checks: [`docs/build/latency-analysis.md`](../build/latency-analysis.md) (T-CM109).
