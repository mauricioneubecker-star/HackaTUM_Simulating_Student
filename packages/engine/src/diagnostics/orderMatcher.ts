/**
 * #135 follow-up (T-LM13, D-LM4 "matcher at Encounter level"): a deterministic reader of clear diagnostic order intents
 * in the student's utterance. Pure, no state, never throws. Used by the Director step (`engine/director.ts`).
 *
 * Priority: no false order beats catching every phrasing (a false order interrupts the interview with "Okay, doctor."
 * instead of an answer). So the matcher reads only a declarative or proposal form with an order verb right before the
 * test word, and nothing in a question (unless it starts with a proposal: "can we / could I / shall we get", "how
 * about getting", "why don't we"), in a sentence about a past test or a result, in a conditional ("if it gets worse"),
 * in reported speech ("your GP said") or under a negation. Review round 2 adds: a choice of tests ("an X-ray or an
 * MRI") orders neither; a retraction later in the turn ("never mind", "forget it", "just kidding", "actually no", "not
 * today") cancels the orders before it; a deferral after the test word ("when ...", "once ...", "next time", "later",
 * "eventually", "in a few weeks") is no order; neither is a record ("the X-ray from your GP"), an attribute ("an MRI
 * study", "the X-ray department"), a proposal question that asks whether a test is possible ("Can we do an MRI with
 * your pacemaker?") or a "but not today" clause right after the order. Review round 3: talk about an existing study is
 * no order: "get the MRI back", a handling participle ("the X-ray reviewed / checked / read / looked at"), "to / past /
 * by" + a person or department ("run the bloods by my consultant"), a reading noun ("the ECG interpretation"); "send"
 * orders only as "send you (off) for"; in `explicit` mode a definite or possessive determiner before the test ("let's
 * do the X-ray") leaves the call to the brain. A "?" that belongs only to a later consent tag or question clause ("Let's
 * do an X-ray, is that okay?", "We'll do an ECG, when did the pain start?") keeps the order clause; a retraction
 * cancels only orders in its own sentence or the one directly before, with no question between. "CXR" / "chest film"
 * name the chest X-ray.
 *
 * Known misses (documented, the safe side; the brain still reads them on its own): "Let's do a physical exam first,
 * then maybe an x-ray." (no trigger before the X-ray), "Let's do an ECG now and bloods next week." (the deferral
 * covers the whole clause), "Let's do an X-ray when you're ready." (any "when" defers), "Let's not do an X-ray, instead
 * let's do an MRI." (a bare "instead" is a negation); round 3: "Let's get some x-ray images of your knee." ("images"
 * reads as an existing study), "Let's do an x-ray, any pain there?" (a later clause opening with "any" is no question
 * clause), "I'll order your bloods now." (a possessive is no order-verb filler), "Let's do an ECG. Not now?" (any
 * retraction phrase in the next sentence cancels), "Let's get the bloods to the lab." ("to the lab" hands a study on).
 *
 *  - {@link matchOrders}: "let's do a chest X-ray", "I'll order an ECG", "get some bloods" -> orders. Two modes:
 *    `full` (every known phrasing; used when the brain produced no decision: fallback, error, timeout, rules mode) and
 *    `explicit` (only a clause that starts with an explicit order trigger: let's / I'll / I will / we'll / I'm going to
 *    / let me order|arrange (or do|get|run|take|draw with no "the / your" before the test) / can|could|shall
 *    we|I get|do|order / how about we do|getting / why don't we, and no definite or possessive determiner right before
 *    the test word ("let's do the X-ray" is the brain's call); used on the
 *    brain path, where it may add an order the brain missed but never overrides the brain's "no order" on other talk);
 *  - {@link bodyPartAnswer}: a short answer that is only a body part ("The chest.", "my leg"), read only right after
 *    the patient asked back "An X-ray of what?";
 *  - {@link reconcileOrderRegions}: the region guard for the brain's own orders: a region is kept only when the
 *    utterance names it (or answers the pending ask-back), so an X-ray without a body part gets the ask-back instead
 *    of an invented "chest".
 *
 * An order's `evidence` is narrow: the order verb, the test word and the body part next to it ("do a chest X-ray"),
 * never the words before the trigger, so the rest of the sentence still counts as a question.
 *
 * Region words: chest / lungs / thorax -> chest; head / skull / brain -> head; hand / wrist / fingers -> hand; knee ->
 * knee; lower back / lumbar spine / lumbar / spine / back -> lumbar_spine (a bare "back" only after a determiner, a
 * preposition or "and / or", or opening its sentence: "get the MRI back" names no body part); any other body part
 * (leg, shoulder, foot, ...) -> `regionUnknown` (a body part was named that no `ImagingRegion` covers, so nobody asks
 * back). "CXR" / "chest film" imply the chest unless a body part stands next to them.
 */
import type { BrainOrder, DiagnosticMethod, ImagingRegion } from "@vip/shared";

/** The imaging methods (the only ones a region or an ask-back applies to). */
export type ImagingMethod = Extract<DiagnosticMethod, "xray" | "mri">;

/**
 * Which phrasings {@link matchOrders} reads: `full` = all of them (brain failed or rules mode), `explicit` = only a
 * clause that starts with an explicit order trigger (brain path, next to a valid brain decision).
 */
export type MatchMode = "full" | "explicit";

/** One order read from the utterance; `evidence` is the original words (order verb to test / body part). */
export interface MatchedOrder extends BrainOrder {
  /** Character range of `evidence` in the utterance. */
  start: number;
  end: number;
}

/** Event prefix of an order the matcher added (`order_fallback:<method>[:<region>|:other]`). */
export const ORDER_FALLBACK_EVENT = "order_fallback:";
/** Event prefix of a brain order whose region the utterance does not name (`order_region_dropped:<method>:<region>`). */
export const ORDER_REGION_DROPPED_EVENT = "order_region_dropped:";
/**
 * Event prefix of a brain order whose region was taken from the utterance (`order_region_set:<method>:<region|other>`;
 * `other` = a body part no `ImagingRegion` covers, the order is marked `regionUnknown`).
 */
export const ORDER_REGION_SET_EVENT = "order_region_set:";

/** Max orders read from one utterance (same cap as the order guard). */
const MAX_MATCHED = 4;
/** Max filler words between an order verb and its test word ("do a quick full blood count"). */
const MAX_VERB_GAP = 5;
/** Max link words between two chained tests ("an ECG and also an X-ray"). */
const MAX_CHAIN_GAP = 4;
/** Max tokens of a body-part answer ("it's the lower back please, doctor"). */
const MAX_ANSWER_TOKENS = 8;

/** One word of the utterance. */
interface Tok {
  /** Lower case, typographic apostrophes as `'`. */
  w: string;
  start: number;
  end: number;
  /** Sentence index (split at . ? ! ;). */
  sentence: number;
  /** Clause index (sentence split further at , : and before "but"). */
  clause: number;
}

/**
 * Split an utterance into words with their sentence and clause.
 * @param text The utterance.
 * @returns The words in order.
 */
function tokenize(text: string): Tok[] {
  const out: Tok[] = [];
  let sentence = 0;
  let clause = 0;
  let last = 0;
  for (const m of text.matchAll(/[\p{L}\p{N}]+(?:['’ʼ][\p{L}]+)*/gu)) {
    const gap = text.slice(last, m.index);
    if (out.length && /[.?!;]/.test(gap)) {
      sentence += 1;
      clause += 1;
    } else if (out.length && /[,:]/.test(gap)) clause += 1;
    const w = m[0].toLowerCase().replace(/[’ʼ]/g, "'");
    if (out.length && (w === "but" || w === "however")) clause += 1;
    out.push({ w, start: m.index, end: m.index + m[0].length, sentence, clause });
    last = m.index + m[0].length;
  }
  return out;
}

/**
 * Test words (longest first), the method they name and, for a few, the region they imply ("CXR", "chest film" ->
 * the chest X-ray).
 */
const TEST_PATTERNS: readonly (readonly [readonly string[], DiagnosticMethod, ImagingRegion?])[] = [
  [["full", "blood", "count"], "labs"],
  [["chest", "film"], "xray", "chest"],
  [["chest", "films"], "xray", "chest"],
  [["complete", "blood", "count"], "labs"],
  [["m", "r", "i"], "mri"],
  [["e", "c", "g"], "ecg"],
  [["e", "k", "g"], "ecg"],
  [["x", "ray"], "xray"],
  [["x", "rays"], "xray"],
  [["mr", "scan"], "mri"],
  [["mri", "scan"], "mri"],
  [["magnetic", "resonance"], "mri"],
  [["blood", "count"], "labs"],
  [["blood", "counts"], "labs"],
  [["blood", "test"], "labs"],
  [["blood", "tests"], "labs"],
  [["blood", "work"], "labs"],
  [["blood", "panel"], "labs"],
  [["blood", "sample"], "labs"],
  [["blood", "samples"], "labs"],
  [["lab", "work"], "labs"],
  [["lab", "tests"], "labs"],
  [["lab", "test"], "labs"],
  [["xray"], "xray"],
  [["xrays"], "xray"],
  [["cxr"], "xray", "chest"],
  [["cxrs"], "xray", "chest"],
  [["radiograph"], "xray"],
  [["radiographs"], "xray"],
  [["mri"], "mri"],
  [["mris"], "mri"],
  [["mrt"], "mri"],
  [["ecg"], "ecg"],
  [["ecgs"], "ecg"],
  [["ekg"], "ecg"],
  [["electrocardiogram"], "ecg"],
  [["bloodwork"], "labs"],
  [["bloods"], "labs"],
  [["labs"], "labs"],
  [["fbc"], "labs"],
  [["cbc"], "labs"],
];

/** Body words (longest first): an `ImagingRegion`, or `null` for a body part no region covers. */
const BODY_PATTERNS: readonly (readonly [readonly string[], ImagingRegion | null])[] = [
  [["lumbar", "spine"], "lumbar_spine"],
  [["lower", "back"], "lumbar_spine"],
  [["low", "back"], "lumbar_spine"],
  [["upper", "back"], null],
  [["cervical", "spine"], null],
  [["thoracic", "spine"], null],
  ...(["chest", "lungs", "lung", "thorax"] as const).map((w) => [[w], "chest"] as const),
  ...(["head", "skull", "brain"] as const).map((w) => [[w], "head"] as const),
  ...(["hand", "hands", "wrist", "wrists", "finger", "fingers"] as const).map((w) => [[w], "hand"] as const),
  ...(["knee", "knees"] as const).map((w) => [[w], "knee"] as const),
  ...(["lumbar", "spine", "back"] as const).map((w) => [[w], "lumbar_spine"] as const),
  ...[
    "leg", "legs", "shoulder", "shoulders", "foot", "feet", "arm", "arms", "hip", "hips", "neck", "ankle", "ankles",
    "elbow", "elbows", "abdomen", "belly", "stomach", "tummy", "pelvis", "thigh", "thighs", "shin", "shins", "toe", "toes",
    "jaw", "face", "sinus", "sinuses", "heart", "kidney", "kidneys", "liver", "rib", "ribs", "collarbone", "forearm",
    "heel", "calf", "thumb", "nose", "teeth", "tooth", "bowel", "gut", "bladder", "breast", "breasts",
  ].map((w) => [[w], null] as const),
];

/** Spoken fillers that may stand anywhere around a body part ("an X-ray, um, of your chest"). */
const SPEECH_FILLERS: ReadonlySet<string> = new Set(["um", "uh", "er", "erm", "hmm", "like"]);
/** Words between a test word and its body part ("an X-ray of your left knee"). */
const BODY_FILLERS: ReadonlySet<string> = new Set([
  "a", "an", "the", "your", "my", "his", "her", "their", "both", "left", "right", "this", "that", "whole", "quick",
  "plain", "simple", "new", "full", ...SPEECH_FILLERS,
]);
/** Prepositions that open a body part after the test word. */
const BODY_PREPOSITIONS: ReadonlySet<string> = new Set(["of", "on", "for", "from", "at"]);

/** Order verbs whose test word may follow over the {@link STRONG_GAP} fillers ("let's do the full blood count"). */
const STRONG_VERBS: ReadonlySet<string> = new Set([
  "do", "get", "order", "arrange", "run", "book", "schedule", "organise", "organize", "request", "perform", "obtain",
  "grab", "draw", "repeat", "redo", "send", "refer",
]);
/**
 * Verbs that order only with the test word right after (over {@link WEAK_GAP}): "let's take an X-ray", but "let me take
 * your blood pressure" / "can I have a look at your X-ray" order nothing. Reading verbs (check, go, look) are no order
 * verbs at all.
 */
const WEAK_VERBS: ReadonlySet<string> = new Set([
  "take", "have", "start", "begin", "proceed", "try", "add", "include", "use", "make", "set", "finish", "end", "wrap",
  "round",
]);
/** -ing forms after "I'm" / "we're" / "how about" ("I'm ordering an ECG", "how about getting some bloods"). */
const ING_VERBS: ReadonlySet<string> = new Set([
  "doing", "getting", "ordering", "arranging", "running", "booking", "scheduling", "organising", "organizing",
  "requesting", "sending",
]);
/** Verbs after "can / could / shall we|I" (a proposal, also as a question). */
const PROPOSAL_VERBS: ReadonlySet<string> = new Set([
  "get", "do", "order", "arrange", "run", "book", "schedule", "request", "organise", "organize",
]);
/**
 * Verbs after "let me" in `explicit` mode: "order / arrange" over the usual fillers, "do / get / run / take / draw"
 * only over {@link LET_ME_GAP} ("let me do an ECG", but not "let me get your X-ray" / "let me get the X-ray").
 */
const LET_ME_VERBS: ReadonlySet<string> = new Set(["order", "arrange", "do", "get", "run", "take", "draw"]);
/** "let me" verbs that read only over {@link LET_ME_GAP} (in both modes). */
const LET_ME_NARROW: ReadonlySet<string> = new Set(["do", "get", "run", "take", "draw"]);
/** Words between "let me do / get / run / take" and the test word: no "the", "your", "it" (an existing record). */
const LET_ME_GAP: ReadonlySet<string> = new Set([
  "a", "an", "some", "another", "quick", "new", "plain", "simple", "full", "urgent", "routine", "basic", "standard",
  "couple", "of", "also", "just", "quickly", "now", ...SPEECH_FILLERS,
]);
/** Participles after "I've / we've / I have" in `full` mode ("I've ordered an X-ray"). */
const DONE_VERBS: ReadonlySet<string> = new Set([
  "ordered", "arranged", "booked", "requested", "scheduled", "organised", "organized",
]);
/** Words between a strong verb and the test word ("get you a quick full blood count"). */
const STRONG_GAP: ReadonlySet<string> = new Set([
  "a", "an", "the", "some", "another", "quick", "new", "plain", "simple", "full", "urgent", "routine", "basic",
  "standard", "both", "two", "couple", "of", "you", "me", "us", "also", "just", "quickly", "now", "then", "up", "for",
  "with", "ahead", "off", "it", "left", "right", "in", ...SPEECH_FILLERS,
]);
/** Words between a weak verb and the test word ("finish it off with a blood count"). */
const WEAK_GAP: ReadonlySet<string> = new Set([
  "a", "an", "some", "another", "quick", "new", "with", "it", "off", "up", "ahead", "also", "just", ...SPEECH_FILLERS,
]);
/** Words between two chained tests ("an ECG and also an X-ray"); never "or" (a choice is no order). */
const CHAIN_GAP: ReadonlySet<string> = new Set([
  "and", "plus", "also", "then", "maybe", "a", "an", "the", "some", "quick", "another", "as", "well", ...SPEECH_FILLERS,
]);
/** Words between "or" and the second test of a choice ("an X-ray or maybe an MRI", "an X-ray, or rather an MRI"). */
const OR_GAP: ReadonlySet<string> = new Set([
  ...CHAIN_GAP, "perhaps", "possibly", "even", "rather", "alternatively", "else", "just", "probably", "instead",
]);
/** Words that may stand between a trigger and its verb ("let's also quickly do", "let's go ahead and do"). */
const ADVERBS: ReadonlySet<string> = new Set([
  "also", "then", "just", "quickly", "now", "first", "maybe", "probably", "definitely", "go", "ahead", "and",
  "actually", "really", "please", "perhaps", "still", "straight", "away", "immediately", "right", "quick", "better",
  "additionally", "next", "today", "soon",
]);
/** Words that may open a sentence or clause before a trigger ("Okay, so let's ...", "Hi, can we ..."). */
const OPENERS: ReadonlySet<string> = new Set([
  "so", "ok", "okay", "alright", "right", "then", "and", "also", "maybe", "please", "now", "well", "hi", "hello",
  "hey", "good", "first", "next", "lastly", "finally", "um", "uh", "er", "erm", "hmm", "oh", "ah", "yes", "yeah",
  "great", "perfect", "fine", "thanks", "thank", "just", "perhaps", "additionally", "doctor", "but",
]);
/** Imperative verbs at the start of a clause ("Get a chest X-ray."), `full` mode only. */
const IMPERATIVE_VERBS: ReadonlySet<string> = new Set([
  "get", "do", "order", "arrange", "book", "schedule", "run", "take", "send", "request", "organise", "organize",
]);

/** A subject right after an auxiliary makes it a question ("do you", "are your", "is the", "is there"). */
const QUESTION_SUBJECTS: ReadonlySet<string> = new Set([
  "you", "they", "we", "i", "he", "she", "it", "anyone", "someone", "ya", "your", "the", "there", "that", "this",
]);
/** A pronoun right after a clause-initial imperative verb makes it a question ("Do you know what an MRI is?"). */
const IMPERATIVE_BLOCKERS: ReadonlySet<string> = new Set(["you", "they", "we", "i", "he", "she", "it", "anyone", "ya"]);
/** Auxiliaries that open a question when a subject follows ("do you", "are you", "have they"). */
const QUESTION_AUX: ReadonlySet<string> = new Set([
  "do", "does", "did", "are", "is", "am", "was", "were", "have", "has", "had", "will", "would", "should", "can",
  "could", "shall", "may", "might", "don't", "dont", "didn't", "didnt", "doesn't", "doesnt", "isn't", "isnt",
  "aren't", "won't", "wont", "haven't", "hasn't",
]);
/** Question words; "why don't we" / "why not" and "how about" are proposals, not questions. */
const WH_WORDS: ReadonlySet<string> = new Set(["who", "whom", "whose", "what", "when", "where", "which", "why", "how"]);

/** One order trigger: words, the verbs it takes, whether `explicit` mode reads it, whether it is a proposal. */
interface TriggerDef {
  seq: readonly string[];
  /** `any` = strong + weak verbs; `proposal` = {@link PROPOSAL_VERBS}; `ing` = {@link ING_VERBS}. */
  verbs: "any" | "proposal" | "ing";
  explicit: boolean;
  /** A proposal may start a question ("Can we get an ECG?"). */
  proposal?: boolean;
  /** `done` = {@link DONE_VERBS} ("I've ordered"). */
  done?: boolean;
}

/**
 * Triggers followed by an order verb (after adverbs). All are tried at a position; the first one with a verb wins.
 * "let me" is special-cased in `explicit` mode (only "let me order / arrange").
 */
const VERB_TRIGGERS: readonly TriggerDef[] = [
  ...[
    ["i", "am", "going", "to"], ["we", "are", "going", "to"], ["i'm", "going", "to"], ["im", "going", "to"],
    ["we're", "going", "to"], ["i'm", "gonna"], ["im", "gonna"], ["we're", "gonna"],
    ["we'll", "need", "to"], ["we", "will", "need", "to"], ["i'll", "need", "to"], ["i", "will", "need", "to"],
    ["i", "will"], ["we", "will"], ["i", "shall"], ["we", "shall"], ["i'll"], ["we'll"], ["ill"],
    ["let", "us"], ["let's"], ["lets"], ["let", "me"],
  ].map((seq): TriggerDef => ({ seq, verbs: "any", explicit: true })),
  ...[["why", "don't", "we"], ["why", "dont", "we"], ["how", "about", "we"]].map(
    (seq): TriggerDef => ({ seq, verbs: "any", explicit: true, proposal: true }),
  ),
  ...[["can", "we"], ["could", "we"], ["shall", "we"], ["can", "i"], ["could", "i"]].map(
    (seq): TriggerDef => ({ seq, verbs: "proposal", explicit: true, proposal: true }),
  ),
  { seq: ["how", "about"], verbs: "ing", explicit: true, proposal: true },
  ...[
    ["i", "would", "like", "to"], ["we", "would", "like", "to"], ["i'd", "like", "to"], ["id", "like", "to"],
    ["we'd", "like", "to"], ["i", "want", "to"], ["we", "want", "to"], ["i", "need", "to"], ["we", "need", "to"],
    ["we", "have", "to"], ["we", "should"], ["we", "must"],
  ].map((seq): TriggerDef => ({ seq, verbs: "any", explicit: false })),
  ...[["i", "am"], ["we", "are"], ["i'm"], ["im"], ["we're"]].map((seq): TriggerDef => ({ seq, verbs: "ing", explicit: false })),
  ...[["i've"], ["ive"], ["we've"], ["i", "have"], ["we", "have"]].map(
    (seq): TriggerDef => ({ seq, verbs: "any", explicit: false, done: true }),
  ),
];
/** `full` mode: triggers that order on their own at a clause start ("You need an X-ray.", "I'd like an ECG."). */
const DIRECT_TRIGGERS: readonly (readonly string[])[] = [
  ["you", "will", "need"], ["you'll", "need"], ["you", "need"], ["we", "need"], ["we'll", "need"], ["we", "will", "need"],
  ["i'll", "need"], ["i", "will", "need"], ["i'd", "like"], ["i", "would", "like"], ["we'd", "like"], ["i", "want"],
  ["we", "want"],
];

/** Negations that cancel an order in their clause ("let's not do an MRI", "I don't think we need an X-ray"). */
const NEGATIONS: ReadonlySet<string> = new Set([
  "not", "don't", "dont", "never", "won't", "wont", "no", "without", "shouldn't", "shouldnt", "needn't", "can't",
  "cant", "cannot", "didn't", "didnt", "doesn't", "doesnt", "isn't", "isnt", "aren't", "skip", "avoid", "nor",
  "neither", "instead", "rather", "unnecessary",
]);
/** Words that make a clause about a past test or a result, never an order ("any X-ray before?", "the old X-rays"). */
const PAST_MARKERS: ReadonlySet<string> = new Set([
  "ever", "had", "did", "was", "were", "last", "previous", "previously", "old", "earlier", "results", "result",
  "report", "reports", "ago", "showed",
]);
/** "have you", "did they" ...: a question about something done before. */
const PAST_AUX: ReadonlySet<string> = new Set(["have", "has", "had", "did"]);
const PAST_SUBJECTS: ReadonlySet<string> = new Set(["you", "they", "anyone", "someone", "he", "she", "your", "we"]);
/** Reported speech or worry before the trigger ("your GP said you need an MRI", "I'm worried we'll need an MRI"). */
const REPORTED: ReadonlySet<string> = new Set([
  "said", "says", "told", "tells", "suggested", "suggests", "recommended", "recommends", "mentioned", "wanted", "wants",
  "asked", "worried", "afraid", "scared", "concerned", "wondering", "wonder",
]);
/** Words that make a sentence conditional ("if it gets worse", "unless", "in case", "whether"). */
const CONDITIONALS: ReadonlySet<string> = new Set(["if", "unless", "whether"]);
/** Polite "if" endings that keep an order ("let's do an X-ray, if that's okay"); `*` = ok / okay / alright / fine. */
const POLITE_IF: readonly (readonly string[])[] = [
  ["that's", "*"], ["thats", "*"], ["that", "is", "*"], ["it's", "*"], ["its", "*"], ["it", "is", "*"],
  ["you're", "*"], ["youre", "*"], ["you", "are", "*"], ["that", "works"], ["you", "don't", "mind"],
  ["you", "dont", "mind"], ["you", "agree"], ["possible"],
];
const POLITE_WORDS: ReadonlySet<string> = new Set(["ok", "okay", "alright", "fine", "good"]);
/**
 * Words after the test word that put the order off to later ("when you're feeling better", "once the swelling goes
 * down", "eventually"); {@link DEFER_PAIRS} for two-word ones ("next time", "some day").
 */
const DEFERRALS: ReadonlySet<string> = new Set([
  "when", "once", "later", "eventually", "someday", "sometime", "tomorrow", "afterwards", "whenever",
]);
/** First word and the words after it that make a deferral ("next time", "next week", "some point", "another day"). */
const DEFER_PAIRS: ReadonlyMap<string, ReadonlySet<string>> = new Map([
  ["next", new Set(["time", "week", "month", "year", "visit", "appointment", "day", "session", "monday", "friday"])],
  ["another", new Set(["time", "day", "visit", "week"])],
  ["some", new Set(["point", "day", "time", "stage"])],
  ["at", new Set(["some"])],
  ["in", new Set(["future", "the", "a", "two", "three", "few", "six"])],
]);
/** Words after "in a / in two ..." that make it a deferral ("in a few weeks", "in the future"). */
const DEFER_UNITS: ReadonlySet<string> = new Set(["future", "days", "weeks", "months", "years", "week", "month", "year"]);
/**
 * Phrases that take back an order said before them in the same turn ("Let's do an X-ray. Actually, never mind.");
 * an order after the phrase stands.
 */
const RETRACTIONS: readonly (readonly string[])[] = [
  ["never", "mind"], ["nevermind"], ["forget", "it"], ["forget", "that"], ["forget", "about", "it"],
  ["forget", "about", "that"], ["scratch", "that"], ["just", "kidding"], ["just", "joking"], ["only", "joking"],
  ["kidding"], ["cancel", "that"], ["cancel", "it"], ["on", "second", "thought"], ["on", "second", "thoughts"],
  ["actually", "no"], ["no", "wait"], ["wait", "no"], ["not", "today"], ["not", "now"], ["not", "yet"],
  ["not", "right", "now"], ["not", "this", "time"],
  // Owner review after round 3: common spoken self-retractions (a bare "wait" stays out: "Wait here, the nurse ...").
  ["let's", "not"], ["let", "us", "not"], ["maybe", "not"], ["or", "maybe", "not"], ["hold", "on"],
  ["hold", "off"], ["changed", "my", "mind"], ["take", "that", "back"], ["ignore", "that"], ["disregard", "that"],
  ["skip", "it"], ["leave", "it"], ["no", "sorry"], ["sorry", "no"],
];
/** "from" + one of these after the test word: an existing record, not an order ("the X-ray from your GP"). */
const SOURCES: ReadonlySet<string> = new Set([
  "gp", "gps", "gp's", "doctor", "doctors", "doctor's", "hospital", "clinic", "practice", "surgery", "specialist",
  "cardiologist", "physician", "orthopaedist", "orthopedist", "physio", "radiology", "emergency", "er", "last",
  "before", "them", "him", "her", "there", "records", "file", "files", "previous", "other", "home", "abroad",
]);
/** Words between "from" and its source ("from your family doctor", "from the other hospital"). */
const SOURCE_FILLERS: ReadonlySet<string> = new Set(["your", "the", "my", "his", "her", "their", "a", "family", "local", "old"]);
/** Nouns right after a test word that make it an attribute, not a test ("an MRI study", "the X-ray department"). */
const ATTRIBUTIVE: ReadonlySet<string> = new Set([
  "study", "studies", "research", "machine", "machines", "scanner", "scanners", "room", "rooms", "department", "unit",
  "course", "technician", "technicians", "tech", "lecture", "class", "paper", "project", "training", "safety",
  "physics", "place", "center", "centre", "vision", "glasses", "specs",
  // Review round 3: talk about an existing study ("the ECG interpretation", "the X-ray reading").
  "reading", "readings", "interpretation", "interpretations", "findings", "finding", "images", "report", "reports",
  "results", "result",
]);
/**
 * Participles right after the test word that handle an existing study, not order one ("get the X-ray reviewed", "the
 * MRI read by radiology"); "done", "taken", "booked" ... stay orders ("get an X-ray done", "get some bloods taken").
 */
const HANDLED: ReadonlySet<string> = new Set([
  "looked", "checked", "rechecked", "reviewed", "reported", "read", "processed", "seen", "sent", "analysed", "analyzed",
  "interpreted", "examined", "assessed", "evaluated", "viewed", "forwarded", "faxed", "emailed", "discussed",
  "compared", "verified",
]);
/** Words between the test word and a handling word ("get the X-ray quickly reviewed"). */
const HANDLED_SKIP: ReadonlySet<string> = new Set(["quickly", "properly", "carefully", "also", "just", ...SPEECH_FILLERS]);
/** Particles before "to / past / by" + a recipient ("send the X-ray off to radiology"). */
const HANDLED_PARTICLES: ReadonlySet<string> = new Set(["off", "over", "along", "across", "up", "down", "on"]);
/** Prepositions that hand a study to someone ("to the radiologist", "past my colleague", "by my consultant"). */
const HANDED_TO: ReadonlySet<string> = new Set(["to", "past", "by"]);
/** People or departments a study is handed to (after {@link HANDED_TO}). */
const RECIPIENTS: ReadonlySet<string> = new Set([
  "radiologist", "radiologists", "radiology", "radiographer", "radiographers", "colleague", "colleagues", "consultant",
  "consultants", "specialist", "specialists", "lab", "labs", "laboratory", "team", "senior", "seniors", "supervisor",
  "boss", "attending", "registrar", "cardiologist", "cardiology", "pathology", "expert", "experts", "gp", "doctor",
  "doctors", "them", "him", "her",
]);
/** Words between {@link HANDED_TO} and the recipient ("to the radiologist", "past one of my colleagues"). */
const RECIPIENT_FILLERS: ReadonlySet<string> = new Set([
  "the", "a", "an", "my", "your", "our", "his", "her", "their", "one", "of", "senior", "other", "on", "call", "duty",
]);
/** Words after the test word in a proposal question that ask whether it is possible ("Can we do an MRI with your pacemaker?"). */
const FEASIBILITY: ReadonlySet<string> = new Set(["with", "despite", "given", "even", "safely", "considering"]);

/** Words a body-part answer may hold besides the body part ("Um, the lower back, please."). */
const ANSWER_FILLERS: ReadonlySet<string> = new Set([
  ...BODY_FILLERS, ...BODY_PREPOSITIONS,
  "it", "its", "it's", "s", "is", "just", "please", "doctor", "lower", "upper", "one", "um", "uh", "er", "erm", "so",
  "well", "ok", "okay", "yes", "yeah", "sure", "i", "think", "mean", "let's", "lets", "do", "get", "take", "we",
  "will", "we'll", "i'll", "want", "like", "to", "area", "side", "part", "scan", "image", "picture", "sorry", "oh",
  "ah", "hmm", "then", "x", "ray", "xray", "mri", "rays", "an", "would", "be", "great", "thanks", "thank", "you",
  "of", "course", "make", "that", "a",
]);

/**
 * Does a token sequence start at index i?
 * @param toks Words.
 * @param i Start index.
 * @param seq The sequence (`*` = a polite word).
 * @param sentence Sentence it must stay in.
 * @returns True when every word matches and stays in the sentence.
 */
function seqAt(toks: readonly Tok[], i: number, seq: readonly string[], sentence?: number): boolean {
  for (let k = 0; k < seq.length; k += 1) {
    const t = toks[i + k];
    if (!t || (sentence !== undefined && t.sentence !== sentence)) return false;
    if (seq[k] === "*" ? !POLITE_WORDS.has(t.w) : t.w !== seq[k]) return false;
  }
  return true;
}

/**
 * The test named at index i, if any. A bare "blood" is a blood test only right after "take / draw (some)" with nothing
 * but a link word after it ("let's take some blood", "draw blood for the labs"), never "take your blood pressure".
 * @param toks Words.
 * @param i Index.
 * @returns Method, number of words and the implied region (if any), or undefined.
 */
function testAt(
  toks: readonly Tok[],
  i: number,
): { method: DiagnosticMethod; len: number; region?: ImagingRegion } | undefined {
  for (const [seq, method, region] of TEST_PATTERNS) {
    if (seqAt(toks, i, seq, toks[i]?.sentence)) return region ? { method, len: seq.length, region } : { method, len: seq.length };
  }
  const t = toks[i];
  if (t?.w !== "blood") return undefined;
  const same = (k: number): Tok | undefined => (toks[k]?.sentence === t.sentence ? toks[k] : undefined);
  const prev = same(i - 1)?.w ?? "";
  const verb = prev === "some" ? (same(i - 2)?.w ?? "") : prev;
  const next = same(i + 1)?.w;
  if (BLOOD_DRAW_VERBS.has(verb) && (next === undefined || BLOOD_NEXT.has(next))) return { method: "labs", len: 1 };
  return undefined;
}

/** Verbs before a bare "blood" that make it a blood test ("take some blood", "draw blood"). */
const BLOOD_DRAW_VERBS: ReadonlySet<string> = new Set(["take", "draw", "taking", "drawing"]);
/** Words that may follow such a bare "blood" (anything else, like "pressure" or "sugar", is no blood test). */
const BLOOD_NEXT: ReadonlySet<string> = new Set([
  "and", "from", "now", "today", "please", "too", "first", "then", "for", "as", "quickly", "doctor", "okay", "ok", "so",
  "to", "real", "also",
]);

/**
 * Words that may stand right before a bare "back" that names the body part ("of your back", "the back", "chest and
 * back"); anything else ("get the X-ray back", "I'll get back to you") makes it no body part.
 */
const BACK_BEFORE: ReadonlySet<string> = new Set([
  "the", "your", "my", "his", "her", "their", "our", "a", "an", "this", "that", "whole", "entire", "left", "right",
  "middle", "mid", "sore", "bad", "painful", "lower", "low", "upper", "of", "on", "for", "from", "at", "in", "into",
  "across", "over", "and", "or",
]);

/**
 * Is the bare "back" at index i a body part: the first word of its sentence ("Back, please."), or after one of
 * {@link BACK_BEFORE} (over spoken fillers)? Review round 3: "Let's get the MRI back" is no lumbar spine.
 * @param toks Words.
 * @param i Index of "back".
 * @returns True when it names the back.
 */
function backIsBody(toks: readonly Tok[], i: number): boolean {
  const sentence = toks[i]!.sentence;
  let k = i - 1;
  while (k >= 0 && toks[k]!.sentence === sentence && SPEECH_FILLERS.has(toks[k]!.w)) k -= 1;
  return k < 0 || toks[k]!.sentence !== sentence || BACK_BEFORE.has(toks[k]!.w);
}

/**
 * The body part named at index i, if any. "back of your hand" / "back of the knee" names the hand / knee (the whole
 * phrase), not the lumbar spine; a bare "back" only after a preposition, a determiner or a body-part link
 * ({@link backIsBody}).
 * @param toks Words.
 * @param i Index.
 * @returns Region (`null` = a body part no region covers) and number of words, or undefined.
 */
function bodyAt(toks: readonly Tok[], i: number): { region: ImagingRegion | null; len: number } | undefined {
  for (const [seq, region] of BODY_PATTERNS) {
    if (!seqAt(toks, i, seq, toks[i]?.sentence)) continue;
    if (seq.length === 1 && seq[0] === "back") {
      if (!backIsBody(toks, i)) continue;
      const sentence = toks[i]!.sentence;
      let k = i + 1;
      if (toks[k]?.w === "of" && toks[k]!.sentence === sentence) {
        k += 1;
        while (toks[k] && toks[k]!.sentence === sentence && BODY_FILLERS.has(toks[k]!.w)) k += 1;
        const inner = toks[k]?.w === "back" ? undefined : bodyAt(toks, k);
        if (inner) return { region: inner.region, len: k + inner.len - i };
      }
    }
    return { region, len: seq.length };
  }
  return undefined;
}

/**
 * Words that correct the body part just named ("of your chest, uh, I mean knee"); longest first. The body part after
 * them replaces the one before.
 */
const CORRECTIONS: readonly (readonly string[])[] = [
  ["actually", "no"], ["no", "wait"], ["or", "rather"], ["i", "mean"], ["i", "meant"], ["make", "that"], ["make", "it"],
  ["sorry"], ["actually"], ["no"], ["rather"], ["wait"], ["correction"],
];

/** One test word in the utterance with the body parts next to it. */
interface Mention {
  method: DiagnosticMethod;
  /** First word index of a body part right before the test word ("a chest X-ray"), else `at`. */
  head: number;
  /** First and last word index of the test word. */
  at: number;
  last: number;
  /** Last word index including a body part after it ("of your chest"). */
  tail: number;
  regions: ImagingRegion[];
  /** A body part no `ImagingRegion` covers was named next to it. */
  other: boolean;
}

/**
 * Every test word with its body parts: before it ("a chest X-ray") over body fillers, after it ("an X-ray, um, of
 * your left knee and the hand") over spoken fillers, a preposition, body fillers and "and" between body parts. Body
 * parts joined by "or" are a choice: no region (the patient asks back). A spoken self-correction right after the body
 * part ("of your chest, uh, I mean knee", "a chest X-ray, sorry, a knee X-ray") keeps only the corrected one.
 * @param toks Words.
 * @returns Mentions in order.
 */
function mentions(toks: readonly Tok[]): Mention[] {
  const out: Mention[] = [];
  for (let i = 0; i < toks.length; ) {
    const test = testAt(toks, i);
    if (!test) {
      i += 1;
      continue;
    }
    const m: Mention = { method: test.method, head: i, at: i, last: i + test.len - 1, tail: i + test.len - 1, regions: [], other: false };
    let choice = false;
    const add = (region: ImagingRegion | null): void => {
      if (region === null) m.other = true;
      else if (!m.regions.includes(region)) m.regions.push(region);
    };
    // Before: "a chest X-ray", "a lower back MRI" (body words and fillers only, same sentence).
    const sentence = toks[i]!.sentence;
    let k = i - 1;
    while (k >= 0 && toks[k]!.sentence === sentence) {
      const body = BODY_PATTERNS.find(([seq]) => seq.length <= k + 1 && seqAt(toks, k - seq.length + 1, seq, sentence));
      if (body) {
        add(body[1]);
        k -= body[0].length;
        m.head = k + 1;
      } else if (BODY_FILLERS.has(toks[k]!.w)) k -= 1;
      else break;
    }
    // After: "of your chest", "chest", ", um, of the knee and the hand".
    const inSentence = (n: number): boolean => toks[n] !== undefined && toks[n]!.sentence === sentence;
    let j = m.last + 1;
    while (inSentence(j) && SPEECH_FILLERS.has(toks[j]!.w)) j += 1;
    if (inSentence(j) && BODY_PREPOSITIONS.has(toks[j]!.w)) j += 1;
    for (;;) {
      while (inSentence(j) && BODY_FILLERS.has(toks[j]!.w)) j += 1;
      const body = inSentence(j) ? bodyAt(toks, j) : undefined;
      if (!body) break;
      add(body.region);
      m.tail = j + body.len - 1;
      j = m.tail + 1;
      const link = toks[j];
      if (!link || link.sentence !== sentence || (link.w !== "and" && link.w !== "or")) break;
      let n = j + 1;
      while (inSentence(n) && BODY_FILLERS.has(toks[n]!.w)) n += 1;
      if (!inSentence(n) || !bodyAt(toks, n) || testAt(toks, n)) break;
      if (link.w === "or") choice = true;
      j = n;
    }
    // A spoken self-correction of the body part: "of your chest, uh, I mean knee" -> the knee only.
    if (m.regions.length || m.other) {
      for (;;) {
        let c = Math.max(m.tail, m.last) + 1;
        while (inSentence(c) && SPEECH_FILLERS.has(toks[c]!.w)) c += 1;
        const fix = CORRECTIONS.find((seq) => seqAt(toks, c, seq, sentence));
        if (!fix) break;
        c += fix.length;
        while (inSentence(c) && (SPEECH_FILLERS.has(toks[c]!.w) || BODY_FILLERS.has(toks[c]!.w) || BODY_PREPOSITIONS.has(toks[c]!.w))) c += 1;
        const body = inSentence(c) ? bodyAt(toks, c) : undefined;
        if (!body) break;
        m.regions = [];
        m.other = false;
        choice = false;
        add(body.region);
        m.tail = c + body.len - 1;
      }
    }
    if (choice) {
      m.regions = [];
      m.other = false;
    }
    // "a CXR", "a chest film": the chest, unless a body part was named next to it ("a CXR of the knee" -> the knee).
    if (test.region && m.head === m.at && m.tail === m.last) m.regions.push(test.region);
    out.push(m);
    i = Math.max(m.tail, m.last) + 1;
  }
  return out;
}

/**
 * Are all words in [from, to) in the set (and at most `max` of them)?
 * @param toks Words.
 * @param from First index.
 * @param to Index after the last one.
 * @param words Allowed words.
 * @param max Max number of words.
 * @returns True for an empty or all-allowed gap.
 */
function gapOk(toks: readonly Tok[], from: number, to: number, words: ReadonlySet<string>, max: number): boolean {
  if (to - from > max) return false;
  for (let k = from; k < to; k += 1) if (!words.has(toks[k]!.w)) return false;
  return true;
}

/**
 * Only opener words before index p in its clause (or sentence)?
 * @param toks Words.
 * @param p Index.
 * @param scope `clause` or `sentence`.
 * @returns True when p starts the clause / sentence apart from openers ("Okay, so let's").
 */
function startsAt(toks: readonly Tok[], p: number, scope: "clause" | "sentence"): boolean {
  for (let k = p - 1; k >= 0 && toks[k]![scope] === toks[p]![scope]; k -= 1) if (!OPENERS.has(toks[k]!.w)) return false;
  return true;
}

/**
 * Index of the order verb after position i (over adverbs), or -1.
 * @param toks Words.
 * @param i First index to look at.
 * @param ok Accepts a verb.
 * @param sentence Sentence it must stay in.
 * @returns Index of the verb, or -1.
 */
function verbAt(toks: readonly Tok[], i: number, ok: (w: string) => boolean, sentence: number): number {
  for (let k = i; k < toks.length && k < i + 4 && toks[k]!.sentence === sentence; k += 1) {
    const w = toks[k]!.w;
    if (ok(w)) return k;
    if (!ADVERBS.has(w)) return -1;
  }
  return -1;
}

/**
 * Do the words between an order verb and the test word fit that verb ("do a quick", "take an")?
 * @param toks Words.
 * @param verb Index of the verb.
 * @param head First index of the test phrase.
 * @returns True when the gap holds only the verb's fillers.
 */
function verbGapOk(toks: readonly Tok[], verb: number, head: number): boolean {
  if (SEND_VERBS.has(toks[verb]!.w)) return sendGapOk(toks, verb + 1, head);
  const gap = WEAK_VERBS.has(toks[verb]!.w) ? WEAK_GAP : STRONG_GAP;
  return gapOk(toks, verb + 1, head, gap, MAX_VERB_GAP);
}

/** "send" orders only as "send you (off) for an X-ray" (review round 3: "I'll send the X-ray to the radiologist"). */
const SEND_VERBS: ReadonlySet<string> = new Set(["send", "sending"]);
/** Words that may stand between "send you" and "for" ("send you off for", "send you down for"). */
const SEND_PARTICLES: ReadonlySet<string> = new Set(["off", "down", "over", "along"]);
/** Words between "send you (off) for" and the test word ("for a quick", "for some"). */
const SEND_GAP: ReadonlySet<string> = new Set([
  "a", "an", "some", "another", "quick", "new", "plain", "simple", "full", "urgent", "routine", "basic", "standard",
  "couple", "of", ...SPEECH_FILLERS,
]);

/**
 * Do the words between "send" and the test word read "you (off) for (a)"?
 * @param toks Words.
 * @param from Index after "send".
 * @param to First index of the test phrase.
 * @returns True for "send you for an X-ray", false for "send the X-ray".
 */
function sendGapOk(toks: readonly Tok[], from: number, to: number): boolean {
  let k = from;
  if (toks[k]?.w !== "you") return false;
  k += 1;
  if (k < to && SEND_PARTICLES.has(toks[k]!.w)) k += 1;
  if (k >= to || toks[k]!.w !== "for") return false;
  return gapOk(toks, k + 1, to, SEND_GAP, MAX_VERB_GAP);
}

/** An order trigger found for one test word. */
interface Trigger {
  /** First word index of the trigger. */
  start: number;
  /** First word index of the evidence (the order verb, or the trigger's last word without one). */
  evidence: number;
  /** A proposal ("can we", "how about", "why don't we"): may start a question. */
  proposal: boolean;
}

/**
 * The order trigger for one test word: the latest one before it in its sentence whose verb stands right before the
 * test phrase (over fillers only).
 * @param toks Words.
 * @param m The test word.
 * @param mode `full` or `explicit`.
 * @returns The trigger, or undefined.
 */
function triggerFor(toks: readonly Tok[], m: Mention, mode: MatchMode): Trigger | undefined {
  const sentence = toks[m.at]!.sentence;
  for (let p = m.head - 1; p >= 0 && toks[p]!.sentence === sentence; p -= 1) {
    const found = triggerAt(toks, p, m, mode, sentence);
    if (found && (mode === "full" || startsAt(toks, p, "clause") || afterInstead(toks, p))) return found;
  }
  return undefined;
}

/**
 * Does only "instead of / rather than" + a test phrase stand before index p in its clause ("Instead of an X-ray,
 * let's do an MRI" without the comma)?
 * @param toks Words.
 * @param p Index of the trigger.
 * @returns True when the clause opens with the replaced test.
 */
function afterInstead(toks: readonly Tok[], p: number): boolean {
  const clause = toks[p]!.clause;
  let k = p;
  while (k > 0 && toks[k - 1]!.clause === clause) k -= 1;
  while (k < p && OPENERS.has(toks[k]!.w)) k += 1;
  if (!(seqAt(toks, k, ["instead", "of"]) || seqAt(toks, k, ["rather", "than"]))) return false;
  k += 2;
  let test = false;
  while (k < p) {
    const t = testAt(toks, k);
    const body = t ? undefined : bodyAt(toks, k);
    if (t) test = true;
    if (t || body) k += (t ?? body)!.len;
    else if (BODY_FILLERS.has(toks[k]!.w) || BODY_PREPOSITIONS.has(toks[k]!.w)) k += 1;
    else return false;
  }
  return test;
}

/**
 * The trigger starting at word index p for the test phrase of m, if any.
 * @param toks Words.
 * @param p Index.
 * @param m The test word.
 * @param mode `full` or `explicit`.
 * @param sentence The test word's sentence.
 * @returns The trigger, or undefined.
 */
function triggerAt(toks: readonly Tok[], p: number, m: Mention, mode: MatchMode, sentence: number): Trigger | undefined {
  for (const def of VERB_TRIGGERS) {
    if (mode === "explicit" && !def.explicit) continue;
    if (!seqAt(toks, p, def.seq, sentence)) continue;
    const letMe = def.seq[0] === "let" && def.seq[1] === "me";
    const ok = (w: string): boolean => {
      if (def.done) return DONE_VERBS.has(w);
      if (def.verbs === "ing") return ING_VERBS.has(w);
      if (def.verbs === "proposal") return PROPOSAL_VERBS.has(w);
      if (letMe && mode === "explicit") return LET_ME_VERBS.has(w);
      return STRONG_VERBS.has(w) || WEAK_VERBS.has(w);
    };
    const verb = verbAt(toks, p + def.seq.length, ok, sentence);
    if (verb < 0 || verb >= m.head) continue;
    const gapFits =
      SEND_VERBS.has(toks[verb]!.w)
        ? sendGapOk(toks, verb + 1, m.head)
        : def.verbs === "ing" || def.done
        ? gapOk(toks, verb + 1, m.head, STRONG_GAP, MAX_VERB_GAP)
        : letMe && LET_ME_NARROW.has(toks[verb]!.w)
          ? gapOk(toks, verb + 1, m.head, LET_ME_GAP, MAX_VERB_GAP)
          : verbGapOk(toks, verb, m.head);
    if (gapFits) {
      return { start: p, evidence: verb, proposal: def.proposal === true };
    }
  }
  if (mode === "explicit") return undefined;
  // "How about an MRI of the head?": "how about" + an article right before the test.
  if (seqAt(toks, p, ["how", "about"], sentence) && gapOk(toks, p + 2, m.head, new Set(["a", "an", "some"]), 1) && m.head > p + 2) {
    return { start: p, evidence: p + 1, proposal: true };
  }
  if (startsAt(toks, p, "clause")) {
    const direct = DIRECT_TRIGGERS.find((seq) => seqAt(toks, p, seq, sentence));
    if (direct && gapOk(toks, p + direct.length, m.head, STRONG_GAP, MAX_VERB_GAP)) {
      return { start: p, evidence: p + direct.length - 1, proposal: false };
    }
    if (IMPERATIVE_VERBS.has(toks[p]!.w) && !IMPERATIVE_BLOCKERS.has(toks[p + 1]?.w ?? "") && verbGapOk(toks, p, m.head)) {
      return { start: p, evidence: p, proposal: false };
    }
  }
  return undefined;
}

/**
 * Is the sentence of word index i a question: a "?" after it, or it opens with a question word ("who", "why" but not
 * "why don't we", "how" but not "how about"), "any" / "ever", or an auxiliary with a subject ("do you", "are you")?
 * @param toks Words.
 * @param text The utterance.
 * @param i Any index in the sentence.
 * @returns True for a question.
 */
function isQuestion(toks: readonly Tok[], text: string, i: number): boolean {
  const sentence = toks[i]!.sentence;
  let first = i;
  while (first > 0 && toks[first - 1]!.sentence === sentence) first -= 1;
  let last = i;
  while (toks[last + 1]?.sentence === sentence) last += 1;
  if (endsWithQuestion(toks, text, i)) return true;
  let f = first;
  while (f <= last && OPENERS.has(toks[f]!.w)) f += 1;
  if (f > last) return false;
  const w = toks[f]!.w;
  const next = toks[f + 1]?.sentence === sentence ? toks[f + 1]!.w : "";
  if (WH_WORDS.has(w)) return !((w === "why" && ["don't", "dont", "not"].includes(next)) || (w === "how" && next === "about"));
  if (w === "any" || w === "ever") return true;
  return QUESTION_AUX.has(w) && QUESTION_SUBJECTS.has(next);
}

/**
 * Does the sentence of word index i end with a "?"?
 * @param toks Words.
 * @param text The utterance.
 * @param i Any index in the sentence.
 * @returns True when a "?" follows its last word.
 */
function endsWithQuestion(toks: readonly Tok[], text: string, i: number): boolean {
  let last = i;
  while (toks[last + 1]?.sentence === toks[i]!.sentence) last += 1;
  return text.slice(toks[last]!.end, toks[last + 1]?.start ?? text.length).includes("?");
}

/** Consent tags after an order ("..., is that okay?", "..., does that sound okay?", "..., any objections?"); `*` = polite. */
const CONSENT_TAGS: readonly (readonly string[])[] = [
  ["is", "that", "*"], ["is", "it", "*"], ["is", "this", "*"], ["is", "that", "all", "right"], ["would", "that", "be", "*"],
  ["will", "that", "be", "*"], ["would", "it", "be", "*"], ["could", "that", "be", "*"], ["does", "that", "sound", "*"],
  ["does", "this", "sound", "*"], ["does", "that", "work"], ["does", "it", "work"], ["are", "you", "*"], ["you", "*"],
  ["that", "*"], ["sound", "*"], ["sounds", "*"], ["all", "right"], ["any", "objections"], ["any", "objection"],
  ["do", "you", "agree"], ["do", "you", "mind"], ["are", "you", "happy"], ["happy", "with", "that"],
];
/** A later clause made only of these words is a consent tag ("..., okay?", "..., right?"). */
const TAG_WORDS: ReadonlySet<string> = new Set(["ok", "okay", "alright", "right", "yeah", "yes", "fine", "good", "sure"]);

/**
 * What the clause right after the test word's clause is (same sentence): `consent` (a consent tag: "is that okay",
 * "okay", "any objections"), `question` (opens with a question word or an auxiliary + subject: "when did the pain
 * start", "do you smoke"), `other`, or `none` (no later clause).
 * @param toks Words.
 * @param m The test word.
 * @returns The kind of the later clause.
 */
function laterClauseKind(toks: readonly Tok[], m: Mention): "consent" | "question" | "other" | "none" {
  const tail = Math.max(m.tail, m.last);
  const sentence = toks[tail]!.sentence;
  let k = tail + 1;
  while (toks[k] && toks[k]!.clause === toks[tail]!.clause) k += 1;
  if (!toks[k] || toks[k]!.sentence !== sentence) return "none";
  const clause = toks[k]!.clause;
  let end = k;
  while (toks[end + 1]?.clause === clause) end += 1;
  const consentAt = (n: number): boolean => CONSENT_TAGS.some((seq) => seqAt(toks, n, seq, sentence));
  if (consentAt(k)) return "consent";
  let tags = true;
  for (let n = k; n <= end; n += 1) if (!TAG_WORDS.has(toks[n]!.w)) tags = false;
  if (tags) return "consent";
  let f = k;
  while (f <= end && OPENERS.has(toks[f]!.w)) f += 1;
  if (f > end) return "other";
  if (consentAt(f)) return "consent";
  const w = toks[f]!.w;
  const next = f + 1 <= end ? toks[f + 1]!.w : "";
  if (WH_WORDS.has(w) || (QUESTION_AUX.has(w) && QUESTION_SUBJECTS.has(next))) return "question";
  return "other";
}

/**
 * Does the order sentence ask only in a later clause (review round 3): the trigger opens the sentence and the clause
 * after the order is a consent tag ("Let's do an X-ray, is that okay?") or a question of its own ("We'll do an ECG,
 * when did the pain start?"; not one asking whether the test is possible)? Then the order clause is judged on its own.
 * @param toks Words.
 * @param trigger The trigger.
 * @param m The test word.
 * @returns True when the "?" belongs only to the later clause.
 */
function askedOnlyAfter(toks: readonly Tok[], trigger: Trigger, m: Mention): boolean {
  if (!startsAt(toks, trigger.start, "sentence")) return false;
  const kind = laterClauseKind(toks, m);
  return kind === "consent" || (kind === "question" && !asksFeasibility(toks, m));
}

/**
 * Explicit mode (review round 3): does a definite or possessive determiner stand right before the test phrase ("let's
 * get the MRI back", "let's do your X-ray")? Talk about an existing study; on the brain path the brain decides.
 * @param toks Words.
 * @param m The test word.
 * @returns True for "the / that / this / those / these / your / my / his / her / their / our" + test.
 */
function definiteBefore(toks: readonly Tok[], m: Mention): boolean {
  const sentence = toks[m.head]!.sentence;
  let k = m.head - 1;
  while (k >= 0 && toks[k]!.sentence === sentence && DEFINITE_SKIP.has(toks[k]!.w)) k -= 1;
  return k >= 0 && toks[k]!.sentence === sentence && DEFINITE.has(toks[k]!.w);
}
/** Definite and possessive determiners ({@link definiteBefore}). */
const DEFINITE: ReadonlySet<string> = new Set(["the", "that", "this", "those", "these", "your", "my", "his", "her", "their", "our"]);
/** Adjectives between such a determiner and the test phrase ("the new X-ray", "your full blood count"). */
const DEFINITE_SKIP: ReadonlySet<string> = new Set([
  "quick", "new", "plain", "simple", "full", "urgent", "routine", "basic", "standard", "whole", "left", "right", "both",
  "repeat", ...SPEECH_FILLERS,
]);

/**
 * Is the sentence of word index i conditional ("if it gets worse", "unless", "whether")? A polite "if that's okay" /
 * "if you don't mind" is not.
 * @param toks Words.
 * @param i Any index in the sentence.
 * @returns True for a conditional sentence.
 */
function conditional(toks: readonly Tok[], i: number): boolean {
  const sentence = toks[i]!.sentence;
  return toks.some((t, k) => {
    if (t.sentence !== sentence) return false;
    if (t.w === "case" && toks[k - 1]?.w === "in") return true;
    if (!CONDITIONALS.has(t.w)) return false;
    return !(t.w === "if" && POLITE_IF.some((seq) => seqAt(toks, k + 1, seq, sentence)));
  });
}

/**
 * Is the order about a past test or a result: a past marker or "have you" / "did they" from the trigger to the end of
 * the test word's clause (words in a later clause do not count)? "before" counts only at the end of its clause ("any
 * X-ray before?", not "an X-ray before we start"), "any" only before the test word ("any X-ray", not "an X-ray before
 * any treatment").
 * @param toks Words.
 * @param from Trigger start.
 * @param m The test word.
 * @returns True for a past / result order.
 */
function aboutPast(toks: readonly Tok[], from: number, m: Mention): boolean {
  const tail = Math.max(m.tail, m.last);
  let to = tail;
  while (toks[to + 1] && toks[to + 1]!.clause === toks[tail]!.clause) to += 1;
  for (let k = Math.min(from, m.head); k <= to; k += 1) {
    const w = toks[k]!.w;
    if (PAST_MARKERS.has(w) || (w === "any" && k < m.at)) return true;
    if (w === "before" && (k === to || toks[k + 1]!.clause !== toks[k]!.clause)) return true;
    if (PAST_AUX.has(w) && k + 1 <= to && PAST_SUBJECTS.has(toks[k + 1]!.w)) return true;
  }
  return false;
}

/**
 * Is there a negation in the clause between its start (or the trigger, whichever is earlier) and the test word? "why
 * don't we" is a trigger, not a negation.
 * @param toks Words.
 * @param from Trigger start.
 * @param to Test word index.
 * @returns True when the order is negated.
 */
function negated(toks: readonly Tok[], from: number, to: number, m: Mention): boolean {
  const clause = toks[to]!.clause;
  let start = Math.min(from, to);
  while (start > 0 && toks[start - 1]!.clause === clause) start -= 1;
  for (let k = start; k < to; k += 1) {
    const w = toks[k]!.w;
    if (!NEGATIONS.has(w)) continue;
    if ((w === "don't" || w === "dont") && toks[k - 1]?.w === "why") continue;
    // "Instead of an X-ray, let's do an MRI": names the replaced test, no negation of the order.
    if ((w === "instead" && toks[k + 1]?.w === "of") || (w === "rather" && toks[k + 1]?.w === "than")) continue;
    return true;
  }
  return butNot(toks, m);
}

/**
 * Does a "but not ..." clause without a test word follow the test word's clause directly ("You'll need an MRI, but
 * not today.", "Let's do an X-ray, but maybe not yet")? "Let's do an X-ray but not an MRI" keeps the X-ray.
 * @param toks Words.
 * @param m The test word.
 * @returns True when the next clause negates the order.
 */
function butNot(toks: readonly Tok[], m: Mention): boolean {
  const tail = Math.max(m.tail, m.last);
  let k = tail + 1;
  while (toks[k] && toks[k]!.clause === toks[tail]!.clause) k += 1;
  const next = toks[k];
  if (!next || next.sentence !== toks[tail]!.sentence) return false;
  const clause = next.clause;
  let n = k;
  if (["but", "however", "though"].includes(toks[n]!.w)) n += 1;
  while (toks[n]?.clause === clause && ["maybe", "probably", "just", "perhaps", "definitely", "certainly"].includes(toks[n]!.w)) n += 1;
  if (toks[n]?.clause !== clause || toks[n]!.w !== "not") return false;
  for (let j = k; toks[j]?.clause === clause; j += 1) if (testAt(toks, j)) return false;
  return true;
}

/**
 * Is the order put off to later: a deferral word after the test word in its clause ("Let's do an X-ray when you're
 * feeling better", "next time", "eventually"), or a clause right after it that opens with one ("..., once the swelling
 * goes down")?
 * @param toks Words.
 * @param m The test word.
 * @returns True for a deferred order.
 */
function deferred(toks: readonly Tok[], m: Mention): boolean {
  const tail = Math.max(m.tail, m.last);
  const clause = toks[tail]!.clause;
  const sentence = toks[tail]!.sentence;
  const deferAt = (k: number): boolean => {
    const w = toks[k]!.w;
    const next = toks[k + 1]?.sentence === sentence ? toks[k + 1]!.w : undefined;
    // "We'll do an ECG, when did the pain start?": a question, not "when you're ready".
    if (w === "when" && QUESTION_AUX.has(next ?? "")) return false;
    if (DEFERRALS.has(w)) return true;
    const pair = DEFER_PAIRS.get(w);
    if (!pair || next === undefined || !pair.has(next)) return false;
    if (w !== "in" || next === "future") return true;
    // "in a few weeks", "in two months", "in the future".
    for (let j = k + 1; j <= k + 4 && toks[j]?.sentence === sentence; j += 1) if (DEFER_UNITS.has(toks[j]!.w)) return true;
    return false;
  };
  let k = tail + 1;
  for (; toks[k] && toks[k]!.clause === clause; k += 1) if (deferAt(k)) return true;
  if (!toks[k] || toks[k]!.sentence !== sentence) return false;
  const next = toks[k]!.clause;
  while (toks[k]?.clause === next && (OPENERS.has(toks[k]!.w) || SPEECH_FILLERS.has(toks[k]!.w))) k += 1;
  return toks[k]?.clause === next && deferAt(k);
}

/**
 * Is the test word an existing record or an attribute: "the X-ray from your GP", "an MRI study", "the X-ray
 * department"?
 * @param toks Words.
 * @param m The test word.
 * @returns True when the words after the test name no test to order.
 */
function notATest(toks: readonly Tok[], m: Mention): boolean {
  const sentence = toks[m.at]!.sentence;
  const at = (k: number): string | undefined => (toks[k]?.sentence === sentence ? toks[k]!.w : undefined);
  if (m.tail === m.last && ATTRIBUTIVE.has(at(m.last + 1) ?? "")) return true;
  let k = Math.max(m.tail, m.last) + 1;
  while (SPEECH_FILLERS.has(at(k) ?? "")) k += 1;
  if (at(k) !== "from") return false;
  k += 1;
  for (let n = 0; n < 3 && SOURCE_FILLERS.has(at(k) ?? ""); n += 1) k += 1;
  return SOURCES.has(at(k) ?? "");
}

/**
 * Does the test word's clause go on with handling an existing study (review round 3): "back" ("get the MRI back"), a
 * handling participle ("the X-ray reviewed", "looked at", "read by radiology"), or "to / past / by" + a person or
 * department ("send the X-ray off to radiology", "run the bloods by my consultant")?
 * @param toks Words.
 * @param m The test word.
 * @returns True when the words after the test word talk about an existing study.
 */
function handledAfter(toks: readonly Tok[], m: Mention): boolean {
  const tail = Math.max(m.tail, m.last);
  const clause = toks[tail]!.clause;
  const at = (k: number): string | undefined => (toks[k]?.clause === clause ? toks[k]!.w : undefined);
  let k = tail + 1;
  while (HANDLED_SKIP.has(at(k) ?? "")) k += 1;
  const w = at(k);
  if (w === undefined) return false;
  if (w === "back" || HANDLED.has(w)) return true;
  if (HANDLED_PARTICLES.has(w)) k += 1;
  if (!HANDED_TO.has(at(k) ?? "")) return false;
  for (let n = k + 1; n <= k + 5; n += 1) {
    const r = at(n) ?? "";
    if (RECIPIENTS.has(r)) return true;
    if (!RECIPIENT_FILLERS.has(r)) return false;
  }
  return false;
}

/**
 * Does the rest of a proposal question ask whether the test is possible ("Can we do an MRI with your pacemaker?")?
 * @param toks Words.
 * @param m The test word.
 * @returns True when a feasibility word follows the test word in its sentence.
 */
function asksFeasibility(toks: readonly Tok[], m: Mention): boolean {
  const sentence = toks[m.at]!.sentence;
  for (let k = Math.max(m.tail, m.last) + 1; toks[k]?.sentence === sentence; k += 1) {
    if (FEASIBILITY.has(toks[k]!.w) || (toks[k]!.w === "at" && toks[k + 1]?.w === "all")) return true;
  }
  return false;
}

/**
 * Is the test word one of a choice: "or" and another test word follow it in its sentence ("an X-ray or an MRI", "an
 * X-ray, or maybe an MRI")?
 * @param toks Words.
 * @param m The test word.
 * @returns True for a choice (no order).
 */
function choiceFollows(toks: readonly Tok[], m: Mention): boolean {
  const sentence = toks[m.at]!.sentence;
  let k = Math.max(m.tail, m.last) + 1;
  while (toks[k]?.sentence === sentence && SPEECH_FILLERS.has(toks[k]!.w)) k += 1;
  if (toks[k]?.sentence !== sentence || toks[k]!.w !== "or") return false;
  for (let n = k + 1; n <= k + 1 + MAX_CHAIN_GAP && toks[n]?.sentence === sentence; n += 1) {
    if (testAt(toks, n)) return true;
    if (!OR_GAP.has(toks[n]!.w)) return false;
  }
  return false;
}

/**
 * Word indices of every retraction phrase in the utterance ("never mind", "forget it", "just kidding"), each inside one
 * sentence ("or not? Now tell me" is no "not now").
 * @param toks Words.
 * @returns The indices of their first words, in order.
 */
function retractionsOf(toks: readonly Tok[]): number[] {
  const out: number[] = [];
  for (let k = 0; k < toks.length; k += 1) if (RETRACTIONS.some((seq) => seqAt(toks, k, seq, toks[k]!.sentence))) out.push(k);
  return out;
}

/**
 * Is the order taken back (review round 3): a retraction after it in the same sentence, or in the sentence directly
 * after it when no question stands between. The order's own sentence counts as a question between only when its "?"
 * belongs to a later question clause ("We'll do an ECG, when did the pain start? Not yet?"), not to a proposal ("Can
 * we get an ECG? Never mind.") or a consent tag ("..., is that okay? Never mind."). A retraction two sentences later
 * ("Let's do bloods. Any family history? Never mind, you told me.") answers something else.
 * @param toks Words.
 * @param text The utterance.
 * @param trigger The order's trigger.
 * @param m The test word.
 * @param retractions {@link retractionsOf}.
 * @returns True when the order is cancelled.
 */
function retracted(toks: readonly Tok[], text: string, trigger: Trigger, m: Mention, retractions: readonly number[]): boolean {
  const tail = Math.max(m.tail, m.last);
  const sentence = toks[tail]!.sentence;
  for (const r of retractions) {
    if (r <= tail) continue;
    const at = toks[r]!.sentence;
    if (at === sentence) return true;
    if (at !== sentence + 1) return false;
    if (!endsWithQuestion(toks, text, tail)) return true;
    return (trigger.proposal && startsAt(toks, trigger.start, "sentence")) || laterClauseKind(toks, m) === "consent";
  }
  return false;
}

/**
 * Does reported speech or worry stand before the trigger in its sentence ("your GP said", "I'm worried")?
 * @param toks Words.
 * @param from Trigger start.
 * @returns True when the order is someone else's words or a worry.
 */
function reported(toks: readonly Tok[], from: number): boolean {
  const sentence = toks[from]!.sentence;
  for (let k = from - 1; k >= 0 && toks[k]!.sentence === sentence; k -= 1) if (REPORTED.has(toks[k]!.w)) return true;
  return false;
}

/**
 * Is the trigger an order in its sentence: not a question (unless the sentence starts with a proposal that does not
 * ask whether the test is possible, or the "?" belongs only to a later consent tag / question clause), not
 * conditional or deferred ("next time", "once ..."), not reported speech, not an existing record or an attribute ("the
 * X-ray from your GP", "an MRI study", "the X-ray reading"), not handled ("get the MRI back", "the X-ray reviewed",
 * "run the bloods by my consultant"), not about a past test, not negated (also by a "but not today" clause right
 * after)?
 * @param toks Words.
 * @param text The utterance.
 * @param trigger The trigger.
 * @param m The test word.
 * @returns True when the order stands.
 */
function orderStands(toks: readonly Tok[], text: string, trigger: Trigger, m: Mention): boolean {
  if (isQuestion(toks, text, m.at)) {
    const proposal = trigger.proposal && startsAt(toks, trigger.start, "sentence") && !asksFeasibility(toks, m);
    if (!proposal && !askedOnlyAfter(toks, trigger, m)) return false;
  }
  if (conditional(toks, m.at) || reported(toks, trigger.start) || deferred(toks, m) || notATest(toks, m)) return false;
  if (handledAfter(toks, m)) return false;
  return !aboutPast(toks, trigger.start, m) && !negated(toks, trigger.start, m.at, m);
}

/**
 * The orders of one mention: per region one order, else one with `regionUnknown`, else one without a region.
 * @param m The mention.
 * @returns Method / region parts.
 */
function ordersOf(m: Mention): Pick<BrainOrder, "method" | "region" | "regionUnknown">[] {
  if (m.method !== "xray" && m.method !== "mri") return [{ method: m.method }];
  if (m.regions.length) return m.regions.map((region) => ({ method: m.method, region }));
  return m.other ? [{ method: m.method, regionUnknown: true }] : [{ method: m.method }];
}

/**
 * Read clear order intents in one utterance: an order trigger with an order verb right before a test word (X-ray /
 * MRI / ECG / blood test words, only fillers between), with an optional body part next to it. `full` mode reads every
 * known trigger ("let's", "I'll", "I'd like to", "can we", "I'm going to", "I'm ordering", "how about an", an
 * imperative "get" / "do" / "order" at a clause start, a clause-initial "you need"); `explicit` mode only a clause that
 * starts with an explicit order trigger (see the file header). Nothing in a question (unless it starts with a
 * proposal), a conditional, reported speech, a sentence about a past test or a result, or under a negation.
 * @param utterance The student's utterance.
 * @param mode `full` (default) or `explicit`.
 * @returns The orders, deduplicated on (method, region), at most 4, in the order heard; each with its original words
 *   as `evidence` (from the order verb to the test word or body part) and their character range.
 */
export function matchOrders(utterance: string, mode: MatchMode = "full"): MatchedOrder[] {
  const toks = tokenize(utterance);
  const out: MatchedOrder[] = [];
  const seen = new Set<string>();
  let chain: { trigger: Trigger; sentence: number; lastEnd: number } | undefined;
  const retractions = retractionsOf(toks);
  for (const m of mentions(toks)) {
    const sentence = toks[m.at]!.sentence;
    // "Let's do an X-ray or an MRI": a choice, no order; explicit mode: "let's get the MRI back" is the brain's call.
    if (choiceFollows(toks, m) || (mode === "explicit" && definiteBefore(toks, m))) {
      chain = undefined;
      continue;
    }
    let trigger = triggerFor(toks, m, mode);
    let from = trigger?.evidence ?? m.head;
    // "Let's get an ECG and an X-ray": the second test shares the first one's trigger.
    if (!trigger && chain && chain.sentence === sentence && gapOk(toks, chain.lastEnd, m.head, CHAIN_GAP, MAX_CHAIN_GAP)) {
      trigger = chain.trigger;
      from = m.head;
    }
    // "Let's do an X-ray. Actually, never mind.": taken back.
    if (!trigger || !orderStands(toks, utterance, trigger, m) || retracted(toks, utterance, trigger, m, retractions)) {
      chain = undefined;
      continue;
    }
    chain = { trigger, sentence, lastEnd: Math.max(m.tail, m.last) + 1 };
    const start = toks[from]!.start;
    const end = toks[Math.max(m.tail, m.last)]!.end;
    for (const o of ordersOf(m)) {
      const key = `${o.method}:${o.region ?? (o.regionUnknown ? "?" : "")}`;
      if (seen.has(key) || out.length >= MAX_MATCHED) continue;
      seen.add(key);
      out.push({ ...o, evidence: utterance.slice(start, end), start, end });
    }
  }
  return out;
}

/**
 * Read a short answer to "An X-ray of what, doctor?" that is only a body part, optionally with filler words and the
 * test word ("The chest.", "My knee, please.", "Um, my leg.", "An MRI of the head"). A question, a negation, two
 * different body parts or a blood / ECG word give undefined.
 * @param utterance The student's utterance.
 * @returns The named region, or `regionUnknown` for a body part no region covers, plus the imaging methods the answer
 *   names itself (empty = the pending ones); undefined when it is no such answer.
 */
export function bodyPartAnswer(
  utterance: string,
): { region?: ImagingRegion; regionUnknown?: true; methods: ImagingMethod[] } | undefined {
  if (utterance.includes("?")) return undefined;
  const toks = tokenize(utterance);
  if (toks.length === 0 || toks.length > MAX_ANSWER_TOKENS) return undefined;
  const regions = new Set<ImagingRegion>();
  const methods: ImagingMethod[] = [];
  let other = false;
  for (let i = 0; i < toks.length; ) {
    const body = bodyAt(toks, i);
    if (body) {
      if (body.region === null) other = true;
      else regions.add(body.region);
      i += body.len;
      continue;
    }
    const test = testAt(toks, i);
    if (test) {
      if (test.method !== "xray" && test.method !== "mri") return undefined;
      if (!methods.includes(test.method)) methods.push(test.method);
      if (test.region) regions.add(test.region);
      i += test.len;
      continue;
    }
    if (!ANSWER_FILLERS.has(toks[i]!.w)) return undefined;
    i += 1;
  }
  if (regions.size + (other ? 1 : 0) !== 1) return undefined;
  const [region] = [...regions];
  return region ? { region, methods } : { regionUnknown: true, methods };
}

/**
 * Every body part in the utterance.
 * @param toks Words.
 * @returns The regions and whether a body part no region covers was named.
 */
function bodyWords(toks: readonly Tok[]): { regions: ImagingRegion[]; other: boolean } {
  const regions = new Set<ImagingRegion>();
  let other = false;
  for (let i = 0; i < toks.length; ) {
    const body = bodyAt(toks, i);
    if (!body) {
      i += 1;
      continue;
    }
    if (body.region === null) other = true;
    else regions.add(body.region);
    i += body.len;
  }
  return { regions: [...regions], other };
}

/**
 * The region guard for the brain's orders (untrusted items, before the brain guard). For an X-ray / MRI:
 *  - body parts next to its test word ("an X-ray, um, of your knee"): the brain's region is kept when it is one of
 *    them, else the one named region is used (`order_region_set`), else (several) the region is dropped;
 *  - none next to it: the brain's region is kept when its body word stands anywhere in the utterance ("chest, let's
 *    do an X-ray"); a body part no region covers next to the test word gives `regionUnknown`; when the utterance has
 *    no test word of that method (a wording the matcher does not know), its one named region is used, or with no body
 *    word at all the brain's region is kept (nothing to check it against);
 *  - else region and `regionUnknown` are dropped (`order_region_dropped`), so the patient asks back.
 * An order of a method the patient asked back for in the reply before: a bare body-part answer ("My knee.") sets that
 * region (`order_region_set`, also over a different region the brain wrote); any other utterance keeps the brain's
 * order as written. Labs / ECG and malformed items pass unchanged.
 * @param orders `BrainDecision.orders` (anything that is not a list counts as none).
 * @param utterance The student's utterance.
 * @param askBack The imaging methods the patient asked back for in the reply before (empty when none).
 * @returns The orders to guard and events `order_region_dropped:<method>:<region|other>` /
 *   `order_region_set:<method>:<region|other>`.
 */
export function reconcileOrderRegions(
  orders: unknown,
  utterance: string,
  askBack: readonly ImagingMethod[],
): { orders: unknown[]; events: string[] } {
  const events: string[] = [];
  if (!Array.isArray(orders)) return { orders: [], events };
  const toks = tokenize(utterance);
  const all = bodyWords(toks);
  const found = mentions(toks);
  const out = (orders as unknown[]).map((item) => {
    if (typeof item !== "object" || item === null) return item;
    const o = item as Record<string, unknown>;
    if (o.method !== "xray" && o.method !== "mri") return item;
    const method = o.method as ImagingMethod;
    const region = typeof o.region === "string" && o.region.trim() !== "" ? o.region : undefined;
    const marked = o.regionUnknown === true || region !== undefined;
    const { region: _r, regionUnknown: _u, ...rest } = o;
    const set = (r: ImagingRegion): Record<string, unknown> => {
      events.push(`${ORDER_REGION_SET_EVENT}${method}:${r}`);
      return { ...rest, region: r };
    };
    const drop = (to: Record<string, unknown>): Record<string, unknown> => {
      if (marked) events.push(`${ORDER_REGION_DROPPED_EVENT}${method}:${region !== undefined ? safeRegion(region) : "other"}`);
      return to;
    };
    if (askBack.includes(method)) {
      const answer = bodyPartAnswer(utterance);
      if (answer?.region) return region === answer.region ? item : set(answer.region);
      if (answer?.regionUnknown) {
        if (o.regionUnknown === true && region === undefined) return item;
        events.push(`${ORDER_REGION_SET_EVENT}${method}:other`);
        return { ...rest, regionUnknown: true };
      }
      return item;
    }
    const own = found.filter((m) => m.method === method);
    const near = [...new Set(own.flatMap((m) => m.regions))];
    if (near.length) {
      if (region !== undefined && (near as string[]).includes(region)) return { ...rest, region };
      return near.length === 1 ? set(near[0]!) : drop(rest);
    }
    if (region !== undefined && (all.regions as string[]).includes(region)) return { ...rest, region };
    if (own.some((m) => m.other)) {
      if (region !== undefined) events.push(`${ORDER_REGION_DROPPED_EVENT}${method}:${safeRegion(region)}`);
      return { ...rest, regionUnknown: true };
    }
    if (own.length === 0) {
      if (all.regions.length === 1) return set(all.regions[0]!);
      if (all.regions.length === 0 && all.other) {
        if (region !== undefined) events.push(`${ORDER_REGION_DROPPED_EVENT}${method}:${safeRegion(region)}`);
        return { ...rest, regionUnknown: true };
      }
    } else if (o.regionUnknown === true && region === undefined && all.other && all.regions.length === 0) {
      return item; // "My leg hurts, let's do an X-ray.": a body part no region covers is named
    }
    return drop(rest);
  });
  return { orders: out, events };
}

/**
 * A model-written region made safe for an event.
 * @param region Untrusted region string.
 * @returns The region when it is a short lower-case word, else `other`.
 */
function safeRegion(region: string): string {
  return /^[a-z_]{1,20}$/.test(region) ? region : "other";
}

/**
 * The event of an order the matcher added.
 * @param o The order.
 * @returns `order_fallback:<method>[:<region>|:other]`.
 */
export function orderFallbackEvent(o: Pick<BrainOrder, "method" | "region" | "regionUnknown">): string {
  return `${ORDER_FALLBACK_EVENT}${o.method}${o.region ? `:${o.region}` : o.regionUnknown ? ":other" : ""}`;
}

/**
 * The orders the matcher reads for one turn: {@link matchOrders} in the given mode, else the answer to a pending
 * ask-back ("The chest." after "An X-ray of what?" -> the X-ray of the chest).
 * @param utterance The student's utterance.
 * @param askBack The imaging methods the patient asked back for in the reply before (empty when none).
 * @param mode `full` (default; brain failed or rules mode) or `explicit` (next to a valid brain decision).
 * @returns The orders (with evidence and range); empty when the utterance holds none.
 */
export function fallbackOrders(utterance: string, askBack: readonly ImagingMethod[], mode: MatchMode = "full"): MatchedOrder[] {
  const matched = matchOrders(utterance, mode);
  if (matched.length || askBack.length === 0) return matched;
  const answer = bodyPartAnswer(utterance);
  if (!answer) return [];
  const methods = answer.methods.length ? answer.methods : askBack;
  return methods.map((method) => ({
    method,
    ...(answer.region ? { region: answer.region } : { regionUnknown: true as const }),
    evidence: utterance.trim(),
    start: 0,
    end: utterance.length,
  }));
}

/**
 * The utterance without the words of the given orders (blanked), for reading what else the student asked.
 * @param utterance The student's utterance.
 * @param orders Orders with their character ranges.
 * @returns The rest; empty or only fillers when the utterance was nothing but the orders.
 */
export function withoutOrderWords(utterance: string, orders: readonly Pick<MatchedOrder, "start" | "end">[]): string {
  let rest = utterance;
  for (const o of [...orders].sort((a, b) => b.start - a.start)) {
    rest = `${rest.slice(0, o.start)}${" ".repeat(Math.max(0, o.end - o.start))}${rest.slice(o.end)}`;
  }
  return rest;
}
