# Review of the research reports 01–07

Reviewer: main session, 2026-11-28. Method: read all 7 reports in full, compared them against each other and against `../requirements.md`, and spot-checked 4 load-bearing claims with a web search.

**Verdict:** the reports are careful. Uncertain items are marked, and the recommendations are mostly consistent with each other. There are no fatal errors. Below are 3 method problems in the case-generation recommendations, 6 contradictions between reports, a list of unverified claims that decisions rest on, and 7 gaps.

---

## 1. Spot checks (web search, 2026-11-28)

| Claim | Report | Result |
|---|---|---|
| GMA Rollenskript-Template v3.4: Peters et al., GMS J Med Educ 2026;43(2):Doc18, DOI 10.3205/zma001812, 13 categories, Delphi with 19 members | 01 | **Confirmed** (publisso, Uni Augsburg). Licence CC BY 4.0 not re-checked by me; the agent read it in the PDF. |
| Nemotron-Personas-Germany, CC BY 4.0 | 02 | **Partly confirmed.** The NGC "extended" Germany release is CC BY 4.0 and, per NVIDIA, grounded in German demographic **and personality** distributions (so possibly Big Five fields, which report 02 says are missing). The HF card licence was not seen directly. The US/UK extended releases use the NVIDIA Dataset License instead. **Check the HF card before use.** |
| `pipecat-backchannel` exists; community package, Pipecat ≥1.6, doesn't enter the LLM context | 06 | **Confirmed** (Pipecat docs, PyPI 0.3.1). |
| ElevenLabs expressive mode with tags [laughs] [whispers] [sighs], ~4–5 words per tag, Eleven v4 Turbo, $0.08/min | 06 | **Confirmed.** **Still open:** do tags work when a *custom LLM* emits them? No doc says. This is load-bearing for the fallback stack. Test it in the first hour. |

## 2. Method problems in the recommendations

**M1 · Prevalence ≠ case mix (report 03).** The sampler uses *population prevalence* (Zi, Destatis, GBD). But what a student meets in a GP practice or ED is the **reason for encounter**: why people come in, and how often. Hypertension is very prevalent but rarely the presenting complaint; acute bronchitis is less prevalent but a frequent visit reason. For "real-world distribution of cases", the right base layer is the setting-specific **encounter or visit-reason distribution**. In Germany that is e.g. GP reason-for-encounter studies (CONTENT project Heidelberg, SESAM; not verified). For hospitals it's Destatis main diagnoses, which report 03 already has. Chronic prevalence belongs in the **comorbidity layer** (B8), not the presenting-complaint layer. → new research item R28.

**M2 · SES multiplier changes the totals (report 03).** "Base rate × relative risk" raises the overall prevalence unless it is renormalised. Correct form: `p(d | age, sex, ses) = p(d | age, sex) · RR(ses) / Σ_s P(s | age, sex) · RR(s)`. Also, published relative risks are often age-standardised, so applying them per age band is an approximation. Disclose it together with the independence assumption.

**M3 · Sampling order conflict is solvable (reports 02 vs. 03, architecture OD-9).** Report 02 samples the persona first (Nemotron row), then the disease. Report 03 samples the disease first. Mathematically these are the same joint distribution if you **weight Nemotron rows by P(disease | demographics)** (Bayes / importance sampling). So: filter the disease by specialty, then draw a Nemotron row with weight ∝ p(disease | age, sex, ses). That keeps real joint demographics *and* disease-first selection, and resolves OD-9.

## 3. Contradictions between reports

| # | Topic | Reports | Assessment |
|---|---|---|---|
| C1 | Speaker prompt: full case file (cached) vs. only revealable facts | 05 vs. 01/02 | Real trade-off. Only-revealable is safer against leaks; full-file-cached is faster and cheaper. The architecture chose 01/02. **Latency cost must be measured.** Middle ground: a static cached block for the persona and lay phrasings, plus a small dynamic block for currently allowed facts. |
| C2 | Speech-to-speech as an equal option vs. avoid | 05 vs. 06 | 06 has the stronger evidence (the only voice virtual-patient study shows role confusion and oversharing). Follow 06. |
| C3 | Big Five vs. discrete style labels | 01 (GMA: OCEAN) vs. 02 (labels; "LLMs flatten numeric traits") | Decided: OCEAN core, behaviour derived. 02's warning still applies, so the Speaker gets behaviour text, not numbers. ✔ |
| C4 | Unscripted details: "unknown/denied" (GMA) vs. invent plausible ones (PatientSim, 05) | 01 vs. 05 | Still open. A hybrid is possible: medical facts closed-world, harmless biographical details (dog's name) may be improvised but get logged for consistency. |
| C5 | OpenAI fine-tuning: "wound down May 2026 [unverified]" vs. "closed to new users, existing until 2026-12-15 (docs checked)" | 05 vs. 02 | 02 is more reliable. Moot since there's no fine-tuning. |
| C6 | Medical LLM role (F4) | 05 vs. requirements | Evidence favours frontier generation plus medical-LLM review. Still a user decision. |

## 4. Unverified claims that matter for decisions

| Claim | Report | Why it matters | Action |
|---|---|---|---|
| Latency 0.8–1.3 s end-to-end | 06 | the "naturalness" criterion | Measure in the first prototype, on the venue Wi-Fi |
| Licences of the evaluation datasets (Fareez, PriMock57); ACI-Bench and MTS-Dialog CC BY 4.0 (per README) | 01, 02 | the "datasets for evaluation" decision | Check LICENSE files before use |
| MaSP item list not retrieved | 01 | proposed realism rating | Get the original (Wind et al., Med Educ 2004) or don't cite items |
| "LLM-generated EHRs inconsistent in 45–60%" | 03 | justifies rule skeleton plus LLM narration | Based on **20 sampled records** in one preprint; the conclusion is plausible but the number is weak. Don't put it on a slide as a fact. |
| PhysioNet terms bar commercial LLM APIs | 03 (memory) | C-9 | Moot this weekend. As far as I know, PhysioNet allows some providers under conditions; don't state it as an absolute rule. |
| Hume shutdown 2026-11-13 | 06 | not on our path | Irrelevant unless Hume is reconsidered |
| Daniels DSP bias preprint (single author, unusual DOI) | 07 | the "audit both channels" design | The method idea stands on its own; cite cautiously |
| Many 2026 arXiv numbers from search snippets | 01, 02, 05 | pitch claims | Only cite numbers marked [V]/[P]/[read] |

## 5. Gaps (not covered by any report)

1. **R27 imaging** (MRI, CT, X-ray, ultrasound): only chest X-ray reports are covered.
2. **R28 reason-for-encounter distributions** per care setting (see M1).
3. **Q-C9 OCEAN → behaviour mapping:** no report researched it (02 calls its mapping an unsourced heuristic). Literature exists that I know of but haven't verified: neuroticism ↔ symptom reporting (Costa & McCrae 1987); conscientiousness ↔ medication adherence (meta-analysis, Molloy et al. 2014). → R29.
4. **Multi-visit memory** (B7): no design guidance for what the patient remembers between visits.
5. **Privacy/GDPR of student voice data:** audio goes to US cloud vendors (Deepgram, ElevenLabs). Matters for Avelios (German hospitals and universities). EU data residency options weren't researched. → R30.
6. **Total API cost and rate limits** for a weekend of testing plus the demo. Only partial voice costs exist (06).
7. **Comorbidities and red herrings** (B8/B9): only partly covered (NHANES/BRFSS co-occurrence in 03).

## 6. What the reviews change

- Add research questions **R28** (reason-for-encounter case mix), **R29** (OCEAN → behaviour literature) and **R30** (voice data privacy and EU residency) to `requirements.md`.
- Architecture K1 (layered case sampler): apply M1–M3. The presenting complaint comes from an encounter distribution, chronic prevalence feeds comorbidities, SES is renormalised, and Nemotron rows are importance-weighted.
- First prototype task: measure end-to-end latency, and check whether ElevenLabs tags pass through a custom LLM.
