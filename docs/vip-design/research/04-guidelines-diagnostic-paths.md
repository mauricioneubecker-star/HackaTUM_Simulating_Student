# 04 · Guidelines, lay language, diagnostic paths, assessment, simulated diagnostics (R5, R7/R19, D1/D4, B1–B6)

Research date: 2026-11-28. Method: web search plus a few page fetches. **Verified** = seen on a fetched page or search result today. **Unverified / from memory** = flagged inline. Search-result snippets were summarised by a tool, so exact figures in preprints are provisional.

## 1. Summary

- **Do not make guideline text the runtime source of truth.** AWMF reuse terms are unclear (no TDM or redistribution licence found; the model contract is a 2014 draft) and guidelines are PDFs. For the weekend, use guidelines as inputs to an offline "case-card" generation step for 3–5 hand-picked diseases, and store the result as a structured JSON case file. Say in the pitch that the pipeline generalises.
- **Lay language:** no German lay-vocabulary resource is usable as data (Was hab' ich? has no found licence or dataset). An LLM can do the jargon→lay step. Guard it with a small curated "symptom → lay phrases" table per case (generated once, reviewed). The CHV is English and only partly usable (4% coverage in one study; UMLS licence needed).
- **Semantic search over guidelines:** not needed for the demo if the case is pre-generated. If wanted, BM25 plus bge-m3 hybrid. A 2025 German S3 guideline study found BM25 (82.0%) beat bge-m3 (78.4%); retrieval errors caused 80% of wrong answers.
- **Representing paths (R7/R19):** the practical answer is a flat, *typed checklist with weights and optional partial-order constraints*, not GLIF/PROforma/Asbru/CQL. CPG-on-FHIR (v2.0.0 STU2) is the "right" standard to cite in the pitch but too heavy to build in 24h.
- **Process mining (pm4py)** can do conformance checking on an event log, but a student path is a mostly unordered set of actions (the order matters little). The better fit is set/checklist coverage with a few precedence rules. Use pm4py only as a pitch angle, or in a ~50-line prototype if someone wants it.
- **LLMs can extract decision trees/flowcharts from guidelines** (Text2MDT 2024, MedDM 2023, CPGPrompt 2026, Guideline2Graph 2026, PathWISE 2026). All are early; most are single-guideline evaluations. Good for the "automatic from guidelines" claim, with human review as an explicit step.
- **Assessment research:** LLMs agree well with humans on narrow, single-item rubrics (Cohen's kappa 0.88 on one OSCE item) and worse on full multi-domain scoring or zero-shot (several 2026 studies). So: a transparent checklist with evidence quotes per item, and LLM only for "was this item covered in the transcript?".
- **Simulated diagnostics:** ECG, PTB-XL (CC BY 4.0, 1.7 GB zip) is the one clearly usable open dataset. Heart sounds: CirCor (ODC-By, PhysioNet). Lung sounds: ICBHI (research use, no explicit licence found), HF_Lung_V1 (CC BY 4.0). Radiology reports: use LLM-generated ones, or the CC BY PARROT set. Real labs per disease: LLM-generated with range checks (no open per-disease source found).

## 2. Answers per research question

### R5a · Lay-language symptom descriptions

| Resource | What / link | Verdict |
|---|---|---|
| Consumer Health Vocabulary (CHV) | Open-access lay↔professional term mapping, tied to UMLS CUIs. Known weaknesses: limited coverage, many terms unsuited to lay people (radiology vocabulary). English only. Needs a UMLS account (free, but sign-up). | **Pitch only.** Sign-up and English-only make it worse than a prompt for the weekend. |
| README (arXiv 2312.15561) | Dataset of 20k+ medical terms with expert-curated lay definitions (about 7th–8th grade), built via UMLS plus LLM. | **Maybe** as few-shot style examples. English. Licence not checked. |
| LLM simplification of UMLS definitions (2024 study, PMC11020904) | LLMs improve readability; hypernym substitution works. | **Pitch only**, supports the approach. |
| Was hab' ich? (washabich.de) | Dresden non-profit; 50k+ patient letters translated into plain German by students and doctors, medically reviewed text modules, ICD/OPS code explanations commissioned by BMG. **No licence or dataset found.** Could be asked, but not a weekend dependency. | **Don't use** as data. **Pitch only** as validation partner. |
| NVL PatientenLeitlinien (leitlinien.de) | Lay-language versions of NVL (e.g. chronic heart failure, KHK, low back pain). Freely readable. **Reuse licence not found.** ÄZQ was dissolved on 2024-12-31 and the programme is being taken over by KBV/AWMF (so terms may be changing). | **Maybe.** Read manually for the 3–5 demo diseases as style reference; do not scrape and redistribute. Mark licence uncertain. |

How to use this project: per case, one LLM pass takes the clinical symptom fact (e.g. "retrosternal pressure radiating to the left arm, exertional, 20 min") and produces 3–5 lay phrasings per symptom ("like an elephant sitting on my chest") plus "what a lay person would NOT say" (no terms like "dyspnea"). Put these into the case file as `lay_phrasings[]` so the role-play model does not invent. Have a human (the team's medical person) check the demo case. An automated check: ban-list of jargon terms in the patient's output (cheap regex or LLM judge).

### R5b · Guidelines: AWMF register, licence, formats

- **Verified:** The AWMF register publishes guidelines mainly as PDF (the fetch of the register page returned no usable content, so formats such as HTML or an API are **unverified**; no API is known to me with certainty). AWMF guidelines are classified S1/S2k/S2e/S3 (from memory).
- **Licence:** The only terms found are the AWMF *model contract* for granting usage rights (draft v1.2, 2014): authors grant AWMF and societies non-exclusive rights; **sublicensing to third parties is not covered**. No explicit TDM/AI policy found. Rights can differ per guideline and society. A Thieme article notes the burden of proof sits with the publisher. For the hackathon (non-commercial, demo, citing the source, not redistributing full text), the practical risk is low; for a product it needs clearing with AWMF or the individual societies. **Uncertain: ask AWMF if the project continues.**
- **Existing datasets / RAG:**
  - Meditron guidelines corpus (`epfl-llm/guidelines`, Hugging Face): about 47k guidelines from 17 sources; about 37k openly redistributed from 9 sources; dataset card lists licence as common-crawl terms. **English only, no German source** seen. Fields: title, clean_text, overview, url. Verdict: **Maybe**. Useful for English guideline text (CCO, ASCO etc.) if the demo case is English-source, and as a text corpus for retrieval testing. Check per-source licence before redistributing.
  - GMDS 2025 abstract: a benchmark of 200 multiple-choice questions from 10 AWMF S3 guidelines (announced for GitHub). A German RAG study on neurovascular S3/S2e guidelines found BM25 82.0% vs bge-m3 78.4%. Verdict: **Pitch only** (evidence for hybrid retrieval).
- **Embedding models:** multilingual-e5-large and bge-m3 are the standard choices. A 2026 JMIR paper (single German hospital, synthetic queries) fine-tuned multilingual-e5-large on 11M synthetic QA pairs (mAP@100 0.27 vs 0.14 baseline vs 0.11 for bge-m3); not replicated, not a guideline task. I found no public German medical retrieval benchmark nor a ready German medical embedding checkpoint. Verdict: **Use now** only if semantic search is truly needed: bge-m3 plus BM25 hybrid over chunked guideline sections, with a local vector store (Chroma/FAISS). **Don't** fine-tune.
- **Recommendation for C-6:** since case creation is offline and for a handful of diseases, long-context LLM on the whole guideline PDF (section "Diagnostik/Symptomatik") beats a RAG pipeline for the weekend. Keep RAG as roadmap.

### R7/R19 · Representing guideline and student paths

Computer-interpretable guideline (CIG) languages (the following details on GLIF, PROforma, Asbru, Arden are **from memory, unverified today**):

| Format | Assessment | Verdict |
|---|---|---|
| **HL7 FHIR CPG IG** (v2.0.0 STU2, FHIR R4; verified at hl7.org/fhir/uv/cpg) | Represents narrative guidelines as PlanDefinition (pathway, strategy, recommendation, order set) plus CQL libraries. Standard, current, uses CRMI and Using-CQL-with-FHIR IGs. Heavy: FHIR terminology bindings, CQL runtime. | **Pitch only.** Export our JSON path to a PlanDefinition-like shape as a "future" slide. |
| HL7 CQL | Logic language for patient-data conditions. Not suited to "what should a student ask". | **Don't use** now. |
| GLIF, Asbru, PROforma, Arden Syntax | Academic/legacy CIG formalisms (PROforma is task/decision/enquiry-based and the closest conceptually: "enquiry" tasks resemble history questions). Little tooling, no 2020s momentum. | **Don't use**; cite as lineage only. |
| BPMN/DMN | Tools exist (e.g. Camunda), DMN decision tables fit "if finding then next test". Overkill; students do not execute the process. | **Don't use** for scoring; **Maybe** DMN-style tables as an authoring idea. |

**Recommended structure (our own, small):** a `reference_path` JSON per case:

```
items: [
  {id, type: history|exam|test|hypothesis|management, concept (code optional), label,
   weight, tier: essential|expected|optional|harmful(low-value), 
   evidence: {guideline, section, quote}, 
   triggers: [...optional conditions], 
   after: [item ids]  // optional partial-order constraints, e.g. test only after hypothesis
  }, ...]
differential: [{dx, must_consider: bool}]
```

Student path = event list `[{t, type, concept, source: utterance|click|order}]`, produced by an LLM tagger that maps each question or action to `concept` IDs of the case items (open-vocabulary tagging against the case's own item list, which is small and so reliable). Comparison = coverage (weighted recall of essential/expected), efficiency (low-value or harmful actions, redundant tests), order violations (few), and hypothesis match vs `differential`. This is what OSCE checklists do, and it maps to feedback sentences with quote evidence.

**Process mining / pm4py:** pm4py (open source, Python) offers token replay and alignments against Petri nets (verified in the PM4Py paper listing; details unverified). Healthcare work such as Lu/Mans/Fahland/van der Aalst proposes *partially ordered* event data and alignments for healthcare. I found no confirmation that pm4py natively supports partial-order alignments (that would mean custom or research code). Conformance-checking on a medical-training process has been shown (central venous catheter training, CCC 2019 challenge). Verdict: **Maybe/Pitch only**. For the weekend, checklist coverage plus a handful of precedence constraints gives the same feedback without Petri nets. If someone has a free hour: convert the reference path to a simple Petri net or DFG via pm4py and compute fitness as a "wow" number. Unverified effort.

**Partial order / OSCE scoring:** real OSCEs use checklists (items, weights) or global rating, often both. The scoring is set-coverage, not strict sequence. That supports the checklist plus constraints design.

**LLMs extracting decision trees/flowcharts from guidelines** (all verified to exist):

| Work | What | Use |
|---|---|---|
| Text2MDT (arXiv 2401.02034, 2024) | Task and benchmark: extract medical decision trees from guideline/textbook text; 500 text–tree pairs, 3,232 triplets; **Chinese** data; LLM end-to-end works, encoder pipelines comparable. Follow-up FT-MDT (EMNLP 2025 Industry, arXiv 2510.04655). | **Pitch only** (cite as precedent); method of prompting an LLM for condition/decision triplets is reusable. |
| MedDM (arXiv 2312.02441) | Executable guidance trees from CPG flowcharts, with dataset. | **Pitch only.** |
| CPGPrompt (arXiv 2601.03475; JAMIA 2026) | Guideline text or pathway diagram → guidance tree; LLM traverses tree; tested on synthetic vignettes (headache, back pain, prostate). | **Maybe**: closest to "tree plus synthetic cases". |
| Guideline2Graph (arXiv 2604.02477, 2026) | Chunk-then-merge decision graphs from long guidelines; one prostate guideline evaluated. | **Pitch only.** |
| PathWISE (arXiv 2605.25970) | Multi-agent LLM: flowchart images → typed graph → CQL → CDS Hooks; auditor enumerates paths. | **Pitch only** (shows the CQL/FHIR route is being automated). |

Takeaway: "generate reference path from a guideline with an LLM, then validate" is a credible, published direction; accuracy is not proven on German S3 guidelines. Mark any extracted path as "LLM-drafted, needs clinician review" in the UI.

### D1/D4 · How schools assess, and automated assessment

- **Instruments (background knowledge, partly verified):** OSCE with item checklists and/or global ratings; **key-features** problems (select the critical decisions in a case); **script concordance tests (SCT)**: judge how new information changes a hypothesis, scored against an expert panel (AMEE Guide 75; Fournier et al. 2008; verified listing); **Calgary-Cambridge guide** (communication process and content; short version has good test–retest reliability per a validation study); **SPIKES** (six steps for breaking bad news); **RIAS** (Roter Interaction Analysis System: coded utterance categories, mostly used in research). Checklist vs global-rating reliability comparison: not found in this search (unverified; common finding is global ratings capture expertise better and checklists reward thoroughness, from memory).
- **Automated assessment (verified in search):**
  - Shakur et al. (arXiv 2410.12858, Oct 2024): 121 transcribed OSCE videos, GPT-4 on the "summarised history" item reached kappa 0.88 with human graders.
  - Cornell benchmark (arXiv 2501.13957, 2025): 10 OSCE cases, 174 expert consensus ratings, four LLMs, Master Interview Rating Scale; prompting techniques helped when item-specific.
  - AMTES (JMIR Med Educ 2025): LLM history-taking trainer, 8,606 student questions in 93 sessions; item-level consistency above 94.5% between two LLMs.
  - Feng et al. (JMIR preprint 2026): 240 transcripts, DeepSeek vs examiner; LLM viable as a second rater, not a replacement.
  - Japanese OSCE study (JMIR Formative 2026): single-run zero-shot GPT-5.2 Thinking / Gemini 3.0 Pro agreed poorly with educator consensus.
  - ACL-AIMEcon 2026 WIP (respiratory history-taking): item-level and profile-level agreement diverge.
  - Systematic review of LLM virtual patient systems for history-taking (JMIR Med Inform 2026, PMC12811743): mostly internal medicine and psychiatry; calls for standardised metrics.
  - Calgary-Cambridge-based LLM feedback exists in tools such as OSCEai (Univ. Calgary), but I found **no study of automated Calgary-Cambridge scoring against expert raters**.
  - SPIKES: only small pilots (UCLA Weisman et al., Dartmouth, SOPHIE arXiv 2505.02694, others); feedback reported useful for major deviations and weaker for nuanced judgment. No large trial found.
  - SCT or key-features with LLMs: nothing found.
- **How accurate vs humans:** good for narrow, evidence-checkable items (kappa about 0.9 for one item); mixed for global/communication ratings and zero-shot use. Therefore: per-item judgments with quoted evidence, temperature 0, few-shot examples, and human-readable rubric; avoid overall "grade" claims.
- **How to use here:** feedback = (1) coverage of reference items (history/exam/tests), (2) a short Calgary-Cambridge-style communication check (open questions, summarising, empathy, jargon use), (3) for bad-news cases a SPIKES step checklist. Present as formative feedback, not as a grade. Optional (D3).

### B1–B6 · Simulated diagnostics: open sources

| Need | Source | Facts | Verdict |
|---|---|---|---|
| ECG | **PTB-XL** (physionet.org/content/ptb-xl/1.0.3) | **CC BY 4.0** (verified). 21,799 12-lead 10-s ECGs, 18,869 patients; 100 Hz and 500 Hz; zip 1.7 GB (3.0 GB uncompressed). `scp_statements.csv` and `ptbxl_database.csv` carry diagnostic labels: NORM 9,514; MI 5,469; STTC 5,235; CD 4,898; HYP 2,649. Open access. | **Use now.** Download only the 100 Hz folder (smaller) or pick ~10 records per class by direct file URLs; render the waveform in the browser (PNG or canvas). Match the demo diagnosis (e.g. MI, AF). |
| Heart sounds | CirCor DigiScope (PhysioNet) | ODC-By 1.0 (per AWS registry); 5,282 recordings from 1,568 patients (about 33.5 h); only part is public (60–70% by differing sources). | **Maybe.** Only if a murmur case is in the demo; audio playback of an auscultation click is a nice touch. |
| Lung sounds | ICBHI 2017 (920 recordings, 126 subjects; freely available for research, no licence name found); HF_Lung_V1 (CC BY 4.0, 9,765 recordings, 15 s) | Check licence text before use. | **Maybe** (pneumonia/COPD/asthma case). |
| Radiology reports | PARROT (fictional multilingual reports, CC BY 4.0); RXL-RADSet (synthetic, gated, CC BY-NC-SA); MIMIC-CXR (credentialed; not usable this weekend). IU X-ray/Open-i licence not verified. | | **Use now**: LLM-generated reports per case from the structured findings (with case-consistency checks), PARROT as style examples. Images: use a free public CXR (e.g. from IU X-ray, licence unverified) or skip images and show report text only. |
| Labs per disease | No open "typical values per disease" dataset found. LLM-based reference-range generation checked against literature exists (MIMIC-IV study; Lab-AI for age/sex-adjusted ranges). | | **Use now:** a small hand-curated table of lab panels (reference range + disease-typical shift) for the demo diseases, with LLM variation within range limits. **Maybe** MIMIC-IV demo (open demo version, ODbL; **unverified here**) for realistic distributions. |
| Symptom/evidence structure | **DDXPlus** (CC BY 4.0; ~1.3M synthetic patients, 49 pathologies, 110 symptoms, 113 antecedents; JSON files of evidences and conditions; English since May 2023; acute-care bias) | verified | **Maybe** as a source of symptom/antecedent probability per pathology and as a consistency check, but only 49 diseases and French-origin knowledge base. |

## 3. Already solved vs open

**Solved or off-the-shelf:** LLM jargon-to-lay rewriting; LLM history-taking virtual patients and checklist-style scoring of narrow items (several 2024–2026 papers); CIG standards exist (CPG-on-FHIR STU2); PTB-XL and similar signal datasets; generic RAG components.

**Partly solved:** LLM extraction of decision trees from guidelines (promising, single-guideline evaluations, mostly Chinese/English); LLM agreement with human OSCE raters (item-level yes, global no); lay-vocabulary resources (English, low coverage); SPIKES/Calgary-Cambridge LLM feedback (pilots and tools, no validated scoring).

**Open:** German-language, AWMF-licensed, machine-readable guideline corpus; automatic German guideline → validated diagnostic path with clinical correctness proof; German lay-language symptom resource; process-mining conformance for conversational history-taking (no work found); partial-order alignments in standard tooling; validated automated scoring of Calgary-Cambridge/SPIKES; per-disease realistic lab/imaging simulation open data.

## 4. Recommendations

### Use now
- **Structured case file plus `reference_path` JSON** (checklist with tiers, weights, evidence quote, optional `after` constraints). Generated per disease by an LLM from the guideline section (long-context, offline), human-checked for the demo case.
- **LLM tagging of student actions to case items** (transcript → item IDs with evidence quotes) for feedback; temperature 0; show quotes.
- **Lay-phrasing table per symptom inside the case file** plus a jargon ban-list check on patient output.
- **PTB-XL ECG** (CC BY 4.0), a few chosen records rendered in the UI; **LLM-generated** lab panels and radiology reports from structured findings with range checks.
- **Retrieval, if any:** BM25 plus bge-m3 hybrid, local store; otherwise skip.

### Maybe
- Meditron guidelines corpus (English) as extra text/retrieval test set.
- CPGPrompt-style guidance tree for one disease, as the generated reference path format.
- pm4py on the reference path for a fitness "score" (about an hour; check partial-order handling).
- DDXPlus as probability/consistency source for symptoms of 49 pathologies.
- NVL PatientenLeitlinien read manually as style reference for 3–5 diseases.
- CirCor / HF_Lung_V1 / ICBHI sounds for an auscultation case.
- Calgary-Cambridge short checklist and SPIKES step list for communication feedback.

### Pitch only
- FHIR CPG-on-FHIR export (PlanDefinition + CQL); Text2MDT / Guideline2Graph / PathWISE as precedent for automatic extraction; CHV; Was hab' ich? as a partner for lay-language validation; script concordance and key-feature items as future assessment modes; RIAS.

### Don't use
- GLIF, Asbru, PROforma, Arden Syntax, raw CQL, BPMN engines (no payoff in 24h).
- Scraping and redistributing AWMF or NVL PDFs as a bundled dataset (unclear licence).
- Fine-tuning embedding models; building a general RAG over all of AWMF.
- MIMIC-CXR (credentialing delay).
- Presenting an automated overall "grade" (accuracy not shown for global scores).

### Open questions for the team
1. Which 3–5 diseases and one demo case? (Choose one with an ECG, a lab panel, and a clear guideline, e.g. ACS/AF/heart failure via NVL.)
2. Is a clinician available to sign off the demo case's reference path and lay phrasings (also helps the "medical consistency" criterion)?
3. Is the demo guideline language German or English? (LLM can read German S3 text and output English case.)

## 5. Sources

- AWMF model contract for usage rights (draft v1.2): https://register.awmf.org/assets/guideline_bkp/Leitlinien_Mustervertrag_zur_Einr%c3%a4umung_von_Nutzungsrechten_1_2.pdf
- AWMF Regelwerk: https://register.awmf.org/assets/guideline_bkp/AWMF-Regelwerk.pdf
- AWMF register: https://register.awmf.org/de/leitlinien/aktuelle-leitlinien
- NVL methods report 2025 (programme succession): https://register.awmf.org/assets/guidelines/Nationale_Versorgungs-Leitlinie/nvl-methodenreport-vers6-0_2025-01.pdf
- NVL programme: https://www.nvl-programm.de/ and https://www.leitlinien.de/
- Meditron guidelines corpus: https://huggingface.co/datasets/epfl-llm/guidelines ; https://github.com/epfLLM/meditron
- Was hab' ich?: https://washabich.de ; https://gesund.bund.de/ueber-uns/partner/was-hab-ich
- GMDS 2025 German guideline QA benchmark: https://conferences.publisso.de/en/conferences/gmds2025/25gmds059
- German embedding fine-tuning (JMIR 2026): https://www.jmir.org/2026/1/e82997
- README lay definitions: https://arxiv.org/abs/2312.15561
- LLM text simplification of UMLS definitions: https://pmc.ncbi.nlm.nih.gov/articles/PMC11020904
- HL7 FHIR CPG IG: https://hl7.org/fhir/uv/cpg/
- Text2MDT: https://arxiv.org/abs/2401.02034 ; FT-MDT: https://arxiv.org/abs/2510.04655
- MedDM: https://arxiv.org/abs/2312.02441
- CPGPrompt: https://arxiv.org/abs/2601.03475
- Guideline2Graph: https://arxiv.org/abs/2604.02477
- PathWISE: https://arxiv.org/abs/2605.25970
- PM4Py paper: https://arxiv.org/abs/1905.06169
- Partial-order conformance in healthcare (Lu et al.): https://vdaalst.com/publications/p804.pdf (listed in search; not read in full)
- Partial order resolution of event logs: https://arxiv.org/abs/2007.02416
- Alignments via Petri net unfolding: https://arxiv.org/abs/2504.00550
- LLM OSCE transcript assessment (Shakur et al.): https://arxiv.org/abs/2410.12858
- Cornell OSCE benchmark: https://arxiv.org/abs/2501.13957
- JMIR Formative 2026 Japanese OSCE study: https://formative.jmir.org/2026/1/e92016/PDF
- ACL AIMEcon 2026 WIP: https://aclanthology.org/2026.aimecon-wip.31.pdf
- LLM virtual patient history-taking systematic review: https://www.ncbi.nlm.nih.gov/pmc/articles/PMC12811743/
- AMTES / JMIR Med Educ 2025: https://mededu.jmir.org/2025/1/e73419/XML
- Calgary-Cambridge psychometrics: https://pmc.ncbi.nlm.nih.gov/articles/PMC4277482
- SOPHIE: https://arxiv.org/abs/2505.02694
- Script concordance tests guidelines: https://www.ncbi.nlm.nih.gov/pmc/articles/PMC2427021/
- PTB-XL: https://physionet.org/content/ptb-xl/1.0.3/
- CirCor: https://physionet.org/content/circor-heart-sound/
- ICBHI 2017: https://bhichallenge.med.auth.gr/ICBHI_2017_Challenge
- DDXPlus: https://github.com/mila-iqia/ddxplus ; https://arxiv.org/abs/2205.09148
- RXL-RADSet: https://huggingface.co/datasets/RadioX-Labs/RADSet
- LLM lab reference ranges (MIMIC-IV): https://arxiv.org/abs/2409.18986
