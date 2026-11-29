# VIP requirements (hard and soft)

> **2026-11-29:** what the built prototype does against these requirements: [`docs/ARCHITECTURE.md`](../ARCHITECTURE.md); open items: [`docs/FUTURE.md`](../FUTURE.md).

By CM (clemens), from the brainstorming and research on 27–28 Nov 2026. **Proposals and research input, not team decisions**: decisions live in `coordination/DECISIONS.md`, interfaces in `coordination/CONTRACTS.md` (case schema §1 v0.2 *(now CONTRACTS §1 document version 0.4.0; the `schemaVersion` field in case files stays "0.2"; kept)*).

The three design documents: [requirements](requirements.md) · [architecture](architecture.md) · [ideas backlog](ideas-backlog.md). Research reports and their summary: [`research/`](research/README.md).

---

## Hard requirements (must hold for the demo)

| # | Requirement | Why / source |
|---|---|---|
| H-1 | Student **talks** to the patient in English (voice), with a **text fallback** | Challenge core; loud room |
| H-2 | A believable **medical case** in a structured case file (CONTRACTS §1). It is the single source of truth: anything medical not in the file gets a lay "Not that I've noticed" | Judging: medical consistency |
| H-3 | **Controlled disclosure:** facts are released only on the right question (`spontaneous · open_question · specific_question · vague_then_full · rapport`); the speaking model only sees released facts | Challenge; research 01/02 (EasyMED, MedConceal) *D-CM18: for teaching points (`key`, untruths, `rapport>=x`) hard case rules gate the release; for other facts the brain decides dynamically whether they were addressed (hint triggers); the speaking model still sees only released wording. Case schema 0.2.3 (D-CM19).* |
| H-4 | **Distinct personalities:** at least 2 personas on the same case that clearly feel different (style, verbosity, disclosure, behaviour rules) | Judging: personality |
| H-5 | **Emotion in the voice** via inline tags (e.g. `[sighs]`) driven by the persona's mood. *→ prototype: emotion via per-reply TTS `instructions`; inline tags are Speaker markup only (D-CM3), see [architecture §0b](architecture.md#0b-prototype-deviations-2026-11-28) P2.* | Must-have list *Update D-CM13: ElevenLabs is the planned second TTS provider (inline tags via the provider adapter, Stage 2); the engine only emits provider-neutral affect data.* *(ElevenLabs part superseded by D-MN3, kept: the key does not work; TTS stays OpenAI `gpt-4o-mini-tts`; [architecture §0b](architecture.md#0b-prototype-deviations-2026-11-28) P26.)* |
| H-6 | The **student can interrupt** the patient (barge-in); only what was actually spoken counts as revealed | Naturalness *D-CM14: also holds for the experimental Realtime pipeline A (heard transcript committed back, leak-suspect events).* |
| H-7 | **One scripted lie that can be caught** (e.g. alcohol), labelled as intended in logs and debrief. *→ prototype: the debrief part is not in stage 1 ([architecture §0b](architecture.md#0b-prototype-deviations-2026-11-28) P4); logs label it (`because`, stage `untruth` → `corrected`).* *Update (D-MN4): the end-of-session score card shows whether the lie was caught and at which turn (P27).* | Our differentiator; not found in prior work (research 02) *D-CM19: `caughtWhen` clarified (non-topic acts need the topic in context; `rapport>=x` always a gate); D-CM16/18: the brain's `correct` alone never resolves a lie.* |
| H-8 | **Exam and results are lookups**: clickable body map, one lab panel, one ECG (real PTB-XL record); never generated live. *→ prototype: ~~not in stage 1~~ ([architecture §0b](architecture.md#0b-prototype-deviations-2026-11-28) P4); the lookup rule still holds when it is built.* *Update (#174): in the Stage-1 prototype now, all as lookups, nothing generated live: a **body figure with pain points** shown once the patient has said them (D-LM3 / D-CM31, #47; not a clickable exam map), a **diagnostic orders panel** (X-ray, MRI, labs with reference ranges, ECG as report text; results from the case file; a small bank of real licensed X-ray / MRI images is built on the server side, its web display is pending, #133; D-CM45, D-LM4 / D-CM53; P22, P29) and a **score card** on the end screen (D-MN4, P27). Still not built: the clickable exam map, the PTB-XL ECG trace (#21).* | Consistency; research 01 (AgentClinic results agent) *Status unchanged: Stage 2.* *(superseded for the pieces above by D-CM45, D-LM4 / D-CM53 and D-MN4, kept; the exam map stays Stage 2)* |
| H-9 | Patient **never** uses jargon, takes the clinician role, says it's an AI, or invents medical facts. It **may** invent harmless non-medical details (a dog's name) and keeps them consistent | Domain rules; decision on improvisation |
| H-10 | **Latency target:** first patient audio within **~1.3 s** after the student stops; measured and logged per turn. **D-CM17 (2026-11-28, research 15): p50 <= 2.0 s with `DIRECTOR=rules`, <= 2.5 s with `DIRECTOR=llm`; ~1.3 s kept as the stretch / ambition (needs streaming STT + TTS, Stage 2)** | Naturalness; research 06 |
| H-11 | **Turn log** per conversation turn (CONTRACTS §3) incl. revealed facts, latency, tokens | Eval data *Latency stages are logged per turn (D-CM17, build README §9).* |
| H-12 | **Consistency test suite**: scripted student conversations (incl. leak probes like "what's my diagnosis?") replayed per version; reports supported/contradicted statements, leaks, disclosure recall | Evaluation proof; research 01/05 *Prototype: T-CM7/T-CM8, Stage 2 after M4; runs deterministically on `LLM_MODE=replay` with the labelled student lines `cases/student-lines/` and phrase bank `cases/phrases/` (D-CM21, no keys / no cost); live LLM judge only behind `VIP_LIVE` with the human's yes; research 14 M5 red-team lines become regression lines.* *(2026-11-29 update: the deterministic suite is built on `main` (`packages/engine/src/eval/`: checks incl. leak probes, lie-collapse and invented-detail metrics, replay runner, report; benchmark vs Fareez / PriMock57 in `eval/benchmark/`; run folders in `docs/build/benchmark-runs/`); issues #6 / #7 remain open and the red-team (#87) has not run.)* |
| H-13 | Demographics never drive behaviour (honesty, lying, drug use, cooperation); no race-based values; no dialect or accent caricature | Bias; research 07 |
| H-14 | Claude-drafted cases are marked `review: "unreviewed"` until the medical teammate approves *(D-CM67: the team has no medical teammate; an AI-agent review against the cited guidelines replaces the approval, recorded as `meta.reviewedBy: "AI agent review (<model>, <date>, #<issue>)"` and stated as "AI-reviewed, not clinician-reviewed"; [architecture §0b](architecture.md#0b-prototype-deviations-2026-11-28) P31)* | Team rule |
| H-15 | Demo privacy: team voices or scripted speech, EU speech-to-text endpoint where possible, nothing stored | Research 11 |

**Disclosure refinement (D-RM5, #180, 2026-11-29):** H-3 now checks normal topic/act or authored opening/open-question routes for all facts. Extra volunteering requires explicit case-author eligibility unrelated to the disease and one shared 30% turn opportunity, at most one fact. Asked case-authored pertinent negatives receive a direct qualified denial, even alongside a hidden-positive hedge; H-2 consistency includes never inventing a symptom absent from the case, whether or not it has an explicit negative. Earlier D-CM18 background freedom is superseded for this route (kept).

## Soft requirements (should / later)

**Should (if the core is stable by Saturday night)**

| # | Requirement | Notes |
|---|---|---|
| S-1 | Personality from **Big Five (OCEAN)**; behaviour derived through a probabilistic mapping with an explicit exaggeration factor; presets (neutral, overanxious, distrustful, stoic minimiser, chatty, impatient, withdrawn) + sliders | Research 10: real effects are small (r ≈ .05–.15), so we exaggerate on purpose and say so |
| S-2 | Persona **turn-taking**: backchannels ("mhm") while the student talks, talking over short interruptions, hesitation | Not built into frameworks; ours to build (research 06) |
| S-3 | **Tangents**: unrelated topics at a per-persona rate, never medical | Conversational noise |
| S-4 | **Honest errors** (misremembered medication) and **contradictions** (onset), each with a resolving trigger | Three kinds of untruth |
| S-5 | **Comorbidity** (e.g. hypertension) and one **red-herring** symptom from a harmless condition | Max one each in the MVP |
| S-6 | **Ideas, concerns, expectations** (ICE) with unlock conditions (e.g. a hidden fear revealed after empathy) | Research 01/02 |
| S-7 | **Debrief**: checklist against a guideline-based reference path, item by item with quotes; lies caught, ICE elicited; no overall grade | Research 04: LLMs agree with raters per item, not globally *Prototype (D-MN4): an end-of-session score card with two separate scores (medical history, communication), evidence per point, no combined grade ([architecture §0b](architecture.md#0b-prototype-deviations-2026-11-28) P27); the checklist debrief stays #22.* |
| S-8 | **Imaging** from a small hand-checked image bank (4–8 real images with findings), report derived from the image | Research 08; no AI-generated images *Prototype (D-LM4 / D-CM53): reduced bank of six real Commons images (five normal studies, one case image), each AI-checked under D-CM67 instead of hand-checked; web display pending (#133); [architecture §0b](architecture.md#0b-prototype-deviations-2026-11-28) P22, P29.* |
| S-9 | **Case generation pipeline**: rule skeleton for numbers → frontier LLM narrates (guideline section in context) → medical LLM reviews → human sign-off | Research 03/05 |
| S-10 | **Case sampling from statistics**: presenting complaint from visit-reason data (US NHAMCS/NAMCS, labelled), comorbidities from prevalence, persona from Nemotron-Personas-Germany weighted by how likely the complaint is for them | Research 03/09/12 |
| S-11 | **Bias check** for the pitch: generated persona distribution vs. target (chi-square), demographic swap test on one case | Research 07 |
| S-12 | **Persona distinctness test**: blind judge guesses which persona produced a transcript | Research 01 |
| S-13 | Stylised **2D face** driven by emotion tags | Research 06; no added latency |
| S-14 | Specialty and training-level selection | — |

**Later / pitch only**

Multi-visit disease progression · live-generated avatar (phase 2) · semantic search over guidelines (optional module) ·
improvisation classifier (labels invented details) · bias-test cases (atypical presentation in an unexpected group;
"shows anchoring", not "reduces bias") · representation boost for under-represented groups · case difficulty
(diagnostic, communicative, information depth) · disease library · teacher case creator · German version ·
Synthea / disease-prediction models (Delphi-2M) · process mining of the student path · FHIR export.

---

## Open points

- **Team-decision list (earlier open list, kept):** voice pipeline (OD-1), disclosure strategy (OD-5), embodiment (OD-6), case format/validation (OD-7, recommendation Zod), evaluation (OD-8), repo layout (OD-9). **Current status:** voice D-CM2/3/14; disclosure D-CM15/16/18; embodiment D-CM22; layout D-CM5 are decided. JSON/TypeScript is the current format; ~~full Zod case validation is selected/planned under CONTRACTS §1 / #1 S1.1a, not implemented yet~~ → Zod MVP shape plus semantic validation is implemented on repository load under #1 S1.1a ([architecture K5](architecture.md#k5--case-file-store)); ~~schema agreement remains #8 / CONTRACTS §1 v0.2.4 DRAFT~~ *(superseded by D-MN2, kept: §1 is AGREED, see CONTRACTS §1)*. Evaluation design remains deferred to #36 and #11. See the [decision register](../build/decision-register.md).
- **Demo case** not decided (stable angina is the working example).
- **Focus** (a–d above) not decided. *→ prototype: focuses on (a) persona realism and (b) patient-history realism with lies caught live ([architecture §0b](architecture.md#0b-prototype-deviations-2026-11-28)).*
- **Other API keys (earlier question, kept):** the cascade recommendation needs speech-to-text and text-to-speech vendors besides OpenAI. Are they allowed, and who pays (T-S11)? *→ superseded for the prototype by D-CM3: OpenAI-only STT/TTS/LLM; additional providers remain separate later tasks. Every paid run still needs the human's yes under D-MN1.*
- **To confirm:** where the line between medical and non-medical life details runs. Proposal: smoking, alcohol, drugs, exposures, travel, family history, stress, sleep and sexual history are medical, so they're never improvised.

- **Numbering:** `OD-#` above are `coordination/DECISIONS.md` numbers; the `OD-#` in `architecture.md` §7 are architecture-level and numbered separately.
- **Case-file open points** (from the former `case-file-schema.md`): see "Case file open points" at the end of the full catalogue below.

---

## VIP – Virtual Interview Patient · Requirements & Open Questions: detailed requirements and questions (full catalogue)

The summary above uses the H-/S- IDs. This catalogue keeps the **original IDs** (A·, B·, C-…, D·, E·, F·, G·, H·, Q-…, R·) so that cross-references from `architecture.md`, `research/` and the case schema still resolve. Case-file feature requirements are consolidated in `architecture.md` §3.1.4.

HackaTUM 2026 · Avelios challenge · brainstorming phase (2026-11-27)

This file only collects requirements, decisions and open questions; it contains no solutions.
Earlier solution ideas are parked in `ideas-backlog.md` and are not decided.

---

### 0. Challenge constraints (from Avelios)

| ID | Constraint |
|---|---|
| C1 | Virtual patient that students can **talk** to (history taking, breaking bad news) |
| C2 | Patient has a medical background story, a distinct personality, and a natural conversation flow |
| C3 | Patients use lay language and don't reveal everything up front |
| C4 | Judging: **naturalness** (fast, stays in character) · **medical consistency** (no invented or contradictory facts) · **personality** (same disease, different feel) · **live demo that works** |
| C5 | Avelios' advice: pick one direction and go deep; a focused, polished solution beats a broad one |
| C6 | Deadline: **submission Sun 2026-11-29 10:00** (table pitches from 10:15, finals from 14:00; per team repo CLAUDE.md) |

### 1. Requirements

#### A · Conversation

| ID | Requirement | Status / note |
|---|---|---|
| A1 | Emotions in the patient's voice | |
| A2 | Patient follows its persona consistently | |
| A3 | Real conversation, including interruptions | |
| A4 | Conversational noise: the patient talks about unrelated things (tangents) | decided: tangents only, no background audio |
| A5 | The amount of conversational noise can be set per persona | |
| A7 | **Improvisation policy:** the patient may invent harmless, non-medical details (e.g. the dog's name, hobbies, small talk) to feel alive, but keeps strictly to the case file for everything medical | decided 2026-11-28; Q-A4 |
| A7a | A **classifier** labels every invented (improvised) detail: harmless non-medical vs. clinically relevant (social-history risk factor, symptom hint, emotional/psychological hint, contradiction with the case file) | decided: **later build phase** (not in the first version; prompt rule only until then); Q-A5 |
| A6 | In some cases, patients lie about symptoms or report contradictory symptoms | see Q-A2, Q-X1 |
| A6a | Distinguish kinds of untrue or confusing statements: **deliberate lie** (knows the truth, hides or bends it) · **honest incorrect fact** (misremembers, wrong lay belief) · **contradiction** (two statements that don't fit together, deliberate or from bad recall) | Earlier interpretation to confirm (kept); → decided in Q-A2/Q-A3: three kinds, scored separately. |

#### B · Clinical simulation

| ID | Requirement | Status / note |
|---|---|---|
| B1 | Simulated results of lab tests | see Q-B1 |
| B2 | Simulated results of radiology | |
| B3 | Simulated results of other diagnostic methods | which ones? Q-B2 |
| B4 | Simulated physical examination of the patient | decided: clickable body map |
| B5 | Through the exam, the student can ask about pain (how, where) | |
| B6 | Patient history, which real doctors take into account | see Q-B3 |
| B7 | Disease develops over a longer time | decided: across several visits; see Q-B4 |
| B8 | Patients can have **multiple illnesses** at once (comorbidities, e.g. diabetes plus the presenting complaint) | Earlier interpretation to confirm (kept); → MVP count decided in Q-B5 (at most one each); scoring/hidden-second-diagnosis remainder is deferred to #22. |
| B9 | Patients mention **unrelated symptoms** (from another, harmless condition) that the student must separate from the relevant ones (red herrings) | Earlier interpretation to confirm (kept); → MVP count decided in Q-B5 (at most one each); scoring/hidden-second-diagnosis remainder is deferred to #22. |

#### C · Cases and personas

| ID | Requirement | Status / note |
|---|---|---|
| C-1 | Student can set the medical area | decided: both specialty and training level |
| C-2 | Personas are generated (from datasets, if suitable ones exist) | research item R1, R2 |
| C-3 | Personas follow real-world distributions of demographic features | **decided: use Nemotron-Personas-Germany** (HF release, CC BY 4.0, Zensus 2022-grounded) for demographics; OCEAN sampled separately (C-15) |
| C-4 | Cases follow real-world distributions of illnesses | R3; Q-C1, Q-X2 |
| C-5 | What patients say for each symptom is generated from medical guidelines (Leitlinien) and textbook data | R5 |
| C-6 | Semantic search over guidelines is an **optional second-phase module**. First version: the relevant guideline section goes into the case generator's context directly (long context). Second phase: a pluggable retrieval module (e.g. BM25 + bge-m3 hybrid, research 04) behind the same interface | decided 2026-11-28 |
| C-7 | Personas are realistic, with defined tunable parameters | R4 |
| C-8 | Case difficulty is defined | R6 |
| C-9 | ~~Patient histories created from public databases~~ → **reduced:** public data is used only as **statistics** (frequencies, co-occurrence); histories are generated from the rule skeleton + LLM. Record-level databases (MIMIC, eICU) need 1–2 weeks of credentialing | decided 2026-11-28 (research 03) |
| C-10 | Case creation runs **automatically** | decided (for now); Q-C3 |
| C-11 | Inputs to case creation: guidelines (Leitlinien), demographic features, and frequency of specific diseases | R3, R5 |
| C-12 | Disease frequency is correlated with demographic **and socio-economic** features | R3, R11; Q-C4, Q-C5 |
| C-13 | Hard rules exclude impossible combinations (e.g. sex-specific diseases) | Q-C6, Q-C7 |
| C-14 | Case selection layers: real-world base frequency → specialty/level filter → hard rules | decided; no extra training weight selected, see Q-X2 |
| C-14a | Case sampling revised after the research review (`research/00-review.md` M1–M3): (1) the **presenting complaint** comes from statistics on **reasons for visiting a doctor per care setting**, not from how common a disease is; (2) **disease prevalence** feeds the patient's **other existing conditions** (B8); (3) socio-economic adjustments are **renormalised** so overall frequencies stay correct; (4) personas are drawn from Nemotron-Personas-Germany with **weights by how likely the presenting complaint is for them** (disease first, persona weighted) | decided 2026-11-28; sources R28 |
| C-15 | Personality is modelled with the **Big Five (OCEAN)** as the scientific core; concrete behaviour is derived through a **probabilistic mapping** with an explicit exaggeration factor for teaching (research 10). OCEAN is **sampled by us** as T-scores N(50, 10) clipped 20–80, the same method NVIDIA uses, independent of demographics (H3); no "German norms" claim | decided; mapping table: research 10 |
| C-16 | Case files and personas are built on the **GMA Rollenskript-Template v3.4** (German-speaking standard for human simulated-patient role scripts; CC BY 4.0, Peters et al. 2026, DOI 10.3205/zma001812), adapted for an AI patient: actor-only parts (casting, safety stop word, trainer notes, exam logistics) are dropped; credit is given in README and pitch | decided 2026-11-28 |

#### D · Evaluation

| ID | Requirement | Status / note |
|---|---|---|
| D1 | Students are judged against textbook diagnostic paths | R7 |
| D2 | Requires a structured representation of the diagnostic path the student takes | R7 |
| D3 | Feedback for the student is **optional**, but useful | priority: nice-to-have |
| D4 | Feedback is produced by evaluating the path the student takes and comparing it with the guidelines (Leitlinien) | builds on D1, D2 |
| D5 | Feedback timing | Earlier open question (kept); → decided in Q-D1: feedback only after the encounter. |

#### G · Evaluation of the system itself

| ID | Requirement | Status / note |
|---|---|---|
| G1 | The VIP system itself is evaluated: how realistic, consistent and in-character the virtual patient is | Q-G1 – Q-G3 |
| G2 | Real videos or recordings of simulated-patient sessions, and public doctor–patient dialogue datasets (e.g. ACI-Bench, MTS-Dialog, PriMock57, the French OSCE set), used as **evaluation reference** | decided: evaluation use only, no training; R13; Q-G4 |
| G3 | Learn from how real simulated-patient actors are trained and prepared for their sessions | R14; Q-G5 |
| G4 | **Consistency test suite:** scripted student conversations (incl. leak probes) replayed against each version; reports % of patient statements supported by the case file, contradictions, leaks, persona distinctness; produces the numbers for the pitch | decided 2026-11-28 (research 01, 05) |

#### H · Bias and fairness

| ID | Requirement | Status / note |
|---|---|---|
| H1 | The system must not replicate harmful biases: in case generation, persona behaviour, the role-play model's portrayal, and evaluation | R24; Q-H1 – Q-H5 |
| H2 | Groups that are rare in the statistics or underrepresented in textbooks appear more often than their real-world frequency. Framed as **equal exposure** (students can't learn what they never see), shown as a visible, tunable "representation boost", **not** as a proven learning effect (research 07) | decided |
| H3 | Demographic and socio-economic features may influence disease frequency, but not honesty, lying, drug use or cooperativeness | tentatively decided (Q-H2) |
| H4 | "Test the student's biases" (atypical presentation in an unexpected group) is an input parameter of case generation. Framed as **"shows when the student anchors on a stereotype"**, **not** "reduces bias" (research 07) | decided |

#### E · Embodiment

| ID | Requirement | Status / note |
|---|---|---|
| E1 | Avatar: **phase 1** voice only (optionally a stylised 2D face driven by emotion tags); **phase 2** a **live-generated avatar** (real-time talking-head video fed by our own TTS audio, e.g. Simli or HeyGen LiveAvatar Lite; research 06) | decided 2026-11-28; R8 |

#### F · Non-functional

| ID | Requirement | Status / note |
|---|---|---|
| F1 | Language | decided: English for now |
| F2 | Voice stack | decided: cloud APIs |
| F3 | Medical-specific LLMs are considered as foundation models | R9; Q-F1, Q-F2 |
| F4 | **Case generation: a frontier general model generates cases; a medical LLM (different model family, e.g. MedGemma 27B on the H100) reviews them** | decided 2026-11-28 (rephrased after research 05: frontier models beat medical LLMs; medical LLMs fit as independent reviewers) |
| F5 | ~~Fine-tuning models~~ | **decided: no fine-tuning** (research 02, 05) |
| F6 | **Multi-model pipeline:** separate models for different parts; case generation (medical LLM) is separate from live role-play (an extra model) | decided; Q-F9, Q-F10 |
| F7 | **Modular, extensible architecture:** each pipeline part (data sources, guideline source, case generator, reviewer, Director, Speaker, speech-to-text, text-to-speech, checker, evaluator) sits behind a narrow interface, so implementations can be swapped or added without changing the rest (e.g. long-context → semantic search, another voice vendor, another statistics source) | decided 2026-11-28 |
| F8 | **Speed target:** the patient starts speaking within **~1.3 s** after the student finishes (time to first audio), measured on the demo network | decided 2026-11-28 (research 06 estimate 0.8–1.3 s) *Revised by D-CM17 (see H-10): p50 <= 2.0 s rules / <= 2.5 s brain; 1.3 s stretch.* |
| F9 | **Privacy of student voice data:** student audio and transcripts are processed with privacy in mind (GDPR); prefer vendors with EU data residency and no training on our data; no recordings kept without consent | decided 2026-11-28; R30 |

### 2. Decisions so far

| Topic | Decision |
|---|---|
| Conversational noise | patient tangents only |
| Disease progression | across several visits |
| Physical exam | clickable body map |
| Medical area | specialty and training level |
| Language | English (for now) |
| Voice stack | cloud APIs |
| Feedback | optional; based on comparing the student's path with the guidelines |
| Case creation | automated from guidelines, demographics and disease frequency (correlated with demographic and socio-economic features), plus hard rules |
| Medical LLM role | reviews generated cases (F4); generation by a frontier general model |
| Case generation pipeline | disease and demographics are drawn from real-world statistics; the medical LLM then fills in the case details |
| Model split | medical LLM for case generation; a separate model for live role-play |
| Case selection layers | real-world base → specialty/level filter → hard rules |
| Bias (tentative) | over-represent rare and underrepresented groups (H2); demographics affect disease frequency only, not behaviour (H3); "test student bias" is a generation parameter (H4) |
| Fine-tuning | none; public dialogue datasets are used for evaluation only |
| Personality model | Big Five (OCEAN) as core; behaviour derived from it |
| Improvisation | creative on non-medical details, closed world (case file only) on medical ones |
| Case file standard | GMA role-script template v3.4, adapted for AI (C-16) |
| Case sampling | presenting complaint from visit-reason statistics per setting; prevalence feeds comorbidities; SES renormalised; persona drawn with importance weights (C-14a) |
| Avatar | phase 1 voice (+ optional 2D face); phase 2 live-generated avatar |
| Persona source | Nemotron-Personas-Germany (HF) for demographics; OCEAN sampled by us N(50,10) |
| Population data | US data acceptable where German data isn't free, labelled |
| Non-functional | speed ≤ ~1.3 s to first audio (F8) *(prototype: p50 <= 2.0 s rules / <= 2.5 s llm, D-CM17 / H-10; 1.3 s = stretch)*; voice-data privacy (F9); consistency test suite (G4) |

### 3. Research questions

Status and key findings: see **3b** below. Full reports are in `research/` (index: `research/README.md`).

| ID | Question |
|---|---|
| R1 | Are there datasets for generating patient personas? |
| R2 | Are there special models or research methods for persona creation? |
| R3 | Which sources give real-world distributions of illnesses and demographics (and for which population)? |
| R4 | How do you build realistic personas, and which parameters or features should be tunable? |
| R5 | How do you get patient-language symptom descriptions from guidelines and textbooks, and how do you search guidelines semantically? |
| R6 | How is the difficulty of a case defined? |
| R7 | How do you represent textbook diagnostic paths, and the student's actual path, so they can be compared? |
| R8 | How much value do an avatar and facial expressions add to realism and learning? |
| R9 | Which medical-specific LLMs exist, and are they suitable foundation models (quality, latency, licence, hosting)? |
| R11 | Which sources give disease frequency broken down by demographic and socio-economic features, and do they give joint distributions or only separate ones? |
| R12 | Fine-tuning for role-play: are there existing role-play or patient-simulation fine-tunes, suitable training data, and evidence that fine-tuning beats prompting for staying in character? |
| R13 | Are there real videos, recordings or transcripts of simulated-patient sessions (OSCE, history taking, breaking bad news)? Access and licence? |
| R14 | How are real simulated-patient actors trained: role scripts, how they decide what to reveal, standardisation, emotional portrayal, giving feedback? |
| R15 | How are virtual or simulated patients evaluated in research (metrics, rating scales, study designs)? |
| R16 | Which parts of the problem are already solved by existing AI models, products or research, and which are still open? |
| R17 | Which models and research fields would help us, and which research directions are most promising? (Starting map in section 5.) |
| R18 | **LLM simulated patients:** what do AgentClinic, PatientSim and similar work (plus commercial products) already solve, how do they work, and what's left open for us? |
| R19 | **Computer-interpretable guidelines plus process mining:** can guidelines be turned into executable diagnostic paths (GLIF, PROforma, CQL / FHIR Clinical Practice Guidelines), and can conformance checking compare a student's path with them? |
| R20 | **User simulation and strategic disclosure:** what does dialogue-systems and LLM-agent research say about simulating users who reveal information only when asked the right way, or who deceive? |
| R21 | **Synthetic health records plus epidemiology:** which generators and data sources produce patients matching real-world disease, demographic and socio-economic distributions (ideally for Germany)? |
| R22 | **Full-duplex dialogue and emotional voice:** which models and services handle natural turn-taking, interruptions in both directions, backchannels and emotional speech, and how fast are they? |
| R23 | **Disease prediction models for case generation:** can risk or disease prediction models (e.g. cardiovascular risk scores, comorbidity and multimorbidity prediction, EHR foundation models that predict future diagnoses) give realistic probabilities of disease given demographics, socio-economics and history, and so serve as a sampling layer? Which are open, and valid for Germany? |
| R24 | **Bias:** which biases are known in medical LLMs, synthetic patient data, guidelines and textbooks (e.g. presentations described mainly for men), and in simulated-patient portrayal? How are they audited and reduced? |
| R25 | **Real epidemiology vs. stereotype:** how do you tell which demographic–disease links in the data are real epidemiology and which encode bias, and who should decide (from Q-H1)? |
| R26 | **Bias auditing:** how do you check generated cases and conversations for bias (statistics on generated personas, review by people, LLM checks) (from Q-H6)? |
| R27 | **Imaging (MRI, CT, X-ray, ultrasound) shown to the student:** which open image datasets match common diagnoses, under which licences (e.g. TCIA, OpenNeuro, BraTS, fastMRI, NIH ChestX-ray14, Radiopaedia)? How do existing virtual-patient products display imaging? Are generated medical images (diffusion models) accurate enough, or too risky? |
| R28 | **Reason-for-encounter case mix:** which sources give the distribution of presenting complaints and visit reasons per care setting (GP, ED, hospital) in Germany (e.g. CONTENT project, SESAM)? Prevalence ≠ case mix (review M1). |
| R29 | **OCEAN → patient behaviour:** which research links Big Five traits to symptom reporting, disclosure, trust and adherence (e.g. neuroticism ↔ symptom reporting, conscientiousness ↔ adherence)? Supports Q-C9. |
| R30 | **Privacy of student voice data:** GDPR implications of sending audio to US cloud speech services; which vendors offer EU data residency? |
| R10 | Which public databases of patient histories exist, what are their access conditions (licence, credentialing time), and can they be used this weekend? |

### 3b. Research results (2026-11-28, summarised from the subagent reports; not independently verified)

| R | Status | Key finding (→ consequence) | Report |
|---|---|---|---|
| R1 | answered | Nemotron-Personas-Germany (CC BY 4.0, 1M census-grounded personas, no health fields) → use as the demographic skeleton. PersonaHub: don't use. No German patient-persona dataset. | 02 |
| R2 | answered | PatientSim persona axes; population-aligned Big Five sampling exists (pitch). | 02 |
| R3 / R11 | answered | No free **joint** German disease × age × sex × socio-economic data. Free: age × sex rates (Destatis, Zi, GBD) plus socio-economic relative risks (RKI). US NHANES, BRFSS, MEPS are joint and free → weekend: base rate × socio-economic multiplier (an independence assumption, to disclose). | 03 |
| R4 | answered | 10 tunable parameters proposed. Decided: Big Five core (C-15). | 02 |
| R5 | answered | No reusable German lay-language resource → LLM-generated lay phrasings per symptom, stored in the case file, plus a jargon ban list. | 04 |
| R6 | partly | No validated difficulty taxonomy → diagnostic + communicative + information depth, each scored 0–3 (own proposal). | 02 |
| R7 / R19 | answered | Machine-readable guideline formats (GLIF, CQL…) are too heavy → weighted checklist (essential / expected / optional / harmful plus "after" constraints). Process mining: weak fit (order mostly irrelevant). | 04 |
| R8 | answered | No study isolates face vs. voice for history taking → voice first; a stylised 2D face driven by emotion tags as a stretch goal. | 06 |
| R9 | answered | Frontier general models beat medical-specific ones → medical LLMs (MedGemma, Baichuan-M3) fit as **reviewers**; earlier conflict with F4 (kept), resolved by the decided F4 division: frontier generates, medical LLM reviews. | 05 |
| R10 | answered | MIMIC-IV and eICU need 1–2 weeks of credentialing, and the data-use terms reportedly bar cloud LLMs → C-9 not achievable this weekend. | 03 |
| R12 | closed | Decided: no fine-tuning; datasets for evaluation only. | 02, 05 |
| R13 | answered | Few open recordings (Fareez, PriMock57, French OSCE set CC BY); no open breaking-bad-news or German ones → Münster contact. | 01 |
| R14 | answered | **GMA Rollenskript-Template (CC BY 4.0)**: four speaking-motivation levels per fact, OCEAN, inner monologue, lay theory → basis of the case-file schema. | 01 |
| R15 | answered | No validated realism scale for LLM patients → MaSP adapted, consistency regression, blinded persona-distinctness test, A/B vs. human transcripts. | 01 |
| R16 | answered | Core idea already published (AgentClinic, PatientSim, EasyMED, MedConceal) → our edge: voice, speed, distinct personalities, **deliberate lying with an audit trail**, multiple visits. | 01 |
| R17 | answered | Model per pipeline part: see the table in report 05. | 05 |
| R18 | answered | Copy: disclosure decided separately from wording (EasyMED, MedConceal), a separate results server (AgentClinic), entailment-based consistency check (PatientSim). | 01 |
| R20 | answered | No prior LLM patient lies on purpose → differentiator. Persona drift starts after ~8 turns → re-inject the persona and state every turn. | 02 |
| R21 | answered | Synthea's `de` config reuses Finnish demographics, and socio-economic status barely matters in it; 1–3 disease modules are feasible. LLM-generated records: 45–60% inconsistent → rule skeleton plus LLM narration plus auditor. | 03 |
| R22 | answered | Cascade on LiveKit or Pipecat (Deepgram, own LLM, ElevenLabs or Cartesia), ~0.8–1.3 s. Speech-to-speech: role confusion in a study. Hume reportedly shut down. The patient talking over the student must be custom-built. *(Prototype: OpenAI-only cascade (D-CM3); no Hume track; ElevenLabs dropped (D-MN3); S2S only as experimental pipeline A, not the demo pipeline.)* | 06 |
| R23 | answered | Delphi-2M fits best but is UK-only with gated weights → pitch only. SCORE2, QRISK3, FINDRISC for consistent risk factors. | 03 |
| R24 | answered | LLMs exaggerate demographic patterns (sarcoidosis 97% Black; generated patients up to 93% male) → demographics sampled in code; no dialect or accent markers. | 07 |
| R25 | partly | Proposed rule: allow anatomical or biological and named-exposure links, never race as a cause, never behaviour from demographics; a link table with reviewer (needs clinician review). | 07 |
| R26 | answered | Demo-feasible: chi-square check of the persona distribution, counterfactual demographic swap, a human checklist. | 07 |
| R27 | answered | Hand-picked **image bank** (4–8 real images with sidecar JSON: diagnosis, findings, source, licence); chest X-rays from Wikimedia Commons or NIH ChestX-ray14 (check each by hand); fractures (FracAtlas), paediatric appendicitis ultrasound open; stroke/CT/MRI: report text only. **No AI-generated images** (don't reliably match findings). Plain image + report in the browser. | 08 |
| R28 | answered | No free German reason-for-visit table by age/sex. **US: NHAMCS 2022 (ED) and NAMCS 2019 (office visits)** give reason for visit + diagnosis by age and sex → L1 and P(diagnosis \| complaint); add a "symptom only, no disease" outcome. Australian BEACH reports as second proxy. | 09 |
| R29 | answered | Big Five effects on health behaviour are real but small (r ≈ .05–.15; strongest: neuroticism → symptom reporting, conscientiousness → adherence r = .15, extraversion → talkativeness). **Probabilistic mapping** with session-frozen levels and an explicit **exaggeration (gain) factor** for teaching; 15 behaviour parameters, many marked "design heuristic"; presets: neutral, overanxious, distrustful, stoic minimiser, chatty, impatient (+ withdrawn). | 10 |
| R30 | answered | Voice/transcripts are personal data (biometric only if used to identify). EU–US DPF valid (appeal pending). EU options: Deepgram EU endpoint + training opt-out, AssemblyAI Dublin; ElevenLabs EU/zero-retention Enterprise-only; Anthropic EU via Bedrock/Vertex. **Demo:** team voices or scripts, EU STT endpoint, nothing stored. **ElevenLabs tag passthrough with a custom LLM: undocumented → test first**; `eleven_v3` fails on LiveKit's multi-context WebSocket. | 11 |
| ~~Q-C11~~ | Answered (research 12): HF release has no Big Five → sample OCEAN ourselves. |
| ~~Q-F6~~ | Answered (research 12): PriMock57 first, then Fareez; drop NoteChat. |

### 4. Open product questions

#### Decided later (by you)

| ID | Question |
|---|---|
| ~~Q-D1~~ | Decided: feedback only after the encounter. |
| Q-X3 | Demo case: which case anchors the live demo? *(No `D-` entry yet; in practice stable angina, Frank and Linda, D-CM36; [register recheck 2026-11-29](../build/decision-register.md#recheck-2026-11-29-40).)* |
| ~~Q-B1~~ | Decided: diagnostic results appear instantly. |
| ~~Q-T1~~ | Treated as solved (team size and skills not a constraint for planning). |

#### Things I don't fully understand yet

| ID | Question |
|---|---|
| ~~Q-A2~~ | Decided: lies are set **per case** (driven by the case, never by demographics, H3); honest errors and contradictions follow from the persona's recall and confusion settings. |
| ~~Q-A3~~ | Decided: feedback scores each kind separately (lie caught, error clarified, contradiction resolved). |
| ~~Q-B5~~ | Decided for the MVP: at most one comorbidity and one red-herring symptom; comorbidities from prevalence/co-occurrence statistics (C-14a). Whether a second illness can be the hidden main diagnosis: later. |
| Q-A4 | **Medical vs. non-medical boundary:** social history that matters clinically (smoking, alcohol, drugs, job exposures, travel, family history, stress, sexual history) counts as **medical** and must come from the case file. Proposed: improvised details are logged and stay fixed for the rest of the session (and later visits), and must not imply symptoms or risk factors. Agree? **Decided by D-CM38 (2026-11-28): approved as proposed (+ sleep); Stage 1 via prompts + log keywords (#53), classifier Stage 3 (#54). Implementation: [brain](../../packages/engine/src/brain/prompt.ts) and [actor](../../packages/engine/src/speaker/prompt.ts) instructions, observational [topic logs](../../packages/engine/src/speaker/actorMonitor.ts), and [free case-silent replay probes](../../packages/engine/test/speaker/socialHistoryBoundary.test.ts); these deterministic checks do not establish live-model compliance.** |
| Q-A5 | **Improvisation classifier (A7a):** (1) **When does it run?** Before the sentence is spoken (safe, adds delay, only on turns with improvised content) or afterwards (no delay, but a bad detail was already said)? (2) **What happens on a violation?** Block or rewrite the sentence, or only log and flag it? (3) **How does it find invented details?** The Speaker marks them itself, or the classifier compares every claim with the case file? *(D-CM38: no classifier in Stage 1, Stage 3 #54 if logs show invented medical details; [register recheck 2026-11-29](../build/decision-register.md#recheck-2026-11-29-40).)* |
| Q-B2 | **Other diagnostics:** which methods beyond labs and radiology (ECG, ultrasound, endoscopy, pulmonary function…)? *(Prototype: X-ray, MRI, labs, ECG with imaging regions and an image bank, D-CM45 / D-CM50 / D-LM4 / D-CM53; others later, #21; [register recheck 2026-11-29](../build/decision-register.md#recheck-2026-11-29-40).)* |
| ~~Q-B3~~ | Decided for the MVP: the student learns the history only by asking (no records up front). |
| Q-B4 | **Several visits:** can the student prescribe treatment or order things that change the next visit? Is the time between visits fixed or chosen by the student? Does the patient remember the previous visit? |
| ~~Q-C1~~ | Decided: **US data is acceptable** where German data isn't free (e.g. co-occurrence, encounter statistics), labelled as such; demographics from Nemotron-Personas-Germany. |
| Q-U1 | **Users:** only students, or also teachers who create or tune cases (Avelios' "case creator" direction)? *(Partly: tutor-facing case lab, D-CM54; teacher workflow Stage 3, #37; [register recheck 2026-11-29](../build/decision-register.md#recheck-2026-11-29-40).)* |
| ~~Q-E1~~ | Decided (E1): phase 1 voice (+ optional 2D face), phase 2 live-generated avatar. |
| ~~Q-C2~~ | Answered by C-9 (reduced): public records are used only as statistics. |
| ~~Q-C3~~ | Decided for the MVP: automatic generation + medical-LLM review, and a person signs off the demo case. |
| Q-C4 | **Which socio-economic features?** e.g. income, education, occupation, housing, insurance status, migration background. Which matter for the cases? |
| ~~Q-C5~~ | Decided (C-14a): Nemotron-Personas-Germany gives realistic joint demographics; disease is linked via importance weighting; socio-economic factors as a renormalised independent multiplier (disclosed). |
| Q-C6 | **Scope of hard rules:** only sex-specific diseases, or also age (paediatric or geriatric diseases), pregnancy, and anatomy (e.g. no appendicitis after appendectomy)? Who writes and maintains the rules? |
| Q-C7 | **Sex vs. gender:** hard rules depend on anatomy (biological sex). Should personas also have a gender identity, and how do the rules treat that case? |
| ~~Q-F1~~ | **Medical LLMs, which role?** Earlier answer (kept): case generation only; role-play is done by a separate model; evaluation open (Q-F10). **Superseded by F4/R9:** a frontier model generates, a medical LLM reviews, and role-play uses a separate model. Post-encounter feedback is decided in Q-F10; system evaluation remains later in #36. |
| ~~Q-F3~~ | **Division of work in case generation:** earlier answer (kept): disease and demographics are drawn from real-world statistics first, and the medical LLM fills in the details. **Superseded as to model roles by F4/R9:** the frontier model generates the details and the medical LLM reviews them; the sampling-first proposal is retained. |
| ~~Q-F4~~ | Decided: lay phrasings are generated with the case and stored in the case file; the role-play model adapts them to the persona. |

#### Tensions to resolve

| ID | Tension |
|---|---|
| ~~Q-X1~~ | Decided: intended untruths are labelled events, shown in the dev overlay and the debrief. |
| Q-X2 | **Real-world distribution vs. training value.** H2 now adds a weighting layer for underrepresented groups. Should the same layer also give dangerous or "can't-miss" diagnoses extra weight, or do diseases stay at pure real-world frequency? |
| ~~Q-F2~~ | Resolved by F4: medical LLMs only review offline, so latency and hosting conflicts no longer apply. |
| ~~Q-C9~~ | Answered by research 10: probabilistic mapping table (15 parameters, evidence-graded). |
| ~~Q-C10~~ | Decided: offer presets (neutral, overanxious, distrustful, stoic minimiser, chatty, impatient, withdrawn) **and** the five sliders (research 10). |
| ~~Q-C11~~ | **Nemotron Big Five check (original question, kept):** does the *German* Extended release have the five OCEAN fields, is it downloadable (NGC vs. HF), and are the scores sampled independently of demographics (needed for H3)? **Answered for the current approach by research 12:** HF has no Big Five; sample OCEAN ourselves. Extended-release fields/licence remain unverified and are not a current dependency. |
| ~~Q-F6~~ | **Evaluation datasets (original question, kept):** licences of ACI-Bench, MTS-Dialog, PriMock57, Fareez and the French OSCE set for evaluation use? Which ones match our demo case? **Answered by research 12:** PriMock57 first, Fareez next; retain attribution and restricted-access caveats in its licence table; no NoteChat. |
| ~~Q-F9~~ | **Hand-off between models (original question, kept):** what exactly does the case generator give the role-play model (structured case file, free text, both)? This is also what keeps the patient medically consistent. **→ decided in D-CM15 (4), D-CM16 (3), CONTRACTS §5:** the engine builds `SpeakerContext`; the Speaker never receives the full case. D-CM25 qualifies experimental pipeline A: only its instructions are limited to `speakerPrompt`; student audio and earlier model replies remain in the realtime conversation. |
| ~~Q-F10~~ | Decided: a frontier reasoning model writes the feedback after the encounter; the voice is a cascade (speech-to-text → our role-play LLM → text-to-speech). |
| Q-G1 | **Who evaluates the system?** Med students, simulated-patient trainers (Münster contact), Avelios mentors, automated LLM judges, or a mix? |
| Q-G2 | **Against what?** Avelios' judging criteria (naturalness, consistency, personality), real simulated-patient sessions (G2), or a research rating scale (R15)? |
| Q-G3 | **When?** Only a demo-day check this weekend, or a repeatable test setup (e.g. scripted student conversations replayed against each new version)? |
| ~~Q-G4~~ | Decided: videos and datasets are evaluation reference only, not training data. Still open: privacy and consent for any real recordings (e.g. via the Münster contact). |
| Q-G5 | **Münster contact:** could your teammate's mother share actor role scripts, training material, or describe how actors are briefed? That's first-hand data for G3 and for persona design (C-7). |
| Q-C8 | **Role of disease prediction models:** do they replace or refine the real-world base frequency layer (C-14), e.g. prevalence first and then prediction adjusts for the individual persona? Or do they generate comorbidities and disease progression (B7)? |
| ~~Q-H1~~ | Moved to research question R25. |
| ~~Q-H2~~ | Tentatively decided → H3. Still open: does the same apply to origin, dialect, age and gender in every case? |
| ~~Q-H3~~ | Decided: no dialect or accent markers; personality shows through traits, not group markers; TTS voice chosen neutrally (research 07). |
| ~~Q-H4~~ | Tentatively decided → H2. |
| ~~Q-H5~~ | Tentatively decided → H4. |
| ~~Q-H6~~ | Moved to research question R26. |
| Q-X4 | **Scope vs. focus.** All components are designed; for the demo we must choose which **core** to make excellent. Focus options: (a) persona realism, (b) patient-history realism, (c) case generation from statistics, (d) adherence to medical guidelines. See the focus analysis in `architecture.md` §6a. |

### 5. Research map (starting points, not verified)

Starting points from memory for R16/R17, to be checked. The maturity column is a **guess** to test, not a finding.

| Area (requirements) | Research fields / keywords | Known examples to look at | Guessed maturity |
|---|---|---|---|
| Voice, emotion, interruptions (A1, A3) | full-duplex spoken dialogue, turn-taking prediction, backchannelling, expressive / emotional TTS, speech emotion recognition (the student's tone) | realtime speech-to-speech APIs, Moshi (full-duplex research model), LiveKit / Pipecat | speech-to-text and TTS: mostly solved · emotion control: good · natural interruptions in both directions: partly open |
| Persona following and role-play (A2, A4, F5) | LLM role-play and character consistency (persona drift), role-play benchmarks, persona-conditioned generation, **user simulation** from dialogue-systems research | RoleLLM, CharacterEval (benchmarks) | short conversations: largely solved with prompting · staying consistent over long talks: partly open |
| Lying and contradictions (A6) | deception modelling in LLM agents, theory of mind, strategic information disclosure | AgentClinic patient biases | open, little direct work known |
| LLM simulated patients (whole system) | LLM standardised patients, virtual patients in medical education, OSCE simulation | AgentClinic, PatientSim (research); commercial: Body Interact, Oxford Medical Simulation (verify) | active research field; overlaps most with our goal → check what they already solved |
| Medical knowledge and case generation (C-5, F4) | medical LLMs, differential-diagnosis models, clinical vignette generation | MedGemma, Meditron, OpenBioLLM (verify), DDXPlus | medical Q&A: strong · generating consistent cases: partly solved |
| Disease prediction for sampling (C-12, C-14, B7) | clinical risk prediction, multimorbidity modelling, EHR foundation models, survival / time-to-event models | cardiovascular risk scores (e.g. SCORE2, QRISK; verify), EHR models that predict next diagnoses | risk scores: established · use as a case generator: open |
| Synthetic patients and distributions (C-3, C-4, C-9, C-12) | synthetic EHR generation (GANs, diffusion, LLMs), epidemiology / burden of disease, health microsimulation, privacy-preserving synthetic data | Synthea, medGAN, GBD / IHME data | US-style synthetic records: solved (Synthea) · German joint socio-economic distributions: open |
| Disease progression (B7) | disease progression modelling, clinical state machines, microsimulation | Synthea disease modules | solved for common diseases (rule-based) |
| Guidelines as structure (C-6, D1) | **computer-interpretable guidelines**, clinical pathway modelling, medical retrieval-augmented generation | GLIF, PROforma, Arden Syntax, HL7 CQL / FHIR Clinical Practice Guidelines | formats exist · turning German guidelines into them automatically: open |
| Student path vs guidelines (D1, D2, D4) | **process mining / conformance checking in healthcare**, clinical-reasoning assessment (key-features, script concordance), OSCE scoring | pm4py (process-mining library) | methods exist · applying them to interview transcripts: open |
| Communication assessment (D4) | analysis of doctor–patient communication, empathy detection | Calgary-Cambridge guide, Roter Interaction Analysis System (RIAS), SPIKES | frameworks exist · automated scoring: partly solved |
| Lay language (C-5) | consumer health vocabulary, health literacy, medical text simplification | Consumer Health Vocabulary (CHV) | English: partly solved · German: unknown |
| Avatar (E1) | embodied conversational agents, virtual humans, talking-head generation, nonverbal behaviour generation, uncanny valley | USC ICT virtual humans, audio-driven face animation | technically possible · learning value: unclear (R8) |
| Evaluating the system (G1–G3) | LLM-as-judge, user-simulation evaluation, medical-education outcome models (Kirkpatrick levels), simulated-patient actor training literature | — | methods exist · validated patient-realism scale for LLMs: unknown (R15) |

**Promising directions (my guess, to discuss):**
1. **LLM simulated patients** (AgentClinic, PatientSim and similar): closest to our goal; shows what's already done.
2. **Computer-interpretable guidelines plus process mining:** an unusual angle for D1/D2/D4 that most teams probably won't have.
3. **User simulation and strategic disclosure:** the theory behind "reveals only when asked right" and lying.
4. **Synthetic EHR plus epidemiology:** the basis for C-3/C-4/C-12.
5. **Full-duplex dialogue and emotional TTS:** what the judges score as naturalness.
6. **Disease prediction and risk models** (risk scores, multimorbidity models, EHR foundation models): realistic disease probabilities per persona, as a sampling layer on top of real-world frequency (R23, Q-C8).
7. **Bias and fairness in medical AI and synthetic data:** auditing methods, known biases in medical LLMs and guidelines, fair synthetic data generation (R24).

### Case file open points (from the former `case-file-schema.md` §6)

- **Earlier confirmation list (kept; partly superseded):** three kinds of untruth (A6a), comorbidities (B8), red herrings (B9), medical/non-medical boundary (Q-A4). Q-A2/Q-A3 decide the kinds and separate scoring; Q-B5 decides at most one comorbidity and one red herring for the MVP. ~~Only the finer medical/non-medical boundary and remaining Q-B5 scoring/hidden-diagnosis questions await a human answer;~~ D-CM38 settles Q-A4; the remaining Q-B5 scoring/hidden-diagnosis questions still await a human answer; see the [decision register](../build/decision-register.md). The structure already supports them.
- **Disease library (proposed K18):** if accepted, `conditions` and parts of `facts`, `exam` and `diagnostics` would be instantiated from library entries, and the case file would keep a `library_ref`. *Its first piece is K3's disease template ([T-CM17, #25](https://github.com/mauricioneubecker-star/HackaTUM_Simulating_Student/issues/25)): built as a reusable, sourced library entry, not tied to one case; adopting K18 (case files instantiated from entries, `library_ref`) needs a `D-` entry first (case file format, CONTRACTS §1).*
- **Reference path:** separate file (as now) or embedded in `evaluation`?
- ~~**Validation format**~~ → **decided: JSON files typed by TypeScript interfaces** (JSON Schema deleted). Earlier note: the structure was defined in a **JSON Schema** (language-neutral, also usable as the structured-output schema for the generator LLM) and every generated case is validated against it in the reviewer (K4) with a standard validator library.
- **Size:** the GMA template warns against over-long scripts. Keep the Speaker's cached block short (≈ 1–2k tokens).
  - *Note:* ~~the validation-format point is superseded as to the target: full runtime validation with Zod is selected/planned per the OD-7 recommendation (`coordination/DECISIONS.md`, D-CM1, #1 S1.1a). Current `FileCaseRepository` loads JSON with minimal shape checks, not a full Zod case schema~~ → **Implementation update (2026-11-28, #1 S1.1a):** [FileCaseRepository](../../packages/engine/src/cases/repository.ts) calls [validateCase](../../packages/engine/src/cases/validate.ts) for [Zod MVP shape checks](../../packages/engine/src/cases/schema.ts), semantic rules 1–6 and 8, and warnings W1–W6. Unknown Level-2/3 fields are preserved; normative case types remain `packages/shared/src/case.ts` (schemaVersion 0.2, camelCase). ~~CONTRACTS §1 v0.2.4 is still **DRAFT** pending #8.~~ *(superseded by D-MN2, kept: §1 is AGREED, see CONTRACTS §1)*
