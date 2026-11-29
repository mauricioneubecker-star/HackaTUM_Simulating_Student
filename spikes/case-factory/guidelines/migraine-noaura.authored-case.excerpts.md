# Authored case excerpts: migraine without aura (case-factory, #204)

**Not a clinical guideline.** The case factory cites excerpt ids (`E01`...) from a file per disease. For this disease no
guideline has been curated yet, so the excerpts below are quotations of the AUTHORED, reviewed case file
`cases/migraine-noaura-001.case.json` (the same medical content the hand-written case plays). Nothing here is new medical
knowledge; the module only restructures what that case already says. Everything is `review: unreviewed` until a teammate
with medical background checks the module (the age/sex ranges, differentials and red flags marked below are choices of the
module author, not of a guideline). Not medical advice.

**Source (common to all excerpts).** `cases/migraine-noaura-001.case.json` of this repository (author review note inside the file).

Format: `## <id> <topic>`, then Source / Quote / Gloss / Used for.

## E01 Presenting features
- Source: migraine-noaura-001.case.json, facts F-headache, F-duration, F-severity, F-nausea, F-light, F-onset
- Quote: F-headache: "recurrent attacks of unilateral (mostly left, behind the eye and temple) pulsating headache" | F-duration: "an attack lasts most of a day, about 12 to 24 hours, sometimes into the next morning (within 4 to 72 hours)" | F-severity: "moderate to severe, 7 to 8 out of 10, has to stop work and lie down; worse with routine physical activity such as climbing stairs" | F-nausea: "nausea with every attack, vomited a few times" | F-light: "photophobia and phonophobia during attacks; lies down in a dark, quiet room, which helps a little" | F-onset: "same kind of headache since her early twenties, a few attacks a year; over the past 6 months 4 to 5 attacks a month (headache on about 8 to 10 days a month); the attacks themselves feel the same as always"
- Gloss: One-sided pulsating headache lasting most of a day, nausea, light and noise sensitivity, attacks much more frequent over six months.
- Used for: symptoms

## E02 Pertinent negatives
- Source: migraine-noaura-001.case.json, medical.pertinentNegatives
- Quote: ["no flickering lights or zigzag lines before or during the headache", "no sudden worst-ever headache", "no fever", "no neck stiffness", "no weakness, numbness or trouble speaking", "no new kind of headache waking her from sleep", "not worse on coughing, sneezing or straining", "no head injury", "no loss of vision or double vision", "no fainting or seizures", "not worse on lying down or standing up", "no red or watery eye, runny nose or drooping eyelid with the pain", "not pregnant", "no weight loss", "no confusion or change in personality"]
- Gloss: What the patient does not have (no aura, no red flags). The differentials of the module are the module author's grouping of these negatives, unreviewed.
- Used for: pertinent negatives, differential, red flags

## E03 Sex and age range
- Source: migraine-noaura-001.case.json, medical.constraints
- Quote: {"sex": ["female"], "ageRange": [25, 34]}
- Gloss: The authored case is written for a woman aged 25 to 34. The outer limits of the module (25 to 55) and the rejection of men are module-author choices.
- Used for: constraints

## E04 Medication and family
- Source: migraine-noaura-001.case.json, facts F-analgesics, F-pill, F-family
- Quote: F-analgesics: "for about 4 months takes ibuprofen 400 mg or an over-the-counter combination tablet (aspirin, paracetamol, caffeine) on nearly every headache day, 8 to 10 days a month, often 2 to 3 tablets a day; has never tried a triptan" | F-pill: "combined oral contraceptive pill for about 8 years" | F-family: "mother has migraine"
- Gloss: Frequent painkiller use at the overuse threshold, combined pill, mother with migraine.
- Used for: risk factors

## E05 Red-flag screen
- Source: migraine-noaura-001.case.json, learningObjectives obj-redflags
- Quote: ["screen for headache red flags, including the change in attack frequency (same attack type, more often)"]
- Gloss: The student screens for red flags including the change in attack frequency; none of the sinister ones is present.
- Used for: red flags
