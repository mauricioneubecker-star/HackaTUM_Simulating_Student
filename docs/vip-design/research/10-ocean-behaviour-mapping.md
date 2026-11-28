# Research 10: OCEAN to patient behaviour (R29, Q-C9, Q-C10)

Date of research: 2026-11-28. Web research only. Search tools returned abstracts and snippets; full texts were mostly **not** opened. Numbers marked **[abstract]** came from an abstract or search summary of the primary paper. Numbers marked **[unverified]** are from memory or secondary sources and must be checked before citing.

## 1. Summary

- **Big Five effects on health behaviour are real but small.** Typical pooled correlations are r about .05 to .15 (Molloy 2014: conscientiousness and adherence r = .15; Willroth 2023: neuroticism and GP visits OR about 1.2, r about .05). Nobody has measured "Big Five and what a patient says in the consultation room" with a strong effect. Real patients with the same trait scores behave very differently.
- **Strongest evidence (pick as the core of the mapping):**
  1. Neuroticism and symptom reporting. Reports rise with neuroticism but objective disease does not (Costa and McCrae 1987). This is a reporting bias, which is exactly what a role-play patient needs.
  2. Conscientiousness and medication adherence (Molloy 2014 meta-analysis, r = .15, k = 16, N = 3,476; r = .26 in younger samples).
  3. Extraversion and talkativeness (EAR studies; Mehl 2006, Tackman 2020). This is natural-speech behaviour, not patient behaviour, but it is the best-supported trait-to-behaviour link in the whole literature.
  4. Neuroticism and GP visits (Willroth 2023, 15 samples, N = 358,803).
- **Weak or absent evidence:** agreeableness and trust in the physician (only moderator studies), openness and treatment acceptance, traits and disclosure to doctors (no Big Five study found; Honesty-Humility predicts lying in cheating tasks at about r = -.2 to -.35 [abstract-level], not tested in clinics), traits and pain intensity (experimental pain: trivial effects, < .1).
- **Consequence for the design:**
  - Scientific core = OCEAN, but the mapping is mostly **design heuristic** grounded in plausible direction of effect. Say so openly in the pitch. Judges reward "documented, with sources and honest about strength", not false precision.
  - The mapping should be **probabilistic** (scores shift probabilities / levels of behaviour), not threshold rules. Reasons in section 4.
  - Because real effects are small and LLMs flatten traits, we should exaggerate the mapping on purpose (a "gain" factor) so that two patients differ audibly. This is a pedagogical choice, not an empirical one, and should be labelled that way.
- **LLM side:** prompted Big Five traits show up in self-report and in text, but behavioural fidelity is weaker, Openness is the weakest trait, and numbers alone get flattened. Give behaviour descriptions per trait band (what we already decided), plus a small number of hard behavioural anchors.

## 2. Evidence per trait

Strength scale: **A** = meta-analysis or large pooled study, small-to-moderate effect; **B** = several primary studies, consistent direction; **C** = one or two studies, or indirect; **D** = no direct evidence.

### Neuroticism (N)

| Link | Evidence | Strength |
|---|---|---|
| Somatic symptom reporting | Costa and McCrae 1987 (J Personality 55:299-316): N correlates with physical complaints in 347 women of the Baltimore Longitudinal Study of Aging, across most body systems. N did **not** predict mortality, so the authors read it as a reporting/perceiving style, not disease ("is the bark worse than the bite?") [abstract]. Exact r not retrieved (about .2 to .4 is the usual range [unverified]). | B (classic, widely cited; meta-analysis not found) |
| Health care use | Willroth et al. 2023, JPSP 125(3):629-648, 15 samples, N = 358,803: higher N predicts more GP visits and hospitalisation; effects small, OR about 1.2, r about .05 [abstract]. Systematic review (Healthcare 2020, PMC7551177): most studies find N and more health care use. | A (small) |
| Health anxiety / catastrophising | Hypochondriasis loads on N (FFM study, n = 309, [abstract]); N is largely the common factor behind the other associations. No pooled estimate found. For pain: catastrophising partially mediates N and pain (primary studies, PMC4406532, PMC5780211). | B/C |
| Pain reporting | Atanassova et al. 2024 (Neurosci Biobehav Rev), systematic review + meta-analysis of Big Five and **experimental** pain: only pressure-pain studies could be pooled (k = 6); N and tolerance negative, E positive, both trivial (< .1) [abstract, indexed in MEDLINE]. Acute postsurgical pain review (53 publications): N "likely associated", catastrophising strongest [abstract]. | C (trivial in lab; clinical somewhat larger) |
| Memory / recall complaints | N predicts subjective memory complaints beyond depression (Kliegel and Zimprich 2005, cited in reviews [secondary]); subjective-objective memory link is very small (Crumley 2014 meta-analysis, Psychology and Aging 29:250). So N inflates complaints, not actual forgetting. | C |
| Medication adherence | Lower adherence with higher N in several primary studies (West Sweden 2011, Brazilian elderly) and a 2025 systematic review on T2D and hypertension (41 studies) [abstract]. No pooled r. | B/C |

### Conscientiousness (C)

| Link | Evidence | Strength |
|---|---|---|
| Medication adherence | Molloy, O'Carroll and Ferguson 2014, Ann Behav Med 47:92-101: pooled r = .15 (95% CI .09 to .21), k = 16, N = 3,476; r = .26 in younger samples (k = 7) [abstract]. | A |
| Health behaviours in general | Bogg and Roberts 2004, Psychol Bull 130:887-919: conscientiousness-related traits relate negatively to risky and positively to beneficial health behaviours (194 studies per secondary description); stronger in younger adults; strongest facets responsibility, self-control, traditionalism. Per-behaviour r not retrieved (roughly .1 to .2 [unverified]). | A |
| Recall of timeline / bringing a medication list | No evidence. | D |

### Agreeableness (A)

| Link | Evidence | Strength |
|---|---|---|
| Trust in physician | No study found that predicts patient trust from patient A directly. Cousin and Schmid Mast 2013 (Patient Educ Couns, simulated patients): **less** agreeable patients reacted more negatively (satisfaction, trust) to a less warm physician; agreeable patients were less affected [secondary summary]. No moderation for adherence. So low A = trust is conditional on physician warmth, which is an interaction we can model with rapport. | C |
| Satisfaction | Patient A predicted satisfaction on about half the scales in one hospital study; overall "only marginally associated" [secondary]. | C |
| Adherence | A positively linked to adherence in T2D and elderly cohort studies [abstract-level]. | B/C |
| Cooperation / disagreement | Indirect only (A is defined by cooperativeness). | D (construct definition) |

### Extraversion (E)

| Link | Evidence | Strength |
|---|---|---|
| Talkativeness | Mehl et al. 2006 (JPSP 90:862-877, n = 96, EAR) and Tackman et al. 2020 (Eur J Personality 34, pooled N = 462, four samples): E is the trait most visibly expressed in daily behaviour, including speaking more [abstract + blog summary]. Exact r for words per day not retrieved (about .3 to .4 [unverified]). Meta-analysis of linguistic markers (positive emotion words r = .07, small). | A for "E talks more in daily life"; no clinic-specific study |
| Asking questions / interrupting | Only an editorial (Redelmeier 2021, JGIM): E patients enjoy talking and interrupting [opinion]. A primary-care study (PMC9662783, BFI, 44 items) measured patient personality and test/treatment requests, results not retrieved. | C/D |
| Help seeking | E predicts dentist visits (Willroth 2023, small); mixed for GP visits and ED use. | B (weak) |
| Adherence | Mixed (positive in hypertension reviews, negative in T2D [abstract-level]). | C |

### Openness (O)

| Link | Evidence | Strength |
|---|---|---|
| Health information seeking | Bogg and Vo 2014 (Front Psychol 5:370): frequent health searches on the internet predicted by high O, and by O x N interaction under family health concern [abstract]. | B/C |
| Acceptance of treatment / alternative medicine | Not retrieved. Treat as design heuristic. | D |
| LLM expression | O is the hardest trait to elicit in LLM text (see section 6). | n/a |

### Honesty-Humility (HEXACO) and disclosure

- No Big Five or HEXACO study of **patient disclosure to doctors** was found. The best-supported fact is the base rate: about 70% of patients withheld something (Levy et al. 2018, JAMA Netw Open; cited in doc 02), with embarrassment and fear of judgement as reasons, not traits.
- Honesty-Humility is the most consistent personality predictor of cheating and dishonest behaviour; correlations are medium and negative, about -.35 for purely selfish lies, about -.16 for purely prosocial lies [abstract of Thielmann et al. 2023; Wilmot 2022 and Pletzer 2019 meta-analyses exist, effect sizes not read]. Big Five A is its closest correlate (largely overlapping with politeness).
- Transfer to patients is an extrapolation. Prosocial/self-protective lies (embarrassment, avoiding a lecture) are closer to the weaker figure. Mark the disclosure mapping as **design heuristic with indirect support**.
- Lying about drinking or adherence has more to do with shame (low N-stability, high N) and with expected judgement (low rapport) than with a trait. Make rapport the main driver, traits the modulator.

### Monitor vs. blunter

Monitoring/blunting (Miller) is a separate coping-style construct. We found no study mapping it onto the Big Five, and one study reported poor reliability of the scale (alpha .53 and .35). Use N and O as a design heuristic (high N and high O to monitor, low N to blunt), and say it is a heuristic.

## 3. Mapping table

Input: OCEAN as T-scores (mean 50, SD 10, clipped 20 to 80), as in C-15. Let z = (T - 50) / 10. All outputs are **sampled** from a score-shifted distribution (section 4). "Gain" means we deliberately exaggerate the empirical effect so it is audible in a 10-minute voice interview.

| # | Behaviour parameter | OCEAN drivers (direction, strength) | Type | Evidence basis |
|---|---|---|---|---|
| 1 | Communication style (neutral / anxious / distrustful / impatient / stoic-minimiser / verbose) | **Anxious**: N high. **Distrustful**: A low (+ N moderately high). **Impatient**: A low, C low or E high with low patience. **Stoic-minimiser**: N low, E low. **Verbose**: E high, O high. **Neutral**: all near 50. Style = label picked from the scores by a soft score (section 4). Strength: strong by design. | probabilistic | Style labels come from PatientSim (not Big Five). OCEAN poles are our heuristic. Underlying single links: N and symptom reporting (B), E and talkativeness (A). **Design heuristic** for the A-to-distrust and A-to-impatience rows. |
| 2 | Verbosity (answer length) | E up (strong), O up (weak), N up (weak, anxious over-explaining), C down (weak) | probabilistic | E and talkativeness: A (Mehl 2006, Tackman 2020). Others heuristic. |
| 3 | Tangent rate | E up (moderate), O up (moderate), C down (weak), N up (weak) | probabilistic | **Design heuristic** (no clinic evidence; follows trait definitions and E's talkativeness). |
| 4 | Disclosure policy (open / guarded / minimising / concealing) | A up -> open; N high -> guarded or minimising (shame, fear of the result); E low -> guarded; H-H low (not in OCEAN; do not add) | probabilistic, **gated by rapport** | Indirect: Levy 2018 (reasons are judgement and shame), H-H and dishonesty (B for cheating tasks, not clinic). **Design heuristic.** Rapport (row 5) should dominate: a guarded patient opens at high rapport. |
| 5 | Starting rapport / trust | A up (moderate), N down (weak), O up (weak). Low A means trust is conditional on physician warmth (more sensitive to the student's behaviour: larger rapport slope). | probabilistic start value + per-turn slope | Cousin and Schmid Mast 2013 (C, patient A moderates reaction to physician warmth). Rest heuristic. |
| 6 | Symptom amplification vs. minimisation | N up -> amplify (strong); N low + E low + C high -> minimise. Never change the objective facts: only emphasis, severity wording, number of complaints. | probabilistic | Costa and McCrae 1987 (B): N raises reports without disease. Pain: trivial in lab (Atanassova 2024), clinical effect larger via catastrophising (C). Amplification applies to **wording and added vague complaints**, not to lab/exam truth. |
| 7 | Emotional baseline | N up -> worried/anxious; N low -> calm; A low -> irritable; E high -> animated; E low -> flat | probabilistic | Trait definitions; N and anxiety (meta-analysis for anxiety generally, not health-specific [abstract]). |
| 8 | Memory / recall reliability | N up -> overconfident worry about forgetting, **does not change true recall**. C down -> vaguer timelines, forgets doses. O: no effect. Age or cognitive state is a separate case-level setting (not OCEAN). | probabilistic | N and subjective complaints (C); subjective-objective link is tiny (Crumley 2014). C and recall: no evidence, **design heuristic**. |
| 9 | Medication adherence (history of) | C up -> adherent (r = .15, A; use gain); N up -> lower; A up -> higher; E mixed (ignore) | probabilistic, plus honesty modifier (row 4) | Molloy 2014 (A). N and A: B/C (Swedish cohort 2011, Brazilian elderly study, 2025 review). |
| 10 | Information-seeking style (monitor vs. blunter) | O up -> monitor; N up -> monitor (anxious monitoring); N low and O low -> blunter | probabilistic | Bogg and Vo 2014 (O and health searching). M-B scale not mapped to Big Five in literature found. **Design heuristic** for N. |
| 11 | Turn-taking: talkativeness | E up (strong) | probabilistic | A (Mehl 2006, Tackman 2020). |
| 12 | Turn-taking: assertiveness (interrupts, asks questions, pushes back) | E up (moderate), A down (strong), N slightly down | probabilistic | Definition of A (low = antagonistic); E: editorial only (C/D). **Design heuristic.** |
| 13 | Turn-taking: hesitancy (pauses, hedging, "um") | E down (moderate), N up (moderate), A up (weak) | probabilistic | **Design heuristic.** |
| 14 | Acceptance of proposed treatment (for the plan phase) | O up (weak), A up (moderate), C up (weak); low A and high N reduce acceptance | probabilistic | No clinic study found. **Design heuristic.** |
| 15 | Help-seeking latency (how late the patient came) | N up -> earlier / more visits (small, Willroth 2023); N low + E low -> late | probabilistic | A for "N and more GP visits", but effect tiny. Use as a backstory field, not a score driver. |

Implementation notes:
- Keep rows 1, 4, 5 and 6 as the **main drivers of "same disease, different feel"**. The rest add texture.
- **H3 rule:** the function takes only OCEAN scores (and nothing demographic). Demographics must not be inputs. Verify that the Nemotron OCEAN scores are sampled independently of demographics (Q-C11) or sample ourselves; otherwise, correlation of traits with age/sex sneaks in. Real populations have small gender and age effects on Big Five scores, so using independent sampling is a deliberate deviation from realism for H3.
- Row 8 and the amplification row are risky for medical safety: the **truth stays in the case file**, only wording changes.

## 4. Deterministic vs. probabilistic

**Recommendation: probabilistic, with a deterministic seed.**

Why not thresholds:
1. The evidence is small (r about .05 to .3). A threshold rule ("N > 60 means anxious") claims a determinism the literature does not support. People with high N are not always anxious in an interview.
2. Thresholds create cliffs: N = 59 and N = 61 would produce very different patients. Teachers move sliders and expect smooth changes.
3. Parameters interact (high N plus high A is an anxious-cooperative patient, high N plus low A is distrustful and angry). Soft scores handle combinations; threshold rules explode.
4. Cases with the same OCEAN would otherwise always be identical, which is monotone for repeated practice.

Why not purely random: teachers need reproducibility (same seed, same patient) and explainability (why is this patient guarded?).

Proposal:
- Per parameter, compute a **latent score** s = sum(w_i * z_i) + noise, where w from the table above (strong about 0.6, moderate about 0.35, weak about 0.15) and noise is N(0, 0.5) drawn from a seeded RNG per case id.
- Map s to levels by **soft cut-points** (e.g. softmax over levels or ordered-logit style), then sample the level once at case creation and **freeze it** for the session. Store the sampled values plus the OCEAN scores in the case file, so judges can see the derivation (C-15 "documented mapping").
- Optionally keep **some** deterministic rules as overrides, only for safety and clarity: extreme scores (T >= 70 or <= 30) force the matching style label with high probability (>= 0.85), so a teacher choosing "very high neuroticism" really gets an anxious patient.
- Add the "gain" factor as an explicit parameter (default 1.5 to 2 times the empirical weights). Document that this is a pedagogical amplification.
- Within a session: only **rapport**, **emotion** and **revealed facts** change turn by turn; the OCEAN-derived parameters stay fixed (this fights persona drift, see doc 02).

## 5. Presets (Q-C10)

Recommendation for Q-C10: offer presets **and** the five sliders. Presets set OCEAN T-scores (mean 50, SD 10); teachers can then fine-tune. Show the derived behaviour description next to the sliders so the teacher sees what they get. Values are our design; none is validated against real patients.

| Preset | O | C | E | A | N | Derived tendencies (most probable levels) |
|---|---|---|---|---|---|---|
| **Neutral / typical** | 50 | 50 | 50 | 50 | 50 | neutral style, average verbosity, open on direct questions, no amplification |
| **Overanxious** | 50 | 50 | 55 | 55 | 75 | anxious style, amplifies and adds vague complaints, monitor (googles symptoms), worried emotion, asks "is it cancer?", needs reassurance, open (not concealing) |
| **Distrustful** | 45 | 50 | 40 | 25 | 60 | distrustful style, guarded disclosure until rapport rises, challenges the student, doubts advice, low starting rapport but a steep slope with warmth |
| **Stoic minimiser** | 40 | 55 | 35 | 50 | 25 | minimising disclosure, understates pain and symptoms ("it's nothing"), terse, blunter, comes late, volunteers little |
| **Chatty / verbose** | 65 | 40 | 75 | 60 | 50 | verbose style, high tangent rate, warm, open, needs steering back to the question, vague on dates |
| **Impatient** | 50 | 45 | 60 | 30 | 55 | impatient style, interrupts, asks "how long will this take", short answers, low tolerance for open-ended questions |
| *(optional)* **Withdrawn / hesitant** | 45 | 50 | 25 | 55 | 65 | hesitant, quiet, shame-prone, guarded to concealing for sensitive topics, opens slowly at high rapport |

Notes:
- 6 presets plus neutral is enough; the first six cover PatientSim's six personalities (neutral, overanxious, distrustful, impatient, verbose, stoic) except "overly positive", which maps to a low-N, high-E, high-A profile if desired.
- Each preset leaves the **demographics and the disease** free, so "same disease, different patient" can be demonstrated by showing two presets on one case.
- Because the mapping is probabilistic, the same preset with another seed gives a variation on the theme (good for repeat practice); a "lock seed" switch keeps exam reproducibility.

## 6. LLM notes

What research says about prompting Big Five (search results; most full texts not opened, so treat as indicative):
- **Traits can be induced and measured on self-report.** Serapio-García et al. (arXiv 2307.00184; Nature Machine Intelligence 2025, DOI 10.1038/s42256-025-01115-6): a prompting method shapes traits at nine levels using 104 trait adjectives; larger instruction-tuned models give reliable and valid personality scores; small and base models do not. This is the best-cited result.
- **Behavioural/linguistic fidelity is weaker than self-report.** Kao and Volkova (CEUR Vol-4178 paper 6): self-report matches targets, human raters can identify markers but accuracy drops. A 2026 study found essay-based induction stayed near chance on IPIP-NEO fidelity (arXiv 2605.16996) [abstract-level].
- **Openness is the weak trait.** Samadi and Nixon (arXiv 2603.00429): four providers, 32 high/low configurations, clear profile differentiation, but Openness stays weak, provider defaults differ strongly, and richer prompt text added little over simple trait assignment [abstract-level].
- **Numeric assignment works for scales but not for behaviour.** Scaler (arXiv 2508.06149) assigns 0-100 values and reports high self-report trait scores. This is a measurement result, not a role-play result; our decision to feed behaviour descriptions is consistent with it.
- **Role and expressive style leak into expressed traits.** arXiv 2605.28037 and 2602.01063: expressed personality depends on the assigned role and style, even without trait instructions. A "patient" role pulls toward anxious, helpful, compliant answers.
- **Default "assistant" agreeableness.** LLM personas tend to be too agreeable and too articulate (see doc 02, Hu et al. 2509.10127 on population alignment). Expect the model to make low-A patients too polite and low-E patients too chatty.
- **Patient-specific:** arXiv 2505.20201 (LLM mental-health patients) used E-based styles (high E: more detail and questions; low E: short answers); PatientSim found models struggle most with negative emotion (impatience, distrust) (doc 02).

Practical rules for us:
1. Never pass raw T-scores to the role-play model. Pass **behaviour descriptions** per parameter, chosen from the sampled levels (as already decided).
2. Use **behavioural anchors** with example phrases per level (3 to 4 short example utterances), because that is what makes the style audible, especially for impatient, distrustful and stoic.
3. State **negative constraints** ("answers in at most one sentence unless asked an open question", "does not volunteer the alcohol history").
4. Control verbosity and turn length **outside the prompt** too (max tokens, TTS pacing), because LLMs drift to long, helpful answers.
5. Re-inject the persona block every turn (drift: Li et al. COLM 2024, de Araujo et al. EACL 2026; doc 02).
6. Evaluate separately: (a) an LLM-judge or a clustering check that the six presets are distinguishable on transcripts, (b) a blinded test where a rater guesses the preset from a transcript. This is the direct measure of the judges' criterion "two patients with the same disease feel different".
7. Do not claim the personality is "scientifically validated" for patients. Claim: OCEAN is a validated trait model; the mapping to consultation behaviour is a documented, sourced design with small empirical effects deliberately amplified.

## 7. Sources

Verified as existing via search (abstract level unless said otherwise):
- Molloy, O'Carroll, Ferguson 2014, Conscientiousness and medication adherence: a meta-analysis, Ann Behav Med 47(1):92-101. https://research.universityofgalway.ie/en/publications/conscientiousness-and-medication-adherence-a-meta-analysis/ and https://www.stir.ac.uk/research/hub/publication/669986
- Bogg and Roberts 2004, Conscientiousness and health-related behaviors: a meta-analysis, Psychol Bull 130(6):887-919. https://www.Gwern.net/doc/psychology/personality/conscientiousness/2004-bogg.pdf
- Costa and McCrae 1987, Neuroticism, somatic complaints, and disease: is the bark worse than the bite?, J Personality 55(2):299-316, DOI 10.1111/j.1467-6494.1987.tb00438.x. https://scholars.duke.edu/publication/1458475
- Willroth et al. 2023, Personality traits and health care use: a coordinated analysis of 15 international samples, JPSP 125(3):629-648, DOI 10.1037/pspp0000465. https://profiles.wustl.edu/en/publications/personality-traits-and-health-care-use-a-coordinated-analysis-of-/ and https://escholarship.org/uc/item/7x24t480
- Personality, healthcare use and costs: a systematic review (Healthcare 2020). https://www.ncbi.nlm.nih.gov/pmc/articles/PMC7551177/
- Role of personality in health care use, German longitudinal study. https://www.ncbi.nlm.nih.gov/pmc/articles/PMC5528826/
- Atanassova et al. 2024, Unpacking the relationship between Big Five traits and experimental pain, Neurosci Biobehav Rev (seen via MEDLINE index entry). https://pesquisa.bvsalud.org/paraguay/resource/es/mdl-38955000
- Psychological correlates of acute postsurgical pain, systematic review and meta-analysis. https://researchgate.net/profile/Malgorzata-Sobol-Kwapinska/publication/301694278_Psychological_correlates_of_acute_postsurgical_pain_A_systematic_review_and_meta-analysis/links/5c499b3992851c22a38c78a7/Psychological-correlates-of-acute-postsurgical-pain-A-systematic-review-and-meta-analysis.pdf
- Neuroticism, catastrophising, chronic pain (primary studies). https://www.ncbi.nlm.nih.gov/pmc/articles/PMC4406532/ and https://pmc.ncbi.nlm.nih.gov/articles/PMC5780211
- Mehl, Gosling, Pennebaker 2006, Personality in its natural habitat, JPSP 90(5):862-877. https://pubmed.ncbi.nlm.nih.gov/16737378/
- Tackman et al. 2020, "Personality in its natural habitat" revisited, Eur J Personality 34. https://repository.arizona.edu/handle/10150/642219
- Meta-analysis of linguistic markers of extraversion (positive emotion and social process words). https://personal.ntu.edu.sg/linqiu/publications/A%20Meta-analysis%20of%20Linguistic%20Markers%20of%20Extraversion%20Positive%20Emotion%20and%20Social%20Process%20Words.pdf
- Cousin and Schmid Mast 2013, Agreeable patient meets affiliative physician (Patient Educ Couns), via summary. https://journalclub.wustl.edu/2014/09/24/agreeable-patient-meets-affiliative-physician-how-physician-behavior-affects-patient-outcomes-depends-on-patient-personality/
- Ammi et al. 2023, Does doctors' personality differ from patients' (BMJ Open 13:e069850), opened: only doctors vs. patients scores, not behaviour. https://pmc.ncbi.nlm.nih.gov/articles/PMC10186421/
- Redelmeier et al. 2021, JGIM editorial on personality in consultations. https://link.springer.com/content/pdf/10.1007/s11606-021-06598-8.pdf
- Patient personality and requests in primary care (BFI-44), results not read. https://pmc.ncbi.nlm.nih.gov/articles/PMC9662783
- Bogg and Vo 2014, Openness, neuroticism, conscientiousness and health-related internet searches, Front Psychol 5:370. https://www.ncbi.nlm.nih.gov/pmc/articles/PMC4010796/
- Adherence cohorts and reviews: West Sweden 2011 https://www.ncbi.nlm.nih.gov/pmc/articles/PMC3065484/ ; elderly cohort https://www.ncbi.nlm.nih.gov/pmc/articles/PMC9907374/ ; 2025 systematic review T2D and hypertension https://www.ncbi.nlm.nih.gov/pmc/articles/PMC12437437/
- Honesty-Humility and dishonesty: Thielmann et al. 2023 (J Personality) https://pure.mpg.de/pubman/item/item_3496993_5/component/file_3587686/Journal%20of%20Personality%20-%202023%20-%20Thielmann%20-%20Cheating%20to%20benefit%20others%20On%20the%20relation%20between%20Honesty%E2%80%90Humility%20and.pdf ; Wilmot 2022 https://www.Gwern.net/doc/psychology/personality/2022-wilmot.pdf ; Pletzer 2019 https://pure.eur.nl/ws/portalfiles/portal/48180213/Pletzer-et-al.-2019-JVB.pdf
- Hypochondriasis and FFM (n = 309); Crumley et al. 2014 subjective vs objective memory (Psychology and Aging 29:250-263), cited via https://link.springer.com/article/10.1007/s11065-016-9332-2
- LLM personality: Serapio-García et al. https://arxiv.org/abs/2307.00184v4 ; Sorokovikova et al. https://arxiv.org/pdf/2402.01765 ; Kao and Volkova https://ceur-ws.org/Vol-4178/paper6.pdf ; Samadi and Nixon https://arxiv.org/pdf/2603.00429 ; Scaler https://web3.arxiv.org/pdf/2508.06149 ; role and expressive style https://arxiv.org/pdf/2605.28037.pdf ; context-dependent expression https://www.arxiv.org/pdf/2602.01063 ; essay induction near chance https://arxiv.org/pdf/2605.16996 ; LLM mental-health patients with E styles https://arxiv.org/pdf/2505.20201

Not verified / open for the team: exact r for N and symptom reports (Costa and McCrae), exact r for E and words per day, per-behaviour r in Bogg and Roberts, Cousin and Schmid Mast primary text, Levy 2018 numbers (taken from doc 02), the Atanassova effect sizes beyond "trivial", any study of A and trust in physician from the patient side (none found).
