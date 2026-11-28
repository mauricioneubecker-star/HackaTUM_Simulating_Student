# VIP requirements (hard and soft)

By CM (clemens), from the brainstorming and research on 27–28 Nov 2026. **Proposals and research input, not team decisions**: decisions live in `coordination/DECISIONS.md`, interfaces in `coordination/CONTRACTS.md` (case schema §1 v0.2).

The three design documents: [requirements](requirements.md) · [architecture](architecture.md) · [ideas backlog](ideas-backlog.md). Research reports and their summary: [`research/`](research/README.md).

---

## Hard requirements (must hold for the demo)

| # | Requirement | Why / source |
|---|---|---|
| H-1 | Student **talks** to the patient in English (voice), with a **text fallback** | Challenge core; loud room |
| H-2 | A believable **medical case** in a structured case file (CONTRACTS §1). It is the single source of truth: anything medical not in the file gets a lay "Not that I've noticed" | Judging: medical consistency |
| H-3 | **Controlled disclosure:** facts are released only on the right question (`spontaneous · open_question · specific_question · vague_then_full · rapport`); the speaking model only sees released facts | Challenge; research 01/02 (EasyMED, MedConceal) |
| H-4 | **Distinct personalities:** at least 2 personas on the same case that clearly feel different (style, verbosity, disclosure, behaviour rules) | Judging: personality |
| H-5 | **Emotion in the voice** via inline tags (e.g. `[sighs]`) driven by the persona's mood | Must-have list |
| H-6 | The **student can interrupt** the patient (barge-in); only what was actually spoken counts as revealed | Naturalness |
| H-7 | **One scripted lie that can be caught** (e.g. alcohol), labelled as intended in logs and debrief | Our differentiator; not found in prior work (research 02) |
| H-8 | **Exam and results are lookups**: clickable body map, one lab panel, one ECG (real PTB-XL record); never generated live | Consistency; research 01 (AgentClinic results agent) |
| H-9 | Patient **never** uses jargon, takes the clinician role, says it's an AI, or invents medical facts. It **may** invent harmless non-medical details (a dog's name) and keeps them consistent | Domain rules; decision on improvisation |
| H-10 | **Latency target:** first patient audio within **~1.3 s** after the student stops; measured and logged per turn | Naturalness; research 06 |
| H-11 | **Turn log** per conversation turn (CONTRACTS §3) incl. revealed facts, latency, tokens | Eval data |
| H-12 | **Consistency test suite**: scripted student conversations (incl. leak probes like "what's my diagnosis?") replayed per version; reports supported/contradicted statements, leaks, disclosure recall | Evaluation proof; research 01/05 |
| H-13 | Demographics never drive behaviour (honesty, lying, drug use, cooperation); no race-based values; no dialect or accent caricature | Bias; research 07 |
| H-14 | Claude-drafted cases are marked `review: "unreviewed"` until the medical teammate approves | Team rule |
| H-15 | Demo privacy: team voices or scripted speech, EU speech-to-text endpoint where possible, nothing stored | Research 11 |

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
| S-7 | **Debrief**: checklist against a guideline-based reference path, item by item with quotes; lies caught, ICE elicited; no overall grade | Research 04: LLMs agree with raters per item, not globally |
| S-8 | **Imaging** from a small hand-checked image bank (4–8 real images with findings), report derived from the image | Research 08; no AI-generated images |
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

- **Team decisions** (DECISIONS.md): voice pipeline (OD-1), disclosure strategy (OD-5), embodiment (OD-6), case format/validation (OD-7, recommendation Zod), evaluation (OD-8), repo layout (OD-9).
- **Demo case** not decided (stable angina is the working example).
- **Focus** (a–d above) not decided.
- **Other API keys:** the cascade recommendation needs speech-to-text and text-to-speech vendors besides OpenAI. Are they allowed, and who pays (T-S11)?
- **To confirm:** where the line between medical and non-medical life details runs. Proposal: smoking, alcohol, drugs, exposures, travel, family history, stress, sleep and sexual history are medical, so they're never improvised.
