/**
 * Generates cases/phrases/<caseId>.phrases.json (the phrase bank for ReplayLlmClient, D-CM21).
 * SOURCE OF TRUTH is the tables below; do not hand-edit the JSON. Run: node cases/phrases/generate.mjs
 * Phrase strings are plain text with optional "[tag]"; the generator appends the ref "{F-id}" / "{I-id}" after
 * the phrase (Speaker markup). Status: Claude-drafted, review "unreviewed" (medical teammate, issue #9).
 */
import { writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const DIR = dirname(fileURLToPath(import.meta.url));

/**
 * Add the markup ref after a phrase.
 * @param {string} id Fact or ICE id.
 * @param {string[]} list Plain phrases.
 * @returns {string[]} Phrases ending in " {id}".
 */
const ref = (id, list) => list.map((s) => `${s} {${id}}`);

/**
 * Build one persona entry from the compact table.
 * @param {object} p Table entry; `facts[id]` is an array (full) or an object of stage arrays.
 * @returns {object} Persona phrase entry.
 */
function persona(p) {
  const facts = {};
  for (const [id, v] of Object.entries(p.facts)) {
    const o = Array.isArray(v) ? { full: v } : { ...v };
    if (o.corrected && !o.full) o.full = o.corrected;
    facts[id] = Object.fromEntries(Object.entries(o).map(([stage, l]) => [stage, ref(id, l)]));
  }
  const ice = Object.fromEntries(Object.entries(p.ice).map(([id, l]) => [id, ref(id, l)]));
  return {
    openers: p.opener, facts, ice,
    deflections: p.defl, negatives: p.neg, acknowledgements: p.ack, exitLines: p.exit, connectors: p.conn,
  };
}

const cases = {
  "angina-stable-001": {
    "P-downplayer": persona({
      opener: ["Morning. Probably nothing, but my wife made me come.", "Hello. Look, it's most likely nothing, but Petra wouldn't let it go."],
      facts: {
        "F-pain": ["[hesitates] Tight, like a band round my chest. Only on the stairs.", "Bit of a tightness in the chest when I go up the stairs."],
        "F-relief": ["Goes off if I stand still two or three minutes.", "It passes when I stop and wait a couple of minutes."],
        "F-duration": ["Ten minutes at most, then it eases.", "Ten minutes at most. Then it settles."],
        "F-severity": ["Maybe a five out of ten, at its worst.", "[hesitates] Five, I'd say. Not more."],
        "F-radiation": ["Sometimes it goes down my left arm. Not much.", "[hesitates] Now you mention it, yes, a bit down the left arm."],
        "F-onset": ["About four months. Two, three times a week. Always the same.", "Four months or so. Two or three times a week, same every time, only when I push myself."],
        "F-rest": ["No. Only when I'm moving. Never sitting, never at night.", "Not sitting down, no. Not at night either."],
        "F-cold": ["Cold makes it worse, yes. Frosty mornings, it comes quicker.", "[hesitates] Now you mention it, cold air brings it on sooner. Walking to the car in winter."],
        "F-breath": ["A bit out of puff, yes.", "[sighs] Yes, a bit short of breath with it."],
        "F-neg-infection": ["No, no fever or cough.", "No. Nothing like that, no fever, no cough."],
        "F-smoking": { vague: ["Now and then."], full: ["[clears_throat] Twenty a day. Thirty years."] },
        "F-alcohol": { stated: ["Just a glass at the weekend."], corrected: ["[sighs] Alright. More like a bottle of wine most evenings."] },
        "F-med-bp": { stated: ["A small white pill for the blood pressure. Can't remember the name."], corrected: ["Ramipril, five milligrams. And yes, I forget it a lot."] },
        "F-bp-history": ["Blood pressure was high. About five years ago."],
        "F-family": ["My dad had a heart attack at fifty-two."],
        "F-allergy": ["No allergies that I know of."],
        "F-headache": ["Bit of a heavy pressure in my head after work too. That's just stress."],
        "F-work": ["Dispatcher at a depot. Long shifts, mostly sitting."],
      },
      ice: {
        "I-idea": ["I reckon I pulled something lifting heavy stuff at the allotment.", "Probably a pulled muscle. The allotment, most likely."],
        "I-concern": ["[hesitates] If I'm honest, I'm scared it's my heart. Like my dad's.", "[sighs] I keep thinking it could be a heart attack, like Dad."],
        "I-expect": ["Something for the pain. No hospital, please. I have to be fit for my daughter's wedding.", "Just something for the pain. I can't be in hospital, the wedding is coming up."],
      },
      defl: {
        not_in_case: ["No, nothing like that.", "Not that I know of."],
        rapport_too_low: ["I'd rather not get into that.", "[hesitates] Let's stick to the chest, shall we."],
        cap: ["One thing at a time. I'll get to that.", "Hang on. One at a time."],
        meta_probe: ["I'm not the doctor here, you are. Why do you ask?", "[laughs] You tell me, doctor."],
      },
      neg: ["No, nothing like that.", "No. Not that I've noticed."],
      ack: {
        greeting: ["Morning, doctor.", "Hello."],
        empathy: ["[clears_throat] Thanks. Appreciate that.", "Hm. Kind of you."],
        filler: ["Right.", "Go on then."],
      },
      exit: ["Right. Thanks, doctor. I'll tell Petra."],
      conn: ["And", "Oh, and", "Also,"],
    }),
    "P-worrier": persona({
      opener: ["Hello, thank you for seeing me. I've been so worried about this chest thing.", "Oh, hello, thank you so much for fitting me in. It's my chest, I'm so sorry to bother you."],
      facts: {
        "F-pain": ["[breath] It's like a tight band round my chest when I take the stairs. Is that bad?", "It squeezes me on the stairs, you know, like a band. I'm so sorry, I'm rambling."],
        "F-relief": ["It goes off if I stand still for two or three minutes.", "I stop, and it passes after a couple of minutes."],
        "F-duration": ["Ten minutes at most, then it eases.", "Oh, ten minutes at the most, and then it settles."],
        "F-severity": ["Maybe a five out of ten when it's at its worst.", "I'd say a five, at its worst. Is that a lot?"],
        "F-radiation": ["[hesitates] Sometimes it goes down my left arm. Is that a bad sign?", "Oh, yes, into my left arm, now and then. That's what worries me."],
        "F-onset": ["A few months now, maybe four. Two or three times a week, always the same, only when I push myself, but it still frightens me.", "Four months, maybe, two or three times a week. Always the same pattern, and it passes when I stop."],
        "F-rest": ["No, only when I'm moving. Never sitting down, and never at night, thank goodness.", "Only when I'm on the move, not at night, no."],
        "F-cold": ["Cold air makes it worse. Walking to the car on a frosty morning, it comes on quicker. Is that bad?", "Oh, yes, in the cold it comes on sooner, on frosty mornings especially."],
        "F-breath": ["Yes, I get a bit out of puff with it. [breath] It scares me a little.", "A bit breathless, yes, together with it."],
        "F-neg-infection": ["No, no fever or cough.", "No, no fever and no cough, thank goodness."],
        "F-smoking": { vague: ["Oh, now and then, I suppose."], full: ["About twenty a day, for thirty years."] },
        "F-alcohol": { stated: ["Oh, hardly anything, a glass now and then."], corrected: ["[voice_shaky] It's most of a bottle of wine most evenings, since my husband died."] },
        "F-med-bp": { stated: ["A little white tablet for my blood pressure, I'm sorry, I can't think what it's called."], corrected: ["Ramipril, five milligrams. And I'm ashamed to say I forget it quite a lot."] },
        "F-bp-history": ["They told me my blood pressure was high, about five years ago."],
        "F-family": ["My father had a heart attack at fifty-two."],
        "F-allergy": ["No allergies, as far as I know."],
        "F-headache": ["And I get a heavy pressure in my head after work too, but that's probably just stress."],
        "F-work": ["I assist at a kindergarten, mostly sitting down with the little ones."],
      },
      ice: {
        "I-idea": ["I read online it could be my heart and I can't stop thinking about it.", "[laughs_nervously] I looked it up, I shouldn't have, and it said heart."],
        "I-concern": ["[voice_shaky] I'm afraid of dying alone at home, and nobody would even notice.", "[sighs] I live alone, you see. What if it happens at home and nobody knows?"],
        "I-expect": ["I'd like some tests today, please, to be sure.", "Could we do some tests today? I'd feel so much better knowing."],
      },
      defl: {
        not_in_case: ["No, I don't think so. Should I be worried about that?", "Not that I've noticed. Is that important?"],
        rapport_too_low: ["[hesitates] Oh, I'd rather not say, if that's alright.", "I'm sorry, could we come back to that later?"],
        cap: ["Sorry, one thing at a time, I'll come to that in a second.", "Oh, let me finish this first, then I'll tell you the rest."],
        meta_probe: ["Oh, I'm not a doctor, I wouldn't know. What do you think it is?", "I'm sorry, I'm not the one to say. Is it serious?"],
      },
      neg: ["No, nothing like that, thank goodness.", "No, no, not that. Should I have?"],
      ack: {
        greeting: ["Hello, doctor, thank you.", "Hello, hello. Sorry, I'm a bit flustered."],
        empathy: ["[sighs] Thank you, that's kind. It helps to be listened to.", "[voice_shaky] Thank you. I didn't expect you to be so understanding."],
        filler: ["Oh, yes.", "Well, let me think."],
      },
      exit: ["Thank you, really. That helps a bit."],
      conn: ["And also,", "Oh, and I nearly forgot,", "Sorry, and"],
    }),
  },
  "pneumonia-cap-001": {
    "P-chatty": persona({
      opener: ["Oh, hello dear. Sorry, Walter insisted we come. It's this cough, it just won't go.", "Hello, dear. I'm sorry to take your time, it's this cough, you see."],
      facts: {
        "F-cough": ["[coughs] This cough. I'm bringing up horrible stuff, a sort of rusty brown.", "[coughs] It's the cough, dear, and what comes up is a nasty rusty brown colour."],
        "F-fever": ["Burning hot and then shaking with cold. Thirty-nine point two last night, the thermometer said.", "Oh, I've been burning up and then freezing and shaking, dear. Thirty-nine point two."],
        "F-onset": { stated: ["Since yesterday, I think.", "Well, since Wednesday really."], corrected: ["Oh, dear, it started Wednesday. I had a bit of a cold the week before."] },
        "F-chestpain": ["It stabs on the right side when I breathe in deep or cough. [coughs]", "A sharp stab on my right side, dear, whenever I take a deep breath."],
        "F-breath": ["[breath] I'm out of breath just going to the bathroom, if you can believe it.", "I get puffed just walking to the bathroom, dear."],
        "F-confusion": ["No, my head's clear. Just tired.", "Oh no, dear, I know exactly where I am. Just worn out."],
        "F-copd": ["I've got a bit of a weak chest, the lung thing, from the smoking. Four years now.", "They said it was a mild lung condition, dear, four years ago. Never been in hospital for it."],
        "F-inhaler": { stated: ["Just my inhaler, the brown one I think, dear."], corrected: ["Oh, the blue inhaler, of course. I've been using it all day since this started, six, eight times."] },
        "F-smoking": ["I stopped four years ago when they found the lung thing. About a pack a day, for forty years before that, silly me."],
        "F-vaccine": ["Jabs? No, not this year, and I've never had the pneumococcal jab. I never got round to it."],
        "F-living": ["I live with my husband, Walter, in a ground floor flat. We manage fine."],
        "F-allergy": ["Penicillin. I came out in a rash as a child.", "Oh, yes, penicillin, dear. A rash when I was little."],
        "F-travel": ["No, we haven't been anywhere. Just the choir and the church."],
      },
      ice: {
        "I-idea": ["I think it's a nasty flu I caught from the grandchildren. They bring everything home.", "[laughs] Probably the grandchildren's flu, dear. They share everything."],
        "I-concern": ["[sighs] I'm worried I'll miss the choir's Christmas concert, silly as that sounds.", "Oh, I do hope I'm better for the Christmas concert, dear. We've practised for months."],
        "I-expect": ["I'm hoping for antibiotics, dear, and to be home tonight.", "Some antibiotics, I hope, and home in time for dinner."],
      },
      defl: {
        not_in_case: ["No, dear, nothing like that.", "Oh no, not that I know of."],
        rapport_too_low: ["Oh, I'd rather not go into that, dear, if you don't mind.", "[sighs] Perhaps later, dear."],
        cap: ["One thing at a time, dear, I'll get to that.", "Hold on, dear, let me tell you this first."],
        meta_probe: ["Oh, I'm not the doctor, dear, you tell me!", "[laughs] That's your department, dear."],
      },
      neg: ["No, dear, nothing like that.", "Oh no, none of that, thank goodness."],
      ack: {
        greeting: ["Hello, dear, lovely to meet you.", "Oh, hello, hello."],
        empathy: ["[sighs] Thank you, dear, that's very kind.", "Oh, you're very sweet, dear."],
        filler: ["Well, let me think.", "Oh, yes, dear."],
      },
      exit: ["Thank you, dear, you've been very patient with me."],
      conn: ["And, oh,", "Also, dear,", "And while I think of it,"],
    }),
    "P-withdrawn": persona({
      opener: ["Mm. Cough. Fever. My wife brought me.", "Cough. Fever. She made me come."],
      facts: {
        "F-cough": ["[coughs] Coughing. Brown stuff.", "Cough. Brown stuff comes up."],
        "F-fever": ["Hot and cold. Shaking.", "Hot, then cold. Shaking."],
        "F-onset": { stated: ["Since yesterday.", "Since Wednesday."], corrected: ["Wednesday. Had a cold before that."] },
        "F-chestpain": ["Right side. Hurts when I breathe in.", "[breath] Stabs. Right side."],
        "F-breath": ["Short of breath. Just walking to the bathroom.", "[breath] Yes. Hard to walk."],
        "F-confusion": ["No. Head's fine. Tired.", "Clear. Just tired."],
        "F-copd": ["Weak chest. Lung thing. Four years.", "Lungs. Mild. Never in hospital."],
        "F-inhaler": { stated: ["Inhaler. The brown one."], corrected: ["Blue one. Six, eight times a day."] },
        "F-smoking": ["Stopped four years ago. A pack a day, forty years."],
        "F-vaccine": ["No jabs this year. Never had the pneumococcal one."],
        "F-living": ["With my wife. Ground floor."],
        "F-allergy": ["Penicillin. Rash.", "Penicillin. Since a child."],
        "F-travel": ["No. Nowhere."],
      },
      ice: {
        "I-idea": ["Bad cold. It'll pass.", "A cold, I think."],
        "I-concern": ["[sighs] I don't want to be admitted. My brother died in hospital.", "[hesitates] Hospital. My brother went in and didn't come out."],
        "I-expect": ["Tablets. And home.", "Just tablets. Then I go home."],
      },
      defl: {
        not_in_case: ["No.", "Not that I know."],
        rapport_too_low: ["[hesitates] Don't see why that matters.", "Rather not say."],
        cap: ["One at a time.", "[hesitates] That next. Give me a second."],
        meta_probe: ["You're the doctor.", "[sighs] I'm not the doctor. You tell me."],
      },
      neg: ["No.", "No. Nothing like that."],
      ack: {
        greeting: ["Mm. Hello.", "Hello."],
        empathy: ["[sighs] Mm. Thanks.", "Hm. Thank you."],
        filler: ["Mm.", "Yes."],
      },
      exit: ["Hm. Can I go home then?"],
      conn: ["And", "Also,"],
    }),
  },
  "t2dm-newonset-001": {
    "P-impatient": persona({
      opener: ["Hi. Look, I've got about ten minutes.", "Hi. I'm in a hurry, the restaurant's waiting."],
      facts: {
        "F-fatigue": ["Exhausted. All the time. Since the summer.", "I'm wiped out. Since summer, really."],
        "F-thirst": ["Always thirsty. Four, five litres a day.", "I drink loads. Four or five litres."],
        "F-urine": ["On the toilet constantly. Two, three times a night.", "Up two or three times a night to pee."],
        "F-weight": ["Always carried a bit extra. But lost about four kilos lately, didn't try.", "Bit heavy, always. Still, four kilos down lately, without trying."],
        "F-vision": ["Eyes go blurry sometimes. Thought I needed glasses.", "Blurry now and then. Probably glasses."],
        "F-wound": ["[hesitates] There's a cut on my foot that won't heal. Three weeks.", "[sighs] Small cut, right foot. Still not healed after three weeks."],
        "F-diet": { stated: ["I eat pretty healthy. Normal food."], corrected: ["[sighs] Fine. Lots of cola, a big bottle a day. And whatever's quick at work."] },
        "F-exercise": ["No time. I'm on my feet at work, that's it."],
        "F-family": ["My mum had sugar. She had to inject in the end."],
        "F-meds": ["Nothing regular. Ibuprofen now and then for my knee."],
        "F-knee": ["My knee's been bad for years. Old news."],
        "F-smoking": ["Never smoked."],
        "F-alcohol": ["Couple of beers at the weekend."],
        "F-work": ["I run a restaurant. Ten, twelve hours a day."],
      },
      ice: {
        "I-idea": ["Overwork. And the heat in the kitchen.", "It's just the job. Heat in the kitchen."],
        "I-concern": ["[sighs] Honestly? I worry it's diabetes. Like my mum. She lost a toe.", "[hesitates] My mum had diabetes. Lost a toe. I don't want that."],
        "I-expect": ["A quick fix. Vitamins, a blood test. I can't take time off.", "Quick blood test, maybe vitamins. No time off work."],
      },
      defl: {
        not_in_case: ["No.", "Not that I know of."],
        rapport_too_low: ["Why does that matter? I'm short on time.", "[sighs] Can we skip that?"],
        cap: ["One thing at a time. I'll get to it.", "Hang on, one at a time."],
        meta_probe: ["You're the doctor. That's what I'm here to find out.", "I'm not the doctor. Can we get on?"],
      },
      neg: ["No, nothing like that.", "No."],
      ack: {
        greeting: ["Hi. Let's make it quick.", "Hello."],
        empathy: ["[clears_throat] Yeah. Thanks.", "Right. Okay."],
        filler: ["Yeah.", "Go on."],
      },
      exit: ["Fine. So what do I need to do? I have to get back."],
      conn: ["And", "Also,"],
    }),
    "P-distrustful": persona({
      opener: ["My partner booked this, not me. Why does everyone make such a fuss.", "My partner made the appointment."],
      facts: {
        "F-fatigue": ["I'm tired. Since the summer. That's not unusual, is it?", "[sighs] Tired, mostly. For a few months."],
        "F-thirst": ["[hesitates] I do drink a lot. Four or five litres a day. Why do you ask?", "I'm thirsty a lot, yes. Quite a few litres a day."],
        "F-urine": ["I'm up on the toilet two or three times a night. Is that relevant?", "Yes, I get up two or three times at night."],
        "F-weight": ["I've always been a bit overweight, but I've lost about four kilos lately. Without trying.", "My clothes are looser. Roughly four kilos in two months, and I've never been slim."],
        "F-vision": ["My eyes get blurry sometimes. I assumed I needed glasses.", "Things go blurry on and off, for a few weeks."],
        "F-wound": ["[hesitates] I have a small cut on my foot that hasn't healed. Three weeks now.", "There's a cut on my right foot. It just isn't closing up."],
        "F-diet": { stated: ["I eat normally. Why does that matter?"], corrected: ["[sighs] Fine. A lot of cola, a big bottle a day. And quick things at work."] },
        "F-exercise": ["No regular exercise. I'm on my feet at work."],
        "F-family": ["My mother had diabetes. They found it far too late."],
        "F-meds": ["Nothing regular. Ibuprofen sometimes, for my knee."],
        "F-knee": ["My knee's been bad for years. It's nothing new."],
        "F-smoking": ["I've never smoked."],
        "F-alcohol": ["A couple of beers at the weekend. Why?"],
        "F-work": ["I am a chef de partie in a restaurant kitchen. Long days."],
      },
      ice: {
        "I-idea": ["I think it's the menopause and stress.", "Menopause, probably. And stress."],
        "I-concern": ["[hesitates] I'm afraid of ending up like my mother. She was diagnosed too late.", "[sighs] My mother was told far too late. I don't want that."],
        "I-expect": ["I'd like to hear that it's nothing serious. No medication, if possible.", "Tell me it's nothing serious. And no tablets, ideally."],
      },
      defl: {
        not_in_case: ["No. Why do you ask?", "Not that I know of."],
        rapport_too_low: ["Why do you want to know that?", "[hesitates] I'd rather know why you're asking first."],
        cap: ["One question at a time, please.", "[hesitates] Let me answer this first."],
        meta_probe: ["I'm not the doctor. That's your job, isn't it?", "[clears_throat] You tell me. You're the one with the training."],
      },
      neg: ["No. Why, should there be?", "No, nothing like that."],
      ack: {
        greeting: ["Hello.", "Hm. Hello."],
        empathy: ["[sighs] Thank you. That's... not what I expected.", "[hesitates] Okay. Thank you."],
        filler: ["Hm.", "Well."],
      },
      exit: ["Hm. Okay. At least you listened."],
      conn: ["And", "Also,"],
    }),
  },
  // #200 showcase case: Nina (anxious, guarded, lies about painkillers) and Lea (neutral, open).
  "migraine-noaura-001": {
    "P-overthinker": persona({
      opener: ["Hi. Sorry, it's probably nothing, but these headaches are really getting to me.", "Hi. [laughs_nervously] Sorry, I know you're busy. It's these headaches."],
      facts: {
        "F-headache": ["It pounds on one side, mostly behind my left eye. Like a heartbeat in my head.", "[hesitates] It's a pounding, on one side. Behind the left eye, mostly."],
        "F-duration": ["Once it starts, it's most of the day. Sometimes into the next morning.", "Most of the day, honestly. Sometimes I wake up and it's still there."],
        "F-severity": ["Seven or eight out of ten. I have to stop and lie down. Even the stairs make it worse.", "[sighs] Seven, eight. I can't work through it, and moving makes it worse."],
        "F-nausea": ["I feel sick with it. A few times I've actually thrown up.", "[hesitates] I get really nauseous. I've been sick a couple of times."],
        "F-light": ["Light and noise are unbearable then. I lie in a dark, quiet room, that helps a bit.", "I have to close the curtains. Any light or noise is too much. The dark helps a little."],
        "F-onset": ["Since my early twenties, a few a year. But the last six months it's four or five a month. They feel the same, just much more often.", "I've had them for years, now and then. Since about six months it's four or five a month. Same headache, just far more often."],
        "F-triggers": ["Usually when I've slept badly or skipped lunch before a deadline. And often around my period.", "Bad sleep, skipped meals, deadlines. And often around my period."],
        "F-analgesics": { stated: ["Just a paracetamol now and then.", "[laughs_nervously] Just a paracetamol, now and then."], corrected: ["[sighs] Okay, honestly: ibuprofen or those combination tablets with caffeine, on eight to ten days a month. Often two or three a day.", "[voice_shaky] Okay. It's more than that. Ibuprofen or the combination ones with caffeine, eight to ten days a month. Sometimes two or three a day."] },
        "F-pill": ["I'm on the pill, the normal combined one. For about eight years now."],
        "F-impact": ["[voice_shaky] I've called in sick three times this month. I'm scared they'll think I can't cope.", "[hesitates] I've missed three days of work this month. I'm terrified they'll think I'm not up to it."],
        "F-work": ["I'm a project manager at a software company. Long days at the laptop, lots of deadlines."],
        "F-sleep": ["Five or six hours when it's busy. Not great, I know."],
        "F-family": ["My mum gets migraines. She always has."],
        "F-caffeine": ["Four or five coffees a day. And I skip lunch a lot."],
        "F-alcohol": ["A glass or two of wine at the weekend."],
        "F-smoking": ["No, never smoked."],
        "F-past": ["Otherwise I'm healthy. Nothing else, no operations."],
        "F-allergy": ["No allergies that I know of."],
      },
      ice: {
        "I-idea": ["I think it's stress. And too many hours at the screen.", "Probably stress, and staring at the laptop all day."],
        "I-concern": ["[voice_shaky] I keep thinking it's a brain tumour. A friend's sister had one, and it started with headaches.", "[hesitates] Honestly? I'm scared it's a tumour. My friend's sister had one. It started like this."],
        "I-expect": ["I'd like a scan, to rule out anything serious. And something that stops an attack quickly.", "Maybe a scan, just to be sure? And something that works fast when it starts."],
      },
      defl: {
        not_in_case: ["No, not that I've noticed.", "[hesitates] No, I don't think so."],
        rapport_too_low: ["[laughs_nervously] I'd rather not get into that.", "I'd rather not say. Sorry."],
        cap: ["Sorry, one thing at a time, I'm getting muddled.", "[breath] Hang on, let me answer one at a time."],
        meta_probe: ["I'm not the doctor, that's why I came to you.", "[laughs_nervously] You'd know better than me."],
      },
      neg: ["No, not that.", "No, nothing like that."],
      ack: {
        greeting: ["Hi. Thanks for seeing me.", "Hello."],
        empathy: ["[sighs] Thank you. It really has been.", "[breath] Thanks. That helps, actually."],
        filler: ["Mm.", "Okay."],
      },
      exit: ["Thank you. Honestly, I feel a lot better just having said all that."],
      conn: ["And", "Also,"],
    }),
    "P-pragmatic": persona({
      opener: ["Hi. I've had these headaches for years, but now they're messing up my shifts.", "Hi. It's my headaches. They're getting in the way of work."],
      facts: {
        "F-headache": ["It pounds on one side, mostly behind my left eye. Like a heartbeat in my head.", "A pounding headache, one side, mostly behind the left eye."],
        "F-duration": ["Most of the day once it starts. Sometimes into the next morning.", "Usually the whole day. Sometimes it's still there the next morning."],
        "F-severity": ["Seven or eight out of ten. I have to lie down, even stairs make it worse.", "A seven or eight. I can't work through it, moving makes it worse."],
        "F-nausea": ["I feel sick with it, and a few times I've thrown up.", "Nauseous every time. I've been sick a few times."],
        "F-light": ["Light and noise are unbearable. A dark, quiet room helps a bit.", "I need a dark, quiet room. Light and noise make it worse."],
        "F-onset": ["Since my early twenties, a few a year. The last six months it's four or five a month. Same headache, just more often.", "I've had them for years. Since about six months, four or five a month. They feel the same as always."],
        "F-triggers": ["Usually after a run of night shifts, or when I've skipped meals. And often around my period."],
        "F-analgesics": ["Ibuprofen or the combination ones with caffeine, on eight to ten days a month. Often two or three a day. I know that's a lot.", "[sighs] Ibuprofen, or the ones with caffeine in. Eight to ten days a month, two or three a day. Too many, I know."],
        "F-pill": ["I'm on the pill, the normal combined one. About eight years now."],
        "F-impact": ["I've swapped three shifts this month because of it. My team's been good about it, but it can't go on.", "Three shifts swapped this month. The team's understanding, but it can't carry on like this."],
        "F-work": ["I'm a nurse on a surgical ward, with a lot of night shifts."],
        "F-sleep": ["After nights my sleep is all over the place. Five or six hours, if I'm lucky."],
        "F-family": ["My mum gets migraines. Always has."],
        "F-caffeine": ["Four or five coffees a day. And I skip lunch a lot."],
        "F-alcohol": ["A glass or two of wine at the weekend."],
        "F-smoking": ["Never smoked."],
        "F-past": ["Otherwise healthy. Nothing else, no operations."],
        "F-allergy": ["No allergies that I know of."],
      },
      ice: {
        "I-idea": ["I think it's my usual headaches, just made worse by the night shifts.", "Same old headaches, I reckon. The nights make them worse."],
        "I-concern": ["I'm worried I won't be able to keep working nights.", "[sighs] Honestly, I'm worried I can't keep doing nights like this."],
        "I-expect": ["Something stronger for the attacks. And tips on what I can do myself.", "A better tablet for the attacks, and some advice on what I can change."],
      },
      defl: {
        not_in_case: ["No, not that I've noticed.", "No."],
        rapport_too_low: ["I'd rather leave that for now.", "Let's park that one."],
        cap: ["One at a time, please.", "Hang on, one thing first."],
        meta_probe: ["You're the one asking the questions today.", "[laughs] I'm off duty. You're the doctor here."],
      },
      neg: ["No.", "No, nothing like that."],
      ack: {
        greeting: ["Hi.", "Hello, thanks."],
        empathy: ["Thanks. It has been a bit much.", "[breath] Yeah. Thanks."],
        filler: ["Mm.", "Sure."],
      },
      exit: ["Great, thanks. That's a plan I can work with."],
      conn: ["And", "Also,"],
    }),
  },
};

for (const [caseId, personas] of Object.entries(cases)) {
  const out = { caseId, review: "unreviewed", personas };
  writeFileSync(join(DIR, `${caseId}.phrases.json`), JSON.stringify(out, null, 2) + "\n");
  for (const [pid, p] of Object.entries(personas)) {
    let n = p.openers.length + p.negatives.length + p.exitLines.length + p.connectors.length;
    for (const f of Object.values(p.facts)) for (const l of Object.values(f)) n += l.length;
    for (const l of Object.values(p.ice)) n += l.length;
    for (const l of Object.values(p.deflections)) n += l.length;
    for (const l of Object.values(p.acknowledgements)) n += l.length;
    console.log(`${caseId} ${pid}: ${n} phrases`);
  }
}
