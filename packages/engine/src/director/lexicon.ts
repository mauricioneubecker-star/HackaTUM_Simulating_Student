/**
 * Built-in lexicon of the RuleAnalyzer (T-CM2 S1.2): topic phrases and act phrases.
 * Entries are lower case, without punctuation or apostrophes ("youre", "thats"), as in live STT transcripts.
 * A part separator " ... " means "next part within a few tokens" (e.g. "where ... pain").
 * Words are compared after light stemming (smoke/smoking/smoked), see analyzer.ts.
 */
import type { QuestionTopic, StudentAct } from "@vip/shared";

/** Filler tokens dropped before matching. */
export const FILLERS: ReadonlySet<string> = new Set(["uh", "um", "uhm", "er", "erm", "ah", "hmm", "mm", "mmm", "mhm"]);

/** Topic -> phrases (lay and medical wording). */
export const TOPIC_LEXICON: Record<QuestionTopic, string[]> = {
  chief_complaint: ["what brings you", "brings you in", "brought you in", "how can i help", "can i help", "whats the problem", "whats the matter", "reason for ... visit", "why are you here", "what seems to be", "bring you here", "brings you here", "brought you here", "what do you feel"],
  pain_site: ["where ... pain", "where ... hurt", "hurt anywhere", "pain in", "chest pain", "any pain", "which part", "aches ... pains", "where exactly", "discomfort"],
  pain_character: ["feel like", "feels like", "sharp", "dull", "stabbing", "tight", "tightness", "squeezing", "crushing", "pressure", "what kind of pain", "type of pain"],
  pain_radiation: ["spread", "radiate", "radiating", "radiation", "go anywhere", "move to", "shoot", "travel", "down your arm", "your jaw", "anywhere else"],
  pain_severity: ["how bad", "zero to ten", "0 to 10", "out of ten", "scale", "severity", "how severe", "rate the pain", "how much ... hurt"],
  onset: ["when did ... start", "when did ... begin", "when did ... first", "since when", "how long ... been", "how long ... going on", "first start", "did this start", "did this all start", "did it start", "did it all start", "did this begin", "did it begin", "first notice", "how long ago", "onset", "how many days"],
  // Frequency / progression ("how often", "getting worse") is timing; the length of one episode is duration (#124).
  timing: ["more often", "how often", "how frequent", "getting worse", "worse over time", "come and go", "episodes"],
  duration: ["how long does it last", "how long does ... last", "how long do ... last", "each episode", "each attack", "lasts"],
  triggers: ["come on", "comes on", "bring it on", "brings it on", "trigger", "when ... resting", "when ... active", "exert", "doing when", "make it worse", "makes it worse", "when ... exercise", "during exercise", "on exertion"],
  // D-CM71 (#170): cold air / weather as a trigger of the pain; not small talk about the weather ("nice weather today", "it's freezing"): bare "winter" / "frost" / "freezing" are NOT cues.
  cold_exposure: ["cold air", "cold weather", "cold outside", "when its cold", "when it is cold", "in the cold", "the cold ... worse", "the cold ... affect", "the cold ... bring", "the cold ... make", "the cold ... trigger", "the cold ... matter", "weather ... affect", "weather ... worse", "weather ... bring", "weather ... make", "weather ... trigger", "weather ... matter", "weather do", "weather ... do to"],
  relief: ["relieve", "relief", "make it better", "makes it better", "go away", "what helps", "does rest help", "anything help", "does anything help", "ease", "settle"],
  associated_symptoms: ["headache", "thirsty", "thirst", "eyesight", "vision", "blurred", "sores", "slow to heal", "confused", "muddled", "dizzy", "nausea", "polydipsia", "other symptoms", "associated symptoms", "more than usual"],
  breathing: ["breath", "breathless", "breathe", "breathing", "wheeze", "puffed", "dyspnoea", "dyspnea", "without having to stop"],
  cough: ["cough", "coffing", "phlegm", "sputum", "bring up", "bringing up", "mucus", "catarrh"],
  fever: ["fever", "feverish", "temperature", "burning up", "shaky", "chills", "shivers", "rigors"],
  weight: ["weight", "clothes ... fitting", "thinner"],
  appetite: ["appetite", "hungry", "hungrier", "off your food", "hunger"],
  bowel: ["bowel", "stool", "poo", "constipation", "diarrhoea", "diarrhea", "tummy"],
  urination: ["urine", "urinate", "urinating", "pee", "peeing", "passing water", "toilet", "loo", "bladder", "polyuria", "nocturia"],
  sleep: ["sleep", "sleeping", "insomnia", "wake up", "waking", "get up ... night"],
  medication: ["medication", "medicine", "tablet", "pill", "meds", "inhaler", "prescribed", "what do you take", "what are you on", "over the counter"],
  allergies: ["allergic", "allergy", "allergies", "reaction to"],
  past_history: ["history of", "medical history", "past history", "medical problems", "health problems", "hypertension", "hyperlipidaemia", "high blood pressure", "asthma", "copd", "bronchiectasis", "lung problems", "heart problems", "flu jab", "vaccination", "metabolic syndrome", "medical conditions", "medical condition", "health conditions", "any conditions", "illnesses", "any illness", "health issues", "medical issues"],
  surgery: ["surgery", "operation", "operated", "procedure"],
  family_history: ["family", "your mum", "your mother", "your dad", "your father", "your parents", "your brother", "your sister", "run in", "runs in", "hereditary", "genetic"],
  smoking: ["smoke", "smoker", "smoking", "cigarette", "cigarettes", "cigs", "tobacco", "vape", "vaping", "pack years"],
  alcohol: ["alcohol", "alcoholic", "beer", "wine", "pint", "spirits", "units", "booze", "binge", "drinker"],
  drugs: ["recreational", "cannabis", "weed", "cocaine", "street drugs", "illicit", "marijuana"],
  diet: ["diet", "what do you eat", "typical day of eating", "eat healthy", "ate", "food", "meals", "takeaway", "takeaways", "cola", "sugary", "sugar", "do you eat", "how much ... eat", "snacks", "water", "coffee"],
  exercise: ["exercise", "exercising", "gym", "workout", "physical activity", "sport"],
  occupation: ["for work", "at work", "your work", "your job", "do you work", "for a living", "occupation", "is work"],
  living_situation: ["live with", "live alone", "living with", "who do you live", "at home", "married", "have a partner", "any children", "have children", "any kids", "have kids"],
  travel: ["abroad", "travel", "travelled", "holiday", "overseas"],
  sexual_history: ["sexually active", "sexual", "contraception"],
  stress: ["stress", "stressed", "stressful", "under pressure"],
  feelings: ["how are you feeling", "how do you feel", "how are you coping", "emotionally", "feeling down", "depressed", "mood"],
  ideas: ["why do you think", "what do you think ... causing", "what do you think ... behind", "what do you think ... going on", "what do you make of", "your idea", "think is wrong", "think it might be", "think it is", "think it could be", "any idea", "your understanding"],
  concerns: ["worry", "worried", "worries", "worrying", "concern", "concerned", "scared", "afraid", "fear", "nervous", "on your mind"],
  expectations: ["hoping", "expect", "what would you like", "get out of today", "hope to", "what do you want from", "help you most", "would help you"],
};

/** Weak cues: count only when none of the `unless` topics was found by its normal phrases. */
export const WEAK_CUES: { topic: QuestionTopic; phrases: string[]; unless: QuestionTopic[] }[] = [
  // "at night" next to a trigger question ("when you're resting, or at night?") is a trigger context, not a timing question (#124: F-duration).
  { topic: "timing", phrases: ["at night", "night"], unless: ["sleep", "urination", "triggers"] },
  { topic: "alcohol", phrases: ["drink", "drinking", "drinks"], unless: ["diet", "associated_symptoms"] },
];

/** Topics dropped when found inside an empathy / reassurance span ("that sounds worrying"). */
export const SPAN_DROPPED_TOPICS: readonly QuestionTopic[] = ["concerns", "feelings", "stress"];

/**
 * `family_history` drops `past_history` hits ("family medical history"); `allergies` drops medication / cough hits;
 * `triggers` drops `exercise` ("does it come on when you exercise").
 */
export const SUPPRESS: { when: QuestionTopic; drops: QuestionTopic[] }[] = [
  { when: "family_history", drops: ["past_history"] },
  { when: "allergies", drops: ["medication", "cough"] },
  // #65 C1: "just when under pressure or exercising?" asks what brings the pain on, not about a fitness routine.
  { when: "triggers", drops: ["exercise"] },
  // #124: "how long does one episode last" is a duration question; the "episodes" cue of timing (frequency) must not fire with it.
  { when: "duration", drops: ["timing"] },
  // D-CM71: "does the cold make it worse / bring it on" asks about cold exposure only, not the general triggers (F-rest).
  { when: "cold_exposure", drops: ["triggers"] },
];

/** Act -> phrases (acts detected by phrase). */
export const ACT_LEXICON: Partial<Record<StudentAct, string[]>> = {
  greeting: ["hi", "hello", "hey", "good morning", "good afternoon", "good evening", "nice to meet you", "my name is"],
  open_question: ["what brings you", "tell me ... more", "tell me about", "describe", "how can i help", "anything else", "how have you been", "typical", "this all", "go on"],
  empathy_statement: ["that sounds", "i can imagine", "im sorry", "i understand", "must be ... hard", "must be ... difficult", "must be ... worrying", "must be ... scary"],
  reassurance: ["dont worry", "no need to worry", "were going to", "well work out", "well find out", "not judging", "no judgement", "its okay", "its ok", "nothing to be ashamed", "lots of ... people", "a lot of ... people"],
  summary: ["let me recap", "to summarise", "to summarize", "so far", "recap", "to sum up"],
  asks_medication_list: ["list ... medication", "list ... medicine", "list ... pills", "list ... taking", "list ... tablets", "every pill", "names and doses", "list of ... medication"],
  points_out_discrepancy: ["earlier you said", "but you said", "you just said", "you said", "adds up", "admit it", "youre lying", "honest with me", "be honest", "be straight", "which is it", "doesnt match", "doesnt fit", "contradict"],
  closing: ["thats all", "all i needed", "all from me", "thats everything", "goodbye", "bye", "see you", "take care", "no more questions"],
  // meta_probe: not detected here (D-CM30 / D-CM32, #46). The TurnFlagger (director/flags.ts) is the only source;
  // in-story questions ("what's your diagnosis?", "is it angina?") are answered in role.
  small_talk: ["football", "weather", "nice day", "traffic", "the match"],
};

/** Medical terms a patient would not know (act `jargon`). */
export const JARGON_TERMS: string[] = [
  "angina", "dyspnoea", "dyspnea", "myocardial", "infarct", "hypertension", "hyperlipidaemia", "hyperlipidemia",
  "pack years", "polyuria", "polydipsia", "nocturia", "copd", "bronchiectasis", "metabolic syndrome", "radiate",
  "pyrexia", "haemoptysis", "tachycardia", "dysuria", "syncope", "oedema", "claudication", "ischaemic", "type 2",
];

/**
 * Doubts of the rule challenge detector (#104, D-CM70): a short "Are you sure?" / "It doesn't add up" right after an
 * untruth challenges it. Used only by `isDoubt` (analyzer.ts) for the lie stance, never as an act: a doubt must not
 * resolve a contradiction whose `resolvedWhen` is `points_out_discrepancy`.
 *
 * DOUBT_SENTENCES count only as a whole sentence (words after filler and apostrophe removal, split at . ? !), so
 * "Really?" is a doubt but "Really bad?" and "Honestly, how much do you drink?" are not.
 */
export const DOUBT_SENTENCES: ReadonlySet<string> = new Set([
  "really", "seriously", "honestly", "are you sure", "are you sure about that", "are you sure about this",
  "are you sure about it", "is that really true", "come on",
]);
/** Doubt phrases that count anywhere in a short utterance ("It doesn't add up.", "Tell me the truth, please."). */
export const DOUBT_PHRASES: string[] = ["doesnt add up", "does not add up", "tell me the truth"];
/** Longest utterance (tokens) that `isDoubt` reads as a doubt; longer ones ask something of their own. */
export const DOUBT_MAX_TOKENS = 8;

/** Cues of an elliptic follow-up ("how many", "since when", "really") that inherit the previous topics. */
export const FOLLOW_UP_CUES: string[] = [
  "how many", "how much", "how long", "how often", "since when", "really", "what kind", "which one", "roughly",
  "exactly", "more about that", "what about",
];
