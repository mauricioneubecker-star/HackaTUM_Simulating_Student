# Research 02: Personas, role-play, fine-tuning, disclosure (R1, R2, R4, R6, R12, R20)

Date of research: 2026-11-28. Web research only; nothing downloaded or built. Items marked **[unverified]** came from search snippets or secondary sources and were not confirmed on a primary page. Access to some PDFs failed (compressed content), so a few paper details rest on the arXiv abstract only.

## 1. Summary

- **Nemotron-Personas-Germany exists** (HF `nvidia/Nemotron-Personas-Germany`, CC BY 4.0, 1M records, ~6M personas, updated 20 Oct 2026). It is the best off-the-shelf demographic sampler for "persona follows real distributions" (C-3). It has census-style fields (sex, age, marital status, migration background, household type, education, employment, occupation, Kreis, Bundesland) but **no health fields and no Big Five**. Use it for the demographic and biographical skeleton only.
- PersonaHub (200k public subset, CC BY-NC-SA 4.0) is not grounded in distributions and is non-commercial. Don't use it. No German patient-persona dataset exists.
- **PatientSim (NeurIPS 2025 D&B)** is the closest prior art and defines the axes we should borrow: personality (6 conversational styles, not Big Five), language proficiency (CEFR A/B/C), history recall (high/low), cognitive confusion (normal/high). That gives 37 personas. Its data is on PhysioNet (credentialed); its code is on GitHub (`dek924/PatientSim`). The axes can be re-implemented as prompt text in an hour.
- **Persona parameters we propose** (Section 2, R4): a small, orthogonal set. Communication style, health literacy/language level, recall, emotional style, verbosity/tangent rate, disclosure policy (forthcoming vs. guarded vs. minimizing), a hidden-agenda list (ICE items plus secrets), and a "scripted untruth" slot. All of it is sourced from literature or from published simulators.
- **Information-gated disclosure is a solved pattern in research, not a model problem.** MedConceal (2026), EasyMED (2025) and MAQuE (2025) all separate case-grounded "what may be disclosed" from "how to say it". We should do the same: a structured fact list with per-fact `reveal_when` conditions, tracked in state outside the LLM's free text.
- **Lying is open.** We found no benchmark of LLM patients that actively lie to a clinician. The nearest work is withholding (MedConceal, MAQuE) and handling contradictory patient input (CPB-Bench, from the doctor's side). Real-world base rates exist (Levy et al., JAMA Netw Open 2018: ~70% of patients withheld something). This is our differentiator, and we can ground it in that paper.
- **Fine-tuning is feasible but not worth it for the weekend core.** Evidence that fine-tuning beats frontier prompting is real but domain-specific (Eeyore 8B beat GPT-4o with prompting on depression simulation; CoSER-70B matches or beats GPT-4o on its own benchmarks). Training data is scarce and licence-heavy, and a fine-tuned model must be hosted for live voice. OpenAI's fine-tuning is closed to new users. Verdict: **Pitch only**, with an optional LoRA stretch goal.
- **Persona drift is documented** (instruction drift within 8 turns, COLM 2024; fidelity decays over 100+ turns, EACL 2026). The cheap, proven mitigation for a 10-20 minute interview is to re-inject a compact persona/state block every turn, keep a state tracker, and run a consistency check. Interview length (~20-40 turns) is inside the risk window, so test it.
- **Case difficulty has no validated taxonomy** in the sources we found. A defensible, citable composite is: diagnostic difficulty + communicative difficulty (persona axes) + information depth (how many facts are gated and how deep). MAQuE and ClinDEF are the closest LLM-side precedents (Section 2, R6).

## 2. Research questions

### R1. Datasets for generating (patient) personas

| Dataset | What | Licence / access | Fit | Verdict |
|---|---|---|---|---|
| **Nemotron-Personas-Germany** (NVIDIA) | ~1M rows (~6M personas), German; fields: uuid, persona + professional/sports/arts/travel/culinary persona text, cultural_background, skills, hobbies, career goals, sex, age, marital_status, migration_background, household_type, housing_tenure, education_level, employment_status, job_position, industry, occupation, kreis, bundesland. HF card lists `cc-by-4.0`. Updated 20 Oct 2026. NGC calls it "Germany-Extended", grounded in Zensus 2022 (from the NGC title and a secondary source [unverified]). | CC BY 4.0; open on HF; Parquet | Gives realistic age/sex/occupation/household/migration joint rows, which answers Q-C5 (joint sampling) for demographics. Sample rows show some attribute mismatches (e.g. "Ledig" with a couple household), so apply light consistency filters. German-language text, but we work in English (F1): use structured columns, let the LLM write the English backstory. No health, no personality. | **Use now** (sampler for demographics and social background) |
| Nemotron-Personas family (USA, Japan, India, Singapore, Brazil, France, Korea, El Salvador, Vietnam, Belgium, UK, Germany) | 12 datasets in the HF collection. USA is CC BY 4.0 (launch blog); UK and Korea are on the NVIDIA Dataset Licence per NGC; licences for the others were not confirmed. | mixed | Only Germany and UK matter if we stay Germany/Europe. US is the English-language fallback. | **Maybe** (US as fallback if Germany is awkward) |
| PersonaHub (Tencent, 2406.20094) | 1B personas in the paper, **only a 200k subset is public**; occupational/interest one-liners from web data. HF licence `cc-by-nc-sa-4.0` | non-commercial, share-alike | Not grounded in demographics, no health or locale control. Non-commercial licence is awkward for a company challenge. | **Don't use** |
| PatientSim persona set (PhysioNet `persona-patientsim` 1.0.0) | 37 personas on MIMIC-IV-ED profiles | PhysioNet credentialed licence (access takes time) | Not usable this weekend. The axes are what matters, not the data. | **Don't use** (copy the axes) |
| Ch-PatientSim (2601.10951) | Chinese persona set, 5-dimension persona | no release link found [unverified] | Wrong language, not released | **Don't use** |
| MAQuE patient agents (2509.24958) | 3,000 simulated patient agents with language style, cognitive limits, emotion, passive disclosure | release not confirmed | Good design reference | **Pitch only** |
| Patient-Psi (CMU) | 106 cognitive models for CBT patients | code/data on GitHub `ruiyiw/patient-psi` | Mental-health domain, not general history taking | **Don't use** |

No patient-specific persona dataset with demographics + health literacy + personality for Germany was found. The practical path: Nemotron-Personas-Germany row (demographic skeleton) + LLM-written backstory conditioned on the case file + our own behaviour parameters (R4).

### R2. Special models or methods for persona creation, demographically grounded

- **Nemotron-Personas generation method.** NVIDIA documents a pipeline in its NeMo Data Designer dev notes (`designing-nemotron-personas`): a probabilistic graphical model samples demographics from census marginals and then an LLM writes narratives. This is the closest thing to "grounded in demographic distributions" and it is exactly our C-14 pattern (draw structure from statistics, then let an LLM fill details). Pitch angle: "we do the same for the clinical layer". **Use now** as the template; the library (`nemo-data-designer`) is **Maybe**, since learning it costs time.
- **Population-Aligned Persona Generation (Hu et al., arXiv 2509.10127, NeurIPS 2026 poster).** Aligns a persona set to a human Big Five reference (IPIP data, >1M people) via importance sampling plus optimal transport. Solves the problem that LLM-written personas skew (too agreeable, too educated). It needs a persona pool and an LLM-answered IPIP test per persona, so it is too heavy for the weekend. **Pitch only** ("our personality sampling should be population-aligned; here is how").
- **Agentic Society (2409.10550)**: real-world skeleton plus LLM texture, the same idea from social simulation. **Pitch only.** [only seen in search results]
- **AIPatient (Yu et al., 2409.18924)**: EHR-derived knowledge graph (MIMIC-III, 1,500 admissions) plus a multi-agent RAG pipeline with a personality profile; reports 94.15% QA accuracy with all six agents and 32 personality types. Its design (structured facts, checker agent, rewrite agent) is directly relevant to medical consistency. The mention of Big Five in sub-papers is **[unverified]**. **Maybe**: borrow the "checker + rewriter" idea.
- **Simple, usable now:** sample Big Five-like scores from a plausible distribution per trait, or skip scores and sample a style label (see R4). Population-aligned personality is a pitch point, not a weekend task.

### R4. Realistic personas and tunable parameters

**What PatientSim uses (verified on arXiv HTML v2):**
- Personality, 6 levels: impatient, overanxious, distrustful, overly positive, verbose, neutral. Adapted from therapy and communication literature and clinician input, **not Big Five**.
- Language proficiency, 3 levels: CEFR A/B/C (collapsed from 6).
- Medical history recall, 2 levels: high/low.
- Cognitive confusion, 2 levels: normal/high. High confusion is only combined with neutral personality, B-level language and high recall, to keep it interpretable.
- 6 x 3 x 2 + 1 = 37 personas.
- Evaluation: Gemini-2.5-Flash as judge over all 37 personas (4-point scale per axis), plus four clinicians giving 108 live dialogues (about 3.89/4 average). Llama-3.3-70B was the best open backbone (3.68/4 fidelity). Models struggled most with negative emotions such as impatience and distrust.

**Other persona designs found:**
- DischargeBench (2609.20827, CC BY 4.0): health literacy (low/high) crossed with five personality profiles including anxious, distrustful and **minimizer** **[from search snippet; PDF unreadable]**.
- AIPatient: 32 personality profiles via high/low on five traits **[Big Five link unverified]**.
- EasyMED / SPBench (2511.14783): separates "case-grounded disclosure" from "response generation", with a 4-week controlled study of learning outcomes comparable to human SPs (CC BY-NC-ND paper; no code link).
- MAQuE: language style, cognitive limitations, emotional response, passive-disclosure tendency.
- VeriSim (2604.10441, EMNLP Findings 2026, code `mohitmarvania/VeriSim`): six clinically grounded "communication noise" dimensions, with a claim-verifier against a UMLS vector index to keep the medical record intact; noise cut diagnostic accuracy by 15-25 points. Useful **template for medical-consistency checking**; **Maybe**.
- AgentClinic (2405.07960): patient and doctor "biases" injected by prompt (cognitive: recency, anchoring; implicit: race, gender, socioeconomic status). Note that this *cuts against* our bias rule H3 for patient behaviour; keep it only as the "test the student's bias" lever (H4), never tied to demographics of the patient.
- Medical communication sources for the parameters themselves: ICE (ideas, concerns, expectations) from the Calgary-Cambridge guide and Pendleton; see Murtagh et al., Medical Education 2022 "A critical look at ideas, concerns and expectations in clinical communication" (its critique: ICE is more tied to partnership building than to exploration). Monitor vs. blunter information-seeking styles (NCI PDQ "Communication in Cancer Care"). Reasons for nondisclosure (Levy et al. JAMA Netw Open 2018; 2019 companion study on depression, suicidality, abuse).

**Proposed parameter set** (each is a discrete or small-scalar knob so personas are reproducible and two patients with the same disease differ audibly):

| # | Parameter | Levels | Source / rationale | Note |
|---|---|---|---|---|
| 1 | Communication style | neutral, anxious, distrustful, impatient, overly positive/stoic (minimizer), verbose | PatientSim personality axis, DischargeBench "minimizer" | Main driver of "same disease, different feel". Keep the style independent of demographics (H3). |
| 2 | Health literacy / language level | low, medium, high (maps to CEFR A/B/C for non-native speakers) | PatientSim; health literacy axis in DischargeBench | Controls lay vocabulary (C3). Don't tie it to migration background or education automatically (H3). Education correlates, but use it as a prior, not a rule. |
| 3 | History recall | high, low | PatientSim | Low recall = vague timelines, "I think it was last spring". Only fact-level forgetting, not invention. |
| 4 | Emotional state | calm, worried, scared, sad, angry, ashamed | emotional style; needed for A1 voice | Drives TTS emotion tags. Distinguish baseline mood from reaction to bad news. |
| 5 | Verbosity | terse, average, chatty | PatientSim ("verbose"), tangents (A4, A5) | One scalar controls answer length. |
| 6 | Tangent rate | 0 to 1 | A4/A5 (decided) | Fraction of turns that may start with an unrelated aside (family, job, weather), always with return-to-topic. Keep it separate from verbosity. |
| 7 | Disclosure policy | open, guarded (needs rapport/open question), minimizing, concealing | MedConceal, Levy et al. 2018, monitor/blunter | Per-fact `reveal_when` plus a global "rapport threshold". Reasons: embarrassment, fear of judgement, fear of the diagnosis. |
| 8 | ICE items | 1-3 ideas, concerns, expectations, each hidden or volunteered | Calgary-Cambridge, ICE | The student is scored on eliciting them, and they make personas feel real. |
| 9 | Scripted untruths | none / minimizing (understate drinking) / false denial / contradictory symptom | A6; Levy et al.; CPB-Bench for the taxonomy of "information contradiction" | Each marked in the case file with `truth` and `stated` values and a `reveal_trigger` ("caught" condition), so judges can see intended contradictions (resolves Q-X1). |
| 10 | Cognitive state | normal, mildly confused | PatientSim | Optional, restricted combinations like PatientSim. |

Keep **demographics out of rows 1-9** by design (H3). Demographics affect only the disease sampler and the backstory facts. For the "test student bias" case (H4), the lever is the case generator, not the patient's honesty.

Big Five: if Avelios or judges ask for it, map style to rough Big Five poles (anxious = high neuroticism; distrustful = low agreeableness; verbose = high extraversion; minimizer = low neuroticism plus low openness to disclose). This mapping is our own heuristic **[not sourced]**; label it that way. Evidence (JMIR, referenced in search results) says persona-prompted LLMs reproduce common patterns but flatten heterogeneity, which is a reason to prefer discrete style labels with behaviour descriptions over scores.

### R6. Difficulty of a simulated-patient case

Findings:
- We found **no validated difficulty taxonomy** for SP scenarios. Psychometric OSCE difficulty is estimated *after the fact* (item-response-theory parameters, station means; PMC3565898 and related), not defined by design. For communication cases, one paper (Advances in Simulation 2021, s41077-021-00176-y) describes building cases "standardized for complexity and the communication skill" and "diverse in demographics and emotional presentation", and keeping extra cognitive tasks out. Challenging-encounter case sets exist (angry father, intimate partner violence, death notification, medical error, treatment refusal) but are not graded.
- Complexity increases deviations in SP portrayal (standardized-examinee study, PMC7346289), which is relevant: harder cases are harder to portray consistently, so LLM patients need tighter state tracking at higher difficulty.
- LLM-side precedents: MAQuE (patient behaviour varies language, cognition, emotion, passive disclosure, and measures effects on the doctor agent); ClinDEF (2512.23440, controlled symptom-profile complexity from a disease knowledge graph); AgentClinic (bias). None defines tiers.

**Proposed definition (ours, built from those parts; mark as a design proposal):**
1. **Diagnostic difficulty** = typicality of presentation (classic vs. atypical), number of plausible differentials, red-flag diagnoses, presence of confounding comorbidities. Can be estimated from the case file (count of competing diagnoses, share of "classic" features present).
2. **Communicative difficulty** = sum of persona burdens: style (neutral 0 to distrustful/impatient 2), literacy, recall, emotional intensity, cognitive state, tangent rate, plus the task (history taking vs. breaking bad news).
3. **Information depth** = number of gated facts, depth of the gating (volunteered, one open question, specific follow-up, rapport needed), and number of scripted untruths.
Score each 0-3, display as three bars, and let the student choose the total (or let C-1 training level map to default values). This is easy to implement as a lookup, and defensible against "why is this case hard".

### R12. Fine-tuning for role-play

**Existing open patient-simulation work (what is actually released):**
- **PatientSim**: no fine-tune. A prompted Llama-3.3-70B; code on GitHub. The paper's own point is that prompting open models was enough, and general benchmark scores did not predict fidelity.
- **Eeyore (2503.00018, Findings of ACL 2025)**: 8B model for depression simulation; SFT on profile-conditioned real conversations, then preference optimization calibrated with 250 expert annotations; claims to beat GPT-4o with prompting on linguistic authenticity and profile adherence. GitHub `MichiganNLP/Eeyore` per a search summary; weights availability **[unverified]**. Domain is mental health, not history taking.
- **StsPatient (2604.12210, Findings of ACL 2026)**: steering vectors with stochastic token modulation to control impairment severity in cognitively impaired SPs; says it "significantly outperforms baselines". A search summary claimed it beats GPT-5-based baselines using Qwen3-8B; the arXiv page did not confirm it **[unverified]**. Interesting for "tune a persona dial", but needs open-weights hosting and white-box access.
- **Multi-turn RL for persona consistency (2511.00222, Oct 2025, CC BY)**: three consistency metrics (prompt-to-line, line-to-line, Q&A) used as RL rewards, with a patient as one of three user roles; reports >55% less inconsistency. Metrics are reusable for our eval **even without the training**. **Maybe** (metrics).
- **BMC Medical Education 2026 (s12909-026-08819-2)**: QLoRA fine-tuned open models on 272 simulated medical interviews (mostly respiratory) vs. commercial models, plus a student app. Page was paywalled for our fetcher; details from search snippet only **[unverified]**. It shows a *small* dataset can be enough for style, not that it beats frontier prompting.
- **CoSER (2502.09082, ICML 2025)**: Llama-3.1-based 8B and 70B role-play models trained on 17,966 characters from 771 books; claims to match or beat GPT-4o on its own and three existing benchmarks (InCharacter 75.80%, LifeChoice 93.47%). Code/models on GitHub `Neph0s/CoSER`. Fiction characters, not patients. **Pitch only** (evidence for the claim).
- **EvoPatient (2412.11716)**, **PatientHub (2602.11684, EMNLP 2026 demo, 16 simulators, GitHub `Sahandfer/PatientHub`)**: PatientHub is a **unified framework** with a CLI for patient profile generation, simulations, and a configurable LLM-as-judge evaluator. Licence of code not confirmed. **Maybe** as a source of a ready judge/rubric harness (check for German or Windows-free install first).
- No open-weights "VIP-like" general patient model on Hugging Face was found in our searches. Absence of evidence only; search the Hub directly.

**Training data (doctor-patient dialogue):**

| Dataset | Content | Size | Licence | Use for role-play fine-tune |
|---|---|---|---|---|
| ACI-Bench | role-played doctor-patient conversations with notes | 207 encounters (67 train, 20 val, 3x40 test) | CC BY 4.0 (GitHub README) | Tiny; good style seed |
| MTS-Dialog | short conversations with note sections | ~1.7k (1,201 train); ~3.6k with back-translation | CC BY 4.0; partly derived from MTSamples | Short, summarization-oriented, little persona |
| NoteChat (2310.15959, ACL Findings 2024) | synthetic dialogues from PMC-Patients notes, multi-agent generation | size and licence not on the arXiv page | unverified | Closest template for generating our own data |
| MedDialog (EN) | forum Q&A between patients and doctors, ~260k English conversations per search summary | large | not confirmed | Not interviews; mostly one-turn Q&A. Poor fit |
| Ch-PatientSim (2601.10951) | Chinese, 591 cases, ~10.5 turns | | release not confirmed | no |
| PatientSim persona set | 37 personas on MIMIC | | PhysioNet credentialed | not available this weekend |

None of these contain persona-tagged or gated-disclosure behaviour from the *patient's* side. The realistic option is **synthetic data from a frontier model** (our case file + persona -> full dialogue -> filter with a judge), which means the fine-tuned student model mostly learns what a prompted teacher already does.

**Evidence that fine-tuning beats prompting:**
- For general character role-play: CoSER and others claim parity or better on their own benchmarks; PACLIC 2025 reports gains on unseen characters; but a PersonaEval study found role-specific fine-tuning did not help role *identification*, and one paper notes raw script dialogue gives limited gains. No head-to-head SFT vs. well-prompted frontier model on the same benchmark was found.
- For patients: Eeyore (domain-specific, with preference optimization), VeriSim noted that medical fine-tuning on standard corpora gave "limited robustness" to patient noise (fine-tuning for *medical doctor* tasks, not patient role).
- Prompting plus structure (state tracking, disclosure gating, verifier) is what recent patient simulators actually rely on (PatientSim, AIPatient, EasyMED, MedConceal, MSPRP).

**Cloud fine-tuning:**
- **OpenAI**: the fine-tuning platform is **closed to new users**, existing customers can create jobs until 2026-12-15, and `gpt-4.1` / `gpt-4.1-mini` fine-tunes shut down on 2027-01-14 (OpenAI docs, checked today). Min 10 examples, ~50 recommended. **Don't use** (we can't access it as new users).
- **Together AI** (and similar LoRA services such as Fireworks): per-token pricing with a minimum charge of $4 per job, LoRA on 8B models is cheap (secondary source ~ $0.48/M tokens for LoRA up to 16B **[unverified]**). Deploying a fine-tuned model needs a dedicated endpoint, which adds cost and latency risk. Gemini/Vertex tuning exists, rates unconfirmed. Treat all prices as unverified; check provider pages.
- **Self-host**: H100 can LoRA-tune an 8B model in about an hour on a few thousand examples, and the 4090 can QLoRA 7-8B. The bottleneck is not GPU time but (1) generating and filtering good dialogues (hours), (2) building a held-out test and a judge to show it beats the prompted baseline (hours), (3) serving it with voice-grade latency (first token <300-500 ms) alongside cloud speech. We rate this **not realistic as the core** within ~1.5 days when the demo must work live.

**Feasibility verdict:** a LoRA on an 8B open model is possible as a stretch experiment (data: ~500-2,000 synthetic dialogues from the persona/case generator; eval: PersonaGym-style or the three consistency metrics above), but the pitch value is higher than the demo value. The live patient should be a prompted frontier model with structured state.

### R20. User simulation, strategic disclosure, deception, drift

**Information-gated disclosure / hidden state:**
- Classical dialogue systems: the **hidden agenda user simulator** (Schatzmann and Young 2009; summarised in 2502.12813) keeps a goal stack and discloses by request; handles coherence well but needs hand-written rules. LLM user simulators (DAUS 2402.13374, DuetSim 2405.13028) found plain prompting makes inconsistencies and hallucination, and fixed them with fine-tuning (DAUS) or a **second LLM verifier** (DuetSim). We found no mainstream user-simulation paper on withholding as such.
- Patient-specific:
  - **SAPS / AIE (2403.08495, Liao et al. 2024)**: state-aware patient simulator; claims to measure leakage (reveals without an effective question) and fabrication. The exact mechanism was not readable **[unverified]**.
  - **MedConceal (2604.08788, Han et al. 2026)**: 300 cases, 600 clinician-LLM interactions; the simulator keeps hidden concerns, tracks whether each was revealed/addressed, and reveals them under theory-grounded communication signals; 159 human clinicians as comparison. No code link on the page.
  - **MAQuE (2509.24958)**: 3,000 patient agents with passive disclosure, "Atomic Information Units" **[AIU detail unverified]**.
  - **EasyMED (2511.14783)**: multi-agent split between case-grounded disclosure control and response generation; "more closely matches human SP" in case consistency and controlled disclosure.
  - **MedDialogRubrics (2601.03023)**: patient agent decoupling medical knowledge from dialogue generation to avoid hallucinated symptoms; 5,200 synthetic cases.
  - **CPB-Bench (2603.29373, CC BY-NC-ND)**: bilingual benchmark on four behaviours: information contradiction, factual inaccuracy, self-diagnosis, care resistance; built on four existing datasets; no dataset link confirmed. A usable taxonomy for scripted untruths.
- **Deception**: no work found on LLM patients that deliberately lie; general deception benchmarks (DecepEval 2610.07967, SWE-DeceptionBench) are in other domains. Ground truth for lying exists on the human side: Levy et al. 2018 (4,510 respondents; ~70% withheld something; main reasons: not wanting to be judged or lectured, not wanting to hear how harmful a behaviour is), and the 2019 follow-up for depression, suicidality, abuse.
- **Design pattern to use** (consistent across sources):
  1. Case file as structured facts: `{id, truth, stated_if_asked, reveal_when: [open_question|specific_question|rapport>=k|follow_up], volunteers: bool, sensitivity, lie: {stated_value, caught_when}}`.
  2. A small **state tracker** (per fact: unrevealed/revealed; rapport score; emotional state) updated after each student turn by a cheap LLM call or rules.
  3. The speaking model receives only facts it may currently say (and the *shape* of facts it must hide), not the full case, which prevents leakage by construction; it can't leak what it doesn't see. Lies are given as `stated` values; the truth shows only after the `caught_when` condition.
  4. A verifier (as in DuetSim, VeriSim) checks each patient utterance against the case file and the state, and rewrites or blocks violations. This costs latency; run it async for the demo or only on flagged turns.

**Character consistency and persona drift:**
- Li et al., COLM 2024 (arXiv 2402.10962): "significant instruction drift within eight rounds" in LLaMA2-70B-chat and GPT-3.5 self-chats; linked to attention decay; **split-softmax** mitigation; code `likenneth/persona_drift`. Needs model internals, so it can't be used on cloud APIs.
- de Araujo et al., EACL 2026 (arXiv 2512.12775, CC BY): persona fidelity falls over long dialogues (100+ turns), most in goal-oriented talks; fidelity and instruction following trade off; as fidelity fades, persona replies converge to the baseline model's voice.
- Choi et al. (2412.00804): identity drift in LLM-agent conversations (agent-to-agent).
- ContextEcho (2605.24279): anchor-based mitigation (periodically restating the persona) in agentic coding sessions **[from snippet]**.
- Multi-turn RL for consistency (2511.00222): trainable approach, with three metrics we can reuse for evals.
- **Benchmarks**: RoleLLM / RoleBench (GPT-4-pipeline-built, prompting benchmark), CharacterEval (2024; conversation, consistency, attractiveness, personality; 77 books, 1,785 characters per CoSER's table), CharacterBench (2412.11912; 22,859 annotated samples, 3,956 characters), RAIDEN (COLING 2025; dialogue-based), InCharacter (psychometric interviews), PersonaGym (2407.18416; 150 environments, 200 personas, 10,000 questions, dynamic LLM-judged "PersonaScore"), PingPong (2409.06820), RPEval (2505.13157), CoSER's own test set. PersonaEval (2508.10014) found LLM judges are not good at identifying roles, so don't over-trust a single LLM judge.
- **Practical mitigations for us (all prompt-level and cheap):** compact persona/state block re-injected at the *end* of the context every turn (recency beats a long system prompt); cap history length with a running summary of the *facts already revealed*; keep style instructions as behaviours, not adjectives; a periodic "in-character check" by a judge on the last turn; scripted regression dialogues (same student questions replayed against each version) to measure drift (answers Q-G3).

## 3. Already solved vs. open

| Area | Already solved (usable) | Open or ours to build |
|---|---|---|
| Demographic persona skeletons | Nemotron-Personas-Germany (CC BY 4.0, census-grounded rows) | Linking demographics to *clinical* attributes; population-aligned personality; health fields |
| Persona axes for patients | PatientSim axes; DischargeBench, MAQuE, AIPatient variants | A German-context, validated set; Big Five mapping; ICE as a first-class axis |
| Gated disclosure | MedConceal, EasyMED, MAQuE, SAPS, AIPatient patterns; verifier idea (DuetSim, VeriSim) | Public, reusable implementation; per-fact reveal conditions with rapport |
| Lying / minimising | Human base rates (Levy et al.); doctor-side benchmark (CPB-Bench) | **LLM patient that lies on a script, with a "caught" condition and student feedback**: no prior system found |
| Consistency over long dialogues | Metrics (2511.00222), benchmarks (PersonaGym etc.), prompt-level mitigations | Reliable consistency for medical-fact-level state in voice mode; no validated realism scale for LLM patients |
| Case difficulty | Ingredients (MAQuE, ClinDEF, OSCE psychometrics) | A validated, designable difficulty definition (we propose one) |
| Fine-tuning for role-play | Eeyore, CoSER (domain-specific proof of concept); QLoRA recipes | A general open patient-simulation model for history taking; head-to-head vs. frontier prompting |

## 4. Recommendations

### Use now
- **Nemotron-Personas-Germany** as the demographic/biographical sampler (CC BY 4.0, HF). Filter inconsistent rows; use structured columns; do **not** let it set honesty/behaviour (H3). Setup: minutes (`datasets` load, sample, plus a few rules).
- **PatientSim-style persona axes** as prompt modules, extended with disclosure policy, ICE items, tangent rate, verbosity, and scripted untruths (parameter table above). Cost: a few hours of prompt design.
- **Structured fact file with `reveal_when` and `lie` fields, a small state tracker, and a speaker model that sees only currently-revealable facts.** This is the core mechanism for "reveals only when asked right" and for deliberate contradictions with a visible "intended" flag (resolves Q-X1).
- **Per-turn persona/state re-injection** plus a replayable regression dialogue set (drift test; Q-G3).
- **Difficulty composite** (diagnostic + communicative + information depth), used as the case-creator UI knob.

### Maybe
- **A verifier pass** (claim-checks utterance against case file), VeriSim/DuetSim-style, if latency allows (async or only on flagged turns).
- **PatientHub** for judge/rubric scaffolding; **PersonaGym** or the three consistency metrics (2511.00222) for eval; both only if install time is under an hour.
- **LoRA fine-tune of an 8B open model** (H100/4090) as a stretch experiment with synthetic dialogues from our own pipeline, evaluated against the prompted baseline on replayed dialogues. Only if everything else is stable by Saturday night.
- NVIDIA Data Designer for the persona-generation pipeline, if the team already knows it.
- Nemotron-Personas-USA/UK as fallbacks.

### Pitch only
- Population-aligned Big Five sampling (Hu et al., 2509.10127); the Data Designer-style probabilistic-graph + LLM-narrative architecture as our "grounded generation" story.
- Fine-tuned patient model and preference-optimization (Eeyore, CoSER) as roadmap; "with real SP recordings (Münster) we could train a style model".
- Steering-vector control of persona severity (StsPatient) and split-softmax anti-drift (needs white-box models).
- Lying/withholding as a research contribution: "first LLM simulated patient with scripted, student-detectable untruths, grounded in nondisclosure prevalence data".

### Don't use
- **PersonaHub** (non-commercial licence, not grounded in demographics).
- **OpenAI fine-tuning** (closed to new users; gpt-4.1 fine-tunes retire 2027-01-14).
- **PatientSim data / MIMIC-derived sets** (PhysioNet credentialing, not possible this weekend).
- **MedDialog and MTS-Dialog as role-play training data** (forum Q&A or summarization-oriented; wrong format).
- AgentClinic-style demographic "implicit bias" prompts applied to the patient (violates H3).

## 5. Sources

Persona datasets and generation
- Nemotron-Personas collection: https://huggingface.co/collections/nvidia/nemotron-personas
- Nemotron-Personas-Germany (HF): https://huggingface.co/datasets/nvidia/Nemotron-Personas-Germany
- NGC entry Germany-Extended: https://catalog.ngc.nvidia.com/orgs/nvidia/nemotron-personas/resources/nemotron-personas-dataset-de_de/-
- Nemotron-Personas-USA blog: https://huggingface.co/blog/nvidia/nemotron-personas-usa
- Designing Nemotron-Personas (Data Designer dev notes): https://docs.nvidia.com/nemo/datadesigner/v0.9.1/dev-notes/designing-nemotron-personas
- PersonaHub paper: https://arxiv.org/abs/2406.20094 ; HF card: https://huggingface.co/datasets/proj-persona/PersonaHub ; GitHub: https://github.com/tencent-ailab/persona-hub
- Population-Aligned Persona Generation: https://arxiv.org/abs/2509.10127
- Agentic Society: https://arxiv.org/pdf/2409.10550

Patient simulators and personas
- PatientSim: https://arxiv.org/abs/2505.17818 ; HTML https://arxiv.org/html/2505.17818v2 ; code https://github.com/dek924/PatientSim ; data https://physionet.org/content/persona-patientsim/1.0.0/
- AgentClinic: https://arxiv.org/abs/2405.07960
- AIPatient: https://arxiv.org/abs/2409.18924
- EasyMED / SPBench (Human or LLM as Standardized Patients?): https://arxiv.org/abs/2511.14783
- MAQuE ("The Dialogue That Heals"): https://arxiv.org/abs/2509.24958
- MedConceal: https://arxiv.org/abs/2604.08788
- CPB-Bench ("Beyond Idealized Patients"): https://arxiv.org/abs/2603.29373
- SAPS / AIE: https://arxiv.org/abs/2403.08495
- VeriSim: https://arxiv.org/abs/2604.10441 ; code https://github.com/mohitmarvania/VeriSim
- PatientHub: https://arxiv.org/abs/2602.11684 ; https://github.com/Sahandfer/PatientHub
- Multi-Stage Patient Role-Playing (Ch-PatientSim): https://arxiv.org/abs/2601.10951
- DischargeBench: https://arxiv.org/abs/2609.20827
- MedDialogRubrics: https://arxiv.org/pdf/2601.03023v1
- ClinDEF: https://arxiv.org/html/2512.23440v1
- Agentic AI framework for training GP students (Big Five personalities): https://arxiv.org/abs/2512.18440
- EvoPatient / agent coevolution: https://arxiv.org/abs/2412.11716
- Patient-Psi: https://arxiv.org/abs/2405.19660 ; https://github.com/ruiyiw/patient-psi
- Eeyore: https://arxiv.org/abs/2503.00018
- StsPatient: https://arxiv.org/abs/2604.12210
- Consistently Simulating Human Personas with Multi-Turn RL: https://arxiv.org/abs/2511.00222
- BMC Med Educ QLoRA interview study: https://link.springer.com/10.1186/s12909-026-08819-2 (paywalled for our fetcher)

Role-play, drift, benchmarks
- CoSER: https://arxiv.org/abs/2502.09082 ; https://github.com/Neph0s/CoSER
- Persona drift / instruction instability (Li et al.): https://arxiv.org/abs/2402.10962 ; https://github.com/likenneth/persona_drift
- Persistent Personas?: https://arxiv.org/abs/2512.12775
- Identity drift in LLM agents: https://arxiv.org/abs/2412.00804
- PersonaGym: https://arxiv.org/abs/2407.18416
- CharacterBench: https://arxiv.org/abs/2412.11912
- RAIDEN: https://aclanthology.org/2025.coling-main.735.pdf
- PingPong: https://arxiv.org/abs/2409.06820
- RPEval: https://arxiv.org/abs/2505.13157
- PersonaEval: https://arxiv.org/abs/2508.10014
- Role-playing survey ("Oscars of AI Theater"): https://arxiv.org/abs/2407.11484
- User simulators in TOD: https://arxiv.org/abs/2502.12813 ; DAUS https://arxiv.org/abs/2402.13374 ; DuetSim https://arxiv.org/abs/2405.13028

Medical communication and difficulty
- Levy et al., patient nondisclosure, JAMA Netw Open 2018: https://pmc.ncbi.nlm.nih.gov/articles/PMC6324389
- Murtagh et al., ICE critique, Medical Education 2022: https://spiral.imperial.ac.uk/entities/publication/086b3e94-836e-4b64-98e0-098400e03ce4
- Calgary-Cambridge explanation and planning: https://www.physio-pedia.com/Calgary-Cambridge_Guide_to_Explanation_and_Planning
- Communication-focused SP case design: https://link.springer.com/10.1186/s41077-021-00176-y
- Standardized examinees / OSCE complexity: https://www.ncbi.nlm.nih.gov/pmc/articles/PMC7346289/
- OSCE station difficulty (IRT): https://pmc.ncbi.nlm.nih.gov/articles/PMC3565898

Dialogue datasets
- ACI-Bench: https://github.com/microsoft/clinical_visit_note_summarization_corpus ; paper https://arxiv.org/abs/2306.02022
- MTS-Dialog: https://github.com/abachaa/MTS-Dialog
- NoteChat: https://arxiv.org/abs/2310.15959
- MedDialog: referenced in search results only; verify the licence on its HF/GitHub page.

Fine-tuning services
- OpenAI supervised fine-tuning docs: https://developers.openai.com/api/docs/guides/supervised-fine-tuning
- Together AI fine-tuning pricing: https://docs.together.ai/docs/fine-tuning-pricing
