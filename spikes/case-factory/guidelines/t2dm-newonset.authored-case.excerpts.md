# Authored case excerpts: type 2 diabetes, new onset (case-factory, #204)

**Not a clinical guideline.** The case factory cites excerpt ids (`E01`...) from a file per disease. For this disease no
guideline has been curated yet, so the excerpts below are quotations of the AUTHORED, reviewed case file
`cases/t2dm-newonset-001.case.json` (the same medical content the hand-written case plays). Nothing here is new medical
knowledge; the module only restructures what that case already says. Everything is `review: unreviewed` until a teammate
with medical background checks the module (the age/sex ranges, differentials and red flags marked below are choices of the
module author, not of a guideline). Not medical advice.

**Source (common to all excerpts).** `cases/t2dm-newonset-001.case.json` of this repository (author review note inside the file).

Format: `## <id> <topic>`, then Source / Quote / Gloss / Used for.

## E01 Presenting features
- Source: t2dm-newonset-001.case.json, facts F-fatigue, F-thirst, F-urine, F-weight, F-vision, F-wound
- Quote: F-fatigue: "fatigue for about 3 months, worse in the afternoon" | F-thirst: "polydipsia, drinks 4-5 litres a day" | F-urine: "polyuria and nocturia 2-3 times a night" | F-weight: "overweight (BMI about 30, weight crept up over the years); unintentional loss of about 4 kg in the last 2 months" | F-vision: "intermittent blurred vision for a few weeks" | F-wound: "small cut on the right foot not healing for 3 weeks"
- Gloss: Tiredness, thirst, passing urine often, weight loss, blurred vision and a slow-healing foot cut.
- Used for: symptoms

## E02 Pertinent negatives
- Source: t2dm-newonset-001.case.json, medical.pertinentNegatives
- Quote: ["no abdominal pain", "no vomiting", "no fever", "no chest pain", "no tingling in feet", "no breathlessness", "no drowsiness or confusion", "no burning when passing urine", "no palpitations, tremor or heat intolerance", "no night sweats"]
- Gloss: What the patient does not have. The differentials of the module are the module author's grouping of these negatives, unreviewed.
- Used for: pertinent negatives, differential, red flags

## E03 Age range
- Source: t2dm-newonset-001.case.json, medical.constraints
- Quote: {"sex": ["male", "female"], "ageRange": [45, 60]}
- Gloss: The authored case is written for either sex aged 45 to 60; outside that band the module only warns.
- Used for: constraints

## E04 Lifestyle and family
- Source: t2dm-newonset-001.case.json, facts F-diet, F-exercise, F-family, F-meds
- Quote: F-diet: "about 1.5 l sugary soft drinks a day, irregular meals, grabs leftovers and bread on shift" | F-exercise: "no regular exercise" | F-family: "mother had type 2 diabetes, diagnosed in her 50s" | F-meds: "no regular medication; ibuprofen occasionally for the knee"
- Gloss: Sugary drinks and irregular meals, no exercise, mother with type 2 diabetes, no regular medication. Job wording of the authored facts is left out of the module.
- Used for: risk factors

## E05 Tests
- Source: t2dm-newonset-001.case.json, medical.diagnostics
- Quote: [{"name": "HbA1c", "value": 8.9, "unit": "%", "ref": "<5.7"}, {"name": "fasting plasma glucose", "value": 11.2, "unit": "mmol/L", "ref": "3.9-5.5"}, {"name": "urine ketones", "value": "negative", "unit": "", "ref": "negative"}] | [{"method": "labs", "level": "must"}, {"method": "ecg", "level": "plausible"}]
- Gloss: HbA1c and fasting glucose are raised, urine ketones are negative; blood tests are the must-do test.
- Used for: assembly diagnostics

## E06 Age scope
- Source: Nationale VersorgungsLeitlinie Typ-2-Diabetes (AWMF register nvl-001), https://register.awmf.org/de/leitlinien/detail/nvl-001; ADA Standards of Care in Diabetes (screening for type 2 diabetes in all adults from age 35, and earlier with overweight plus a risk factor). Paraphrased, not quotations; AI-reviewed per D-CM102.
- Quote: Type 2 diabetes is a disease of adults; new diagnoses are common from the middle years into old age, with overweight, inactivity and family history as the main risk factors. In younger adults type 1 and monogenic forms are part of the differential.
- Gloss: The age range in E03 (45 to 60) is that of the single authored example case. The case facts (overweight, cola, no exercise, mother with diabetes, old knee pain, a slow-healing cut) do not depend on age, so the module accepts adults aged 30 to 80. At 30 to 34 type 1 diabetes or LADA belongs in the differential; at 75 to 80 the diet (1.5 l soft drinks), no regular medication and ibuprofen are atypical: warnings only.
- Used for: constraints (hard band, auditor age scope)
