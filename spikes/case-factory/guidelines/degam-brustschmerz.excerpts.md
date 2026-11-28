# DEGAM S3 guideline "Brustschmerz": curated excerpts (case-factory spike, #128)

**Licence / attribution.** Short quotations (at most ~2 sentences each) from a copyrighted guideline, used for
citation in a non-commercial hackathon prototype. Source text (c) DEGAM 2024 (Deutsche Gesellschaft fuer
Allgemeinmedizin und Familienmedizin e.V.); published via AWMF. This file holds excerpts only, never the full
text. The English glosses are our own paraphrase. Check the DEGAM/AWMF terms before any wider redistribution.
Excerpts are not medical advice and are unreviewed (`review: unreviewed`).

**Source (common to all excerpts).** DEGAM-Leitlinie S3 "Brustschmerz", AWMF register no. 053-023, version 2.2
(first published 01/2011, revised 06/2024, next review planned 06/2029). Page numbers are the printed page numbers
of the PDF, the section numbers are the guideline's own.
URL: https://register.awmf.org/assets/guidelines/053-023l_S3_Brustschmerz%E2%80%93primaeraerztliche-Versorgung_2025-07.pdf
(also https://www.degam.de/leitlinien). Accessed 2026-11-28 (via `date`), text extracted locally with `pdftotext`.
Scope note: the guideline targets adults in primary care; it does not define "typical vs atypical angina" as a
checklist, so typical features below are taken from the Marburger Herz-Score (MHS) criteria and the ACS/KHK
criteria lists. Where the guideline is silent (e.g. exact pain duration) the drafter must not invent it.

Format: `## <id> <topic>`, then Source / Quote (German) / Gloss (English) / Used for.

## E01 MHS: score cut-off
- Source: sect. 5.3.2 (recommendation), p. 34
- Quote: "Ein Score Wert ≤ 2 spricht für eine geringe Wahrscheinlichkeit der KHK (< 5 %) als Ursache des Brustschmerzes, ein Score-Wert > 2 für eine mittlere bis hohe Wahrscheinlichkeit."
- Gloss: A Marburg Heart Score of 2 or less makes CHD (KHK) unlikely as the cause of chest pain; above 2 means medium to high probability.
- Used for: scoring logic, risk bands.

## E02 MHS item: age and sex
- Source: sect. 5.3.2, Table 3, p. 35
- Quote: "Geschlecht und Alter (Männer ≥ 55 J. und Frauen ≥ 65 J.)" (1 point)
- Gloss: One point if the patient is a man aged 55 or older or a woman aged 65 or older.
- Used for: age/sex constraint weights.

## E03 MHS item: known vascular disease
- Source: sect. 5.3.2, Table 3, p. 35
- Quote: "Bekannte vaskuläre Erkrankung" (1 point); "Hierzu zählen allein manifeste Gefäßerkrankungen (KHK, periphere AVK, Schlaganfall, TIA)"
- Gloss: One point for manifest vascular disease (CHD, peripheral artery disease, stroke, TIA); asymptomatic findings do not count.
- Used for: history / risk factor.

## E04 MHS item: exertional pain
- Source: sect. 5.3.2, Table 3, p. 35
- Quote: "Als „ja“ ist zu bewerten, wenn die Schmerzen durch körperliche Belastung ausgelöst oder verstärkt werden (bzw. nach Ende der Belastung wieder abklingen.)"
- Gloss: Counts as exertional if physical effort triggers or worsens the pain, or it fades after the effort ends. Pain triggered only by particular movements or postures does not count.
- Used for: typical symptom (exertional trigger, relief on stopping).

## E05 MHS item: not reproducible by palpation
- Source: sect. 5.3.2, Table 3, p. 35
- Quote: "Schmerzen sind durch Palpation nicht reproduzierbar"
- Gloss: One point if pressing on the chest wall does not reproduce the pain (reproducible pain points to the chest wall instead).
- Used for: exam finding, differential (musculoskeletal).

## E06 MHS item: patient suspects the heart
- Source: sect. 5.3.2, Table 3, p. 35
- Quote: "Der Patient vermutet, dass der Schmerz vom Herzen kommt"; suggested question: "Haben Sie selbst eine Idee, woher diese Schmerzen kommen könnten?"
- Gloss: One point if the patient thinks the pain comes from the heart; ask open, non-leading ("do you have an idea where the pain comes from?").
- Used for: patient ideas/concerns (ICE), disclosure stage "open question".

## E07 MHS: score bands
- Source: sect. 5.3.2, Table 3, p. 35
- Quote: "0-2 Punkte: geringe Wahrscheinlichkeit einer KHK (ca. 2,5 %)"; "3 Punkte: mittlere Wahrscheinlichkeit einer KHK (ca. 17 %)"; "4-5 Punkte: hohe Wahrscheinlichkeit einer KHK (ca. 50 %)"
- Gloss: Points are summed; 0-2 low, 3 medium, 4-5 high probability of CHD.
- Used for: score bands (numbers copied from the guideline).

## E08 Symptoms and signs for/against CHD
- Source: sect. 5.3.1 (recommendation), pp. 33-34
- Quote: "Druckgefühl in der Brust (+)"; "Stechender Schmerz (-)"; "Husten (-)"; "Keines der Kriterien besitzt für sich allein eine ausreichende Aussagekraft."
- Gloss: Chest pressure favours CHD; stabbing pain and cough argue against it; no single criterion is sufficient on its own.
- Used for: symptom character (pressure, not stabbing), pertinent negatives (no cough).

## E09 Typical angina, exertion, weak value of single features
- Source: sect. 5.3.1 rationale, p. 34 (sentence 1 spans pp. 33-34)
- Quote: "Aussagekräftiger ist das Vorliegen einer bekannten KHK, der Zustand nach Myokardinfarkt, der Abhängigkeit der Beschwerden von Belastung bzw. die Beschreibung der Schmerzcharakteristik als typische Angina Pectoris." / "Eine ähnliche geringe Aussagekraft findet sich für die retrosternale Schmerzlokalisation und die Besserung der Beschwerden auf Nitrogabe."
- Gloss: Known CHD, prior infarction, exertion dependence and a typical angina description are the stronger clues; retrosternal location and relief by nitrate are only weak clues. The presence or absence of single cardiac risk factors changes the probability only slightly.
- Used for: typical features; risk factors given low individual weight.

## E10 ACS / instability criteria
- Source: sect. 5.3.3 (recommendation), p. 36; text on p. 37
- Quote: "Veränderung des Schmerzes über die vorangegangenen 24h (+)"; "Ausstrahlung linker Arm (+)"; "Die Frage nach einem ACS stellt sich vor allem, wenn die Beschwerden neu aufgetreten sind, in Ruhe auftreten oder sich eine länger bestehende Symptomatik [...] verschlechtert hat."
- Gloss: Left-arm radiation and recent change of the pain raise ACS suspicion; ACS is a question especially for new, rest, or worsening symptoms. Stable angina therefore has no rest pain and no recent worsening.
- Used for: radiation symptom, pertinent negatives (no rest pain), red flag (new onset / change).

## E11 Red flags: life-threatening or unstable situation
- Source: sect. 5.2.2 (recommendation), p. 31
- Quote: "Patient ist kaltschweißig"; "(unmittelbar vorangegangene) Synkope oder Kollaps"; "Patient hat neu aufgetretene Dyspnoe in Ruhe"; "Ausgeprägte Angst des Patienten"
- Gloss: Cold sweat, recent syncope or collapse, new dyspnoea at rest, marked anxiety, also confusion and signs of acute circulatory failure, indicate an unstable situation needing immediate admission.
- Used for: red flags.

## E12 Differential: frequencies in primary care
- Source: sect. 4.2, Table 1, pp. 21-22
- Quote: "Brustwandsyndrom 43-47 %"; "Psychische Störungen 10-12 %"; "Erkrankungen der Atemwege 10-12 %"; "Stabile KHK 8-11 %"; "Gastrointestinale Ursachen (inklusive ösophageale Ursachen) 6-9 %"; "Akutes Koronarsyndrom 2-4 %"
- Gloss: Share of chest-pain consultations in German-style primary care by cause: chest wall syndrome 43-47 %, psychological 10-12 %, respiratory 10-12 %, stable CHD 8-11 %, GI 6-9 %, ACS 2-4 %.
- Used for: differential list and prior shares.

## E13 Differential: chest wall syndrome
- Source: sect. 5.5.1 (recommendation), p. 49
- Quote: "Stechender Schmerz (+)"; "Durch Palpation reproduzierbar (+)"; "Schmerz drückend oder retrosternal (-)"; "Luftnot (-)"
- Gloss: Chest wall syndrome (musculoskeletal): stabbing, well-localised, palpation-reproducible pain; pressing or retrosternal pain and dyspnoea argue against it.
- Used for: differential (musculoskeletal), contrast with angina.

## E14 Differential: reflux / oesophageal, and what to ask
- Source: sect. 5.6.1, table "Ösophageale Ursache", p. 54; sect. 5.1.2, p. 26
- Quote: "Schmerz abhängig von Nahrungsaufnahme" (LR+ 10,5); "Besserung auf Antazidaeinnahme" (LR+ 4,6); "In jedem Fall ist die Abhängigkeit des Schmerzes von körperlicher Belastung, Bewegung und Inspiration sowie Nahrungsaufnahme zu erfragen."
- Gloss: Pain linked to meals, swallowing, heartburn or relieved by antacids suggests oesophageal/reflux (GERD) pain. Always ask whether pain depends on exertion, movement, breathing in, and food intake.
- Used for: pertinent negatives (no relation to meals/heartburn/movement/breathing), differential (GERD).

## E15 Differential: anxiety / panic
- Source: sect. 5.4 (background), p. 44
- Quote: "Typische Symptome von Panikattacken sind Herzrasen, Tachykardie, Schwitzen, Übelkeit, Schwindel oder Luftnot."; patients with panic disorder are "jünger [...], leiden eher unter atypischen Brustschmerzen [...], sind eher Frauen [...] und haben seltener eine KHK"
- Gloss: Panic attacks bring palpitations, sweating, nausea, dizziness, dyspnoea; these patients are younger, more often female, have more atypical pain and less often CHD.
- Used for: differential (psychological), age/sex contrast.

## E16 Differential: respiratory infection
- Source: sect. 5.7.1 (recommendation), p. 56
- Quote: "trockener Husten (+)"; "generelles Krankheitsgefühl (+)"; "Rasselgeräusche bei der Auskultation (+)"
- Gloss: Cough, feeling generally ill and crackles on auscultation point to a respiratory infection (pneumonia), not stable angina.
- Used for: pertinent negatives (no cough, no fever, no feeling unwell).

## E17 Examination in chest pain
- Source: sect. 5.1.3, pp. 26-27
- Quote: "Zur Beurteilung des Herzens sind Puls (tastbar? Frequenz? Rhythmus?), Blutdruck und Auskultation die ergiebigsten Kriterien"; "Grundsätzlich ist die Reproduzierbarkeit des Schmerzes durch tiefe Inspiration oder Palpation zu untersuchen."
- Gloss: Examine pulse, blood pressure and auscultation for the heart; always test whether pain is reproducible by deep inspiration or palpation.
- Used for: exam findings.

## E18 Who presents with chest pain
- Source: sect. 4.1, p. 21
- Quote: "mittleres Alter der betroffenen: 59 (35-93) Jahre"; "56 % der Betroffenen waren Frauen"
- Gloss: In a German primary-care study the mean age of chest-pain patients was 59 years and 56 % were women.
- Used for: context for age/sex weights.

## E19 Gastro-intestinal alarm signs
- Source: sect. 5.6.2 (recommendation), p. 54
- Quote: "klinische Zeichen einer gastrointestinalen Blutung/unklare Anämie"; "Dysphagie"; "unklarer Gewichtsverlust"
- Gloss: GI bleeding signs or unexplained anaemia, difficulty swallowing and unexplained weight loss call for prompt gastroenterology referral.
- Used for: red flags for non-cardiac causes (what the angina patient should not have).

## E20 Psychosocial context
- Source: sect. 5.1.1 (recommendation), p. 27
- Quote: "[...] sollen psychische, somatische und soziale Informationen von Beginn an erhoben und verknüpft werden, um eine frühzeitige Fixierung auf somatische Ursachen zu vermeiden."
- Gloss: Collect psychological, somatic and social information from the start to avoid fixating early on a somatic cause.
- Used for: patient concerns / psychosocial history items.
