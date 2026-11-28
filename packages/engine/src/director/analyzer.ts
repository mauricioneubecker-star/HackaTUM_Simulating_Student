/**
 * RuleAnalyzer (T-CM2 S1.2): fast, deterministic, LLM-free reading of one student utterance.
 * Fallback and free-test path (`DIRECTOR=rules`); the LLM brain replaces it for real use, so it is deliberately simple.
 *
 * Known limits: no negation handling ("not asking about smoking, I mean alcohol" yields both topics); no fuzzy
 * matching (STT misspellings only if listed); a follow-up is expressed by inheriting `previousTopics` (the contract
 * has no follow-up flag: the policy fires `follow_up:x` itself from "topic addressed again"); `repeat_question` is not
 * detected (a repeated topic is often a legitimate follow-up).
 */
import { namesOnlyNegatives, pertinentNegativeTerms } from "./pertinentNegatives.js";
import type { AnalyzerContext, QuestionTopic, StudentAct, TurnAnalysis, TurnAnalyzer } from "@vip/shared";
import {
  ACT_LEXICON,
  DOUBT_MAX_TOKENS,
  DOUBT_PHRASES,
  DOUBT_SENTENCES,
  FILLERS,
  FOLLOW_UP_CUES,
  JARGON_TERMS,
  SPAN_DROPPED_TOPICS,
  SUPPRESS,
  TOPIC_LEXICON,
  WEAK_CUES,
} from "./lexicon.js";

/** One word of the utterance. */
interface Token {
  /** Lower case, apostrophes removed. */
  word: string;
  /** Stemmed word. */
  stem: string;
  /** Offsets in the original text. */
  start: number;
  end: number;
}

/** A phrase match: token range (inclusive). */
interface Match {
  from: number;
  to: number;
}

/** Max tokens between the parts of a "a ... b" phrase. */
const GAP = 4;

/**
 * Light stemmer so smoke/smoking/smoked/smokes compare equal. Applied to lexicon and utterance alike.
 * @param word Lower-case word.
 * @returns Stem.
 */
export function stem(word: string): string {
  let w = word;
  if (w.length > 4 && w.endsWith("ing")) w = w.slice(0, -3);
  else if (w.length > 4 && w.endsWith("ed")) w = w.slice(0, -2);
  else if (w.length > 4 && w.endsWith("es")) w = w.slice(0, -2);
  else if (w.length > 3 && w.endsWith("s") && !/(ss|us|is)$/.test(w)) w = w.slice(0, -1);
  if (w.length > 3 && w.endsWith("e")) w = w.slice(0, -1);
  return w;
}

/**
 * Split text into tokens (fillers dropped, apostrophes removed).
 * @param text Raw utterance.
 * @returns Tokens with offsets into `text`.
 */
export function tokenize(text: string): Token[] {
  const out: Token[] = [];
  for (const m of text.matchAll(/[a-z0-9]+(?:['’][a-z0-9]+)*/gi)) {
    const word = m[0].toLowerCase().replace(/['’]/g, "");
    if (FILLERS.has(word)) continue;
    out.push({ word, stem: stem(word), start: m.index ?? 0, end: (m.index ?? 0) + m[0].length });
  }
  return out;
}

/** A compiled phrase: stem parts separated by gaps. */
type Phrase = string[][];

/**
 * Compile "a b ... c" into stem parts.
 * @param raw Phrase text.
 * @returns Parts of stems.
 */
function compile(raw: string): Phrase {
  return raw
    .toLowerCase()
    .replace(/['’]/g, "")
    .split("...")
    .map((p) => p.trim().split(/\s+/).filter(Boolean).map(stem))
    .filter((p) => p.length > 0);
}

/**
 * Find all matches of a phrase in the tokens.
 * @param tokens Utterance tokens.
 * @param phrase Compiled phrase.
 * @returns Matches (token ranges).
 */
function findPhrase(tokens: Token[], phrase: Phrase): Match[] {
  const out: Match[] = [];
  const at = (part: string[], i: number): boolean => part.every((s, k) => tokens[i + k]?.stem === s);
  for (let i = 0; i < tokens.length; i++) {
    const first = phrase[0];
    if (!first || !at(first, i)) continue;
    let end = i + first.length - 1;
    let ok = true;
    for (let p = 1; p < phrase.length && ok; p++) {
      const part = phrase[p]!;
      ok = false;
      for (let j = end + 1; j <= end + 1 + GAP && j < tokens.length; j++) {
        if (at(part, j)) {
          end = j + part.length - 1;
          ok = true;
          break;
        }
      }
    }
    if (ok) out.push({ from: i, to: end });
  }
  return out;
}

const compiledCache = new Map<string, Phrase>();

/**
 * Cached `compile`.
 * @param raw Phrase text.
 * @returns Compiled phrase.
 */
function phrase(raw: string): Phrase {
  let p = compiledCache.get(raw);
  if (!p) {
    p = compile(raw);
    compiledCache.set(raw, p);
  }
  return p;
}

/**
 * All matches of any phrase of a list.
 * @param tokens Tokens.
 * @param list Phrase texts.
 * @returns Matches.
 */
function findAny(tokens: Token[], list: readonly string[]): Match[] {
  return list.flatMap((raw) => findPhrase(tokens, phrase(raw)));
}

/**
 * Whether a student utterance is a short doubt of what the patient said (#104, D-CM70): at most DOUBT_MAX_TOKENS
 * tokens, and one sentence of it is exactly a DOUBT_SENTENCES entry ("Really?", "Are you sure about that?", "Come
 * on.") or opens a sentence with "Come on," or it contains a DOUBT_PHRASES phrase ("It doesn't add up."). Whole sentences keep "Really bad?", "Come on in"
 * and "Is that true for your wife too" out (cold review of #104). Used by the rule challenge detector
 * (`challengedUntruth`) only; it is not an act.
 * @param text Student utterance (undefined on the opening turn).
 * @returns True for a doubt.
 */
export function isDoubt(text: string | undefined): boolean {
  const tokens = tokenize(text ?? "");
  if (tokens.length === 0 || tokens.length > DOUBT_MAX_TOKENS) return false;
  const sentences = (text ?? "").split(/[.?!]+/).map((s) => tokenize(s).map((t) => t.word).join(" "));
  const comeOn = /(?:^|[.?!]\s*)come on\s*,/i.test(text ?? ""); // "Come on, how much is it?", not "Come on in"
  return comeOn || sentences.some((s) => DOUBT_SENTENCES.has(s)) || findAny(tokens, DOUBT_PHRASES).length > 0;
}

/**
 * Original-text substring covered by a match.
 * @param text Original utterance.
 * @param tokens Tokens.
 * @param m Match.
 * @returns Evidence substring.
 */
function evidenceOf(text: string, tokens: Token[], m: Match): string {
  return text.slice(tokens[m.from]!.start, tokens[m.to]!.end);
}

/** Words that start a question clause. */
const QUESTION_STARTS = new Set([
  "do", "does", "did", "is", "are", "was", "were", "have", "has", "had", "can", "could", "will", "would", "should",
  "any", "anything", "what", "how", "when", "where", "why", "who", "which",
]);
const AUXILIARIES = new Set(["do", "does", "did", "is", "are", "was", "were", "have", "has", "had", "can", "could", "will", "would", "should", "any", "anything"]);
const DISCOURSE = new Set(["and", "so", "okay", "ok", "right", "well", "now", "but", "then", "alright", "also"]);

/**
 * Split the text into clauses at sentence punctuation and at "and" followed by a question word.
 * @param text Original utterance.
 * @returns Clauses as word lists (fillers removed).
 */
function clauses(text: string): string[][] {
  const out: string[][] = [];
  for (const sentence of text.split(/[?.!;]+/)) {
    let cur: string[] = [];
    const words = tokenize(sentence).map((t) => t.word);
    words.forEach((w, i) => {
      if (w === "and" && cur.length > 0 && QUESTION_STARTS.has(words[i + 1] ?? "")) {
        out.push(cur);
        cur = [];
      } else cur.push(w);
    });
    if (cur.length > 0) out.push(cur);
  }
  return out;
}

/**
 * Start word of a clause after leading discourse words.
 * @param clause Words of the clause.
 * @returns Index of the first real word.
 */
function leadIndex(clause: string[]): number {
  let i = 0;
  while (i < clause.length - 1 && DISCOURSE.has(clause[i]!)) i++;
  return i;
}

/** Output of the topic scan: topic -> first evidence, in order of position. */
type TopicHits = Map<QuestionTopic, { evidence: string; at: number }>;

/**
 * Compiled case lexicon cache (per context object).
 */
const caseCache = new WeakMap<object, [QuestionTopic, string][]>();

/**
 * Find topics in the utterance (built-in lexicon, weak cues, case lexicon, suppression rules).
 * @param text Original utterance.
 * @param tokens Tokens.
 * @param ctx Analyzer context.
 * @param spans Empathy / reassurance token ranges in which concern-like topics are dropped.
 * @returns Topic hits.
 */
function scanTopics(text: string, tokens: Token[], ctx: AnalyzerContext, spans: Match[]): TopicHits {
  const hits: TopicHits = new Map();
  const record = (topic: QuestionTopic, m: Match): void => {
    if (SPAN_DROPPED_TOPICS.includes(topic) && spans.some((s) => m.from >= s.from && m.to <= s.to + 6)) return;
    const prev = hits.get(topic);
    if (!prev || m.from < prev.at) hits.set(topic, { evidence: evidenceOf(text, tokens, m), at: m.from });
  };
  const near = new Map<QuestionTopic, Match[]>();
  const negatives = pertinentNegativeTerms(ctx.pertinentNegatives ?? []);
  for (const topic of Object.keys(TOPIC_LEXICON) as QuestionTopic[]) {
    const ms = findAny(tokens, TOPIC_LEXICON[topic]);
    // #130: "sweating or nausea?" names only pertinent negatives: not an associated_symptoms question for any fact.
    if (topic === "associated_symptoms" && ms.length > 0 && ms.every((m) => namesOnlyNegatives(evidenceOf(text, tokens, m), negatives))) continue;
    if (ms.length > 0) near.set(topic, ms);
    for (const m of ms) record(topic, m);
  }
  // case keywords are only a fallback: they are written for a keyword mock and are often ambiguous ("pain", "chest")
  if (hits.size > 0) return finishScan(hits, near, tokens, text, record);
  let cased = caseCache.get(ctx.caseLexicon);
  if (!cased) {
    cased = Object.entries(ctx.caseLexicon ?? {}).flatMap(([t, kws]) => (kws ?? []).map((k): [QuestionTopic, string] => [t as QuestionTopic, k]));
    caseCache.set(ctx.caseLexicon ?? {}, cased);
  }
  for (const [topic, kw] of cased) for (const m of findPhrase(tokens, phrase(kw))) record(topic, m);
  return finishScan(hits, near, tokens, text, record);
}

/**
 * Weak cues and suppression rules, applied after the strong hits.
 * @param hits Topic hits so far (mutated).
 * @param near Matches per topic of the built-in lexicon.
 * @param tokens Tokens.
 * @param text Original utterance.
 * @param record Hit recorder.
 * @returns The hits.
 */
function finishScan(hits: TopicHits, near: Map<QuestionTopic, Match[]>, tokens: Token[], text: string, record: (t: QuestionTopic, m: Match) => void): TopicHits {
  void text;
  for (const cue of WEAK_CUES) {
    if (hits.has(cue.topic) || cue.unless.some((t) => hits.has(t))) continue;
    for (const m of findAny(tokens, cue.phrases)) record(cue.topic, m);
  }
  for (const rule of SUPPRESS) {
    if (!hits.has(rule.when)) continue;
    const anchors = near.get(rule.when) ?? [];
    for (const drop of rule.drops) {
      const h = hits.get(drop);
      if (!h) continue;
      // drop when the hit lies within 6 tokens of the anchor phrase
      if (anchors.some((a) => Math.abs(a.from - h.at) <= 6)) hits.delete(drop);
    }
  }
  return hits;
}

/**
 * Analyse one utterance synchronously.
 * @param text Student utterance (STT or typed).
 * @param ctx Case lexicon and previous topics.
 * @returns Analysis without `ms`, plus `evidence` (topic -> substring of the utterance; TurnAnalysis has no field for it).
 */
export function analyzeSync(text: string, ctx: AnalyzerContext): Omit<TurnAnalysis, "ms"> & { evidence: Partial<Record<QuestionTopic, string>> } {
  const tokens = tokenize(text ?? "");
  const acts = new Set<StudentAct>();
  const actMatches = (act: StudentAct): Match[] => findAny(tokens, ACT_LEXICON[act] ?? []);

  // greeting only in the first few words
  if (actMatches("greeting").some((m) => m.from < 4)) acts.add("greeting");
  for (const act of ["open_question", "empathy_statement", "reassurance", "summary", "asks_medication_list", "points_out_discrepancy", "closing"] as StudentAct[]) {
    // "How long has this been going on?" is an onset question, not the "go on" continuation cue (#124).
    const found = act === "open_question" ? actMatches(act).filter((m) => !(tokens[m.from]?.word === "going" && tokens[m.from - 1]?.word === "been")) : actMatches(act);
    if (found.length > 0) acts.add(act);
  }
  if (findAny(tokens, JARGON_TERMS).length > 0) acts.add("jargon");

  const spans = [...actMatches("empathy_statement"), ...actMatches("reassurance")];
  const hits = scanTopics(text, tokens, ctx, spans);
  let topics = [...hits.entries()].sort((a, b) => a[1].at - b[1].at).map(([topic, h]) => ({ topic, evidence: h.evidence }));

  // elliptic follow-up: no own topic, short, follow-up cue -> inherit previous topics
  let inherited = false;
  if (topics.length === 0 && (ctx.previousTopics?.length ?? 0) > 0 && tokens.length <= 9) {
    const cue = findAny(tokens, FOLLOW_UP_CUES)[0];
    const leadingAnd = tokens[0]?.word === "and" && tokens.length <= 7;
    if (cue || leadingAnd) {
      const ev = cue ? evidenceOf(text, tokens, cue) : text.slice(tokens[0]!.start, tokens[0]!.end);
      topics = ctx.previousTopics.map((topic) => ({ topic, evidence: ev }));
      inherited = true;
    }
  }

  // closed / multi question
  const cl = clauses(text);
  const questionClauses = cl.filter((c) => QUESTION_STARTS.has(c[leadIndex(c)] ?? ""));
  const startsClosed = (c: string[]): boolean => {
    const i = leadIndex(c);
    if (!AUXILIARIES.has(c[i] ?? "")) return false;
    // "can you describe / tell / list ..." is a request, not a yes/no question
    return !(["can", "could"].includes(c[i]!) && ["describe", "tell", "list", "go", "explain", "talk", "walk"].includes(c[i + 2] ?? ""));
  };
  if (cl.some(startsClosed)) acts.add("closed_question");
  if (inherited && findAny(tokens, ["how many", "how much"]).length > 0) acts.add("closed_question");
  if (questionClauses.length >= 2) acts.add("multi_question");

  // small talk / unclear
  if (findAny(tokens, ACT_LEXICON.small_talk ?? []).length > 0 && topics.length === 0) acts.add("small_talk");
  if (topics.length === 0 && acts.size === 0) acts.add(tokens.length < 2 ? "unclear" : "small_talk");

  const evidence: Partial<Record<QuestionTopic, string>> = {};
  for (const t of topics) evidence[t.topic] = t.evidence;
  return { topics: topics.map((t) => t.topic), acts: [...acts], source: "rules", evidence };
}

/** Options of {@link createRuleAnalyzer}. */
export interface RuleAnalyzerOptions {
  /** Clock for `ms` (tests). Default `performance.now`. */
  now?: () => number;
}

/**
 * Create the rule analyzer. The engine passes per turn: `previousTopics` (topics of the previous student turn),
 * `caseLexicon` (`buildCaseLexicon(caseFile, personaId)`) and optionally `lastPatientText` (unused).
 * @param options Optional clock.
 * @returns A TurnAnalyzer that never throws for any input and ignores the abort signal (it is synchronous and fast).
 */
export function createRuleAnalyzer(options: RuleAnalyzerOptions = {}): TurnAnalyzer {
  const now = options.now ?? (() => performance.now());
  return {
    async analyze(utterance: string, ctx: AnalyzerContext): Promise<TurnAnalysis> {
      const t0 = now();
      let result: Omit<TurnAnalysis, "ms">;
      try {
        const { evidence: _evidence, ...rest } = analyzeSync(utterance, ctx);
        result = rest;
      } catch {
        result = { topics: [], acts: ["unclear"], source: "rules" };
      }
      return { ...result, ms: now() - t0 };
    },
  };
}
