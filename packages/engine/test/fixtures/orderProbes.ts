/**
 * T-LM13 review rounds 1 to 3: utterances that wrongly placed a diagnostic order before the fix (questions, history
 * talk, reading an existing test, conditionals, reported speech; round 2: a choice of tests, a retraction, a deferral, a
 * feasibility question, a record "from your GP", an attribute "MRI study", "but not today"; round 3: talk about an
 * existing study: "get the MRI back", "checked by a colleague", "send the X-ray to the radiologist", "the ECG
 * interpretation"). Shared by the matcher unit tests and the Encounter tests; each must order nothing, in either
 * matcher mode and on either Director path.
 */
export const NO_ORDER_PROBES: readonly string[] = [
  "Do you need an x-ray?",
  "Do you think you need an X-ray?",
  "Who told you that you need an MRI?",
  "Your GP said you need an MRI?",
  "Your GP said you need an MRI.",
  "Are you worried we'll need an MRI?",
  "I'm worried we'll need an MRI.",
  "Can I have a look at your X-ray?",
  "Let me check your x-ray.",
  "Let's go through your MRI.",
  "How about your back, any X-ray before?",
  "Let's start with a few questions before any X-ray.",
  "You should get an X-ray if it gets worse.",
  "If it gets worse, let's do an X-ray.",
  "Let me take your blood pressure and then we can talk about blood tests.",
  "do you need an x ray",
  "Would you like an X-ray?",
  "Is it okay if we do an X-ray?",
  "Let's get the X-ray results.",
  "Let's look at your MRI.",
  "We can talk about an MRI later.",
  "Let's do an X-ray or an MRI, what do you think?",
  "Did they say you need an ECG?",
  // Review round 2: a choice between two tests (no question tag) ...
  "Let's do an X-ray or an MRI.",
  "Shall we do an X-ray or an MRI?",
  "Let's do an X-ray or maybe an MRI.",
  "We'll do an X-ray, or rather an MRI.",
  // ... an order taken back in the same turn ...
  "Let's get an x-ray, actually no, forget it.",
  "Let's do an x-ray. Actually, never mind.",
  "We'll get an x-ray, just kidding.",
  "Let's do an MRI. Scratch that.",
  // ... an order put off to later ...
  "Let's do an x-ray when you're feeling better",
  "Let's do an x-ray next time",
  "We'll get an x-ray once the swelling goes down",
  "Let's do an X-ray, once the swelling has gone down.",
  "We'll do an MRI in a few weeks.",
  // ... asking whether a test is possible ...
  "Can we do an MRI with your pacemaker?",
  // ... an existing record, an attribute, "but not today".
  "I want the x-ray from your GP.",
  "I'd like the blood test from your GP.",
  "I'd like the X-ray from the hospital.",
  "You'll need an MRI eventually, but not today.",
  "You'll need an MRI, but not today.",
  "I am doing an MRI study on knees.",
  "Let me get the x-ray up on the screen... your X-ray department is nice.",
  "Let me take your blood pressure.",
  // Review round 3: talk about an existing study ("back", a handling participle, handed to a person, a reading noun).
  "Let's get the MRI back before we decide.",
  "I'll get the chest x-ray checked by a colleague.",
  "I'll send the x-ray to the radiologist.",
  "I'll get the x-ray back to you.",
  "I'll send the x-ray off to radiology.",
  "Let's get the x-ray looked at by a radiologist.",
  "Let's get the MRI read by radiology.",
  "I'll run the MRI past my colleague.",
  "I'll run the bloods by my consultant.",
  "I'll get the x-ray reviewed.",
  "Let's get the bloods processed.",
  "We'll get the bloods back in an hour.",
  "Let's do the ECG interpretation now.",
  "Let's do the x-ray reading together.",
  // Owner review after round 3: common self-retractions in the same or the next sentence.
  "Let's do an x-ray. Actually, let's not.",
  "Let's do an x-ray. No, let's not.",
  "Let's do an x-ray. Actually, maybe not.",
  "Let's do an x-ray, or maybe not.",
  "I'll order an x-ray. Hmm, actually, let's hold off.",
  "Let's get an MRI. I changed my mind.",
  "I'll order an ECG. I take that back.",
  "Let's do bloods. Ignore that.",
  "Let's do an x-ray. Hold on.",
];

/**
 * Review round 3, item 1a: a definite or possessive determiner before the test word ("the", "your", ...). On the
 * brain path (`explicit` mode) the brain decides, so the matcher adds nothing; with the brain failed (`full` mode) the
 * order clause still orders (listed as [utterance, full-mode orders]).
 */
export const EXPLICIT_NO_ORDER_PROBES: readonly (readonly [string, readonly string[]])[] = [
  ["Let's do the x-ray.", ["xray"]],
  ["Let's get the chest x-ray.", ["xray:chest"]],
  ["I'll order the bloods now.", ["labs"]],
  ["We'll do the MRI of your knee.", ["mri:knee"]],
  ["Let's do the full blood count.", ["labs"]],
];

/**
 * Review round 3: utterances that must order, as [utterance, full-mode orders, explicit-mode orders] in the form
 * `method[:region|:other]`: "send you for", a consent tag or a question after a comma, retractions that answer
 * something else, CXR / chest film.
 */
export const ORDER_PROBES: readonly (readonly [string, readonly string[], readonly string[]])[] = [
  ["I'll send you for an x-ray of your back.", ["xray:lumbar_spine"], ["xray:lumbar_spine"]],
  ["I'll send you off for a chest x-ray.", ["xray:chest"], ["xray:chest"]],
  // A consent tag / a question of its own after the order clause.
  ["Let's do an x-ray, is that okay?", ["xray"], ["xray"]],
  ["Let's do an x-ray, okay?", ["xray"], ["xray"]],
  ["I'll order an ECG, is that alright with you?", ["ecg"], ["ecg"]],
  ["We'll get some bloods, does that sound okay?", ["labs"], ["labs"]],
  ["I'd like to do an ECG, would that be okay?", ["ecg"], []],
  ["We'll do an ECG, when did the pain start?", ["ecg"], ["ecg"]],
  // A retraction two sentences later, or after a question, answers something else.
  ["Let's do bloods. Any family history? Never mind, you told me.", ["labs"], ["labs"]],
  ["Let's get an ECG. Is the pain there right now or not? Now tell me about your breathing.", ["ecg"], ["ecg"]],
  ["Let's do an MRI. Any metal in your body? No? Wait, no pacemaker either?", ["mri"], ["mri"]],
  ["I'll order an x-ray. Have you taken painkillers? Not yet?", ["xray"], ["xray"]],
  ["We'll do an ECG, when did the pain start? Not yet?", ["ecg"], ["ecg"]],
  // CXR / chest film name the chest X-ray.
  ["I'll order a CXR.", ["xray:chest"], ["xray:chest"]],
  ["Let's do a chest film.", ["xray:chest"], ["xray:chest"]],
  // Handling words that stay orders.
  ["Let's get an x-ray done.", ["xray"], ["xray"]],
  ["Let's get some bloods taken.", ["labs"], ["labs"]],
];

