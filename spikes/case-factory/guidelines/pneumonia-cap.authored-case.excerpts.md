# Authored case excerpts: community-acquired pneumonia (case-factory, #204)

**Not a clinical guideline.** The case factory cites excerpt ids (`E01`...) from a file per disease. For this disease no
guideline has been curated yet, so the excerpts below are quotations of the AUTHORED, reviewed case file
`cases/pneumonia-cap-001.case.json` (the same medical content the hand-written case plays). Nothing here is new medical
knowledge; the module only restructures what that case already says. Everything is `review: unreviewed` until a teammate
with medical background checks the module (the age/sex ranges, differentials and red flags marked below are choices of the
module author, not of a guideline). Not medical advice.

**Source (common to all excerpts).** `cases/pneumonia-cap-001.case.json` of this repository (author review note inside the file).

Format: `## <id> <topic>`, then Source / Quote / Gloss / Used for.

## E01 Presenting features
- Source: pneumonia-cap-001.case.json, facts F-cough, F-chestpain, F-breath, F-confusion
- Quote: F-cough: "productive cough with rust-coloured sputum for 3 days" | F-chestpain: "right-sided stabbing chest pain on deep inspiration and coughing" | F-breath: "breathless walking to the bathroom since yesterday" | F-confusion: "no confusion; oriented"
- Gloss: Cough with rusty sputum, right-sided pain on breathing in, breathlessness, no confusion.
- Used for: symptoms

## E02 Pertinent negatives
- Source: pneumonia-cap-001.case.json, medical.pertinentNegatives
- Quote: ["no coughing up blood", "no leg swelling", "no recent hospital stay", "no vomiting", "no fresh red blood in the phlegm", "no antibiotics in the last 3 months", "no night sweats or weight loss", "no calf pain", "no diarrhoea", "no trouble drinking fluids"]
- Gloss: What the patient does not have. The differentials of the module (pulmonary embolism, chronic chest disease, hospital-acquired infection, gastrointestinal illness) are the module author's grouping of these negatives, unreviewed.
- Used for: pertinent negatives, differential

## E03 Age range
- Source: pneumonia-cap-001.case.json, medical.constraints
- Quote: {"sex": ["male", "female"], "ageRange": [62, 78]}
- Gloss: The authored case is written for either sex aged 62 to 78. The hard floor of 60 follows from the fixed smoking history of E06 (module-author derivation).
- Used for: constraints

## E04 Examination and tests
- Source: pneumonia-cap-001.case.json, medical.exam, medical.diagnostics.indications
- Quote: [{"method": "xray", "region": "chest", "level": "must"}, {"method": "labs", "level": "must"}, {"method": "ecg", "level": "plausible"}] | X-temp: "38.9 °C" | X-spo2: "92 % on room air; respiratory rate 24/min" | X-lung-ausc: "coarse crackles and bronchial breathing over the right lower back, just below the scapula" | X-lung-perc: "dull over the right lower back, just below the scapula"
- Gloss: Fever, low oxygen saturation, crackles and dullness at the right lower back; chest X-ray and blood tests are the must-do tests.
- Used for: assembly exam and diagnostics

## E05 Severity signs
- Source: pneumonia-cap-001.case.json, learningObjectives obj-severity
- Quote: ["severity signs (confusion, breathlessness)"]
- Gloss: Confusion and breathlessness are the severity signs the student should ask about.
- Used for: red flags

## E06 History and risk
- Source: pneumonia-cap-001.case.json, facts F-copd, F-inhaler, F-smoking, F-vaccine, F-allergy
- Quote: F-copd: "mild COPD diagnosed 4 years ago, no hospital admissions" | F-inhaler: "salbutamol inhaler as needed, used 6-8 times a day since Wednesday" | F-smoking: "ex-smoker, stopped 4 years ago, about a pack a day for 40 years (40 pack-years)" | F-vaccine: "no pneumococcal vaccine, no flu vaccine this year" | F-allergy: "penicillin allergy (rash as a child)"
- Gloss: Mild COPD, reliever inhaler, ex-smoker, no vaccines, penicillin allergy.
- Used for: risk factors, constraints

## E07 Age scope
- Source: S3 guideline "Behandlung von erwachsenen Patienten mit ambulant erworbener Pneumonie" (AWMF register 020-020, 2021), https://register.awmf.org/de/leitlinien/detail/020-020 (paraphrased, not a quotation; module-author reading, AI-reviewed per D-CM102)
- Quote: Community-acquired pneumonia is a disease of adults of every age; its risk and severity rise with age, with COPD and with smoking (an age of 65 or more earns a point in the CRB-65 severity score).
- Gloss: The age range in E03 (62 to 78) is that of the single authored example case. The module accepts persons aged 60 and over because the case's fixed history (about 40 pack-years, stopped 4 years ago, COPD 4 years ago) needs at least that many years of life; a person aged 60 or 61 is therefore plausible, as is anyone above 78. A person under 60 cannot carry this history.
- Used for: constraints (hard band, auditor age scope)
