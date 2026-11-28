# 01 · Simulated patients: prior art (R18, R16, R13, R14, R15)

Research date: 2026-11-28. Web search and fetch only. Nothing was built or downloaded except one PDF (GMA template) read locally.
Confidence legend: **[V]** = I opened the source and read the stated fact. **[S]** = seen only in a search snippet or abstract, not verified in full text. Several 2026 arXiv IDs (26xx.xxxxx) were found via search only; treat their numbers as reported, not independently checked.

---

## 1. Summary

- **The "LLM + structured case file + persona" pattern is established research** (AgentClinic 2024, PatientSim NeurIPS 2025, EasyMED 2025, MedConceal 2026, many more). We are not inventing the concept; the differentiators have to be execution: voice, speed, personality distinctness, consistency, demo polish.
- **Best architecture lesson: separate "what may be revealed" from "how it is said"** (EasyMED: intent recognition against a structured case record, then a persona-styled reply; MedConceal: a stateful simulator withholds hidden concerns until clinically appropriate elicitation). This maps directly to Avelios' "reveals only when asked" and "no invented facts" criteria.
- **PatientSim gives a ready-made persona taxonomy** (personality x language level x recall x confusion; 37 combos) and an evaluation recipe (LLM-judge persona fidelity + sentence-level entail/contradict against the profile + clinician ratings). Its dataset is behind PhysioNet credentialing, so only the **ideas** are usable this weekend. Known weakness it reports: models handle negative personalities (impatient, distrustful) badly; patients default to cooperative, formal, emotionally flat.
- **The best template for our case files and personas is the German GMA "Rollenskript-Template" v3.4 (CC BY 4.0, Dec 2024, published 2026)**. Key borrowable ideas: a mandatory data sheet; ground rule "everything not in the script is normal, unknown or denied; answer only what is asked"; **four levels of speaking motivation** (1 spontaneous, 2 on request, 3 minimal/short answer, 4 secret, only if trust is built); opener sentence in lay language; personality via OCEAN; end-of-scene triggers; inner monologue; lay theory of illness; health literacy.
- **Real recordings exist but are thin and mostly not German/not breaking-bad-news**: Fareez 2022 (272 OSCE-style respiratory audio+transcripts, student/actor), PriMock57 (57 mock GP consultations, audio+transcripts), a French OSCE dataset (CC BY 4.0, 2026), a CC BY 4.0 speech dataset of simulated doctor-patient talks (2026). No open breaking-bad-news corpus found. Use as reference/style examples and few-shot material, not as fine-tuning data this weekend.
- **There is no validated "virtual patient realism" scale for LLMs.** The closest validated instrument is the **Maastricht Assessment of Simulated Patients (MaSP, Wind et al. 2004): 20 items, Authenticity (items 1-10) + Training value (11-20)**, designed for human SPs and already re-used for LLM patients in 2026 work (StsPatient). Reviews say only ~13% of LLM-VP studies used validated tools. Using MaSP authenticity + a blinded "can you tell it is AI?" test is a credible, cheap evaluation story.
- **Commercial landscape**: Body Interact added AI voice/text conversations only in beta in April 2026 [S]; Oxford Medical Simulation has voice-controlled VR patients with physiology and "emotional" engines but no public LLM details [S]. Academic LLM patients are mostly text. **Speech-to-speech** patients are only starting (NBME/Amazon Nova Sonic pilot, 20 students, 2026 [S]). Voice + emotion + consistency in one demo is where we can stand out.
- **Still open for us**: multi-visit disease progression with memory, deliberate lying/contradiction with an auditable "intended vs. unintended" distinction (Q-X1), personality distinctness measured quantitatively, German-language SP quality, breaking-bad-news patients that react to the student's empathy, and real latency numbers.

---

## 2. Answers per research question

### R18 · LLM simulated patients (research and commercial)

| Work | What it is / link | How it works | Control of disclosure | Persona | Evaluation | Licence / access | Verdict for us |
|---|---|---|---|---|---|---|---|
| **AgentClinic** (Schmidgall et al., 2024; npj Digital Medicine 2026 [S]) | https://arxiv.org/abs/2405.07960 , https://github.com/samuelschmidgall/agentclinic , https://agentclinic.github.io | Four agents: patient, doctor (model under test), measurement (returns lab/imaging results), moderator. Cases from NEJM (multimodal) and MedQA (dialogue). **[V via search]** | Patient prompt holds the case; measurement agent returns test results only on request | 23-24 cognitive/implicit **biases** (e.g. anchoring, recency, gender/race bias) injected into patient or doctor; they lower doctor accuracy, patient compliance and willingness to follow up | Doctor diagnostic accuracy; effect of biases | Paper CC BY (arXiv). **Repo code licence not confirmed**; MIMIC-IV variant needs PhysioNet approval | **Maybe**: copy the *measurement-agent* idea (separate "results server" so labs/imaging are never invented) and the bias-as-trait list as inspiration for lying/difficult traits. Do not build on its code. |
| **PatientSim** (Kyung et al., NeurIPS 2025 D&B spotlight) | https://arxiv.org/abs/2505.17818 , https://github.com/dek924/PatientSim | 24-item profile per patient from MIMIC-IV/ED/Note; doctor starts with no symptoms; Llama 3.3 70B chosen as backbone **[V]** | Profile-bound; **undefined details may be answered (invented)** and later rated for plausibility (3.91/4 by clinicians). Test results deliberately excluded | **4 axes**: personality (impatient, overanxious, distrustful, overly positive, verbose, neutral), language proficiency (CEFR A/B/C), history recall (high/low), cognitive confusion (high/normal); 36+1 = 37 combos | LLM judge (Gemini 2.5 Flash) persona fidelity 4-pt; Entail/Contradict % per sentence; info coverage/consistency; 4 clinicians, 108 dialogues, 3.89/4 realism, 3.75/4 educational usefulness; Gwet AC1 0.85-0.97 | Code on GitHub; derived data on PhysioNet (needs credentialed access, MIMIC DUA); paper CC BY-NC-ND | **Use now (ideas only)**: persona axes and the exact evaluation recipe (entail/contradict vs. profile, coverage, persona fidelity rating). Limits: ED single visit, 5 diseases, text only, no lying, English. |
| **EasyMED / SPBench** (arXiv 2511.14783, Nov 2025) | https://arxiv.org/abs/2511.14783 | Auxiliary agent maps student question to a predefined **clinical intent**; patient agent retrieves the fact from the structured record then phrases it in persona; evaluation agent checks coverage after the session **[V]** | Intent -> fact lookup (explicit gating) | Anxiety, hesitation style | SPBench: 58 cases/3,208 QA pairs from SP training books, 8 criteria (query comprehension, case consistency, **controlled disclosure**, completeness, coherence, naturalness, conversational consistency, demeanor), GPT-4o judge r=0.81 with experts (n=86). **Crossover study n=14**: OSCE +15-17 points both arms; cost estimate $0.73 vs $52.95 per session; text only | Paper CC BY-NC-ND; dataset "academic research only"; code link not confirmed | **Use now (architecture pattern + criteria list)**. Their 8 criteria are a good judge rubric for us. Caveat: small n, single site, text only. |
| **MedConceal** (Han et al., arXiv 2604.08788, Apr/Aug 2026) | https://arxiv.org/abs/2604.08788 | Benchmark of 300 cases, 600 clinician-LLM interactions; simulator holds **hidden concerns** (fears, misconceptions, practical barriers) and tracks whether each is revealed/addressed via turn-level communication signals **[V abstract]** | Stateful withholding until elicited | Concern taxonomy | Confirmation and intervention scores; 159 human clinicians as baseline | Code/data release not confirmed | **Maybe / Pitch**: the "hidden concern revealed by empathy signals" mechanic is exactly what breaking bad news needs. Implement a simple version: each patient has hidden concerns with unlock conditions. |
| **Agent coevolution SP** (arXiv 2412.11716) [S] | https://arxiv.org/abs/2412.11716 | Patient agent trained against adversarial "cheating" questions to avoid leaking information | Anti-leak training | - | - | not checked | **Pitch only** (adversarial leak testing is a useful *test idea*: ask "what is my diagnosis?"). |
| **MedSP1000 / PULSE-CARE / VeriSim** (2026) [S] | https://arxiv.org/pdf/2606.05112 , https://arxiv.org/abs/2604.10441 , https://aclanthology.org/2026.aacl-long.266.pdf | SP-script based benchmark with leakage audit; cooperative vs sparse simulator comparison; verifier with ground truth catches leaks while generator stays blind | Leak audits | - | - | not checked | **Maybe**: "generator blind to diagnosis, separate verifier checks for leaks" is a cheap consistency architecture (a second LLM pass on each reply). |
| **MSPRP** (Multi-Stage Patient Role-Playing, arXiv 2601.10951) | https://arxiv.org/abs/2601.10951 | Training-free, 3 stages: (1) basic info generation (timeline consistency), (2) communication style injection via personality x emotion "interaction matrix", (3) expression consistency (recall, comprehension, fluency) **[V]** | Recall-limited | 5 dims: personality, emotion, recall, comprehension, fluency | Chinese Ch-PatientSim data (591 patients); LLM judge; no model scored above 4.0 in any category | Data on GitHub (SerajJon/MSPRP) | **Maybe**: personality x emotion matrix idea. |
| **StsPatient** (arXiv 2604.12210, 2026) | https://arxiv.org/abs/2604.12210 | Activation steering with stochastic token modulation to dial *severity* of cognitive impairment; uses MaSP-based Authenticity and Training-value Likert **[V]** | - | Fine-grained severity dial | MaSP-based human ratings; beats Patient-Psi, Roleplay-doh; Qwen3-8B beats GPT-5 baselines | code link not confirmed | **Don't use** (weekend too short for steering); **pitch** only as "future: fine-tune/steer for persona intensity". Useful as proof that MaSP is being reused for LLMs. |
| **PATIENT-Psi / Roleplay-doh** (mental health) [S] | via PSI-Bench 2026 snippet | Cognitive-model-driven patient simulation (psychotherapy) | - | Cognitive model | PSI-Bench: framework mattered more than model size | - | **Pitch only** |
| **Voigt et al.** (arXiv 2508.13943, 2025) [S] | https://arxiv.org/abs/2508.13943 | LLM patient with an action space for OSCE-at-home; experts rated naturalness and coherence | - | - | preliminary | - | Pitch only |
| **MedSimAI** (Cornell/Weill, LAK26; arXiv 2503.05793) | https://arxiv.org/abs/2503.05793 | Educator-written scripts -> LLM patient, text and **voice** mode; automated formative feedback; 410 students, 1,024 encounters, 3 schools; 59.5% repeated practice [S] | Script-based | - | Deployment engagement | Paper CC BY 4.0; OSF project linked | **Maybe**: closest deployed system; read its feedback design if time permits. |
| **Synthetic Patients** (arXiv 2405.19941, 2024) | https://arxiv.org/abs/2405.19941 | Whisper -> OpenAI -> ElevenLabs cloned voice -> wav2lip lip-sync video; **no formal evaluation**; lip-sync took up to 30 s; cost about $150 dev, $500-2,000/month hosting [V] | - | Voice emotional variation | none | - | **Don't use avatar pipeline** (latency). Useful cautionary data point for R8/E1. |
| **Oxford CTL AI-assisted simulated patient** (Univ. of Oxford) | https://www.ctl.ox.ac.uk/node/4564351 | LLM chatbot for OSCE-style history practice; team reported models **default to cooperative dialogue; anger/resistance is hard** [S] | - | - | student feedback | - | Supports our "personality" differentiator claim. |
| **Würzburg KIPS** (UKW, hackathon March 2025) | https://www.uni-wuerzburg.de/en/news-and-events/einblick/single/news/ukw-kips/ | LLM patient for anamnesis training; started at a healthcare hackathon [S] | - | - | none found | - | Local German context; possible mention. |
| **IU "KI-Patient:in IPL"** (Nov 2025) | https://www.iu.de/news/ki-patientinnenmodelle-ermoeglichen-praxisnahes-lernen-fuer-iu-fernstudierende/ | Text dialogues, nursing/health; 79% preferred over actor role-play (self-report press release) [S] | - | - | survey | - | Pitch context only. |
| **AMIE** (Google, Nature 2025) | https://arxiv.org/abs/2401.05654 | Doctor-side LLM; used a **patient simulator in self-play** for training; evaluated against patient actors in OSCE-style text chats. Numbers differ between arXiv (149 scenarios, 28/32 axes) and Nature (159, 30/32 axes) **[S]** | - | - | patient-actor ratings (26 axes) | research system | **Pitch only**: shows patient actors' ratings used as ground truth. |

**Voice-specific academic work (all [S])**: NBME/Emerson et al., "Conversational AI for Virtual Standardized Patients using a Speech-to-Speech LLM" (Nova Sonic, 20 students, 4 cases; https://aclanthology.org/2026.iwsds-1.16); a JMIR Med Educ 2026 study on automated scoring of a voice VSP with 92 students (moderate agreement with faculty; better for information gathering than communication; https://mededu.jmir.org/2026/1/e82116); a "CPX-VSP" preprint using two GPT-realtime-style models. Latency and emotion results were not visible in what I read.

**Breaking bad news with LLM patients (all [S], weak evidence)**: ChatGPT proof of concept for emergency physicians (https://www.ncbi.nlm.nih.gov/pmc/articles/PMC10250131/); GPT-4 virtual patient for abnormal mammogram results with SPIKES prompts (JMIR Formative Research 2025, via https://preprints.jmir.org/preprint/65670); Dartmouth "Difficult Conversations Patient Actor" with Big Five personality profiles and a second agent giving SPIKES-based feedback (IAMSE 2024/2025 abstracts). Evidence is pre/post self-confidence only; no controlled trial vs. human SPs on emotional realism found.

**Commercial products**
- **Body Interact** (https://bodyinteract.com/virtual-patient-simulator/): screen-based clinical scenarios with physiology engine; **AI-driven conversations in beta since 22 Apr 2026**, voice or text, five languages, plus AI report scoring four communication domains (initiating/rapport, information gathering, information giving, closing) [S, vendor page]. Its AI feature is recent and communication-focused; its core is clinical decision-making.
- **Oxford Medical Simulation** (VR): voice control for communication with AI-driven patients; physiology and "emotional" engines; learners can start with menu-based dialogue [S]. No public statement that it uses a generative LLM.
- **Other LLM-VP startups**: my search did not surface reliable specifics; I did not verify any company beyond the above. Do not cite others without checking.

**What is left open (for us)**
1. Natural **voice** (interruptions, emotion, speed) with an LLM patient that stays consistent: little published, no latency numbers seen.
2. **Personality distinctness** between two patients with the same disease: PatientSim has axes but reports weak negative-trait portrayal; nobody measures "distinctness" as a metric (MentalHospital 2026 lists a "distinctiveness" item [S]).
3. **Deliberate lying/contradictions** with audit trail: only bias-injection (AgentClinic) and hidden concerns (MedConceal); no "intended contradiction" ground truth.
4. **Multi-visit** progression and memory across visits: not found in LLM-SP work.
5. **German-language** SP quality and use of German SP standards.
6. **Test results / exam findings from a deterministic source** (AgentClinic has it; PatientSim deliberately does not).

### R16 (this area): solved vs. open
See section 3.

### R13 · Real videos, recordings, transcripts

| Dataset | What | Access / licence | Use for us |
|---|---|---|---|
| **Fareez et al. 2022, Scientific Data** | 272 simulated patient-physician OSCE-style respiratory interviews, mp3 + transcripts, medical students as physicians and actors/students as patients. https://www.ncbi.nlm.nih.gov/pmc/articles/PMC9203765/ ; Figshare DOI 10.6084/m9.figshare.c.5545842.v1 | Licence **not confirmed on Figshare**; one HF mirror says CC BY 4.0, another repackaging uses a restrictive licence [S]. Check the Figshare page before using | **Maybe**: skim 3-5 transcripts as style/few-shot reference and for an A/B realism test. Not breaking bad news, not German. |
| **PriMock57** (Babylon Health, ACL 2022) | 57 mock primary-care consultations, audio, manual transcripts, notes, 7 clinicians + 57 staff acting as patients. https://github.com/babylonhealth/primock57 (audio via Git LFS) | **Licence not confirmed** (check LICENSE in repo) | **Maybe**: small, easy to download; style reference. |
| **French OSCE dialogue dataset** (Bonzi et al., arXiv 2606.28526, 2026) | 240 role-played dialogues, 99 sixth-year students, 23 stations, about 30 h audio; paired with a controllable virtual patient system; Zenodo record 20719833 | **CC BY 4.0** [V from PDF metadata]; Zenodo licence not separately checked | **Maybe**: closest "OSCE with human SP" audio/transcripts; French; could show how real student-SP dialogues look. Paper's architecture not read. |
| **CC BY 4.0 simulated doctor-patient speech dataset** (arXiv 2605.26747, 2026, 111+ h, four conditions) [S] | speech + transcripts + speaker roles; simulated patients | CC BY 4.0 [S] | Maybe (reference only). |
| **UTSW 2,027 OSCE videos; 10-video OSCE set from the benchmarking study** (arXiv 2501.13957, 2501.xxxxx) [S] | video of student-SP encounters | Institutional / not shown to be public | **Don't count on it.** |
| **MIMIC-IV / MIMIC-IV-ED / -Note** | Real EHR, basis of PatientSim/AgentClinic-MIMIC | PhysioNet credentialing + DUA; typically days | **Don't use** this weekend (covered by R10). |
| **MTSamples** | Public sample transcription reports (used by StsPatient for 100 outpatient cases) [V via StsPatient text] | Scraped public site; licence unclear | Maybe for case seeds; check licence. |

**Gap**: no open **breaking-bad-news** recordings found; no German SP recordings found publicly. The Münster contact (Q-G5) remains the only realistic source for German actor material; any real recording needs participant consent and a data-use agreement, so this is pitch/evaluation-reference material, not weekend training data. Real consultation corpora (e.g. MedDialog, ACI-Bench) were not verified in this pass.

### R14 · How real simulated-patient actors are trained, and can the role-script format be our template?

**Sources**
- **GMA Rollenskript-Template v3.4** (20.12.2024), Annex 1 to Peters et al., *GMS J Med Educ* 2026;43(2):Doc18, DOI 10.3205/zma001812. Delphi process, 19 GMA-committee members, 10 rounds, plus literature review, 24-person expert panel, 11 SP reviews. **CC BY 4.0, OER**, German and English versions [V]. Article: https://pmc.ncbi.nlm.nih.gov/articles/PMC12936913/ ; full template: https://journals.publisso.de/de/system/getFile/34099 (I read the German PDF).
- **GMA minimum standards for SP use**, *GMS Z Med Ausbild* 2019 (Position paper of the committee; https://www.egms.de/static/en/journals/zma/2019-36/zma001239.shtml) [S].
- **ASPE Standards of Best Practice (SOBP)**, Lewis et al., *Adv Simul* 2017, https://link.springer.com/10.1186/s41077-017-0043-4 : five domains (safe work environment; case development; SP training for role portrayal, feedback and assessment-instrument completion; program management; professional development), values safety, quality, professionalism, accountability, collaboration [V via search]. **ASPE Case Development Template** (2017, updated 2022/2025): free for training/educational use with attribution, commercial use needs written permission. https://aspeducators.org/aspe-case-development-template (I did not open the .docx).

**GMA template structure (13 chapters) [V]**: 1 Datenblatt (mandatory: discipline, trigger/diagnosis, keywords, learning situation, difficulty easy/medium/hard, curriculum slot, learning objectives, casting, authors, dates); 2 personal data of the role (name, age, biological sex, gender identity, appearance/origin, **personality (OCEAN recommended)**, migration history, family, job, education, hobbies, religion, housing, language/dialect, physical impairments, relevant third parties; a comment column marks which attributes are **fixed vs. adjustable for diversity**); 3 biography/character/appearance; 4 situation and room (reason, learner role, place, first vs. follow-up contact, **psychological and physical state with trend**); 5 **history (Vorgeschichte)**; 6 instructions for the SP (6.1 complementary SP behaviour, 6.2 **opener in lay language, direct speech**, 6.3 conversation content, 6.4 **end-of-scene triggers with exit phrase**, 6.5 non-play instructions); 7 diagnostics/therapy/physical exam (columns: examination step, healthy reaction, pathological reaction; common student errors and how to react); 8 **inner monologue** (first person, with "mantras"); 9 diversity in the SP pool; 10 teaching/exam info; 11 notes for SP trainers; 12 high-stakes exams; 13 changelog.

**Disclosure rules in the template [V]** (directly reusable as prompt rules and data schema):
- Ground rules: *"Everything not in the script is normal, unknown, or denied."* and *"Answer only questions that are asked. Do not volunteer symptoms unless explicitly stated."*
- **Speaking motivation per fact (Sprechmotivation)**: 1 own motivation (spontaneous), 2 triggered (answers readily when asked), 3 none (short answer, does not elaborate), 4 personal secret (shame-related; only if a trusting environment was created).
- Symptom-level detail required (location, intensity, character, NRS/VAS, accompanying symptoms), plus **relative time references**, daily-life impact, lifestyle/substance details with names and amounts.
- **Health literacy** (find, understand, judge, apply information) and **lay theory of illness** ("use simple language without technical terms") as explicit fields.
- Attitudes to critical topics (admission, psychotherapy, drugs, vaccination...) with a *range* of possible reactions; attitude changes over the scene can be scripted.
- Scripts should be **short and pragmatic**; an over-rigid biography is counterproductive for human actors (relevant: for an LLM, too long also hurts consistency).

**How actors work in practice (from template + sources)**: SP trainers brief actors on the role script; SPs use the **inner monologue** to get into the mood just before the scene; training covers role portrayal, giving structured feedback to students, and filling in checklists; safety rules (exit word, no underwear exam, trigger warnings) are mandatory. German 2019 standards ask for measurable learning objectives (SMART) and content authorised by subject experts. I did not find detailed public training curricula (hours, drills) in this pass; the GMA article and the ASPE SOBP domain 3 would be the places to look.

**Verdict: Use now.** Adopt the GMA template as the **schema for the case file and persona** (JSON/YAML rather than prose): Datenblatt, personal data, personality (OCEAN, plus chosen axes), situation (state + trend), history with a `speaking_motivation` 1-4 per fact, opener, hidden/secret facts with trust unlock, exam reactions healthy vs. pathological, end triggers, inner monologue (as a system-prompt "mood primer"), student-error handling. This also gives us a defensible, citable real-world standard for judges, and directly addresses "reveal only when asked" and "personality". Licence CC BY 4.0 requires attribution (cite Peters et al. 2026 in the README and slide).

### R15 · How are virtual / simulated patients evaluated?

**What exists**
- **MaSP: Maastricht Assessment of Simulated Patients** (Wind et al., 2004, *Med Educ*): 20 items, Authenticity (items 1-10) and Training value (11-20); built for human SPs, re-used in StsPatient 2026 with 5-point scales for LLM patients **[S/V partial]**. A related **mQSF** (modified Quality of Simulated Patient Feedback Form) covers feedback quality; **LASP** (Lisbon Assessment of Simulated Patients, *Medical Teacher* 2026) is a newer SP performance tool [S]. I did not retrieve the MaSP item list; fetch the original before use (Wind LA et al., Med Educ 2004;38:?; check PubMed). Items must be cited and licence checked; psychometrics reported for human SPs, not for AI.
- **Ad hoc LLM-patient questionnaires** (no full validation): MH-SPQF v1.0 for LLM mental-health patients (arXiv 2610.07473; items: case fidelity, patient-like communication, emotional/behavioural realism, **disclosure pacing**, overall authenticity) [S]; an AI-vs-human SP questionnaire (arXiv 2409.18924: role adherence, contextual appropriateness, emotional realism, coherence, usability) [S]; MentalHospital (arXiv 2607.08257: clinical realism, patient fidelity, **distinctiveness**, training suitability) [S]; JMIR Formative 2026 e88905 separating **functional fidelity** (clinical accuracy) from **conversational fidelity** (realism) [S].
- **Automatic metrics**: PatientSim (persona fidelity LLM-judge, Entail/Contradict %, information coverage and consistency); EasyMED's 8 criteria (GPT-4o judge, r=0.81 vs experts); MSPRP (persona/factual consistency, naturalness, 1-5).
- **Turing-test style**: arXiv 2611.09909 ("Can You Spot the Virtual Patient?", GPT-4o VPs, 44 illness scripts, 17 categories): participants were **below chance** at telling VP from real patient answers; VP language more formal/lexically uniform, humans show more emotional variation; semantic similarity 0.87 [V abstract].
- **Study designs seen**: pre/post self-confidence (most common), randomized crossover vs. human SPs with OSCE scores (EasyMED, n=14), expert ratings (PatientSim, 4 clinicians), deployment analytics (MedSimAI), blinded discrimination (Turing test). Reviews: JMIR 2026 e82756 (limited control groups and validated instruments), JMIR 2025 scoping review (only 3 of 23 studies used validated tools) [S]. Also relevant: JMIR Med Educ 2026 e82116 on automated scoring of student performance.

**Weekend-feasible evaluation package (recommended)**
1. **Consistency regression test** (automatic): scripted "student" conversations (including leak probes such as "what is my diagnosis?", leading questions, off-topic prompts) replayed against each version; a verifier LLM with the case file marks each patient sentence entailed / unsupported / contradicting (PatientSim recipe). Report % contradiction and fact coverage.
2. **Personality distinctness**: same case, N personas; blind LLM judge (and 2-3 humans) classify which persona produced each transcript; report accuracy (above chance = distinct).
3. **Blinded Turing-style test**: show 5-8 judges (Avelios mentors, med students) pairs of transcripts or audio clips (ours vs. Fareez/PriMock57 human patients) and ask "which is the AI?"; report accuracy.
4. **MaSP authenticity items (1-10)** adapted to the virtual patient, rated 1-5 by whoever tests the demo; clearly label as "adapted, not validated for AI".
5. Optional: Münster SP actor or med students rate with MaSP; this is the "show judges" move.

---

## 3. Already solved vs. open

| Aspect | Status | Evidence / note |
|---|---|---|
| Text LLM patient from a structured profile, multi-turn history taking | **Solved enough** | PatientSim, EasyMED, AgentClinic, MSPRP |
| Gating disclosure (separating facts from style) | **Mostly solved as a pattern**; robust against adversarial questions is partly open | EasyMED, MedConceal, agent coevolution, MedSP1000 leak audit |
| Persona axes (personality, language, recall, confusion) | **Partly solved** | PatientSim; weak at negative traits (impatient, distrustful), default cooperative/flat |
| Medical consistency (no invented facts) | **Partly solved**; unsupported details are invented by default and graded for plausibility | PatientSim; larger models better; our fix = closed case file + "unknown" rule + verifier |
| Persona distinctness measured | **Open** | no standard metric |
| Lying / intentional contradiction | **Open** (bias injection, hidden concerns only) | AgentClinic biases, MedConceal |
| Emotional reactions to breaking bad news | **Partly solved in prompts, weak evidence** | pre/post self-report only; no controlled comparison with human SPs |
| Speech-to-speech patient, natural interruptions, emotional voice | **Early / open** | NBME Nova Sonic pilot; no latency data seen |
| Avatar / lip-sync | **Possible but slow and unproven** | 30 s lip-sync, no evaluation (2024 paper) |
| Simulated results (labs, imaging, exam) from a deterministic source | **Solved as pattern** (measurement agent) | AgentClinic |
| Multi-visit progression and memory | **Open in LLM-SP literature** | not found |
| German language, German SP standards | **Open**; only press-release level German LLM-VP projects | KIPS Wuerzburg, IU; GMA template exists |
| Validated realism instrument for LLM patients | **Open**; MaSP closest | reviews: few validated tools |
| Open recordings for breaking bad news or German SP sessions | **Open** | none found |
| Commercial LLM patients with voice | **Emerging** | Body Interact beta Apr 2026; OMS voice VR |

---

## 4. Recommendations for this project

### Use now
1. **GMA Rollenskript-Template (CC BY 4.0) as the case/persona schema**: especially Datenblatt, `speaking_motivation` levels 1-4 per fact, ground rules (unknown/denied if absent; answer only what is asked), opener in lay language, personality via OCEAN, psychological/physical state with trend, health literacy + lay theory of illness, end triggers, inner monologue as mood primer. Cite Peters et al. 2026. (Effort: hours; zero cost.)
2. **Two-stage "disclosure then expression" architecture** (EasyMED): a gate that maps the student's question to case facts allowed to be revealed (by speaking motivation and unlock conditions), then a persona voice that phrases it in lay language. Optionally a cheap verifier pass (VeriSim idea) to catch leaks/contradictions before TTS if latency allows.
3. **PatientSim persona axes** (personality, language level, recall, confusion) as tunable parameters; extend with our noise/tangent level (A5) and lying trait (A6). Counter the known weakness by writing explicit behaviour rules per negative trait (impatient: short answers, sighs, interrupts; distrustful: asks why, withholds until rapport).
4. **Evaluation package** from R15 (consistency regression, distinctness test, blinded A/B vs. human transcripts, MaSP-style authenticity ratings). Put numbers on one slide.
5. **Measurement/results server separate from the patient** (AgentClinic idea) for labs, radiology, exam so the patient never invents results.

### Maybe
- MedConceal-style **hidden concerns with unlock signals** for the breaking-bad-news demo (patient reveals fear only after empathy).
- Fareez / PriMock57 / French OSCE data as reference transcripts and for the Turing-style comparison (check licences first).
- MSPRP personality x emotion interaction matrix.
- MedSimAI's feedback design (read only if feedback (D3) is in scope).
- AgentClinic's bias list as a catalogue of "difficult patient" traits (and for H4 bias tests).

### Pitch only
- Fine-tuning / activation steering for persona intensity (StsPatient); evidence that it beats prompting is not weekend-checkable.
- Larger vision: validated realism scale for AI patients; multi-visit progression; German SP-community collaboration (GMA committee) and Münster actors as ground truth.
- AMIE-style self-play loops (train doctors or evaluate students against a simulator).
- Controlled comparison like EasyMED's crossover (n=14, $0.73 vs $52.95 per session) as the post-hackathon validation plan; their cost figure is a good pitch number but is **their** estimate.

### Don't use
- MIMIC-based datasets (PatientSim data, AgentClinic-MIMIC) this weekend: credentialing and DUA.
- Lip-sync avatar pipelines (wav2lip + cloned voice): 30 s latency in prior art.
- Any claim of "validated" realism; say "adapted MaSP, not validated for AI".
- AgentClinic or PatientSim code as a base (licence unconfirmed / not our stack); take ideas only.

---

## 5. Sources

Core LLM-patient work
- AgentClinic: https://arxiv.org/abs/2405.07960 ; https://github.com/samuelschmidgall/agentclinic ; https://agentclinic.github.io
- PatientSim: https://arxiv.org/abs/2505.17818 ; https://github.com/dek924/PatientSim ; https://neurips.cc/virtual/2025/poster/121868
- EasyMED / SPBench ("Human or LLM as Standardized Patients?"): https://arxiv.org/abs/2511.14783
- MedConceal: https://arxiv.org/abs/2604.08788
- VeriSim: https://arxiv.org/abs/2604.10441 ; MedSP1000: https://arxiv.org/pdf/2606.05112 ; PULSE-CARE: https://aclanthology.org/2026.aacl-long.266.pdf ; Agent coevolution: https://arxiv.org/abs/2412.11716 ; arXiv 2604.08788 listing above
- MSPRP: https://arxiv.org/abs/2601.10951
- StsPatient: https://arxiv.org/abs/2604.12210
- MedSimAI: https://arxiv.org/abs/2503.05793
- Voigt et al.: https://arxiv.org/abs/2508.13943
- Synthetic Patients (multimodal): https://arxiv.org/abs/2405.19941
- AMIE: https://arxiv.org/abs/2401.05654 ; https://research.google/blog/amie-a-research-ai-system-for-diagnostic-medical-reasoning-and-conversations/
- Speech-to-speech VSP (Nova Sonic): https://aclanthology.org/2026.iwsds-1.16 ; JMIR voice VSP scoring: https://mededu.jmir.org/2026/1/e82116
- Turing test of virtual patients: https://arxiv.org/abs/2611.09909
- Oxford CTL project: https://www.ctl.ox.ac.uk/node/4564351 ; https://oerc.ox.ac.uk/ai-centre/ai-centre-case-studies/ai-assisted-simulated-patient-for-clinical-communication-skills-training
- German projects: https://www.uni-wuerzburg.de/en/news-and-events/einblick/single/news/ukw-kips/ ; https://www.iu.de/news/ki-patientinnenmodelle-ermoeglichen-praxisnahes-lernen-fuer-iu-fernstudierende/ ; https://digitell.uni-frankfurt.de/files/2025/05/KommVir_DigiTeLL.pdf
- Breaking bad news: https://www.ncbi.nlm.nih.gov/pmc/articles/PMC10250131/ ; https://preprints.jmir.org/preprint/65670 ; Dartmouth/IAMSE abstracts: https://julnet.swoogo.com/iamse2025/session/2989218/immersive-learning-for-delivering-bad-news-combining-instructional-videos-with-ai-patient-actors
- Reviews: https://www.jmir.org/2026/1/e82756 ; https://www.ncbi.nlm.nih.gov/pmc/articles/PMC12811743/ ; https://www.ncbi.nlm.nih.gov/pmc/articles/PMC12661241/

Commercial
- Body Interact: https://bodyinteract.com/virtual-patient-simulator/ ; https://bodyinteract.com/blog/ai-driven-conversations-virtual-patient/
- Oxford Medical Simulation (third-party review): https://www.unboundmedicine.com/oadn/view/Virtual%20Simulation%20Reviews/2455046/all/Oxford_Medical_Simulation

Recordings / datasets
- Fareez et al. 2022: https://www.ncbi.nlm.nih.gov/pmc/articles/PMC9203765/ (Figshare DOI 10.6084/m9.figshare.c.5545842.v1)
- PriMock57: https://github.com/babylonhealth/primock57 ; https://arxiv.org/abs/2204.00333
- French OSCE dataset: https://arxiv.org/abs/2606.28526 ; 2026 CC BY speech dataset: https://arxiv.org/abs/2605.26747
- OSCE scoring benchmarks: https://arxiv.org/abs/2501.13957 ; https://arxiv.org/abs/2410.12858

SP training and standards
- GMA Rollenskript-Template v3.4 (Anhang 1 to Peters et al. 2026): https://journals.publisso.de/de/system/getFile/34099 ; article https://pmc.ncbi.nlm.nih.gov/articles/PMC12936913/ ; DOI 10.3205/zma001812
- GMA minimum standards 2019: https://www.egms.de/static/en/journals/zma/2019-36/zma001239.shtml
- ASPE SOBP (Lewis et al. 2017): https://link.springer.com/10.1186/s41077-017-0043-4 ; ASPE case template: https://aspeducators.org/aspe-case-development-template
- Mainz role-script guidance (Frey 2018): https://www.unimedizin-mainz.de/fileadmin/kliniken/lehrklinik/Dokumente/09_Szenario_u._Rollenskripterstellung_Rudolf_Frey_Lernklinik_2018-07-10.pdf

Evaluation instruments
- MaSP (Wind et al. 2004) via StsPatient: https://arxiv.org/abs/2604.12210 (original paper not retrieved)
- MH-SPQF: https://arxiv.org/abs/2610.07473 ; AI-vs-SP questionnaire: https://arxiv.org/abs/2409.18924 ; MentalHospital: https://arxiv.org/abs/2607.08257 ; red-teaming realism ratings: https://arxiv.org/abs/2602.19948 ; JMIR Formative e88905: https://formative.jmir.org/2026/1/e88905

Not done / uncertain: did not open ASPE .docx, MaSP original, PMC reviews (access blocked), Body Interact beyond search summary, Münster/German GMA 2019 PDF text; several 2026 items are from search snippets only; licences for Fareez, PriMock57, AgentClinic code unconfirmed.
