/**
 * T-LM13 review round 1: utterances that wrongly placed a diagnostic order before the fix (questions, history talk,
 * reading an existing test, conditionals, reported speech). Shared by the matcher unit tests and the Encounter tests;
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
];

