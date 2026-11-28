# Research 03 · Distributions, public patient histories, synthetic records, risk models (R3, R10, R11, R21, R23)

Date: 2026-11-28. Method: web search and page fetches only. Nothing downloaded or signed up for.
Evidence tags: **[verified]** = seen on a fetched or searched page; **[memory]** = my background knowledge, not re-checked; **[unclear]** = sources incomplete or conflicting.

---

## 1. Summary

- **No free source gives joint disease x age x sex x socio-economic distributions for Germany.** What exists are separate marginals (age x sex tables from Destatis/Zi/GBD) plus published SES gradients (RKI GEDA reports, Zi Versorgungsatlas prevalence by age, sex and regional deprivation). Joint microdata (GEDA, SOEP, EHIS) need an application, so they are not a weekend option.
- **Practical recipe for Germany:** base rate by age x sex (Destatis hospital diagnoses, Zi/Versorgungsatlas ambulatory prevalence, RKI) times an SES relative-risk multiplier taken from published ORs and RRs (GEDA/RKI papers, literature). Treat SES as an independent multiplier on the age x sex base rate and say so openly. This is the honest "marginals plus relative risks" approach, and it also fits the Q-C5 trade-off.
- **German deprivation index GISD (RKI) is free** on Zenodo (district level, 1998-2019). It can serve as the SES or deprivation covariate and as a link to published disease gradients. [verified]
- **US data is much easier:** NHANES, BRFSS, MEPS and NHAMCS (ED visits) are free, public, need no registration, and include income, education, insurance, age and sex. A US-derived joint sampler can be built in hours. Verdict: use as the numerical backbone only if we accept "US-style" epidemiology, and label it so.
- **Care setting:** NHAMCS (US, ED and outpatient) and Destatis hospital diagnosis statistics (Germany, inpatient main diagnosis by age and sex) give setting-specific mixes. For a German GP mix, Zi/Versorgungsatlas and the ICD-chapter tables are the best free source (aggregates only).
- **Patient-history databases:** MIMIC-IV, eICU and MIMIC-IV-Note are credentialed (CITI course plus DUA, "1-2 weeks" per MIT/PhysioNet), so they are **not** usable this weekend unless someone is already credentialed. Open-access demos exist (eICU demo 2.0.1 [verified]; MIMIC-IV demo [memory]) as are CMS DE-SynPUF (open, anonymous S3, but 2008-2010 Medicare claims, old and elderly-only).
- **Synthea is the only realistic engine for "disease progresses over several visits" this weekend.** It outputs FHIR/CSV, has state-machine modules (90+), and takes a demographics CSV with income and education columns. A `de` region exists in Synthea-International but it reuses Finnish demographics for European countries [verified], so German statistics are NOT really in it. Socio-economic influence on disease inside modules is weak (SES mostly drives cost and access) [verified from wiki].
- **EHR foundation models:** Delphi-2M (Nature, Sept 2025) is the best fit conceptually (P(next disease | history, sex, BMI, smoking, alcohol), generates trajectories, 1,256 diagnoses). Code is MIT, but the weights come via UK Biobank under CC BY-NC-ND, so we cannot get them this weekend. CEHR-GPT/MOTOR are trained on US OMOP data and need an OMOP dataset. Foresight has no downloadable weights that I could find. CoMET (Epic) is not released. **Pitch only.**
- **Risk scores** (SCORE2 with Germany in the "moderate-risk" region, QRISK3 as GPL R package, German FINDRISC variants) are cheap, small, deterministic formulas. They are good for realistic comorbidity and risk-factor consistency for a handful of diseases (CVD, T2DM), but they cover very few diseases.
- **LLM-generated EHRs are unreliable on consistency** (2026 Coogee paper: clinicians found inconsistencies in 45-60% of sampled LLM trajectories). Matches our judging criterion, so generate the numeric skeleton with rules and statistics and let the LLM only narrate. Add an LLM or rule auditor.

---

## 2. Answers per research question

### 2.1 R3 / R11 — Disease frequency by age, sex and socio-economic features

**Key finding on joint vs. separate:** I found no free, downloadable German source with a *joint* distribution of (disease x age x sex x income/education/occupation). Free sources are (a) age x sex marginals per disease, (b) SES-stratified prevalence for a limited set of diseases in reports and papers (usually age-standardised, so the joint with age is lost), (c) microdata that allow building joints but are behind applications.

#### Germany

| Source | What it gives | Joint? | Access (free, no credentialing?) | Verdict |
|---|---|---|---|---|
| **Destatis Krankenhausdiagnosestatistik**, GENESIS table area 23131 (https://www-genesis.destatis.de) | Inpatient main diagnoses, ICD-10-GM 3/4-digit, by 5-year age class and sex; since 2017 only in GENESIS (print series ended with 2016 [verified]). | age x sex x diagnosis; SES not available. Residence can be combined with only one other feature (Bavarian note) | GENESIS is generally free to read; download may need a free GENESIS account [unclear, not checked] | **Use now** (hospital setting base rates) |
| **RKI GEDA / Health Monitoring** (reports in Journal of Health Monitoring, "Gesundheit in Deutschland") | Self-reported prevalence of chronic diseases, risk factors; often stratified by age, sex and an education/income-based SES index (low/mid/high) | Mostly separate tables; some age x sex x SES in appendices | Reports and papers free. Microdata: **Scientific Use Files** GEDA 2009, 2010, 2012, 2014/15-EHIS, 2019/20-EHIS (n 19k-24k, SAS/Stata) need an application form [verified]; I did not find a faster route. | Use the published tables now; SUF = **Pitch only** (pitch as "joint distribution fitting with GEDA SUF") |
| **RKI GISD** (German Index of Socioeconomic Deprivation) | District-level deprivation index (education, employment, income), 1998-2019, Zenodo DOI 10.5281/zenodo.6840304 [verified]. Contact GISD@rki.de | Area-level covariate, not individual | Free download (about 199 MB). Licence of the dataset not confirmed | **Maybe** (to give personas a deprivation quintile and link it to published gradients) |
| **Zi Versorgungsatlas** (versorgungsatlas.de) | Outpatient claims-based prevalence of many diseases, by age, sex, region and "socio-economic environment" (a 2026 report on 19 chronic diseases, DOI 10.20364/VA-26.01 [verified]); 62.5M SHI insured; reports, dashboards (e.g. asthma) | age x sex x region; SES at area level only | Reports free as PDF. Raw data not open [unclear] | **Use now** (GP-level / ambulatory prevalence for the main chronic diseases) |
| **FDZ Gesundheit Public Use File** (Zenodo 15057924, v2.0.0, April 2025, CC BY 4.0 [verified]) | 1% sample of German SHI claims, three data models, 11 GB | **No**: keeps univariate distributions, deliberately removes correlations | Open download | **Don't use** for sampling (no joint structure); only a software-testing curiosity |
| **RKI BURDEN 2020** (Zenodo; Dtsch Arztebl Int 2022) | DALYs, burden by cause, age, sex, federal state for Germany | age x sex x region | Free [verified existence] | **Maybe** (ranking of "what matters", Q-X2 weighting) |
| **GBD / IHME GBD Results tool** | Incidence, prevalence, deaths, DALYs by country (Germany), age, sex, year, cause; also SDI | age x sex only, no individual SES | Free for non-commercial use with a free account [memory, search did not confirm terms] | **Maybe** (clean, consistent age x sex marginal for ~370 causes; modelled, not measured, estimates) |
| **Eurostat EHIS** (aggregate `hlth_ehis_*` tables and microdata) | Chronic conditions by age, sex, income quintile and education (aggregate tables) [memory]. | Separate tables | Aggregate tables free; **microdata only to recognised research entities** with a health justification [verified] | **Maybe** (aggregate SES tables, quick lookup); microdata = **Don't use** this weekend |
| **SOEP** (DIW) | Panel with income, education, occupation, health items | Yes, joint, but health variables limited [unclear] | Contract tied to a research project and affiliation; ~1-2 weeks in older doc; **AI/LLM-training use of SOEP data not permitted** per DIW policy [verified] | **Don't use** |
| **InGef** (research database) | Claims data | joint | Restricted (partnership) [memory] | **Don't use** |
| **Barmer/AOK/TK reports** | prevalence by age, sex, sometimes region | marginal | free reports [memory] | Maybe |

#### US (for fallback)

| Source | What it gives | Access | Verdict |
|---|---|---|---|
| **NHANES** (CDC) | Self-reported conditions (diabetes, hypertension, CVD, etc.), measured BP/labs/BMI, income-to-poverty ratio, education, race, age, sex; 2021-2023 release exists [verified] | Free public files on cdc.gov, no registration (restricted files via RDC only) | **Use now** if we need individual-level joint (age, sex, income, education, BMI, smoking) -> disease. Needs survey weights. |
| **BRFSS** 2024 | 457,670 respondents, chronic disease, behaviours, income, education, state [verified] | Free ZIP (ASCII, SAS XPT) | **Use now** (large n, good for joint fitting) |
| **MEPS-HC** | Conditions file, expenditure, insurance, income, utilisation [verified existence; 2024 Conditions file H255] | Free PUFs (SAS/Stata/ASCII) | Maybe (condition x demographics x insurance, visits per year) |
| **NHAMCS** (ED and outpatient) | Reason for visit, diagnoses (ICD-10-CM truncated to 4 digits), age, sex, race, payer | Free public-use files | **Use now** for the ED setting mix [verified variables; current year not checked] |
| **CDC WONDER / CDC PLACES** | prevalence by county | free | Maybe |

**Care setting:** Germany-ED has no good open dataset (AKTIN registry is restricted [memory]). Hospital = Destatis; GP/outpatient = Zi/Versorgungsatlas and KBV; US ED/clinic = NHAMCS. For the demo we could just define the setting per scenario ("GP practice" -> outpatient prevalence table; "ED" -> NHAMCS reason-for-visit mix).

**Recommended German approach (for the weekend):**
1. Pick a list of ~40-80 diseases that the specialties cover. For each, take the age x sex base rate from Zi/GBD/Destatis (one small CSV, partly hand-typed).
2. Multiply by an SES relative risk (e.g. low vs. high education/income) from the GEDA/RKI papers (hand-curated for ~10-15 diseases, default 1.0 otherwise).
3. Document that SES is an independent multiplier (marginals + RR), not a measured joint.

### 2.2 R10 — Public patient-history databases

| Database | Content | Access | Time | Weekend? |
|---|---|---|---|---|
| **MIMIC-IV** (v2.2 and newer), **MIMIC-IV-Note** (discharge summaries), MIMIC-IV-ED | De-identified US hospital/ICU records (BIDMC), 300k patients, diagnoses, meds, labs, free-text notes | PhysioNet **credentialed**: account, CITI "Data or Specimens Only Research" course, sign DUA; each MIMIC component has its own DUA [verified] | "Typically 1-2 weeks" (MIT FAQ, PhysioNet FAQ) [verified]. A third-party guide says 24-48 h, **unconfirmed** | **No**, unless someone on the team is already credentialed. Also the PhysioNet DUA bars sending data to commercial LLM APIs (known rule, [memory]); relevant to cloud APIs |
| **MIMIC-IV demo** (100 patients) | Subset | Open access, ODbL [memory] | immediate | Yes, but tiny: only for format/structure |
| **eICU-CRD** | 200k ICU stays, 139k patients | Credentialed (CITI + DUA) [verified] | 1-2 weeks | No |
| **eICU demo v2.0.1** | 2,500 stays from 20 hospitals | **Open access**, ODbL v1.0, no credentialing [verified] | immediate | Yes, but ICU-only, acute |
| **CMS DE-SynPUF** | Synthetic Medicare claims 2008-2010, 5 file types; OMOP CDM version on AWS Open Data (1k, 100k, 2.3m persons) | Open, anonymous S3 (`--no-sign-request`) and OHDSI FTP [verified] | immediate | Technically yes; **poor fit**: elderly Medicare, claims only (no narrative), old, known to have weak clinical realism (many comorbidity combinations are statistically odd) [memory] |
| **UK Biobank** | 500k participants, health linkage | Application, fees, approved project | weeks-months | No. (There is no public "UK Biobank synthetic data" that I could confirm; Delphi's repo ships a tiny model-generated sample for code testing only [verified]) |
| **DDXPlus** (Mila, NeurIPS 2022) | 1.3M synthetic patients, 49 pathologies, 110 symptoms, 113 antecedents, age, sex, differential; rule-based on a medical knowledge base | Figshare; HF mirror says CC BY 4.0 (check original) [verified via mirror] | immediate | **Yes** and useful for symptom/antecedent patterns per disease, but acute-care only and not Germany-calibrated |
| **NHANES** | See 2.1 | open | immediate | Yes as risk-factor/comorbidity co-occurrence source |
| **German**: MII/ Forschungsdatenzentrum Gesundheit (claims), NAKO | Real data | Applications under §303e SGB V / NAKO | months | No |

**Q-C2 answer:** Because of access and licence, "one real record -> one synthetic patient" is not feasible this weekend. Use public records only as statistics; narrative history comes from the LLM, constrained by sampled structure.

### 2.3 R21 — Synthetic health records

**Synthea** (MITRE, open source, Apache 2.0 [memory]):
- Rule-based simulation of lives year by year; disease logic in **JSON state machines** ("Generic Module Framework"): states such as Initial, Delay, Encounter, ConditionOnset, MedicationOrder, Procedure, Observation, Death; transitions can be direct, probabilistic ("distributed"), conditional on attributes (e.g. gender), or called as submodules [verified]. 90+ modules exist [verified]. A browser Module Builder exists.
- Demographics are read from a CSV per city/county (shares for gender, race, 5-year age bands, 10 income bands, 4 education levels); income and education are combined to a socio-economic status [verified]. Documentation says "some disease modules use only gender, race, age" and SES mostly affects access, cost and outcomes [verified]; so SES -> disease incidence is weak by default. A challenge entry on social-determinant-based transitions exists but I could not verify it was merged [unclear].
- **International:** `synthea-international` repo has 26 folders including `de` [verified]; **but** the README says Finnish demographic data is copied to all European countries, providers come from OpenStreetMap, and zip codes from geonames [verified]. So `de` gives German places and providers, not German epidemiology. A per-region `status.txt` shows which regions fully work; I could not read it [unclear].
- **Germany-specific work exists:** (a) HiGHmed / Medblocks fork `medblocks/synthea_highmed` (blog dated Aug 2026): German patients, FHIR export with MII profiles, web UI, seed option; "easier than it sounds"; handwritten modules; licence not stated [verified]. (b) Erlangen (GMDS 2024 abstract): mapping Synthea FHIR to MII profiles. (c) Fraunhofer/CanConnect (arXiv 2512.14721, Dec 2025): automatic generation of Synthea rules from German cancer registry statistics (glioblastoma, 418-state module, ~100k patients; code on Fraunhofer GitLab). It shows the "stats -> Synthea module" path works but costs real effort and still used Massachusetts base demographics (52% vs 60% male mismatch) [verified].
- **Output:** FHIR (R4/STU3/DSTU2), CSV, C-CDA, bulk FHIR [memory]. Java 11+/17, Gradle; generating 1,000 patients takes minutes [memory].
- **Adding a module:** write JSON (hand or Module Builder), per disease typically 20-100 states; to be realistic you need incidence by age/sex, which you must supply. For a hackathon: 1-3 modules are feasible, 40 are not.
- **Several visits:** yes. Modules naturally create encounters, medications and observations over years, i.e. a longitudinal chart. That is exactly B7 ("disease progresses over several visits") and it comes with a built-in consistent timeline.
- **PySynthea** (arXiv, ID reported as 2606.28346 in search result): "Python-native framework" [unclear: could not verify the ID or content]. Do not rely on it.

**Alternatives (2024-2026):**
- **LLM-based generators:** the Coogee paper (arXiv 2603.06720, CC BY-NC-SA, code at github.com/jameszhou-gl/Coogee, per links in the PDF, [unclear]) generates trajectories with an LLM (Qwen3-30B-A3B) grounded on MIMIC-IV and PrimeKG, plus an automated auditor; reports that clinicians found inconsistencies in 45-60% of 20 sampled records [verified via search summary]. A 2025 CHIL paper says commercial LLMs generate faithful tabular records only for few features and lose correlations as features grow [verified via search summary]. Lesson: **numbers from statistics/rules, prose from LLM, audit with rules**.
- **GAN/diffusion/transformer EHR models:** medGAN-family, EHR-Safe, CEHR-GPT (below). Benchmarks (arXiv 2411.04281) say fidelity versus privacy is still open [verified]. All need real training data, so useless for us this weekend.
- **CEHR-GPT / CEHR-XGPT** (arXiv 2509.03643; code knatarajan-lab/cehrgpt, licence not checked): foundation model for OMOP with feature representation, zero-shot prediction and synthetic data generation [verified]. Needs OMOP data to train; weights status unclear.

### 2.4 R23 — Disease prediction and risk models as a sampling layer

**EHR foundation models**

| Model | What it does | Open? | Valid for Germany? | Verdict |
|---|---|---|---|---|
| **Delphi-2M** (Shmatko et al., Nature, 17 Sept 2025, DOI 10.1038/s41586-025-09529-3) | GPT-2-style, 2.2M params, trained on 402,799 UKB participants (80%), 1,256 diagnoses + death; inputs sex, BMI, smoking, alcohol; predicts time-to-next-disease for >1,000 diseases; **samples synthetic trajectories**; validated on 1.93M Danish registry people without retraining; model trained only on synthetic trajectories reached AUC 0.74 (about 3 points lower) [verified] | Code: github.com/gerstung-lab/Delphi, MIT; **weights via UK Biobank, CC BY-NC-ND 4.0, need UKB application**; repo has a small simulated dataset for code tests; demo training ~10 min on one GPU [verified, README as read by the fetch tool] | UK (age 40-70 at baseline, healthy-volunteer bias) + Danish check; no German test. No SES inputs (only sex, BMI, smoking, alcohol) | **Pitch only.** Conceptually the perfect layer (P(disease | persona, history), comorbidity sampling), but weights are not obtainable this weekend. A fair fallback: train the demo config on the shipped simulated data to show the pipeline, but that has no real knowledge. |
| **CEHR-GPT / MOTOR** | OMOP-based; MOTOR is a non-generative time-to-event model (143M params) [verified]; weights "non-commercial research" [verified for MOTOR] | Code for CEHR-GPT and MOTOR on OMOP public (knatarajan-lab) | US-trained | **Don't use** this weekend |
| **ETHOS** (Renc et al., arXiv 2407.21124; ARES 2502.06124) | Transformer on tokenised "patient health timelines" from MIMIC-IV, zero-shot outcome prediction (admission, ICU, length of stay) | Code for ARES at github.com/ipolharvard/ethos-ares [verified]; requires credentialed MIMIC-IV | US hospital/ICU | **Don't use** |
| **Foresight** (Kraljevic et al., Lancet Digit Health 2024, CC BY paper) | GPT over patient timelines from KCH, SLaM, MIMIC-III; next-disorder forecasting P@10 0.68-0.88 | Web app at KCL; I found no weights/repo [verified absence in search only] | UK | **Don't use** |
| **CoMET** (Epic/Microsoft/Yale, arXiv 2508.12104, "Generative Medical Event Models Improve with Scale") | Qwen2-based, 62M-1B params, 118M patients/115B events from Epic Cosmos; generates future events, Monte Carlo timelines | Not a released product per Epic UGM 2025 report [verified] | US | **Pitch only** (cite as direction) |

**Risk scores**
- **SCORE2 / SCORE2-OP (ESC 2021):** 10-year CVD risk for 40-69 / 70+; four risk regions; **Germany = moderate risk** [verified]. Inputs: age, sex, smoking, SBP, non-HDL cholesterol (+diabetes for OP). Formula with published coefficients (small, hand-codable) [memory]. Use: when the sampled disease is CAD/stroke, or to make a persona's risk factors (BP, cholesterol, smoking) consistent. Verdict **Maybe**.
- **QRISK3:** CRAN R package (GPL-3) and Endeavour Predict (GPL-3, MHRA caution for clinical use) [verified]; UK-derived, includes SES (Townsend), ethnicity, many comorbidities. Verdict **Maybe** (only as a comorbidity-consistency example; UK calibration).
- **Framingham / ASCVD pooled cohort:** US, public coefficients [memory]. Maybe, low priority.
- **FINDRISC / German variants and DIfE German Diabetes Risk Score** [verified existence]: T2DM risk from age, BMI, waist, activity, diet, BP meds, glucose history. **Maybe** (for diabetes persona realism).
- None of these provides the "which disease" choice; they give P(one disease | risk factors) only. Fine as refinement per Q-C8 ("prevalence first, then risk score adjusts the persona's risk-factor profile").

**Multimorbidity / comorbidity:** published comorbidity networks and Zi/Versorgungsatlas multimorbidity statistics (e.g. multimorbidity common above age 50, per an Ärzteblatt news item [verified title only]) give plausible co-occurrence; I did not find a downloadable German comorbidity matrix. NHANES/BRFSS can give an empirical US co-occurrence matrix quickly.

---

## 3. Already solved vs. open

**Solved / available**
- Longitudinal rule-based synthetic charts with FHIR output (Synthea) and Germany-flavoured exports (HiGHmed fork).
- Free US survey microdata with joint demographic x SES x condition structure (NHANES, BRFSS, MEPS, NHAMCS).
- German age x sex disease marginals (Destatis, Zi, GBD) and a free German deprivation index (GISD).
- Generative disease-trajectory modelling as a research result (Delphi-2M, CoMET) with Nature-level validation.
- Open, small, deterministic risk scores (SCORE2, QRISK3, FINDRISC variants).

**Open**
- Free, joint German disease x age x sex x SES distribution (needs GEDA/SOEP/claims microdata under application).
- Open, downloadable, calibrated EHR foundation model for Germany (none; Delphi weights are gated and UK-based).
- Reliable LLM-only longitudinal records without contradictions (2026 evidence says unreliable).
- German ED case-mix at disease level (no open source I found).
- Verified, SES-driven disease transitions in Synthea (weak by default).
- Unconfirmed in this research: GENESIS download terms, GBD licence text, `de` region status in Synthea-International, Delphi weights terms (verify on the repo/Nature page).

---

## 4. Recommendations for this project

### Use now
1. **Hybrid sampler (own small code):** table of diseases x age band x sex base rates (Zi Versorgungsatlas / Destatis / GBD, hand-assembled for ~50-100 diseases in the chosen specialties) -> SES multiplier from published RRs -> specialty/level filter -> hard rules -> underrepresentation weight. Fully controllable, explainable, and consistent with C-14/H2. *Weekend: yes (a few hours; most time is collecting numbers).*
2. **NHANES/BRFSS/NHAMCS for risk-factor and comorbidity co-occurrence** (smoking, BMI, BP, diabetes, income, education) and ED reason-for-visit mix. Label as US-derived. *Free, hours.*
3. **Hard rules + LLM/rule auditor** for medical consistency (sex-specific, age, pregnancy, anatomy), following the Coogee lesson that statistical fidelity does not give clinical consistency.
4. **GISD** (optional): give personas a deprivation quintile.
5. **Synthea for history/timeline of 1-3 anchor diseases** (e.g. T2DM or COPD or CHF): run with demographics tuned for Germany in the CSV, take CSV/FHIR output as the structured medication/lab/encounter timeline, hand to LLM for narration. Check that the Java build works first; if it costs more than ~2 h, fall back to LLM-written timeline constrained by a hand-made JSON template.

### Maybe
- **GBD Results tool** as an age x sex source for causes missing in Zi tables.
- **SCORE2 / FINDRISC** formulas for CVD and diabetes personas.
- **DDXPlus** for symptom/antecedent patterns per disease (acute care only).
- **Eurostat EHIS aggregate tables** for SES gradients in chronic conditions.
- **HiGHmed Synthea fork** if the team wants German FHIR profiles for the Avelios-style demo (Avelios likely uses its own data model; not verified).
- **eICU demo / MIMIC-IV demo** for inspecting realistic record formats (tiny).

### Pitch only
- **Delphi-2M as the "prediction sampling layer"** (P(next disease | history); synthetic trajectories). Say: weights gated by UK Biobank, non-commercial licence, UK-trained, no SES; roadmap = fine-tune on German claims (FDZ Gesundheit) or NAKO.
- **CoMET, CEHR-GPT, ETHOS, MOTOR, Foresight.**
- **GEDA SUF / SOEP joint distribution fitting** (copula or Bayesian network on German microdata) for true joint SES x disease.
- **Synthea modules auto-generated from German registry statistics** (Fraunhofer approach).

### Don't use
- **FDZ Gesundheit Public Use File** for sampling (correlations removed by design).
- **SOEP** (access time plus AI-use ban), **InGef**, **UK Biobank**, **MIMIC-IV/eICU full** (credentialing; PhysioNet rules also restrict use with external LLM APIs [memory], conflicting with the cloud-API decision).
- **CMS DE-SynPUF** as the main source (elderly claims, old, weak realism).
- **Pure LLM generation** of base disease/demographic frequencies.

### Sketch of the layered pipeline (research input, not a design)
```
 setting (GP / ED / hospital) + specialty + level + bias flags (H2, H4)
   |
 L1 base rate:   P(disease | age, sex, setting)     <- Zi / Destatis / GBD (DE); NHAMCS (US ED)
 L2 SES:         x RR(SES level)                    <- GEDA/RKI published ORs; GISD quintile
 L3 filters:     specialty + training level; hard rules (sex, age, pregnancy, anatomy)
 L4 weights:     under-represented groups (H2), can't-miss weight (Q-X2)
 L5 persona:     risk factors (BMI, smoking, BP) conditional on age/sex/SES <- NHANES/BRFSS; SCORE2/FINDRISC for consistency
 L6 history:     comorbidities, meds, allergies, prior visits <- Synthea module (anchor diseases) or co-occurrence table
 L7 progression: visit 1..n timeline <- Synthea state machine or hand template
 L8 LLM (medical): fill details, lay symptoms, narrative; output structured case JSON
 L9 audit:       rule checks + LLM auditor, then hand off to role-play model
 [pitch: swap L1+L5+L6+L7 for Delphi-2M-style generative model trained on German claims]
```

---

## 5. Sources

Verified (opened or seen in search results):
- Delphi paper: https://pmc.ncbi.nlm.nih.gov/articles/PMC12589094/ ; UKB page https://www.ukbiobank.ac.uk/publications/learning-the-natural-history-of-human-disease-with-generative-transformers/ ; code https://github.com/gerstung-lab/Delphi
- Synthea FAQ: https://github.com/synthetichealth/synthea/wiki/Frequently-Asked-Questions ; demographics: https://github.com/synthetichealth/synthea/wiki/Demographics-for-Other-Areas ; GMF submodules/states/transitions: https://github.com/synthetichealth/synthea/wiki/Generic-Module-Framework%3A-Transitions ; international: https://github.com/synthetichealth/synthea-international
- Medblocks HiGHmed Synthea: https://medblocks.com/blog/highmed-synthea-german-mii-fhir-profiles ; repo https://github.com/medblocks/synthea_highmed
- Synthea rules from German registry data: https://arxiv.org/html/2512.14721v1 ; GMDS 2024 abstract https://www.egms.de/static/en/meetings/gmds2024/24gmds150.shtml
- Coogee (synthetic trajectory auditing): https://arxiv.org/abs/2603.06720 ; EHR generation benchmark https://arxiv.org/html/2411.04281v1
- CEHR-XGPT: https://arxiv.org/html/2509.03643v2 ; MOTOR: https://arxiv.org/abs/2301.03150 ; ETHOS: https://arxiv.org/html/2407.21124v1 ; ARES: https://arxiv.org/html/2502.06124v4 ; Foresight: https://pmc.ncbi.nlm.nih.gov/articles/PMC11220626/ ; CoMET: https://arxiv.org/html/2508.12104v3
- MIMIC access: https://mimic.mit.edu/docs/faq/how-to-get-access.html ; PhysioNet FAQ https://www.physionet.org/about/faqs/ ; eICU demo https://physionet.org/content/eicu-crd-demo/ ; eICU access https://eicu-crd.mit.edu/gettingstarted/access
- DE-SynPUF OMOP on AWS: https://registry.opendata.aws/cmsdesynpuf-omop/ ; CMS: https://www.cms.gov/Research-Statistics-Data-and-Systems/Downloadable-Public-Use-Files/SynPUFs/DE_Syn_PUF
- DDXPlus: https://arxiv.org/abs/2205.09148 ; HF mirror https://huggingface.co/datasets/aai530-group6/ddxplus
- RKI Scientific Use Files (GEDA, KiGGS, DEGS): https://www.rki.de/EN/News/Publications/Research-data/Scientific-Use-Files/Data-records/data-records-node.html ; FDZ RKI https://www.rki.de/rdc
- GISD: https://zenodo.org/records/6840304 ; paper https://pmc.ncbi.nlm.nih.gov/articles/PMC9768633
- FDZ Gesundheit Public Use File: https://zenodo.org/records/15057924
- Zi Versorgungsatlas: https://www.versorgungsatlas.de (19 chronic diseases report DOI 10.20364/VA-26.01)
- Destatis Krankenhausdiagnosestatistik (GENESIS 23131): https://www-genesis.destatis.de ; older print example https://www.destatis.de/DE/Themen/Gesellschaft-Umwelt/Gesundheit/Krankenhaeuser/Publikationen/Downloads-Krankenhaeuser/diagnosedaten-krankenhaus-2120621167004.pdf
- BURDEN 2020: https://di.aerzteblatt.de/int/archive/article/228489 ; https://zenodo.org/records/7646704
- Eurostat EHIS microdata: https://ec.europa.eu/eurostat/web/microdata/european-health-interview-survey
- SOEP data access: https://www.diw.de/en/diw_01.c.601584.en/data_access.html ; AI policy https://www.diw.de/en/diw_01.c.1019277.en/soep_ai_and_llm_use_policy.html
- NHANES 2021-2023: https://wwwn.cdc.gov/nchs/nhanes/ContinuousNhanes/questionnaires.aspx?Cycle=2021-2023 ; BRFSS 2024 https://cdc.gov/brfss/annual_data/annual_2024.html ; MEPS https://meps.ahrq.gov ; NHAMCS https://www.cdc.gov/nchs/hus/sources-definitions/NHAMCS.htm
- SCORE2 Germany: https://herzmedizin.de/congress/abstract/110912 ; ESC https://esc365.escardio.org/journal/4312 ; QRISK3 CRAN https://cran.r-project.org/web/packages/QRISK3/index.html ; Endeavour QRISK3 https://github.com/endeavour-predict/ep-qrisk3 ; German diabetes risk https://www.diabinfo.de/en/prevention/diabetes/what-is-my-risk-of-developing-type-2-diabetes.html

Not verified (from memory or only a search snippet): GBD Results tool licence terms; MIMIC-IV demo licence; Synthea licence and output formats; PhysioNet DUA rule on commercial LLM APIs; Eurostat EHIS aggregate-table content; AKTIN restrictions; PySynthea (arXiv 2606.28346 as shown by search, not opened); `status.txt` for the `de` region in synthea-international; GENESIS download terms.
