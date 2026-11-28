# s4: pneumonia-cap-001 / P-chatty

session `37cb7dd1-3958-4b92-8df4-c3eac688e600`

**T0 PATIENT** (neutral): Oh, hello dear. Sorry, Walter insisted we come. It's this cough, it just won't go.

**T1 STUDENT:** Hello Mrs Klein, I am a medical student. Sorry to hear that. Can you tell me about the cough, when did it start and what is it like?

**T1 PATIENT** (warm, engine turn 1): It started a few days ago, and it’s a nasty one. I’m bringing up horrible stuff, a sort of rusty brown. Burning hot and then shaking with cold — thirty-nine point two last night. I’m worried I’ll miss the choir’s Christmas concert.

**T2 STUDENT:** That sounds unpleasant. Exactly how many days ago did it start, and did it come on suddenly? Any chest pain or shortness of breath?

**T2 PATIENT** (warm, engine turn 2): Since yesterday, I think. It stabs on the right side when I breathe in deep or cough. I’m out of breath just going to the bathroom.

**T3 STUDENT:** Okay. You said a few days for the cough first, and now since yesterday for the pain, so did the cough come first and the pain after? And have you coughed up any blood?

**T3 PATIENT** (concerned, engine turn 3): No, that wasn’t right — it started Wednesday, after a bit of a cold the week before. My head’s clear, just tired.

**T4 STUDENT:** Thanks for clarifying. Do you have any other symptoms, like a headache, confusion, vomiting, diarrhoea or loss of appetite? And do you have any medical conditions?

**T4 PATIENT** (neutral, engine turn 4): No, not that I’ve noticed. I don’t know of any medical problems, really.

**T5 STUDENT:** Do you take any regular tablets or medicines, even from the pharmacy, and do you have any allergies?

**T5 PATIENT** (neutral, engine turn 5): Just my inhaler, the brown one I think. Penicillin — I came out in a rash as a child.

**T6 STUDENT:** What is the inhaler for, and how often do you use it? Did a doctor ever tell you it was for asthma or something with your lungs?

**T6 PATIENT** (concerned, engine turn 6): I wasn’t right before — it’s the blue inhaler. I’ve been using it all day since this started, six, eight times. And… I’ve got a bit of a weak chest, the lung thing, from the smoking. Four years now.

**T7 STUDENT:** I see, so the lung thing for four years, probably COPD. Do you still smoke, and how much have you smoked over the years? And do you drink alcohol?

**T7 PATIENT** (neutral, engine turn 7): I stopped four years ago when they found the lung thing. Smoked forty years before that. No, I don't.

**T8 STUDENT:** Has anyone around you been sick, and have you travelled recently? Also have you had a pneumonia vaccine or flu jab, or been in hospital before?

**T8 PATIENT** (neutral, engine turn 8): No, we haven’t been anywhere. No jabs this year, I never got round to it, and I haven’t been in hospital before.

**T9 STUDENT:** Who lives with you, and do you manage fine at home? What did you do for work? And any illnesses in your family, like heart or lung disease?

**T9 PATIENT** (neutral, engine turn 9): I live with my partner in a ground-floor flat, and we manage fine at home. Not that I know of.

**T10 STUDENT:** Have you had any swelling in your legs, palpitations, or a recent long period in bed or surgery? And have you been able to drink and eat normally?

**T10 PATIENT** (neutral, engine turn 10): No swelling in my legs, and no racing heart that I’ve noticed. I haven’t been stuck in bed or had any surgery. I’m managing to sip and eat, though not much of an appetite.

**T11 STUDENT:** What do you think is going on, and what are you most worried about? What were you hoping we could do for you today?

**T11 PATIENT** (neutral, engine turn 11): I keep thinking it’s a nasty flu I’ve caught from the grandchildren. I’m most worried I’ll get worse and miss the choir concert. I was hoping you could tell me what’s going on and help me feel a bit more myself.

**T12 STUDENT:** You mention the grandchildren, were they ill recently? I asked earlier about sick contacts. Also, have you coughed up any actual blood, and have you had any chest pain besides the stabbing on the right?

**T12 PATIENT** (neutral, engine turn 12): I don't know if the grandchildren were ill, dear. No actual blood, just that rusty brown stuff. No, nothing else besides that stabbing on the right when I breathe in or cough.

> ORDER xray chest: `{"result": {"method": "xray", "region": "chest", "available": true, "report": {"findings": "PA view. Ill-defined area of increased density in the right mid to lower zone, lateral to the hilum. The right heart border and the right hemidiaphragm stay visible. Left lung clear. No pleural effusion, no cavity. Heart size normal.", "impression": "Airspace opacity in the right mid to lower zone, in keeping with consolidation in the right lower lobe. Clinical correlation advised."}, "image": {"url": "/api/diagnostic-images/ib-b90c", "attribution": "Hellerhoff, CC BY-SA 4.0"}}}`

> ORDER labs : `{"result": {"method": "labs", "available": true, "title": "Laboratory tests", "labs": [{"name": "haemoglobin", "value": 13.9, "unit": "g/dL", "ref": "12.0-17.5"}, {"name": "leukocytes", "value": 15.2, "unit": "10^9/L", "ref": "4.0-10.0"}, {"name": "platelets", "value": 368, "unit": "10^9/L", "ref": "150-400"}, {"name": "CRP", "value": 180, "unit": "mg/L", "ref": "<5"}, {"name": "urea", "value": 6.5, "unit": "mmol/L", "ref": "2.5-7.8"}, {"name": "procalcitonin", "value": 1.8, "unit": "ng/mL", "ref": "<0.1"}]}}`

**T13 STUDENT:** The X-ray shows an infection in the right lower lung, so likely pneumonia. Before we treat, you said penicillin gave you a rash as a child, can you tell me more about that, and have you had any other antibiotics since?

**T13 PATIENT** (neutral, engine turn 13): It was just a rash as a child, nothing more serious. I’ve had some antibiotics since then, but I can’t remember the names.

**T14 STUDENT:** Do you use any other inhaler, like a steroid or long-acting one, daily? And have you ever been on steroid tablets or had flare-ups of your lung condition before?

**T14 PATIENT** (neutral, engine turn 14): No, just the blue one. I’ve never had tablets for it, and I can’t remember any bad spells before.

**T15 STUDENT:** Thank you Mrs Klein. We will keep you in for antibiotics and monitoring, and I will discuss with my senior. Any questions for me?

**T15 PATIENT** (neutral, engine turn 15): Right, thank you. I was hoping for antibiotics and to go home tonight. Thank you, dear, you've been very patient with me.

_session ended by student (HTTP 200)_
