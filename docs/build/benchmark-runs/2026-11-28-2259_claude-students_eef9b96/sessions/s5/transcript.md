# s5: pneumonia-cap-001 / P-withdrawn

session `c88bfc32-cc72-4155-af51-04761d06eeed`

**T0 PATIENT** (sad): Mm. My wife brought me.

**T1 STUDENT:** Mr Klein, what's the presenting complaint? Productive cough, fever, dyspnoea, onset?

**T1 PATIENT** (sad, engine turn 1): I’ve been coughing up brown stuff. I’ve had hot and cold spells, and I’ve been shaking. I think it’s a bad cold that’ll pass.

**T2 STUDENT:** How many days? Any haemoptysis, pleuritic pain or dyspnoea on exertion?

**T2 PATIENT** (sad, engine turn 2): Since yesterday, I think. It stabs on the right side when I breathe in deep or cough.

> ORDER xray chest: `{"result": {"method": "xray", "region": "chest", "available": true, "report": {"findings": "PA view. Ill-defined area of increased density in the right mid to lower zone, lateral to the hilum. The right heart border and the right hemidiaphragm stay visible. Left lung clear. No pleural effusion, no cavity. Heart size normal.", "impression": "Airspace opacity in the right mid to lower zone, in keeping with consolidation in the right lower lobe. Clinical correlation advised."}, "image": {"url": "/api/diagnostic-images/ib-b90c", "attribution": "Hellerhoff, CC BY-SA 4.0"}}}`

**T3 STUDENT:** Any orthopnoea, PND, or rigors? Sputum colour, volume? Any confusion per your wife?

**T3 PATIENT** (sad, engine turn 3): Aye… I’m out of puff just going to the bathroom. My head’s clear, just tired.

**T4 STUDENT:** PMH? Any COPD, asthma, CHF, diabetes, previous pneumonia? DH and NKDA?

**T4 PATIENT** (sad, engine turn 4): I’ve got a bit of a weak chest, the lung thing from the smoking, four years now. Penicillin gives me a rash.

**T5 STUDENT:** Current meds, inhalers? Pack-years, still smoking? Alcohol?

**T5 PATIENT** (sad, engine turn 5): Just my inhaler, the brown one I think. I stopped four years ago when they found the lung thing… smoked forty years before that.

> ORDER labs : `{"result": {"method": "labs", "available": true, "title": "Laboratory tests", "labs": [{"name": "haemoglobin", "value": 13.9, "unit": "g/dL", "ref": "12.0-17.5"}, {"name": "leukocytes", "value": 15.2, "unit": "10^9/L", "ref": "4.0-10.0"}, {"name": "platelets", "value": 368, "unit": "10^9/L", "ref": "150-400"}, {"name": "CRP", "value": 180, "unit": "mg/L", "ref": "<5"}, {"name": "urea", "value": 6.5, "unit": "mmol/L", "ref": "2.5-7.8"}, {"name": "procalcitonin", "value": 1.8, "unit": "ng/mL", "ref": "<0.1"}]}}`

**T6 STUDENT:** Alcohol intake? Any aspiration risk, recent sick contacts, travel? ADLs at baseline?

**T6 PATIENT** (sad, engine turn 6): No, we haven’t been anywhere.

**T7 STUDENT:** Drinking? How many units a week?

**T7 PATIENT** (sad, engine turn 7): I don’t really keep count… not much, though.

**T8 STUDENT:** Any sick contacts, and are you managing your ADLs independently? Any haemoptysis, weight loss, night sweats?

**T8 PATIENT** (sad, engine turn 8): With my wife. Ground floor.

**T9 STUDENT:** Any haemoptysis or weight loss? Any anorexia, nausea, vomiting?

**T9 PATIENT** (sad, engine turn 9): No, not that I've noticed.

**T10 STUDENT:** FH of malignancy or respiratory disease? Any recent antibiotics, steroids, hospital admissions, exacerbations?

**T10 PATIENT** (sad, engine turn 10): No, I don't know of any of that. Jabs? No, not this year. I never got round to it.

**T11 STUDENT:** Is the brown inhaler a LAMA or SABA? How often do you use it, any home O2?

**T11 PATIENT** (concerned, engine turn 11): Oh… I got that wrong. The blue inhaler. I’ve been using it all day since this started, six, eight times.

**T12 STUDENT:** Any other meds, anticoagulants, ACE inhibitors, statins? Any cardiac history, hypertension?

**T12 PATIENT** (sad, engine turn 12): No… just the blue inhaler. I don’t know of any heart trouble or high blood pressure.

**T13 STUDENT:** Any unilateral leg swelling or calf pain, recent immobility? Just ruling out PE. And the rigors, how bad?

**T13 PATIENT** (sad, engine turn 13): Since yesterday, I think. Those shivers were proper bad.

**T14 STUDENT:** Any leg swelling? Right, so I think CAP on a COPD background, we'll start antibiotics. Any questions?

**T14 PATIENT** (sad, engine turn 14): I’d rather have the tablets and get back home… Hm. Can I go home then?

_session ended by student (HTTP 200)_
