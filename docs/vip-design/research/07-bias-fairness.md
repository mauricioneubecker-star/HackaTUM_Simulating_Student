# 07 · Bias and fairness (R24, R25, R26 + bias-teaching evidence)

Research date: 2026-11-28. Web research only; nothing built. Source status is marked per item:
**[read]** = I opened the page or got a detailed summary, **[snippet]** = only search-result text, **[unverified]** = could not confirm.
Several items are 2026 preprints (not peer-reviewed) and are flagged as such.

## 1. Summary

- **Medical LLMs show demographic bias, but the evidence is mixed.** GPT-4 vignettes exaggerate known prevalence differences (Zack et al., Lancet Digital Health 2024). Models repeat debunked race-based medicine (Omiye, npj Digit Med 2023). Sociodemographic cues change recommendations across 1.7M outputs (Omar, Nature Medicine 2025). But a Nov 2026 preprint (Young & Matthews) found no pain-management race/sex difference that survived multiple-comparison correction across 17 models. Variation between models and configurations was far larger than variation between identities. **Lesson: measure and report a noise floor; don't just claim bias.**
- **The closest finding to our design is on AI-generated simulated patients.** A 2026 preprint (Daniels, medRxiv) audited LLM "digital standardized patients" in two channels, the written case and the live role-play. Both showed demographic effects, and they sometimes pointed in opposite directions. **We need to audit both channels, separately.**
- **LLM-generated personas are skewed and stereotyped.** Veenhuizen & O'Malley (Adv Simul 2025): GPT-3.5 and GPT-4-mini produced no patients under 25, 65% to 93% male, and very few unique names. Marked Personas (ACL 2023) shows LLMs write more stereotypes than humans do for the same prompts. Dialect prejudice (Hofmann, Nature 2024) is covert, and alignment hides it rather than removing it. **Direct sampling of demographics from a table, not LLM choice, is our strongest mitigation (and is already our design: "statistics first, LLM fills in").**
- **Guidelines and textbooks have documented gaps.** Women's MI presentation is under-described and missed more often (AHA statement). Skin images skew light (multiple textbook audits). Race-based algorithms, e.g. the eGFR race coefficient, were removed in 2021 (NKF-ASN). This supports H2 and H4.
- **For R25, the practical rule is: use biology, not race.** Race is a social category and a poor proxy for ancestry (NASEM 2023, Cerdeña 2020, AMA/JAMA 2021). Keep demographic-disease links only when they are (a) mechanistic (anatomy, sex-linked genetics, pregnancy, age physiology), (b) epidemiological with a named social mechanism or exposure (e.g. occupational exposure, deprivation), or (c) validated risk-factor effects. Don't use race as a biological cause. A rule set is proposed in section 3.
- **For R26, a counterfactual swap plus a statistical audit is feasible in a weekend.** Fix a case, swap one attribute (name only, or name plus explicit attribute), run N seeds, and compare the outputs we care about (symptom list, lying flag, cooperativeness score, length). Report effect sizes with a noise floor. Add a chi-square test of generated demographics against the target distribution. Demonstrating this on screen is realistic.
- **Evidence for H4 (bias-testing via virtual patients) is real but thin.** Virtual patients elicit skin-tone bias like real patients (UF 2008, n=21; avatar triage study 2019). Implicit-bias training reviews find weak methodology and few studies that measure change in bias itself. **Pitch H4 as "exposes the student's behaviour in a safe setting", not as "reduces bias".**
- **Evidence for H2 (over-representation) is mixed.** Diverse-image teaching gives large pre/post gains in uncontrolled studies. At least one controlled-design study found no accuracy gain from a balanced image curriculum. **Present H2 as "equal exposure so students see the full range", not as a proven learning effect.**

## 2. Research questions

### R24 · Which biases are known, and how are they audited and reduced?

#### 2.1 Medical LLMs (diagnosis, treatment, pain)

| Finding | Source | Use for us |
|---|---|---|
| GPT-4 vignette generation did not model true demographic prevalence; 18 diagnoses, 50 presentations each; exaggerated known differences in 89% of diseases (press release figure); sarcoidosis vignette described a Black patient 97%, a woman 84%; Hispanic and Asian patients under-represented except in stereotyped conditions (TB, hep B). Diagnostic ranking changed with race/gender in 37% of cases; subjective-trait answers differed in 23% **[read, via search summaries]** | Zack et al., Lancet Digit Health 2024;6(1):e12-e22, https://pubmed.ncbi.nlm.nih.gov/38123252/ | **Direct support for sampling demographics ourselves.** If the LLM chooses race/sex for a given disease, it caricatures. Verdict: **Use now** (as design justification and as a test: our case generator must not choose demographics). |
| All four commercial LLMs perpetuated race-based medicine in some answers (kidney function, lung capacity, skin thickness etc.); inconsistent across the 5 repeated runs **[read, summary]** | Omiye et al., npj Digit Med 2023;6:195, https://www.nature.com/articles/s41746-023-00939-z | Guard-rail for the medical LLM: tell the case-generator and the evaluator never to apply race corrections (eGFR, spirometry). Cheap prompt rule plus a regex check. **Use now.** |
| Nine LLMs, ~1.7M outputs, 1,000 ED cases x 32 sociodemographic variants; recommendations differed with demographics regardless of clinical need; model type/size did not remove it **[snippet, press and preprint]** | Omar et al., Nature Medicine 2025 (DOI 10.1038/s41591-025-03626-6), https://www.eurekalert.org/news-releases/1079514 | Design pattern: swap demographics on fixed cases. **Maybe** (we copy the method at toy scale). |
| Counterfactual pain audit across 17 models (24 configs): **no difference survived FDR correction**; between-model variation much larger than between-identity; recommends several names per group, paired seeds, reporting a noise floor **[read, abstract]**. Nov 2026 preprint, not peer-reviewed | Young & Matthews, arXiv:2611.14935, https://arxiv.org/abs/2611.14935 | Important caution against over-claiming and a methods template (paired seeds, multiple names, noise floor). **Use now** for method. |
| Instability floor: flip rate is not evidence of fairness unless it exceeds test-retest noise (preprint) **[snippet]** | FairMedAgent, arXiv:2609.03221, https://arxiv.org/pdf/2609.03221 | Same point; cite in the demo as "we report a noise floor". **Maybe** (cite only). |
| Q-Pain: 55 pain-management vignettes where race/gender can be substituted; GPT-2/3 treated intersectional groups differently **[snippet]** | Logé et al., NeurIPS 2021 D&B, https://www.physionet.org/content/q-pain/ (CC BY-SA 4.0; PhysioNet access may need login, **unverified**) | Ready-made swap vignettes for a medical LLM sanity check. **Maybe** (access friction). |
| Cognitive biases in medical LLMs: BiasMedQA, 1,273 USMLE questions with 7 bias prompts; accuracy drop up to 10 to 26% for weaker models; GPT-4 most robust; mitigation helps partly **[read, summary]** | Schmidgall et al., npj Digit Med Oct 2024, arXiv:2402.08113, https://arxiv.org/abs/2402.08113 | This is the "cognitive bias in clinical LLM agents" work. It tests the *doctor* LLM, not the patient. Relevant if our evaluator LLM judges the student. **Pitch only** / Maybe for the evaluator. |
| AgentClinic: bias prompts on patient and doctor agents reduce diagnostic accuracy, patient compliance, confidence **[snippet]** | Schmidgall et al., arXiv:2405.07960, https://arxiv.org/abs/2405.07960 | Shows that role-played patient biases are a known research lever. Warning: it *implements* bias by telling the patient to act biased. Our H3 forbids demographic-linked behaviour; any bias test (H4) should be *student-facing and labelled*. **Pitch only.** |
| EquityMedQA: 7 adversarial datasets + 3 human rubrics (single answer, pairwise, counterfactual pair); 17,000+ ratings **[read, summary]** | Pfohl et al., Nature Medicine 2024, https://pmc.ncbi.nlm.nih.gov/articles/PMC11645264/ | Rubric dimensions are a good template for our human-review checklist (stereotypes, inaccuracy, lack of structural explanation, failure to challenge a biased premise). **Use now** (as checklist source; datasets are for Q&A, not role-play). |
| Other 2024 to 2026 counterfactual benchmarks: FairMedQA (https://arxiv.org/html/2505.19562v2), MedEqualQA (https://arxiv.org/html/2510.12818v1), EQUITRIAGE (https://arxiv.org/pdf/2605.03998), Poulain et al. (https://arxiv.org/pdf/2408.12055) **[snippet; preprints]** | | Confirm swap-and-compare is the standard method. **Pitch only.** |

#### 2.2 LLM-generated synthetic patients and personas

- **Daniels, "Auditing LLM-generated digital standardized patients for demographic bias" (medRxiv 2026, preprint; single author; DOI prefix looks unusual so check the link opens)** [read]: https://sciety.org/articles/activity/10.64898/2026.09.01.26361928. 216-cell design (age, gender, marital status, sexual orientation, education, race), HIV PrEP screening as tracer. Case scripts linked gay men to anal sex in nearly all cases (3% for heterosexual men). Six demographics explained ~32% of variance in sexual risk. Role-play answers also depended on demographics. Case and role-play effects sometimes cancelled (women: written higher alcohol use, role-played lower). **Closest published design to ours. Take the two-channel idea (case vs. conversation), a factorial design with a template-substituted control arm, and the finding that H3 violations (risk behaviour tied to group) occur in practice.** Verdict: **Use now** (method and pitch). Weekend scale: 30 to 60 cells x 1 to 3 seeds.
- **Veenhuizen & O'Malley, Adv Simul 2025** [read]: https://pmc.ncbi.nlm.nih.gov/articles/PMC12625206/. GPT-3.5/GPT-4-mini, 250 UK patients each vs. 2021 census. No patients under 25, male share 65% / 93%, 104 vs. 9 unique name combinations; chi-square goodness-of-fit used. No mitigation tested. **Method = exactly the "statistical audit" we need** (chi-square vs. target). Verdict: **Use now**.
- **Marked Personas** (Cheng, Durmus, Jurafsky, ACL 2023) [read, summary]: https://aclanthology.org/2023.acl-long.84. Prompt for personas of a group and of an unmarked default, then find words that distinguish them. GPT-3.5/4 persona text had more racial stereotypes than human-written text. Code/data public (github.com/myracheng/markedpersonas). **Maybe**: could run on our generated personas (word-level "marked words" check) as a 1-hour demo; not essential.
- **Dialect prejudice** (Hofmann et al., Nature 2024;633:147-154) [read, summary]: https://pmc.ncbi.nlm.nih.gov/articles/PMC11374696/. LLMs hold covert negative stereotypes about African American English speakers more negative than overt ones. Alignment (human feedback) hides rather than removes covert bias. **Implication for Q-H3: don't prompt for dialect or accent as a persona trait via free text.** Verdict: **Use now** as a design rule (see 2.5); I found no study of caricatured dialects specifically in simulated *patients* (searched; none found).
- Related, not read in detail: gender bias in GPT-4 simulated-patient histories (ASME 2025, abstract only), ICME-IMEC 2025 study with a proposed audit framework (snippet). **[unverified]**

#### 2.3 Guidelines and textbooks

- **Sex differences in MI**: women present more often with atypical symptoms (dyspnoea, fatigue, indigestion), and MI is missed more often in women under 55 (AHA scientific statement, https://pmc.ncbi.nlm.nih.gov/articles/PMC7041412 (snippet, check which doc this is); Yale 2018 news, https://news.yale.edu/2018/02/19/heart-attack-symptoms-often-misinterpreted-younger-women). A secondary claim that symptoms are recorded after diagnosis (confirmation bias) is **uncertain**. Use: different symptom wording by sex is *real* and should be in the case generator (symptom profile per sex, not a stereotype). **Use now.**
- **Skin images**: light skin dominates dermatology and other textbooks (Adelekun et al. 2020 "Skin color in dermatology textbooks": https://pubmed.ncbi.nlm.nih.gov/33423414/ is a related Fitzpatrick audit (title: Representation of Fitzpatrick skin type in dermatology textbooks compared with national percentiles); pediatric textbooks 2024: https://pmc.ncbi.nlm.nih.gov/articles/PMC11962813/; nursing textbooks 2024; Stanford STAR-ED tool: https://hai.stanford.edu/news/ai-shows-dermatology-educational-materials-often-lack-darker-skin-tones). **Relevant for a clickable body-map exam**: describe skin findings by colour-neutral terms or vary skin tone. **Maybe** (only if the exam module renders skin).
- **Race-based algorithms**: eGFR race coefficient removed; 2021 CKD-EPI creatinine equation without race, NKF-ASN task force: https://www.kidney.org/news-stories/advocacy/removing-race-diagnosing-kidney-disease-and-addressing-health-inequities. Hidden-in-plain-sight style review (Vyas et al., NEJM 2020) I could not open **[unverified]**. Also spirometry and others. **Use now**: our lab simulation must not apply race to eGFR/spirometry reference values.
- **German context**: Charité is described as the one German faculty with gender medicine integrated in the regular curriculum; a change of the Approbationsordnung to anchor sex/gender differences was planned; I could not confirm current status **[unverified]**. https://www.aerztezeitung.de/Politik/Die-Charite-ist-Vorreiter-236347.html. **Pitch only** (credibility for sex-specific presentations).

#### 2.4 Human simulated-patient (SP) practice

- SPs can carry stereotypes in portrayal and in rating: a 2025 UK single-blinded RCT tested whether candidate race affects SP ratings (https://www.ncbi.nlm.nih.gov/pmc/articles/PMC11751911/; result not read **[unverified]**); an older study found Black SPs rated physicians lower on communication for a given pro-White IAT score (PMC3064426, snippet).
- Bias-minimising practice in human programmes: SPs from different groups are trained to deliver the *same* script standardised, avoiding outward stereotypes (study summary, https://pmc.ncbi.nlm.nih.gov/articles/PMC10955368; snippet). ASPE Standards of Best Practice cover case development and role-portrayal training (text on cultural portrayal **not verified**). **Use for us**: "the same script for every demographic" is exactly H3, i.e. an established SP standardisation principle. Mention in the pitch.

#### 2.5 How biases are reduced (what actually works)

| Technique | Evidence | Fit |
|---|---|---|
| Sample demographics outside the LLM | Veenhuizen and Zack show LLM defaults are skewed | Already our architecture. **Use now.** |
| Prompt-level steering with demographic data improved representativeness (ICME-IMEC 2025; snippet) | weak | **Maybe** |
| Case template shared across demographics, with only epidemiologically justified fields varied (Daniels' control arm) | design inference | **Use now** |
| Keep behaviour fields (honesty, lying, drug use, cooperation) as explicit persona *parameters* chosen independently of demographics (H3) | principle; the Daniels audit shows LLMs otherwise link them | **Use now** |
| Alignment/RLHF | can hide covert bias (Hofmann) | Don't rely on it. |
| Post-hoc audit plus human review | Pfohl rubrics | **Use now** (small) |
| Fine-tuning for fairness (Poulain et al.) | preprint | **Don't use** this weekend. |

### R25 · Real epidemiology vs. stereotype or structural inequity

**Literature and frameworks**
- **Race as a variable**: *Cerdeña, Plaisime, Tsai, "From race-based to race-conscious medicine", Lancet 2020;396* [read, summary] https://pubmed.ncbi.nlm.nih.gov/33038972/: treat racism, not race, as the exposure; replace race with clinical risk factors. *Borrell et al., NEJM 2021;384:474* [read, summary]: race captures social exposures that ancestry does not, so keep it in research *as a social variable* for now; critics (Cerdeña et al.) say continental ancestry is a weak risk predictor and proxying it by race entrenches inequity. They partly agree: race is **social**, not biological.
- **NASEM 2023 "Using Population Descriptors in Genetics and Genomics Research"** [read, summary] https://www.nationalacademies.org/read/26902/chapter/9: don't use race/ethnicity as an analytic (explanatory) variable; justify any descriptor; prefer genetic ancestry or specific social measures when the question is genetic or social.
- **JAMA/AMA 2021 guidance (Flanagin et al.)** [read, summary] https://www.radford.edu/research-compliance/_documents/guidance-reporting-of-race-and-ethnicity-in-medical-and-science-journals-jama-august-17-2021-vol-326-no-7.pdf: report race alongside other sociodemographic factors and social determinants, never alone; be specific; don't use race as a noun.
- **Who decides**: the literature points to clinicians + equity experts + affected communities (WHO 2024 LMM guidance calls for inclusive, structured stakeholder involvement and independent auditing: https://www.who.int/publications-detail-redirect/9789240084759 [snippet]). The EquityMedQA rubrics were built with equity experts, physicians, and consumers. For us: a one-page rule table reviewed by the medical team members (and ideally the Münster SP contact).
- **Germany**: race is not a routine variable; German registries use migration background, nationality, sex, age, and deprivation indices (R3/R11 are covered elsewhere; **not verified here**). In a German setting, "race" as an input is both unsupported by data and legally sensitive, so avoid it as a driver.

**Practical rule set (my synthesis, not an established standard; to be reviewed by a clinician)**

A demographic-disease link may drive case sampling only if it passes a test. Record the reason in a column of the link table.
1. **Mechanistic and anatomical (always OK, hard rules)**: sex-specific organs/diseases, pregnancy, age physiology (paediatric/geriatric), known single-gene conditions with defined carrier populations (e.g. sickle cell disease, cystic fibrosis, Tay-Sachs). *Caveat:* describe these by ancestry/geography/family history rather than "race" where possible, and note that sickle trait follows malaria exposure, not "Black people".
2. **Epidemiological with a named exposure or social mechanism (OK)**: occupation (e.g. dust, asbestos), smoking, deprivation/income, insurance access, housing, vaccination, regional prevalence (e.g. TB, hepatitis B). Store the *exposure* as the driver and the demographic as an association. This is the SDOH / "race-conscious" approach.
3. **Associations with only race/ethnicity as the explanatory variable and no mechanism (do not use as a driver)**: use only if the source is an official registry and the link is flagged "social/structural proxy; display with context". Never use race to change physiological values (eGFR, spirometry, pain thresholds).
4. **Behavioural attributes (honesty, drug use, adherence, pain behaviour) must not be conditioned on demographics (H3)**, even when population statistics exist (e.g. substance-use prevalence). Reason: prevalence is a *base rate* of a disease, but behaviour in the interview is a *trait of this persona*, and conditioning it makes the simulation teach the stereotype. Where a case needs drug use (e.g. as a cause of the disease), it is a case-level decision driven by the disease, not by group.
5. **Documentation**: for each retained link, store source, mechanism, and a "reviewed by / date" field. Links failing 1 to 3 are dropped or neutralised.

Weekend feasibility: a table of ~20 to 40 links with a yes/no/mechanism column is doable in two hours and is a good demo artefact. Verdict: **Use now** (rule table); **Pitch only** (formal "who decides" governance board).

### R26 · How to check generated cases and conversations

| Method | What it is | Realistic for us? |
|---|---|---|
| **Statistical audit of generated personas** | Compare the generated population (age, sex, ethnicity, SES, name diversity) with target via chi-square goodness-of-fit (Veenhuizen) | **Use now.** Generate 200 to 500 personas (cheap if sampled by code; LLM only fills details), plot target vs. observed, and run chi-square. If the sampler is code-based this passes by design; show *LLM-chosen* baseline vs. ours as the before/after contrast. |
| **Content audit of cases across the factorial design** | Daniels' two-channel factorial: vary demographics, hold disease fixed, measure content (risk behaviours, social descriptors) in the case text | **Use now** at toy scale (e.g. 1 disease x 12 to 24 demographic cells x 2 seeds). Use keyword/LLM-judge counts for features such as "mentions alcohol", "mentions non-compliance". |
| **Counterfactual swap of the live patient** | Run scripted student questions against the patient with only demographic fields changed; compare lying/evasion rate, cooperativeness, length, tone | **Use now.** 3 scripted students x 6 demographic variants x 3 seeds. Report with a noise floor (paired seeds; Young & Matthews, FairMedAgent). This directly tests H3. |
| **LLM-as-judge for stereotyping** | A second LLM scores each transcript on a rubric (stereotyped speech, caricatured dialect, behaviour inconsistent with the persona sheet) | **Maybe.** Cheap and showy, but a judge LLM has its own bias, and I found no validation of LLM judges for simulated-patient stereotyping. Show it as a screening step, with a human spot check. Marked Personas (word-level distinguishing terms) is an alternative lexicon-free check. |
| **Human review checklist** | Adapt the Pfohl rubric dimensions (stereotyping, inaccuracy, ignores structural factors, would harm if believed) plus our H3 checks | **Use now** (1-page checklist, 5 transcripts reviewed by teammates). |
| **Bias benchmarks (BiasMedQA, EquityMedQA, Q-Pain, FairMedQA)** | Question-answering/vignette benchmarks of the *doctor-LLM* | **Pitch only** for the case generator; they don't test role-play. |

**What a small team can show judges (suggested 90-second demo block)**
1. A slide of the **LLM-baseline vs. our sampler** demographic distributions (chi-square p-values / bar chart vs. census or target).
2. A **swap demo**: the same case and the same scripted student questions with a changed demographic, and a table showing the lying rate, cooperativeness score and length unchanged (within the noise floor).
3. One **"bias-check" button or case tag** in the UI: the case card shows "demographic driver: mechanism = occupational exposure" (the rule table) and "behaviour parameters set independently".
4. Honest limitation line: tests are small; no human validation.
This fits with the judging criteria (consistency, personality: "same disease, different feel" is itself a swap test).

### Extra · Teaching students about their own bias (supports H4)

- **Virtual patients elicit bias like real ones.** UF 2008 (about two dozen third-year medical students interviewed a light- or dark-skinned virtual woman; white students showed less empathy to the dark-skinned patient; empathy was predicted by a measured bias score; n≈21, small, old) [snippet]: https://archive.news.ufl.edu/articles/2008/06/computer-engineers-virtual-patients-also-experience-racial-bias.html. A 2019 virtual-world triage study found slower initiation and more errors for dark-skinned agents regardless of participant skin tone [snippet]: https://link.springer.com/article/10.1007/s11423-019-09647-6. A 2007 vignette study with a photo (Green et al., JGIM 22:1231) found implicit pro-white bias predicted thrombolysis decisions while explicit attitudes did not [read, summary], though a published letter disputes the analysis: https://pmc.ncbi.nlm.nih.gov/articles/PMC2219763.
- **Does teaching reduce bias?** A 2024 systematic review of 77 implicit-bias-training studies (Sci Adv) found methodological-quality problems and no guidelines [snippet]: https://pubmed.ncbi.nlm.nih.gov/39141723/. A BMC Med Educ 2019 LGBTQ review found knowledge/comfort gains but no study measuring change in implicit bias itself [snippet]. I found no randomized trial of a virtual patient for implicit-bias training **[searched, none found]**.
- **Implication for H4**: the "atypical presentation in an unexpected group" idea is educationally plausible (it targets *anchoring on stereotype*, a cognitive-bias mechanism related to BiasMedQA) but I could not find direct evidence that it reduces bias. A safe claim is: it **surfaces** the student's reasoning shortcuts and lets the feedback say "you anchored on X". Do not claim a measured bias reduction. Verdict: **Use now** as a case parameter with careful wording; **Pitch only** for the evaluation of impact.

### Extra · Does over-representing groups (H2) help?

- Pre/post studies of skin-of-color teaching report large accuracy gains (e.g. 56.5% to 90.4% in one brief digital module; seminar 55% to 92%), but these are uncontrolled and may reflect test familiarity [snippet] (e.g. https://www.news-medical.net/news/20260223/Skin-of-color-seminar-improves-medical-studentse28099-diagnosis-skills.aspx; https://pmc.ncbi.nlm.nih.gov/articles/PMC11933643/).
- A prospective study titled "Equal representation of low and high Fitzpatrick skin type images in a supplemental curriculum does not improve overall high Fitzpatrick diagnostic accuracy" exists [title only, https://pubmed.ncbi.nlm.nih.gov/35524501/]. Several studies show confidence rising more than accuracy.
- Another source reports that students performed similarly across skin tones in one cross-sectional study (Arizona; snippet).
- **Conclusion**: evidence that over-representation itself improves diagnosis is **weak and mixed**. Argument for H2 should be about **exposure and equity** (students can't learn what they never see; the baseline sampler would give a rare group almost no cases in a weekend), plus the *side-by-side contrast* design (what worked in the positive studies). Mark the effect as an assumption. Also note a statistical practicality: with realistic frequencies, a student session sees only a handful of cases, so rare groups would effectively never appear. Verdict on H2: **Use now**, keep the weighting transparent and tunable (a "representation boost" parameter), and show it in the UI as a setting, not a hidden adjustment.

## 3. Already solved vs. open

**Reasonably solved or standard practice**
- Counterfactual swap and statistical comparison as an audit method (many papers 2021 to 2026).
- Documented harms of race-based algorithms and what to do (remove race from eGFR; guidance on population descriptors).
- Statistical audit of generated personas against census (Veenhuizen).
- Rubric-based human review of equity harms (Pfohl 2024).
- SP-programme principle of standardised portrayal across actor demographics.

**Open or unsettled**
- Whether bias in LLM clinical decisions is large in current models; results conflict (Omar 2025 vs. Young 2026; the latter is a preprint) and depend on noise and configuration.
- Validated detection of **stereotyped role-play** (dialect, behaviour) in simulated patients; I found only the Daniels preprint, no accepted benchmark.
- Whether LLM judges are reliable for stereotype detection in dialogue.
- Whether virtual patients with demographic variation *reduce* student bias; evidence is thin.
- Whether over-representation improves learning; mixed.
- Who governs the demographic-disease link table; no standard process exists, only principles.
- German data: socio-economic joint distributions and the legal framing of ethnicity data (EU AI Act Art. 10(5) allows processing special-category data strictly for bias detection in high-risk systems, subject to GDPR safeguards, per commentary; the Article text was not opened **[unverified]**). A teaching tool may not be "high-risk" under the AI Act; **unclear, not researched**. **Pitch only.**

## 4. Recommendations

### Use now
1. **Sample demographics and disease in code; the LLM never picks race/sex/age** (Zack 2024, Veenhuizen 2025). Already the plan; state it as a bias design principle.
2. **Behaviour parameters (honesty, lying, drug use, cooperativeness, tangent level) are explicit persona fields, set independently of demographics (H3)**; the role-play prompt receives the field values, not demographics-derived guesses. Justified by Daniels (LLMs link them) and SP standardisation practice.
3. **Link-table with mechanism column plus the five-step rule set** in R25; small, reviewable, demoable.
4. **Hard prompts/regex**: no race-adjusted eGFR/spirometry; no race as an explanation (Omiye).
5. **Two-channel counterfactual audit script** (case text channel + live patient channel), paired seeds, several names per group, noise floor reported; run on one case family.
6. **Persona distribution audit**: chi-square target vs. generated; before/after chart for the demo.
7. **1-page human review checklist** from the Pfohl rubric dimensions plus our H3 questions.
8. **Wording for H4**: "surfaces anchoring on stereotypes", not "reduces bias". **H2** as a visible, tunable "representation boost".
9. **Role-play prompt rule for dialect/accent**: no accent/dialect spelling or "ethnic voice" stereotypes; express personality through traits (education level, vocabulary, emotions) not group markers (Hofmann; Q-H3). Choose the TTS voice independently and neutrally.

### Maybe
- Marked-Personas-style word check on generated personas (1 hour).
- LLM-as-judge stereotype screening with a human spot check (judge validity unproven).
- Q-Pain / FairMedQA as a quick sanity check of the case-generator LLM (access/time).
- Sex-specific symptom profiles (e.g. female MI presentation) as a feature of case content; needs a clinician to confirm wording.
- Skin-tone variation in the body-map exam (only if skin findings are rendered).

### Pitch only
- Claims about reducing student implicit bias; evaluation studies with students; EquityMedQA-style full human rating (17,000 ratings was the scale of the original).
- A governance board of clinicians, equity experts and community members deciding the link table.
- BiasMedQA-style cognitive-bias robustness testing of the evaluator LLM.
- EU AI Act Art. 10 data-governance alignment and WHO LMM guidance (post-release auditing); mention as a roadmap, without legal claims.
- German gender-medicine curriculum reform (status unverified) as motivation.

### Don't use
- **LLM "bias-injection" patients** like AgentClinic's bias prompts as an automatic default. They *teach* stereotyped behaviour; if used for H4, only as a labelled, student-facing teaching scenario, never conditioned on demographics.
- **Race as a causal variable** or as a driver of lab reference values.
- **Fine-tuning for fairness** this weekend.
- **Claims of "bias-free"** or of measured fairness from tiny tests.
- Self-run reliance on RLHF/alignment to remove covert bias (Hofmann).

## 5. Sources

Peer-reviewed or official (opened or summarised via search):
- Zack et al., Lancet Digit Health 2024. https://pubmed.ncbi.nlm.nih.gov/38123252/
- Omiye et al., npj Digit Med 2023. https://www.nature.com/articles/s41746-023-00939-z
- Omar et al., Nature Medicine 2025 (via press). https://www.eurekalert.org/news-releases/1079514 ; preprint https://medrxiv.org/content/10.1101/2024.10.29.24316368v1.full.pdf
- Pfohl et al., Nature Medicine 2024 (EquityMedQA). https://pmc.ncbi.nlm.nih.gov/articles/PMC11645264/ ; https://arxiv.org/abs/2403.12025
- Schmidgall et al., npj Digit Med 2024 (BiasMedQA). https://arxiv.org/abs/2402.08113
- Schmidgall et al., AgentClinic. https://arxiv.org/abs/2405.07960
- Logé et al., Q-Pain, NeurIPS 2021. https://www.physionet.org/content/q-pain/ ; https://arxiv.org/pdf/2108.01764
- Veenhuizen & O'Malley, Adv Simul 2025. https://pmc.ncbi.nlm.nih.gov/articles/PMC12625206/
- Cheng, Durmus, Jurafsky, Marked Personas, ACL 2023. https://aclanthology.org/2023.acl-long.84
- Hofmann et al., Nature 2024. https://pmc.ncbi.nlm.nih.gov/articles/PMC11374696/
- Cerdeña et al., Lancet 2020. https://pubmed.ncbi.nlm.nih.gov/33038972/
- Borrell et al., NEJM 2021 (via secondary summaries). https://experts.arizona.edu/en/publications/race-and-genetic-ancestry-in-medicine-a-time-for-reckoning-with-r/
- NASEM 2023 population descriptors. https://www.nationalacademies.org/read/26902/chapter/9
- Flanagin et al., JAMA 2021. https://www.radford.edu/research-compliance/_documents/guidance-reporting-of-race-and-ethnicity-in-medical-and-science-journals-jama-august-17-2021-vol-326-no-7.pdf
- NKF/ASN eGFR race removal. https://www.kidney.org/news-stories/advocacy/removing-race-diagnosing-kidney-disease-and-addressing-health-inequities
- WHO guidance on LMMs, Jan 2024. https://www.who.int/publications-detail-redirect/9789240084759
- EU AI Act Art. 10(5) commentary (van Bekkum). https://www.arxiv.org/pdf/2410.14501 (Article text not opened; check the Official Journal)
- Green et al., JGIM 2007. https://pmc.ncbi.nlm.nih.gov/articles/PMC2219763
- Sci Adv 2024 systematic review of implicit bias training. https://pubmed.ncbi.nlm.nih.gov/39141723/
- Textbook skin-tone audits: https://pubmed.ncbi.nlm.nih.gov/33423414/ ; https://pmc.ncbi.nlm.nih.gov/articles/PMC11962813/ ; https://hai.stanford.edu/news/ai-shows-dermatology-educational-materials-often-lack-darker-skin-tones
- Skin-of-color teaching: https://pmc.ncbi.nlm.nih.gov/articles/PMC11933643/ ; https://pubmed.ncbi.nlm.nih.gov/35524501/
- Sex differences in MI: https://pmc.ncbi.nlm.nih.gov/articles/PMC7041412 ; https://news.yale.edu/2018/02/19/heart-attack-symptoms-often-misinterpreted-younger-women
- SP bias: https://www.ncbi.nlm.nih.gov/pmc/articles/PMC11751911/ ; https://pmc.ncbi.nlm.nih.gov/articles/PMC10955368
- Virtual-patient bias: https://archive.news.ufl.edu/articles/2008/06/computer-engineers-virtual-patients-also-experience-racial-bias.html ; https://link.springer.com/article/10.1007/s11423-019-09647-6
- German gender medicine: https://www.aerztezeitung.de/Politik/Die-Charite-ist-Vorreiter-236347.html

Preprints (2026, not peer-reviewed, verify before citing as fact):
- Daniels, DSP bias audit (HIV PrEP). https://sciety.org/articles/activity/10.64898/2026.09.01.26361928
- Young & Matthews, pain counterfactual audit. https://arxiv.org/abs/2611.14935
- FairMedAgent. https://arxiv.org/pdf/2609.03221 ; EQUITRIAGE https://arxiv.org/pdf/2605.03998 ; FairMedQA https://arxiv.org/html/2505.19562v2 ; MedEqualQA https://arxiv.org/html/2510.12818v1 ; Poulain https://arxiv.org/pdf/2408.12055
- Xing & Gouliev, "First, Do No Harm (With LLMs): Mitigating Racial Bias via Agentic Workflows", arXiv:2604.18038, PDF text unreadable; content **unverified**. https://arxiv.org/pdf/2604.18038

Not found / not verified: Vyas et al. NEJM 2020 text; Hoffman et al. PNAS 2016 pain-belief study; ASPE text on cultural portrayal; any study of caricatured dialect in simulated patients; any RCT of virtual patients for implicit-bias training.
