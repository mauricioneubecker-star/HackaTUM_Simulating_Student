/**
 * #135 follow-up (T-LM13, D-LM4 "matcher at Encounter level"): a deterministic reader of clear diagnostic order intents
 * in the student's utterance. Pure, no state, never throws. Used by the Director step (`engine/director.ts`):
 *
 *  - {@link matchOrders}: "let's do a chest X-ray", "I'll order an ECG", "get some bloods" -> orders; a question about
 *    a past test ("have you ever had an X-ray?", "when was your last blood test?") or a negated one ("let's not do an
 *    MRI") orders nothing. Used when the brain produced no decision (fallback, error, timeout, rules mode) and when its
 *    decision kept no order although the utterance clearly holds one;
 *  - {@link bodyPartAnswer}: a short answer that is only a body part ("The chest.", "my leg"), read only right after
 *    the patient asked back "An X-ray of what?";
 *  - {@link reconcileOrderRegions}: the region guard for the brain's own orders: a region is kept only when the
 *    utterance names it (or answers the pending ask-back), so an X-ray without a body part gets the ask-back instead
 *    of an invented "chest".
 *
 * Region words: chest / lungs / thorax -> chest; head / skull / brain -> head; hand / wrist / fingers -> hand; knee ->
 * knee; lower back / lumbar spine / lumbar / spine / back -> lumbar_spine; any other body part (leg, shoulder, foot,
 * ...) -> `regionUnknown` (a body part was named that no `ImagingRegion` covers, so nobody asks back).
 */
import type { BrainOrder, DiagnosticMethod, ImagingRegion } from "@vip/shared";

/** The imaging methods (the only ones a region or an ask-back applies to). */
export type ImagingMethod = Extract<DiagnosticMethod, "xray" | "mri">;

/** One order read from the utterance; `evidence` is the original words (trigger to test / body part). */
export interface MatchedOrder extends BrainOrder {
  /** Character range of `evidence` in the utterance. */
  start: number;
  end: number;
}

/** Event prefix of an order the matcher added (`order_fallback:<method>[:<region>|:other]`). */
export const ORDER_FALLBACK_EVENT = "order_fallback:";
/** Event prefix of a brain order whose region the utterance does not name (`order_region_dropped:<method>:<region>`). */
export const ORDER_REGION_DROPPED_EVENT = "order_region_dropped:";
/** Event prefix of a brain order whose region was taken from the utterance (`order_region_set:<method>:<region>`). */
export const ORDER_REGION_SET_EVENT = "order_region_set:";

/** Max orders read from one utterance (same cap as the order guard). */
const MAX_MATCHED = 4;
/** Max tokens between the end of an order trigger and the test word. */
const MAX_TRIGGER_GAP = 10;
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

/** Test words (longest first) and the method they name. */
const TEST_PATTERNS: readonly (readonly [readonly string[], DiagnosticMethod])[] = (
  [
    [["full", "blood", "count"], "labs"],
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
  ] as const
);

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

/** Words between a test word and its body part ("an X-ray of your left knee"). */
const BODY_FILLERS: ReadonlySet<string> = new Set([
  "a", "an", "the", "your", "my", "his", "her", "their", "both", "left", "right", "this", "that", "whole", "quick",
  "plain", "simple", "new", "full",
]);
/** Prepositions that open a body part after the test word. */
const BODY_PREPOSITIONS: ReadonlySet<string> = new Set(["of", "on", "for", "from", "at"]);

/** Verbs that, after a trigger, make it an order ("let's do", "I'll order", "can we get"). */
const ORDER_VERBS: ReadonlySet<string> = new Set([
  "do", "get", "order", "arrange", "take", "run", "have", "book", "schedule", "organise", "organize", "request",
  "perform", "send", "go", "proceed", "start", "make", "need", "try", "add", "include", "grab", "draw", "obtain",
  "set", "finish", "end", "begin", "wrap", "round", "check", "repeat", "redo", "use",
]);
/** -ing forms after "I'm" / "we're" ("I'm ordering an ECG"). */
const ORDER_VERBS_ING: ReadonlySet<string> = new Set([
  "doing", "getting", "ordering", "arranging", "taking", "running", "booking", "scheduling", "organising",
  "organizing", "requesting", "sending", "having", "starting",
]);
/** Words that may stand between a trigger and its verb ("let's also quickly do"). */
const ADVERBS: ReadonlySet<string> = new Set([
  "also", "then", "just", "quickly", "now", "first", "maybe", "probably", "definitely", "go", "ahead", "and",
  "actually", "really", "please", "perhaps", "still", "straight", "away", "immediately", "right", "quick", "better",
  "additionally", "next", "today", "soon",
]);
/** Words that may open a clause before an imperative verb ("Okay, maybe also do an MRI."). */
const IMPERATIVE_OPENERS: ReadonlySet<string> = new Set([
  "so", "ok", "okay", "alright", "right", "then", "and", "also", "maybe", "please", "now", "well", "hi", "hello",
  "hey", "good", "first", "next", "lastly", "finally", "um", "uh", "er", "erm", "great", "perfect", "fine", "thanks",
  "thank", "you", "just", "let", "us", "perhaps", "additionally", "doctor", "but",
]);
/** Imperative verbs at the start of a clause ("Get a chest X-ray."). */
const IMPERATIVE_VERBS: ReadonlySet<string> = new Set([
  "get", "do", "order", "arrange", "book", "schedule", "run", "take", "send", "request", "organise", "organize",
]);

/** A subject right after an imperative verb makes it a question ("Do you know what an MRI is?"). */
const QUESTION_SUBJECTS: ReadonlySet<string> = new Set(["you", "they", "we", "i", "he", "she", "it", "anyone", "ya"]);

/** Triggers that need an order verb next (after adverbs). Longest first. */
const VERB_TRIGGERS: readonly (readonly string[])[] = [
  ["i", "am", "going", "to"], ["we", "are", "going", "to"], ["i'm", "going", "to"], ["im", "going", "to"],
  ["we're", "going", "to"], ["i", "would", "like", "to"], ["we", "would", "like", "to"],
  ["why", "don't", "we"], ["why", "dont", "we"], ["we'll", "need", "to"], ["we", "will", "need", "to"],
  ["i'm", "gonna"], ["im", "gonna"], ["we're", "gonna"], ["i'd", "like", "to"], ["id", "like", "to"],
  ["we'd", "like", "to"], ["i", "want", "to"], ["we", "want", "to"], ["i", "need", "to"], ["we", "need", "to"],
  ["we", "have", "to"], ["we", "should"], ["we", "must"], ["you", "should"], ["i", "will"], ["we", "will"],
  ["i", "shall"], ["we", "shall"], ["can", "we"], ["could", "we"], ["shall", "we"], ["should", "we"], ["can", "i"],
  ["could", "i"], ["may", "i"], ["let", "us"], ["let", "me"], ["let's"], ["lets"], ["i'll"], ["we'll"], ["ill"],
];
/** Triggers that are an order on their own when a test follows ("you need an X-ray", "how about an ECG"). */
const DIRECT_TRIGGERS: readonly (readonly string[])[] = [
  ["you", "will", "need"], ["you'll", "need"], ["you", "need"], ["we", "need"], ["we'll", "need"], ["i'd", "like"],
  ["i", "would", "like"], ["we'd", "like"], ["i", "want"], ["we", "want"], ["how", "about"], ["i'll", "need"],
];
/** "I'm" / "we're" + an -ing verb. */
const PROGRESSIVE_TRIGGERS: readonly (readonly string[])[] = [
  ["i", "am"], ["we", "are"], ["i'm"], ["im"], ["we're"],
];

/** Negations that cancel an order in their clause ("let's not do an MRI", "I don't think we need an X-ray"). */
const NEGATIONS: ReadonlySet<string> = new Set([
  "not", "don't", "dont", "never", "won't", "wont", "no", "without", "shouldn't", "shouldnt", "needn't", "can't",
  "cant", "cannot", "didn't", "didnt", "doesn't", "doesnt", "isn't", "isnt", "aren't", "skip", "avoid", "nor",
  "neither", "instead", "rather", "unnecessary",
]);
/** Words that make a sentence about a past test or a result, never an order. */
const PAST_MARKERS: ReadonlySet<string> = new Set([
  "ever", "had", "did", "was", "were", "last", "previous", "previously", "old", "earlier", "results", "result",
  "report", "reports", "ago", "showed",
]);
/** "have you", "did they" ...: a question about something done before. */
const PAST_AUX: ReadonlySet<string> = new Set(["have", "has", "had", "did"]);
const PAST_SUBJECTS: ReadonlySet<string> = new Set(["you", "they", "anyone", "someone", "he", "she", "your", "we"]);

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
 * @param seq The sequence.
 * @param sentence Sentence it must stay in.
 * @returns True when every word matches and stays in the sentence.
 */
function seqAt(toks: readonly Tok[], i: number, seq: readonly string[], sentence?: number): boolean {
  for (let k = 0; k < seq.length; k += 1) {
    const t = toks[i + k];
    if (!t || t.w !== seq[k] || (sentence !== undefined && t.sentence !== sentence)) return false;
  }
  return true;
}

/**
 * The test named at index i, if any.
 * @param toks Words.
 * @param i Index.
 * @returns Method and number of words, or undefined.
 */
function testAt(toks: readonly Tok[], i: number): { method: DiagnosticMethod; len: number } | undefined {
  for (const [seq, method] of TEST_PATTERNS) if (seqAt(toks, i, seq, toks[i]?.sentence)) return { method, len: seq.length };
  return undefined;
}

/**
 * The body part named at index i, if any.
 * @param toks Words.
 * @param i Index.
 * @returns Region (`null` = a body part no region covers) and number of words, or undefined.
 */
function bodyAt(toks: readonly Tok[], i: number): { region: ImagingRegion | null; len: number } | undefined {
  for (const [seq, region] of BODY_PATTERNS) if (seqAt(toks, i, seq, toks[i]?.sentence)) return { region, len: seq.length };
  return undefined;
}

/** One test word in the utterance with the body parts next to it. */
interface Mention {
  method: DiagnosticMethod;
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
 * Every test word with its body parts: before it ("a chest X-ray") over body fillers, after it ("an X-ray of your left
 * knee and the hand") over a preposition, body fillers and "and" / "or" between body parts.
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
    const m: Mention = { method: test.method, at: i, last: i + test.len - 1, tail: i + test.len - 1, regions: [], other: false };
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
      } else if (BODY_FILLERS.has(toks[k]!.w)) k -= 1;
      else break;
    }
    // After: "of your chest", "chest", "of the knee and the hand".
    let j = m.last + 1;
    if (toks[j] && toks[j]!.sentence === sentence && BODY_PREPOSITIONS.has(toks[j]!.w)) j += 1;
    for (;;) {
      while (toks[j] && toks[j]!.sentence === sentence && BODY_FILLERS.has(toks[j]!.w)) j += 1;
      const body = toks[j] && toks[j]!.sentence === sentence ? bodyAt(toks, j) : undefined;
      if (!body) break;
      add(body.region);
      m.tail = j + body.len - 1;
      j = m.tail + 1;
      const link = toks[j];
      if (!link || link.sentence !== sentence || (link.w !== "and" && link.w !== "or")) break;
      let n = j + 1;
      while (toks[n] && BODY_FILLERS.has(toks[n]!.w)) n += 1;
      if (!toks[n] || !bodyAt(toks, n) || testAt(toks, n)) break;
      j = n;
    }
    out.push(m);
    i = Math.max(m.tail, m.last) + 1;
  }
  return out;
}

/**
 * Index after an order verb that follows position i over adverbs, or -1.
 * @param toks Words.
 * @param i First index to look at.
 * @param verbs The accepted verbs.
 * @param sentence Sentence it must stay in.
 * @returns Index after the verb, or -1 when no verb follows.
 */
function verbAfter(toks: readonly Tok[], i: number, verbs: ReadonlySet<string>, sentence: number): number {
  for (let k = i; k < toks.length && k < i + 4 && toks[k]!.sentence === sentence; k += 1) {
    const w = toks[k]!.w;
    if (verbs.has(w)) return k + 1;
    if (!ADVERBS.has(w)) return -1;
  }
  return -1;
}

/**
 * The order trigger that ends latest before word index `before` in its sentence.
 * @param toks Words.
 * @param before Index of the test word.
 * @returns Start index and index after the trigger (and its verb), or undefined.
 */
function triggerBefore(toks: readonly Tok[], before: number): { start: number; end: number } | undefined {
  const sentence = toks[before]!.sentence;
  let best: { start: number; end: number } | undefined;
  for (let p = before - 1; p >= 0 && toks[p]!.sentence === sentence; p -= 1) {
    let end = -1;
    for (const seq of VERB_TRIGGERS) {
      if (!seqAt(toks, p, seq, sentence)) continue;
      end = verbAfter(toks, p + seq.length, ORDER_VERBS, sentence);
      if (end >= 0) break;
    }
    if (end < 0) {
      for (const seq of PROGRESSIVE_TRIGGERS) {
        if (!seqAt(toks, p, seq, sentence)) continue;
        end = verbAfter(toks, p + seq.length, ORDER_VERBS_ING, sentence);
        if (end >= 0) break;
      }
    }
    if (end < 0) {
      const direct = DIRECT_TRIGGERS.find((seq) => seqAt(toks, p, seq, sentence));
      if (direct) end = p + direct.length;
    }
    if (end < 0 && IMPERATIVE_VERBS.has(toks[p]!.w) && !QUESTION_SUBJECTS.has(toks[p + 1]?.w ?? "")) {
      // Imperative: only openers ("okay", "maybe also") between the clause start and the verb.
      let q = p - 1;
      while (q >= 0 && toks[q]!.clause === toks[p]!.clause && IMPERATIVE_OPENERS.has(toks[q]!.w)) q -= 1;
      if (q < 0 || toks[q]!.clause !== toks[p]!.clause) end = p + 1;
    }
    if (end >= 0 && end <= before && before - end <= MAX_TRIGGER_GAP) {
      best = { start: p, end };
      break;
    }
  }
  return best;
}

/**
 * Is the sentence of word index i about a past test or a result ("have you ever had", "when was your last")?
 * @param toks Words.
 * @param i Any index in the sentence.
 * @returns True for a past / result sentence.
 */
function pastSentence(toks: readonly Tok[], i: number): boolean {
  const sentence = toks[i]!.sentence;
  const words = toks.filter((t) => t.sentence === sentence).map((t) => t.w);
  if (words.some((w) => PAST_MARKERS.has(w))) return true;
  return words.some((w, k) => PAST_AUX.has(w) && PAST_SUBJECTS.has(words[k + 1] ?? ""));
}

/**
 * Is there a negation in the clause between its start (or the trigger, whichever is earlier) and the test word? "why
 * don't we" is a trigger, not a negation.
 * @param toks Words.
 * @param from Trigger start.
 * @param to Test word index.
 * @returns True when the order is negated.
 */
function negated(toks: readonly Tok[], from: number, to: number): boolean {
  const clause = toks[to]!.clause;
  let start = Math.min(from, to);
  while (start > 0 && toks[start - 1]!.clause === clause) start -= 1;
  for (let k = start; k < to; k += 1) {
    const w = toks[k]!.w;
    if (!NEGATIONS.has(w)) continue;
    if ((w === "don't" || w === "dont") && toks[k - 1]?.w === "why") continue;
    return true;
  }
  return false;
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
 * Read clear order intents in one utterance: an order trigger ("let's", "I'll", "we will", "I'd like to", "can we",
 * "I'm going to", "I'm ordering", an imperative "get" / "do" / "order" at a clause start, "you need") with an order
 * verb, then within a few words a test word (X-ray / MRI / ECG / blood test words), with an optional body part next
 * to it. Nothing for a sentence about a past test or a result, and nothing for a negated order.
 * @param utterance The student's utterance.
 * @returns The orders, deduplicated on (method, region), at most 4, in the order heard; each with its original words
 *   as `evidence` (from the trigger to the test word or body part) and their character range.
 */
export function matchOrders(utterance: string): MatchedOrder[] {
  const toks = tokenize(utterance);
  const out: MatchedOrder[] = [];
  const seen = new Set<string>();
  let chain: { start: number; sentence: number; lastEnd: number } | undefined;
  for (const m of mentions(toks)) {
    const sentence = toks[m.at]!.sentence;
    let trigger = triggerBefore(toks, m.at);
    // "Let's get an ECG and an X-ray": the second test shares the first one's trigger.
    if (!trigger && chain && chain.sentence === sentence && m.at - chain.lastEnd <= 4) trigger = { start: chain.start, end: chain.lastEnd };
    if (!trigger || pastSentence(toks, m.at) || negated(toks, trigger.start, m.at)) {
      chain = undefined;
      continue;
    }
    chain = { start: trigger.start, sentence, lastEnd: Math.max(m.tail, m.last) + 1 };
    const start = toks[trigger.start]!.start;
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
 * The body parts the utterance names for one method: those next to its test words, or (when no test word of that
 * method is found, e.g. a wording the matcher does not know) every body part in the utterance.
 * @param toks Words.
 * @param method Imaging method.
 * @returns The regions and whether another body part was named.
 */
function namedFor(toks: readonly Tok[], method: ImagingMethod): { regions: ImagingRegion[]; other: boolean } {
  const own = mentions(toks).filter((m) => m.method === method);
  if (own.length) {
    return { regions: [...new Set(own.flatMap((m) => m.regions))], other: own.some((m) => m.other) };
  }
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
 * The region guard for the brain's orders (untrusted items, before the brain guard): an X-ray / MRI keeps its region
 * only when the utterance names it; when the utterance names exactly one other region, that one is used; a named body
 * part that no region covers gives `regionUnknown`; nothing named drops region and `regionUnknown`, so the patient asks
 * back. An order of a method the patient asked back for in the reply before (the utterance answers "of what?") is
 * kept as the brain wrote it, and gets the answer's region when it has none. Labs / ECG and malformed items pass
 * unchanged.
 * @param orders `BrainDecision.orders` (anything that is not a list counts as none).
 * @param utterance The student's utterance.
 * @param askBack The imaging methods the patient asked back for in the reply before (empty when none).
 * @returns The orders to guard and events `order_region_dropped:<method>:<region|other>` /
 *   `order_region_set:<method>:<region>`.
 */
export function reconcileOrderRegions(
  orders: unknown,
  utterance: string,
  askBack: readonly ImagingMethod[],
): { orders: unknown[]; events: string[] } {
  const events: string[] = [];
  if (!Array.isArray(orders)) return { orders: [], events };
  const toks = tokenize(utterance);
  const out = (orders as unknown[]).map((item) => {
    if (typeof item !== "object" || item === null) return item;
    const o = item as Record<string, unknown>;
    if (o.method !== "xray" && o.method !== "mri") return item;
    const method = o.method as ImagingMethod;
    const region = typeof o.region === "string" && o.region.trim() !== "" ? o.region : undefined;
    const marked = o.regionUnknown === true || region !== undefined;
    const { regions, other } = namedFor(toks, method);
    if (askBack.includes(method)) {
      if (marked) return item;
      const answer = bodyPartAnswer(utterance);
      if (answer?.region) {
        events.push(`${ORDER_REGION_SET_EVENT}${method}:${answer.region}`);
        return { ...o, region: answer.region };
      }
      return answer?.regionUnknown ? { ...o, regionUnknown: true } : item;
    }
    const { region: _r, regionUnknown: _u, ...rest } = o;
    if (region !== undefined && (regions as string[]).includes(region)) return { ...rest, region };
    if (regions.length === 1) {
      events.push(`${ORDER_REGION_SET_EVENT}${method}:${regions[0]}`);
      return { ...rest, region: regions[0] };
    }
    if (regions.length === 0 && other) {
      if (region !== undefined && o.regionUnknown !== true) events.push(`${ORDER_REGION_DROPPED_EVENT}${method}:${safeRegion(region)}`);
      return { ...rest, regionUnknown: true };
    }
    if (marked) events.push(`${ORDER_REGION_DROPPED_EVENT}${method}:${region !== undefined ? safeRegion(region) : "other"}`);
    return rest;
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
 * The orders the matcher reads for one turn: the answer to a pending ask-back first ("The chest." after "An X-ray of
 * what?" -> the X-ray of the chest), else {@link matchOrders}.
 * @param utterance The student's utterance.
 * @param askBack The imaging methods the patient asked back for in the reply before (empty when none).
 * @returns The orders (with evidence and range); empty when the utterance holds none.
 */
export function fallbackOrders(utterance: string, askBack: readonly ImagingMethod[]): MatchedOrder[] {
  const matched = matchOrders(utterance);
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
