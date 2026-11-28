# s2: angina-stable-001 / P-worrier

session `1c4d4052-c3d6-4f33-ba2f-2c87e1cf9763`

**T0 PATIENT** (concerned): Hello, thank you for seeing me. I've been so worried about this chest thing. And my head's been pounding after work too, but that's just stress. I read online it could be the heart and I can't stop thinking about it.

**T1 STUDENT:** Hello Mrs Hoffmann, I'm a final-year medical student. I can hear this has been worrying you a lot. Could you tell me in your own words about the chest discomfort?

**T1 PATIENT** (concerned, engine turn 1): It’s like a tight band round my chest when I take the stairs. A few months, maybe four — always the same, only when I push myself. I’d really like tests today, just to be sure.

**T2 STUDENT:** Thank you, that's clear. Where exactly do you feel the tightness, and does it spread anywhere, like your arm, jaw or back?

**T2 PATIENT** (concerned, engine turn 2): Sometimes it goes down into my left arm.

**T3 STUDENT:** How long does an episode last, and what makes it go away? How bad is it on a scale of 0 to 10?

**T3 PATIENT** (concerned, engine turn 3): Five, ten minutes, then it eases. If I stand still for a few minutes, it goes off. Maybe a five out of ten when it’s at its worst.

**T4 STUDENT:** Do you get any breathlessness, sweating, nausea or dizziness with it? And has it ever come on at rest or woken you at night?

**T4 PATIENT** (concerned, engine turn 4): I get a bit out of puff with it, yes. Only when I’m moving, never sitting down or at night.

**T5 STUDENT:** Has it changed lately, for example coming on more easily or lasting longer? Any palpitations, fainting, or leg swelling?

**T5 PATIENT** (concerned, engine turn 5): No, I don’t think it has changed… it still comes on when I’m hurrying about. I haven’t had any of that other stuff, no.

**T6 STUDENT:** You also mentioned headaches after work. Can you tell me more about those, and how much stress are you under?

**T6 PATIENT** (concerned, engine turn 6): The headaches… they’re after work and that’s about all I can say. I do feel under a lot of strain lately, yes, and it’s been getting to me.

**T7 STUDENT:** That sounds hard. What's the strain about, and what do you do for work? Do the headaches come with any vision changes, or do you know if your blood pressure has been high?

**T7 PATIENT** (concerned, engine turn 7): I assist at a kindergarten, mostly sitting down with the little ones. They said my blood pressure was high, about five years ago. I… I’m frightened of dying alone at home like nobody would notice.

**T8 STUDENT:** I'm really sorry, that must be a frightening thought. Do you live alone, and is there someone you can talk to about this? Also, are you on any medication for the blood pressure or anything else?

**T8 PATIENT** (concerned, engine turn 8): Yes, I live alone with my cat Mimi. I do have a small white pill for the blood pressure, but I can’t remember the name.

**T9 STUDENT:** Do you take that pill every day, or do you sometimes miss it? And are you on anything else, like cholesterol tablets, aspirin, or over the counter medicines? Any allergies?

**T9 PATIENT** (concerned, engine turn 9): Oh… I said it wrong before. It’s Ramipril for the blood pressure, and I forget it quite often, to be honest. No allergies that I know of.

**T10 STUDENT:** Thanks for being honest about that. Do you smoke or drink alcohol? And do you know if you have high cholesterol or diabetes?

**T10 PATIENT** (concerned, engine turn 10): I smoke, about twenty a day, and I have done for thirty years. Oh, and I hardly drink at all—just a glass now and then.

**T11 STUDENT:** Has anyone ever checked your cholesterol or sugar? And does anyone in your family have heart disease, heart attacks or strokes, and at what age?

**T11 PATIENT** (concerned, engine turn 11): My father had a heart attack at sixty.

**T12 STUDENT:** Thank you. You said you'd like tests today. What are you most afraid this could be, and what are you hoping we can do for you?

**T12 PATIENT** (concerned, engine turn 12): I’m afraid it could be my heart… and that it might happen when I’m on my own. I’d like you to check me properly today, because I keep worrying about it.

**T13 STUDENT:** Earlier you said the headaches are just stress. Do you take painkillers for them, and have you been sleeping and eating okay? Any weight change or cough?

**T13 PATIENT** (concerned, engine turn 13): I do take a pain tablet now and then, but I’m not sure it does much. No, not that I’ve noticed. Oh… can we come back to the cough part later?

**T14 STUDENT:** Of course, we can come back to it now if you like, no judgement. Do you have a cough, and is it with phlegm or blood?

**T14 PATIENT** (concerned, engine turn 14): No, no fever or cough.

**T15 STUDENT:** Which pain tablet do you take for the headaches, and how often? Things like ibuprofen can affect blood pressure. Also any other medical conditions, operations or hospital stays?

**T15 PATIENT** (concerned, engine turn 15): I can’t remember the name, and I only take it now and then. I don’t know of any other illnesses, and I’ve never had an operation or been in hospital.

**T16 STUDENT:** You said earlier you only get it with exertion, but is the tightness ever there when you're stressed or upset while sitting? And how much exercise do you get day to day, any struggle with the stairs at home?

**T16 PATIENT** (concerned, engine turn 16): No, it’s not there when I’m just sitting and upset. Nothing special, really. And the stairs at home are the same — it only comes on when I’m hurrying about.

> ORDER ecg : `{"result": {"method": "ecg", "available": true, "report": {"findings": "sinus rhythm 78/min, no ischaemic changes at rest"}}}`

**T17 STUDENT:** Let me summarise: for about four months you've had a tight band across the chest, going to your left arm, with breathlessness on exertion, easing within minutes of resting, with high blood pressure, 20 cigarettes a day and your father's heart attack at 60. This sounds like it could be angina, so I'd like to do an ECG and blood tests today and discuss with my supervising doctor about heart treatment and a specialist check. We will also talk about the smoking and the pill, and support for how alone you feel. Does that sound okay?

**T17 PATIENT** (concerned, engine turn 17): Okay, doctor. Yes, please — I’d like that.

> diagnostic_result on this turn stream: `{"method": "ecg", "available": true, "report": {"findings": "sinus rhythm 78/min, no ischaemic changes at rest"}}`

> diagnostic_result on this turn stream: `{"method": "labs", "available": true, "title": "Laboratory tests", "labs": [{"name": "haemoglobin", "value": 14.2, "unit": "g/dL", "ref": "12.0-17.5"}, {"name": "leukocytes", "value": 7.4, "unit": "10^9/L", "ref": "4.0-10.0"}, {"name": "platelets", "value": 248, "unit": "10^9/L", "ref": "150-400"}, {"name": "troponin hs", "value": 4, "unit": "ng/L", "ref": "<14"}, {"name": "LDL cholesterol", "value": 4.2, "unit": "mmol/L", "ref": "<3.0"}, {"name": "HbA1c", "value": 5.6, "unit": "%", "ref": "<5.7"}]}`

**T18 STUDENT:** Your ECG at rest and heart blood test are normal, which is reassuring, but this doesn't rule out angina, as it often only shows with exertion. Your cholesterol is raised. If the chest tightness ever comes at rest, lasts over 15 minutes or comes with sweating, call emergency services straight away. Is there anything else you wanted to tell me or ask?

**T18 PATIENT** (concerned, engine turn 18): That does help a little… thank you. I’m still frightened, though, because it feels so close to home when it comes on.

**T19 STUDENT:** What do you mean, close to home? Is there something about it that reminds you of someone?

**T19 PATIENT** (concerned, engine turn 19): Hard to say, really… I just get myself worked up, that’s all. It’s not easy to talk about.

**T20 STUDENT:** That's okay, there's no pressure. Whenever you feel ready, we are here to listen. We'll arrange follow-up and a stress and smoking support plan. Thank you for coming, Mrs Hoffmann.

**T20 PATIENT** (warm, engine turn 20): Thank you, really. That helps a bit.

_session ended by student (HTTP 200)_
