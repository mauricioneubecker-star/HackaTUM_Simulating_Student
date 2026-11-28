import type { SpeakerContext } from "@vip/shared";

/** Hand-built contexts of the angina case (cases/angina-stable-001.case.json); no truth, no diagnosis. */
const negatives = ["no fever", "no cough", "no leg swelling", "no palpitations", "no fainting", "no heartburn"];

const downplayerBase: Omit<SpeakerContext, "isOpening" | "history" | "factsNow" | "factsSaid" | "iceNow" | "iceSaid" | "deflections" | "affect" | "rapport"> = {
  person: {
    name: "Frank Miller",
    age: 58,
    sex: "male",
    biography: "Truck dispatcher at a depot. Married to Petra for 30 years; daughter's wedding in May. Football fan, keeps an allotment garden.",
  },
  styleRules: ["Keep answers short.", "Play symptoms down at first."],
  rules: {
    do: ["play symptoms down at first", "make a small joke to deflect when worried"],
    never: ["admit being scared before trust is built"],
  },
  maxSentences: 2,
  allowedTags: ["sighs", "hesitates", "laughs", "clears_throat"],
  mood: "calm on the surface, slightly annoyed to be here, secretly worried",
  opener: "Morning. Honestly, it's probably nothing. My wife made me come.",
  negatives,
};

const worrierBase: typeof downplayerBase = {
  person: {
    name: "Linda Hoffmann",
    age: 61,
    sex: "female",
    biography: "Primary school secretary, widowed for two years, lives alone with a cat called Mimi. Two grown sons, one lives abroad.",
  },
  styleRules: ["Voice worries openly.", "Talk a little too much."],
  rules: { do: ["ask whether it is something serious", "apologise for taking up time"], never: [] },
  maxSentences: 4,
  allowedTags: ["sighs", "hesitates", "voice_shaky", "laughs_nervously", "breath"],
  mood: "anxious, a bit breathless from rushing, eager to be reassured",
  opener: "Hello, thank you for seeing me. I'm sorry, I've been so worried about this chest thing.",
  negatives,
};

/** P-downplayer, turn 0. */
export const downplayerOpening: SpeakerContext = {
  ...downplayerBase,
  affect: { label: "concerned", intensity: 0.17, anxiety: 0.35, embarrassment: 0 },
  rapport: 0.35,
  isOpening: true,
  history: [],
  factsNow: [],
  factsSaid: [],
  iceNow: [],
  iceSaid: [],
  deflections: [],
};

/** P-downplayer, mid-interview: the student asks about alcohol (an unresolved lie: `say` is the stated wording only). */
export const downplayerMidTurn: SpeakerContext = {
  ...downplayerBase,
  affect: { label: "concerned", intensity: 0.2, anxiety: 0.4, embarrassment: 0 },
  rapport: 0.4,
  isOpening: false,
  studentUtterance: "And how much do you drink?",
  history: [
    { role: "patient", text: "Morning. Honestly, it's probably nothing. My wife made me come.", turn: 0 },
    { role: "student", text: "Do you smoke?", turn: 1 },
    { role: "patient", text: "Now and then.", turn: 1 },
  ],
  factsNow: [{ id: "F-alcohol", say: "Just a glass at the weekend.", cue: "casual, a bit defensive" }],
  factsSaid: [{ id: "F-smoking", say: "Now and then." }],
  iceNow: [],
  iceSaid: [],
  deflections: [{ topic: "sexual_history", reason: "rapport_too_low" }],
  direction: { intent: "minimise", note: "shrug it off with a small joke" },
};

/** P-worrier, turn 0. */
export const worrierOpening: SpeakerContext = {
  ...worrierBase,
  affect: { label: "concerned", intensity: 0.6 },
  rapport: 0.55,
  isOpening: true,
  history: [],
  factsNow: [],
  factsSaid: [],
  iceNow: [{ id: "I-idea", text: "read online it could be the heart and can't stop thinking about it" }],
  iceSaid: [],
  deflections: [],
};

/** P-worrier, mid-interview: asked about breathing. */
export const worrierMidTurn: SpeakerContext = {
  ...worrierBase,
  affect: { label: "concerned", intensity: 0.7 },
  rapport: 0.6,
  isOpening: false,
  studentUtterance: "Do you get short of breath?",
  history: [
    { role: "patient", text: "Hello, thank you for seeing me. I'm sorry, I've been so worried about this chest thing.", turn: 0 },
    { role: "student", text: "What brings you in today?", turn: 1 },
    { role: "patient", text: "It's like a tight band round my chest when I take the stairs.", turn: 1 },
  ],
  factsNow: [{ id: "F-breath", say: "I get a bit out of puff with it, yes." }],
  factsSaid: [{ id: "F-pain", say: "It's like a tight band round my chest when I take the stairs. Goes away if I stand still for a few minutes." }],
  iceNow: [],
  iceSaid: ["read online it could be the heart and can't stop thinking about it"],
  deflections: [{ topic: "cough", reason: "not_in_case" }],
};

/** P-worrier, closing turn with an exit line. */
export const worrierEnding: SpeakerContext = {
  ...worrierMidTurn,
  studentUtterance: "Thank you, that's all.",
  factsNow: [],
  deflections: [],
  end: { exitLine: "Thank you, really. That helps a bit." },
};
