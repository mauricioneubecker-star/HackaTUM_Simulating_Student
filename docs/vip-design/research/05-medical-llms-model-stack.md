# 05 · Medical LLMs and the model stack (R9, R17-models, R12-technical, hallucination checking)

Research date: 2026-11-28. Method: web search plus fetches of a few primary pages. Anything marked **[unverified]** came from a search summary or a secondary source and was not checked against the primary page. Model names like "GPT-6", "Claude Sonnet 5.5" appear in the Artificial Analysis article dated 2026-10-19, which I fetched; I could not check their pricing or API availability. Time budget was short, so several items (Meditron, OpenBioLLM, BioMistral, Med42, UltraMedical, HuatuoGPT-o1) are covered from general knowledge up to 2025 and **not re-verified for late 2026**.

## 1. Summary

- **Frontier general models beat medical-specific ones on current evidence.** A Nature Medicine paper (2026; preprint arXiv 2512.01191) found general models (GPT-5.2, Gemini 3.1 Pro, Claude Opus 4.6) beat the clinical tools OpenEvidence and UpToDate Expert AI on all three evaluations (preprint: 91.7% vs 74.8% on a MedQA/HealthBench subset). Caveat: OpenEvidence disputes it, citing a conflict of interest. Those are RAG products, not open-weight medical LLMs, but the direction matches earlier work (e.g. OpenMedLM: prompt engineering can beat fine-tuning).
- **Open medical LLMs are still useful in one niche: self-hosted, small, cheap.** MedGemma 1.5 4B (Jan 2026) scores 69.1 on MedQA; MedGemma 1 27B scores 85.3 (Google model card). Frontier general models reach ~90-95% on MedQA-USMLE (arXiv 2611.00460: 14 LLMs, 67.5-94.7%). Baichuan-M3 (Jan/Feb 2026, open weights) self-reports HealthBench 65.1, above GPT-5.2-High; **self-reported, no independent check found**.
- **For offline case generation, use a frontier general model via API** (Claude Sonnet/Opus, Gemini Pro, GPT) with structured output and a guideline excerpt in context. Latency and cost do not matter offline, and quality and instruction-following do. A medical open model (MedGemma 27B or Baichuan-M3) is a **Maybe** as a second opinion or to satisfy the "medical LLM" decision (F4).
- **The "medical LLM generates cases" decision (F4) is defensible only as a pitch.** The honest framing: "case generation by the strongest model available, grounded in guidelines, then verified by a second model", not "domain model beats frontier".
- **Live role-play: a fast, non-reasoning frontier model** (Gemini Flash class, Claude Haiku/Sonnet class, GPT mini class) or a speech-to-speech realtime API. Reported TTFT for the fast tiers is roughly 0.35-0.6 s (secondary blogs, **[unverified]**). Reasoning/"thinking" modes add seconds and must be off.
- **Fine-tuning is not worth it this weekend for the live patient.** The strongest evidence for fine-tuning persona consistency is RL with consistency rewards (arXiv 2511.00222, ~55% fewer inconsistencies), which is not a weekend job. PatientSim (arXiv 2505.17818) reaches 3.7-3.9/4 persona ratings from clinicians with prompting alone. A LoRA is feasible technically (14B QLoRA fits a 4090), but data, evaluation, and hosting the result next to cloud voice are the blockers. Treat it as pitch.
- **Hallucination checking:** use a source-grounded LLM check (NLI-style: claim vs structured case file) rather than a medical-knowledge benchmark model. MedHallu, Med-HALT and MedHal exist but are mostly QA-hallucination benchmarks, useful to justify the method, not to run in the demo.
- **OpenAI has wound down its fine-tuning platform** (notice dated 2026-05-08, per search summary **[unverified]**). Together AI has the broadest LoRA fine-tuning list (Qwen 3.5/3.8, Gemma 4, Llama, GPT-OSS, DeepSeek, GLM). No evidence found for Claude fine-tuning.

## 2. R9: Medical LLMs, foundation-model suitability

### 2.1 Landscape table

Verified = checked on a primary page this session.

| Model | Size / licence | Evidence | German | Hosting | Offline case-gen fit | Verdict |
|---|---|---|---|---|---|---|
| **MedGemma 1.5 4B** (Google, Jan 2026) | 4B multimodal; HAI-DEF terms of use (Gemma-style, not Apache) | MedQA 69.1 (MedGemma 1: 64.4; Gemma 3 4B: 50.7) (verified, model card). Adds 3D CT/MRI, pathology, document understanding | Not documented; safety evals mostly English (verified) | Any GPU, 4090 easily, 2080 (8 GB) possible quantised | Weak for text generation | **Pitch only** (imaging is irrelevant to us) |
| **MedGemma 1 27B** (text / multimodal, mid 2025) | 27B; HAI-DEF terms | MedQA 85.3 for the multimodal 27B (verified); a text-only 27B variant is reported higher (87.7, **[unverified]**) | Undocumented | bf16 ~54 GB: H100 yes; 4090 only 4-bit (~16 GB) | OK as second opinion | **Maybe** |
| **Baichuan-M3** (Jan-Feb 2026; arXiv 2602.06570) | Size not confirmed in my sources; open weights on HF; licence not checked | Self-reported HealthBench 65.1, HealthBench-Hard 44.4, above GPT-5.2-High; focus on clinical *inquiry* (history-taking), relevant to us | Chinese/English focus; German unknown | Likely needs H100 | Interesting, because trained on inquiry; **check licence and size on HF before relying** | **Maybe** (read the paper) |
| **Baichuan-M2 32B** (Sep 2025; arXiv 2509.02208) | 32B; open | Self-reported HealthBench-Hard >32 | Weak/unknown | H100; 4090 quantised | Superseded by M3 | **Don't use** |
| **MedGPT-oss** (arXiv 2603.00842, Mar 2026) | 20B open-weight VLM, built on gpt-oss | Authors claim best open results on harder OOD benchmarks **[unverified]** | Unknown | Fits 4090 (4-bit) / H100 | Unknown | **Maybe** (low priority) |
| **Meditron** (EPFL, 2023, Llama-2 based) | 7B/70B, Llama-2 licence | MedQA far behind 2025+ models | No | - | Outdated | **Don't use** |
| **OpenBioLLM, BioMistral, Med42, UltraMedical, HuatuoGPT-o1** (2024 - early 2025) | 7-70B; Llama/Mistral licences; HuatuoGPT-o1 is a reasoning model | Strong for their time; I did not re-check 2026 standing. All pre-date Gemma 4 / Qwen 3.5-class general models | Mostly English (HuatuoGPT: Chinese) | 7-8B fits 4090 | General Qwen/Gemma 4 class is probably better; **[unverified, not re-benchmarked]** | **Don't use** |
| **FineMed-de continual-pretrain 7B** (arXiv 2604.19394, Apr 2026) | 7B research models | Authors report German medical gains for 7B, compared to larger general models | German | 4090 | Research artefact, not a drop-in | **Pitch only** (German angle) |
| **Frontier general models**: Claude Sonnet 5.5 / Opus 5.5 / Fable 5.1, GPT-6 family (Luna/Sol/Astra), Gemini 3.x/4, DeepSeek V4.1 Flash, Qwen 3.8 | API | HealthBench (length-adjusted, Artificial Analysis, 2026-10-19, verified): Sonnet 5.5 62.1, DeepSeek V4.1 Flash 60.9, GPT-6.1 Sol 58.5, GPT-6 Luna 54.6. HealthBench Professional: GPT-6 Astra 66.0, GPT-6.1 Sol 65.1, Sonnet 5.5 63.0 | Strong multilingual, German fine | API | Best choice | **Use now** |

Notes on the numbers: aggregators disagree on who leads HealthBench (BenchLM says Opus 5.5 leads raw at 68.1; Artificial Analysis shows Opus 5.5 dropping from 71.4 raw to 59.9 length-adjusted because answers are ~5,900 characters). Takeaway: **verbosity inflates HealthBench**; for role-play a short-answer model is what we want anyway. Cost per task on HealthBench: GPT-6 Luna ~$0.002, DeepSeek V4.1 Flash ~$0.005, Sonnet 5.5 ~$0.08 (verified in the AA article).

Cloud API availability of medical models: MedGemma is on Vertex AI Model Garden (my knowledge, **[not re-verified]**); other open medical models are HF-only, so you host them (H100) or use Together/Fireworks-style hosts only if they list them (not checked).

### 2.2 Do domain-specific medical LLMs beat frontier general models?

Evidence, newest first:

1. **Nature Medicine 2026 (preprint arXiv 2512.01191, Dec 2025):** general-purpose frontier tools outperformed OpenEvidence and UpToDate Expert AI in all three evaluations, including a blinded physician-rated one (12 clinicians). Preprint: 91.7% vs 74.8% on 1,000 MedQA/HealthBench questions. Caveats: the comparison was against RAG clinical tools (not open medical LLM weights), and OpenEvidence disputes the study and was involved in data collection.
2. **arXiv 2611.00460 (Nov 2026), "From Small to Large":** 14 LLMs on MedQA-USMLE: 67.5-94.7%; discusses benchmark contamination and size. I could not read the full text (PDF fetch failed), so **who is on top is unverified**. Contamination caveat applies to all MedQA claims.
3. **PsychiatryBench (arXiv 2509.09711):** general frontier models beat medical-specific models.
4. **OpenMedLM (2024):** prompt engineering a general open model matched or beat medical fine-tunes on MedQA.
5. **Counter-evidence:** Baichuan-M3 (self-reported HealthBench 65.1 vs GPT-5.2-High) and MedGemma 27B (MedQA 85.3 at 27B) show specialised open models are competitive **at their size**, and Gemma 3 4B to MedGemma 1 4B is +13.7 MedQA points. So domain tuning helps small models; it does not beat the best frontier models. FineMed-de also shows gains for 7B on German tasks.
6. **PatientSim (arXiv 2505.17818)** evaluated only general models and notes that general benchmark strength does not always correlate with simulation fidelity. Nobody has shown a medical LLM is a better *simulated patient*.

**Conclusion:** at the frontier, general models win or tie; medical models matter when you need a small, self-hosted, private model. For our offline pipeline, use frontier models via API and report a medical open model only as a cross-check.

## 3. R17: model per pipeline part

### 3.1 Case generation (medical correctness, JSON output)
- Use a frontier general model with schema-constrained output (Claude structured outputs / tool use, Gemini `responseSchema`, OpenAI structured outputs) and put the guideline excerpt (retrieved) into the prompt. Latency is irrelevant; reasoning mode on is fine and helpful.
- Second pass by a *different* model family (e.g. generator Claude, reviewer Gemini or GPT, or MedGemma 27B on the H100) checking medical plausibility. Different families reduce correlated errors.
- Verdict: **Use now**: frontier API. **Maybe**: MedGemma 27B / Baichuan-M3 as reviewer. Cost: a few cents per case at the Sonnet price class; hundreds of cases for under tens of dollars (rough estimate, my calculation from the AA per-task figures).

### 3.2 Live role-play
Requirements: low TTFT, short turns, persona stability, works with streaming TTS.
- Option A (cascade, STT -> LLM -> TTS): use a fast non-reasoning model. Reported TTFT for Claude Haiku 4.5 ~0.6 s and Gemini Flash similar or slightly faster; Gemini 2.5 Flash-Lite ~0.35 s (secondary blogs **[unverified]**, and TTFT depends on server location per Artificial Analysis). Check the current Artificial Analysis page for the 2026 fast tiers (GPT-6 Luna, Gemini 4 Hydrogen/Flash, Mistral Small 4 are named as lowest time-per-task there; I found no TTFT numbers). Reasoning models: seconds of delay (one secondary source: 27.9 s TTFT for GPT-5.5 high, **[unverified]**), so disable thinking.
- Option B (speech-to-speech realtime API): better for interruptions and prosody (see R22 in another report) but gives less control over the case-file constraint.
- PatientSim's best open backbone was Llama 3.3 70B (persona 3.68/4, factual entailment 98.1%); small models (7-8B) contradicted the case more. So **do not drop below ~mid-size/fast-frontier tier for the patient** or consistency suffers.
- Keep the structured case file in the system prompt (cached). Prompt caching cuts TTFT and cost for a long static case.
- Verdict: **Use now**: fast frontier model with thinking off, case file in system prompt.

### 3.3 Consistency / hallucination checking against the case file
- Task shape: given (case file, patient utterance), is the claim supported / contradicted / not-in-file-but-plausible? This is NLI-style; PatientSim uses exactly this (entailment rate for supported sentences, plausibility for unsupported ones), so you can copy the metric design.
- Two uses: (a) **offline**: replay scripted student conversations and score every patient sentence (also gives you demo numbers: "98% of patient statements entailed by the case file"); (b) **online**: optional async checker after each turn that flags contradictions (not blocking, because of latency), or a cheap guard-model before TTS only if latency allows.
- Model: a small fast model (Haiku/Flash/GPT-6 Luna class) for online, a stronger model for offline audit. MedQADE (arXiv 2607.01103) found Gemini 3 Flash closest to physician agreement as an LLM grader of German clinical answers, with wide CIs.
- Verdict: **Use now** (offline audit and a lightweight online check).

### 3.4 Student evaluation and feedback
- Needs reasoning over a transcript against guideline checklist: use a stronger reasoning-capable frontier model, async, after the encounter (latency tolerant). Provide a structured rubric (Calgary-Cambridge items, key features) and the case file. Keep outputs short; HealthBench shows verbose answers are rewarded by naive scoring, so ask explicitly for concise feedback.
- Verdict: **Use now** (frontier model, JSON rubric output).

### 3.5 Lay-language rewriting
- Probably not a separate model: generate lay phrasings in the case-generation step (symptom -> 2-3 lay phrasings, per persona register) and store them in the case file; the live model picks from them. Cheap fast model can do a runtime rewrite if needed.
- Verdict: **Use now** (part of case generation); no dedicated model.

## 4. R12 (technical): fine-tuning feasibility

**Tooling (all exist and are current):** Unsloth (docs state 2x faster, 70% less VRAM; Qwen3 14B fits a 16 GB T4 for QLoRA), Axolotl, TRL. Sources: Unsloth docs. Third-party guides: QLoRA on 13-14B ~10 GB VRAM, so fits a 4090 (24 GB) and a 4060 only for ≤8B; LoRA (16-bit) on 14B ~24 GB tight on 4090, fine on H100. 2080 (8 GB): only ≤3-4B QLoRA.

**Time:** I did not find a sourced figure for 14B on a 4090. Only: 3B model, 500 examples ≈ 5-10 min on a 4090 (a guide). My estimate **[unverified]**: a 7-14B QLoRA with ~2-5k conversations of ~1-2k tokens is roughly 1-3 h on a 4090, well under an hour on an H100. The compute is not the bottleneck.

**Real bottlenecks:**
1. Training data. You would have to synthesize dialogues with a frontier model (distillation), which costs API money and inherits its style; public doctor-patient transcripts exist but are mostly doctor-voice, and the patient side is what you need.
2. Evaluation: proving it beats a well-prompted frontier model needs a test harness (see section 3.3) and a baseline run. In ~1.5 days that is the entire weekend.
3. Serving: a tuned open model must be hosted on your H100 or via Together (fine-tuning supported for Qwen 3.5/3.8, Gemma 4, Llama 3.x, GPT-OSS 20B/120B; per docs.together.ai, fetched). Contradicts "cloud APIs" unless you accept a Together endpoint (dedicated endpoint availability varies per model; check `tg models configs`). Latency and reliability risk in a live demo.
4. Evidence: the best published gains come from multi-turn RL with consistency rewards (arXiv 2511.00222: >55% inconsistency reduction), which is much heavier than SFT. NeurIPS 2026 paper "From Persona Specifications to Realized Behaviour in Medical Dialogue Simulation" says richer persona specs do not reliably give richer behaviour: a limit of prompting, but also a warning that fine-tuning will not trivially fix it (details not read).

**Cloud fine-tuning services:** Together AI (broad LoRA list, full FT for Qwen/Gemma 4/Llama); AWS SageMaker AI (serverless RFT for gpt-oss-120b, Qwen, DeepSeek distills, Llama 3.2 3B, March 2026); Alibaba Model Studio (Qwen). OpenAI fine-tuning platform reported being wound down (May 2026, **[unverified]**). Vertex AI Gemini tuning exists per LiteLLM docs, but I did not verify which Gemini versions. No evidence Claude can be fine-tuned by users.

**Verdict:** worth it? **No for the weekend demo.** Judges score naturalness, consistency, personality; these are better bought with prompt design (persona card, "reveal rules", tangent budget parameters), case-file grounding, and the consistency checker. Fine-tuning is a pitch slide ("next step: RL with consistency reward using the checker as reward"). If someone has spare capacity, the only cheap experiment: LoRA on Qwen/Gemma 4 ≤14B with ~1-2k synthetic dialogues, evaluated with the same checker, with a hard Sunday-morning cut-off.

## 5. Medical hallucination and consistency checking: methods

| Resource | What it is | Use for us |
|---|---|---|
| **MedHallu** (arXiv 2502.14302; medhallu.github.io) | 10k QA pairs from PubMedQA with generated hallucinated answers in easy/medium/hard tiers. Project page: GPT-4o detection F1 ≈ 0.74 without knowledge, ≈ 0.88 with knowledge added (not checked against the paper) | Justifies "give the checker the source" (knowledge in context raises detection a lot) and "hard cases remain hard". Pitch ammunition; not runnable in demo |
| **Med-HALT** (arXiv 2307.15343) | Hallucination tests from medical exam questions across countries | Background only; tests model's own medical knowledge, not grounding |
| **MedHal** (arXiv 2504.08596) | Hallucination detection dataset from clinical notes, articles, patient text; QA/summarisation/NLI with explanations | Closest to "check claim vs source document"; possible few-shot examples or a small detector. Numbers not read |
| **PatientSim metrics** (arXiv 2505.17818) | Sentence-level entailment/plausibility against patient record; dialogue-level information consistency | Copy this design: split each patient utterance into claims, label supported / contradicted / unsupported-plausible / unsupported-implausible |
| **MedMT-Bench** (arXiv 2603.23519) | Long multi-turn medical conversation memory | Possible test ideas for memory over long dialogues; not read in detail |

Practical design: (1) case file as JSON with stable fact IDs; (2) after each patient utterance (or offline replay), an LLM judge outputs claims with the fact ID that supports or contradicts them; (3) an allowed "improvised detail" class (e.g. patient's dog name) that is plausible and non-contradictory, to avoid flagging normal conversation; (4) mark intentional lies in the case file (Q-X1) so the checker treats them as "intended contradiction with truth_flag" and the judges can see the labelling.

## 6. Recommended model per pipeline part

| Pipeline part | Recommended model | Why | Backup |
|---|---|---|---|
| Case generation (offline) | Frontier general model with structured outputs (Claude Sonnet/Opus 5.x or Gemini Pro class), guideline excerpts in prompt | Best quality, latency irrelevant, schema-constrained JSON | GPT-6 class; DeepSeek V4.1 Flash for cheap bulk (HealthBench 60.9 at ~$0.005/task) |
| Case review (offline) | Different-family model, optionally MedGemma 27B on H100 | Independent errors; gives the "medical LLM" story | Baichuan-M3 after licence/size check |
| Live role-play | Fast non-reasoning frontier model (Haiku/Flash/Luna class), thinking off, case file cached in system prompt; or realtime speech-to-speech API | TTFT roughly 0.35-0.6 s class, persona control | Larger model only if TTFT acceptable; avoid ≤8B (more contradictions per PatientSim) |
| Consistency checker | Small fast model online (async), stronger model offline audit | NLI-style claim vs case file | Gemini Flash (best grader in MedQADE) |
| Student evaluation | Strong frontier model with reasoning, async post-encounter | Needs rubric reasoning over a transcript, no latency limit | Same family as generator |
| Lay-language | Done in case generation; fast model at runtime if needed | No separate model needed | - |
| Fine-tuned model | None for weekend | See section 4 | Pitch: RL with checker as reward |

## 7. Already solved vs open

**Solved or good enough:** structured JSON generation; medical Q&A at frontier level; prompt-based persona simulation with decent fidelity (PatientSim 3.7-3.9/4 by clinicians, but English, text-only, MIMIC-based); source-grounded fact checking with LLM judges; accessible LoRA tooling.

**Open / weak:** persona drift over long conversations and negative emotions (PatientSim: models struggle with impatience/distrust); deliberate lying and strategic disclosure (little work); German medical performance of open medical models (almost no data: MedGemma German untested in anything I found); independent validation of Baichuan-M3 claims; a validated realism scale for simulated patients; head-to-head fine-tune vs prompt on a patient-simulation benchmark (I found none); latency numbers for the newest 2026 models (I found no reliable TTFT for them).

## 8. Recommendations for this project

**Use now**
- Frontier general model (API) for offline case generation with schema-constrained output and retrieved guideline text.
- Fast non-reasoning frontier model for the live patient; case file in a cached system prompt; thinking off.
- PatientSim-style claim-level consistency checker (offline replay and async online flag); report an "entailment rate" in the demo/pitch.
- Frontier model for student feedback with a rubric (async).
- Lay phrasings produced at case-generation time.

**Maybe**
- MedGemma 27B (H100, 4-bit on 4090) as an independent reviewer of generated cases; Baichuan-M3 likewise after reading arXiv 2602.06570 and checking licence/size.
- Together AI LoRA of a ≤14B model with synthetic dialogues, only if one person has free time and the checker exists; hard stop Sunday morning.
- MedHal data as few-shot examples for the checker.

**Pitch only**
- Fine-tuning the patient with consistency-reward RL (arXiv 2511.00222 approach), using our checker as reward.
- German continual pre-training (FineMed-de) as the route for a German version; MedGemma 1.5 imaging features.
- "Medical LLM vs frontier" slide: the Nature Medicine evidence shows why we use frontier + guideline grounding + verification instead of trusting one model.

**Don't use**
- Meditron, OpenBioLLM, BioMistral, Med42, UltraMedical, HuatuoGPT-o1, Baichuan-M2, MedGemma 1.5 4B for text generation: older/smaller than the general models available, no German evidence (older ones not re-benchmarked, see caveat at top).
- Reasoning/"thinking" modes in the live loop.
- Claims of "medical LLM is more accurate" in the pitch without the caveats above.

## 9. Sources

- MedGemma 1.5 model card: https://developers.google.com/health-ai-developer-foundations/medgemma/model-card (fetched)
- MedGemma 1.5 technical report: https://arxiv.org/abs/2604.05081 ; MedGemma technical report (v1): https://arxiv.org/abs/2507.05201
- Google blog MedGemma 1.5 / MedASR: https://research.google/blog/next-generation-medical-image-interpretation-with-medgemma-15-and-medical-speech-to-text-with-medasr/
- Artificial Analysis, HealthBench / Professional (2026-10-19): https://artificialanalysis.ai/articles/healthbench-professional-health-conversations (fetched)
- HealthBench (OpenAI): https://arxiv.org/abs/2505.08775 ; leaderboards: https://benchlm.ai/benchmarks/healthBench, https://llm-stats.com/benchmarks/healthbench-raw
- General vs clinical AI tools: https://arxiv.org/abs/2512.01191 ; JMIR coverage https://www.jmir.org/2026/1/e108066
- "From Small to Large" MedQA/contamination: https://arxiv.org/abs/2611.00460
- PsychiatryBench: https://arxiv.org/abs/2509.09711
- OpenMedLM: https://www.ncbi.nlm.nih.gov/pmc/articles/PMC11187169/
- Baichuan-M3: https://arxiv.org/abs/2602.06570 ; Baichuan-M2: https://arxiv.org/abs/2509.02208
- MedGPT-oss: https://arxiv.org/abs/2603.00842
- Meditron-70B: https://arxiv.org/abs/2311.16079
- German: FineMed-de https://arxiv.org/abs/2604.19394 ; MedQADE https://arxiv.org/abs/2607.01103 ; German S3 guideline benchmark (GMDS 2025) https://conferences.publisso.de/en/conferences/gmds2025/25gmds059
- PatientSim: https://arxiv.org/abs/2505.17818 ; multi-turn RL persona consistency: https://arxiv.org/abs/2511.00222 ; multi-stage patient role-play: https://arxiv.org/abs/2601.10951 ; persona spec vs realised behaviour (NeurIPS 2026): https://neurips.cc/virtual/2026/169222
- Hallucination: MedHallu https://arxiv.org/abs/2502.14302 and https://medhallu.github.io ; Med-HALT https://arxiv.org/abs/2307.15343 ; MedHal https://arxiv.org/abs/2504.08596 ; MedMT-Bench https://arxiv.org/abs/2603.23519
- Fine-tuning: Together AI supported models https://docs.together.ai/docs/fine-tuning/supported-models (fetched); OpenAI fine-tuning update https://openai.com/index/introducing-improvements-to-the-fine-tuning-api-and-expanding-our-custom-models-program/ ; AWS SageMaker RFT https://aws.amazon.com/about-aws/whats-new/2026/03/amazon-sagemaker-ai-serverless-additional-models ; Unsloth Qwen3 https://unsloth.ai/docs/models/tutorials/qwen3-how-to-run-and-fine-tune
- Latency: Artificial Analysis methodology https://artificialanalysis.ai/methodology/performance-benchmarking ; leaderboard https://artificialanalysis.ai/leaderboards/models ; secondary blogs https://dev.to/kunal_d6a8fea2309e1571ee7/5-llm-apis-tested-for-latency-real-data-2026-3e4o (unverified quality)
