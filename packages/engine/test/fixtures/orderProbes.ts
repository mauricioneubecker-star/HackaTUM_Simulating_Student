/**
 * T-LM13 review rounds 1 and 2: utterances that wrongly placed a diagnostic order before the fix (questions, history
 * talk, reading an existing test, conditionals, reported speech; round 2: a choice of tests, a retraction, a deferral, a
 * feasibility question, a record "from your GP", an attribute "MRI study", "but not today"). Shared by the matcher unit tests and the Encounter tests;
 * each must order nothing, in either matcher mode and on either Director path.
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
];

