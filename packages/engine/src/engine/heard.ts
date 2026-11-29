/**
 * What did the student actually hear? (T-CM2 S1.4a / S1.5b, brief §4.4 commit; CONTRACTS §5 commit semantics, 0.1.3.)
 *
 * - Our Speaker (marker-based): a sentence counts as heard if the heard text covers ≥ 90 % of its normalised
 *   characters and misses ≤ 8 of them, cut back to whole words (voice: LiveKit's cut-off estimate is approximate),
 *   and no missing token is a number (digits or a number word: numbers carry doses, pack-years, blood pressure);
 *   a release counts as heard if a heard sentence carries its `{F-id}` / `{I-id}` ref. No ref at all → heard only if
 *   not interrupted and the stream completed (`missing_ref:x`);
 *   refs to items not released this turn → ignored (`unexpected_ref:x`).
 * - External speaker (marker-free): a release counts as heard if the heard transcript matches its wording or case
 *   keywords; no match → heard if not interrupted (`unconfirmed_release:x`), else unheard. A hidden, unreleased fact
 *   that matches → `leak_suspect:F-x`, never revealed.
 *
 * The matcher is a small token-overlap matcher. TODO(T-CM2 S1.2 merge): reuse the RuleAnalyzer's matcher
 * (lexicon + fuse.js) once `director/analyzer.ts` lands, so analyzer and commit agree on "same words".
 */
import type { FactId, IceId, MvpFact, MvpIce, ParsedSentence, SpokenReport, TurnPlan } from "@vip/shared";
import { NON_DISCRIMINATING_KEYWORDS } from "../director/caseView.js";
import { toFirstPerson } from "./personShift.js";
import { withoutNegativeAnswers } from "../speaker/askedNegatives.js";

/** Share of a sentence's normalised characters that must be covered for it to count as heard. */
export const HEARD_SENTENCE_COVERAGE = 0.9;
/** Max normalised characters a heard sentence may miss at its end (on top of the coverage share). */
export const HEARD_SENTENCE_MAX_MISSING = 8;
/** Share of a wording's content words that must occur in the heard text for a marker-free match. */
export const WORDING_OVERLAP = 0.6;
/**
 * Spelled numbers: a sentence missing one of these (or any digit) at its end is not heard. Local list because the
 * actor monitor's `NUMBER_WORDS` (speaker/actorMonitor.ts) is not exported and stops at sixty.
 */
export const HEARD_NUMBER_WORDS: ReadonlySet<string> = new Set([
  "zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten",
  "eleven", "twelve", "thirteen", "fourteen", "fifteen", "sixteen", "seventeen", "eighteen", "nineteen", "twenty",
  "thirty", "forty", "fifty", "sixty", "seventy", "eighty", "ninety", "hundred", "thousand", "half", "dozen",
]);

/**
 * Whether a whitespace token is a number: it contains a digit, or one of its parts ("thirty-five") is a number word.
 * @param token Raw token of a sentence.
 * @returns True for "2.5", "120/80", "twenty", "thirty-five", "half".
 */
export function isNumberToken(token: string): boolean {
  return /\p{N}/u.test(token) || wordsOf(token).some((w) => HEARD_NUMBER_WORDS.has(w));
}

/** Outcome of resolving one commit. */
export interface HeardResolution {
  facts: Set<FactId>;
  ice: Set<IceId>;
  events: string[];
}

/**
 * Normalise for coverage: lower case, letters and digits only.
 * @param s Text.
 * @returns Normalised text without spaces or punctuation.
 */
export function normaliseChars(s: string): string {
  return s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "");
}

/**
 * Words of a text: lower case, apostrophes dropped, split on non-alphanumerics.
 * @param s Text.
 * @returns Words.
 */
export function wordsOf(s: string): string[] {
  return s
    .toLowerCase()
    .replace(/['’]/g, "")
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean);
}

/**
 * Which sentences were heard. A sentence counts as heard when the heard text covers at least
 * HEARD_SENTENCE_COVERAGE of its normalised characters **and** misses at most HEARD_SENTENCE_MAX_MISSING of them;
 * the coverage is first cut back to the end of the last complete whitespace-separated token, so a truncated word
 * ("six" for "sixty", "thirty" for "thirty-five", "2" for "2.5") never counts. A sentence whose missing tokens
 * include a number (isNumberToken: digits or a number word) is never heard, however short the missing part.
 * @param sentences Parsed sentences of the reply (clean text).
 * @param spoken Heard text and interruption flag.
 * @returns One flag per sentence.
 */
export function heardSentences(sentences: readonly ParsedSentence[], spoken: SpokenReport): boolean[] {
  // An empty sentence was never spoken (the canary cut keeps a dropped sentence as text "" with its refs, #49).
  if (!spoken.interrupted) return sentences.map((s) => s.text.trim() !== "");
  const norms = sentences.map((s) => normaliseChars(s.text));
  const full = norms.join("");
  const heard = normaliseChars(spoken.heardText);
  let common = 0;
  while (common < heard.length && common < full.length && heard[common] === full[common]) common++;
  // A heard text that is (nearly) a prefix of the reply covers its own length; otherwise only the common prefix.
  const raw = common >= 0.8 * heard.length ? Math.min(heard.length, full.length) : common;
  // Token ends in normalised characters; whitespace alone ends a token, so "thirty" never counts for "thirty-five"
  // nor "2" for "2.5" (splitting on "-" or "." would make those word ends).
  const tokens: { end: number; sentence: number; number: boolean }[] = [];
  let offset = 0;
  sentences.forEach((s, sentence) => {
    for (const token of s.text.split(/\s+/)) {
      const len = normaliseChars(token).length;
      if (len === 0) continue;
      offset += len;
      tokens.push({ end: offset, sentence, number: isNumberToken(token) });
    }
  });
  // Snap down to the end of the last complete token.
  let coverage = 0;
  for (const t of tokens) if (t.end <= raw) coverage = t.end;
  const missingNumber = new Set(tokens.filter((t) => t.end > coverage && t.number).map((t) => t.sentence));
  let start = 0;
  return norms.map((n, i) => {
    const needed = start + Math.max(Math.ceil(HEARD_SENTENCE_COVERAGE * n.length), n.length - HEARD_SENTENCE_MAX_MISSING);
    start += n.length;
    return n.length > 0 && coverage >= needed && !missingNumber.has(i);
  });
}

/**
 * Marker-based resolution (our Speaker).
 * @param plan The turn's plan.
 * @param sentences Parsed sentences (with refs) at commit time.
 * @param spoken Heard text and interruption flag.
 * @param completed Whether the Speaker stream ran to its end cleanly. A release without any ref is heard only if
 *   the reply was not interrupted **and** completed: otherwise its sentence may never have been generated.
 * @returns Heard facts / ICE and events (`missing_ref:x`, `unexpected_ref:x`).
 */
export function resolveMarked(
  plan: Pick<TurnPlan, "releases" | "iceReleases">,
  sentences: readonly ParsedSentence[],
  spoken: SpokenReport,
  completed: boolean,
): HeardResolution {
  const flags = heardSentences(sentences, spoken);
  const carried = new Set<string>();
  const heardRefs = new Set<string>();
  sentences.forEach((s, i) => {
    for (const r of s.refs) {
      carried.add(r);
      if (flags[i]) heardRefs.add(r);
    }
  });
  const events: string[] = [];
  const decide = (id: string): boolean => {
    if (carried.has(id)) return heardRefs.has(id);
    events.push(`missing_ref:${id}`);
    return !spoken.interrupted && completed;
  };
  const facts = new Set<FactId>(plan.releases.filter((r) => decide(r.id)).map((r) => r.id));
  const ice = new Set<IceId>(plan.iceReleases.filter((r) => decide(r.id)).map((r) => r.id));
  const planned = new Set<string>([...plan.releases.map((r) => r.id), ...plan.iceReleases.map((r) => r.id)]);
  for (const ref of carried) if (!planned.has(ref)) events.push(`unexpected_ref:${ref}`);
  return { facts, ice, events };
}

/**
 * Whether a text conveys a wording: the normalised wording occurs in it, or ≥ WORDING_OVERLAP of the wording's
 * content words (≥ 4 letters, or numbers) do.
 * @param heardWords Words of the heard text.
 * @param heardNorm Normalised heard text.
 * @param wording Wording to look for.
 * @param ignore Words that do not count as evidence (leak check, #151: words of the wordings released this turn).
 * @returns True on a match.
 * Exported for the #176 invented-detail metric (a sentence that conveys a case wording is covered).
 */
export function matchesWording(
  heardWords: ReadonlySet<string>,
  heardNorm: string,
  wording: string,
  ignore?: ReadonlySet<string>,
): boolean {
  const norm = normaliseChars(wording);
  if (norm.length >= 6 && heardNorm.includes(norm)) return true;
  const all = [...new Set(wordsOf(wording).filter((w) => w.length >= 4 || /\d/.test(w)))];
  if (all.length === 0) return false;
  const passes = (content: readonly string[]): boolean => {
    const hits = content.filter((w) => heardWords.has(w)).length;
    return hits >= Math.min(2, content.length) && hits / content.length >= WORDING_OVERLAP;
  };
  const distinct = ignore ? all.filter((w) => !ignore.has(w)) : all;
  if (distinct.length >= 2 || distinct.length === all.length) return passes(distinct);
  // Fewer than 2 distinctive words left (#151 review): never judge on a single word. With none left the unfiltered check
  // decides; with one left that word must be heard as well as the unfiltered check passing.
  if (distinct.length === 0) return passes(all);
  return distinct.every((w) => heardWords.has(w)) && passes(all);
}

/**
 * Distinct case keywords of a fact found in the heard words (prefix match for words ≥ 4 letters: "smoke" ~ "smoking").
 * @param heardWords Words of the heard text.
 * @param heardText Lower-cased heard text (for multi-word keywords).
 * @param keywords Case keywords.
 * @param ignore Words of this turn's released wordings: a keyword made only of them is no evidence (#151).
 * @returns Number of distinct keyword hits.
 */
function keywordHits(
  heardWords: readonly string[],
  heardText: string,
  keywords: readonly string[] | undefined,
  ignore?: ReadonlySet<string>,
): number {
  let hits = 0;
  for (const raw of keywords ?? []) {
    const k = raw.trim().toLowerCase();
    if (!k || NON_DISCRIMINATING_KEYWORDS.has(k)) continue;
    if (ignore && k.split(/\s+/).every((w) => ignore.has(w))) continue;
    const found = k.includes(" ")
      ? heardText.includes(k)
      : heardWords.some((w) => w === k || (k.length >= 4 && w.startsWith(k)));
    if (found) hits++;
  }
  return hits;
}

/**
 * Marker-free resolution (external speaker, CONTRACTS §5 0.1.3).
 * @param plan The turn's plan.
 * @param spoken Heard transcript and interruption flag.
 * @param facts Effective facts by id.
 * @param ice The persona's ICE items.
 * @param hiddenUnreleased Facts that are hidden and not released this turn (leak candidates).
 * @returns Heard facts / ICE and events (`unconfirmed_release:x`, `leak_suspect:F-x`).
 */
export function resolveUnmarked(
  plan: Pick<TurnPlan, "releases" | "iceReleases">,
  spoken: SpokenReport,
  facts: ReadonlyMap<FactId, MvpFact>,
  ice: readonly MvpIce[],
  hiddenUnreleased: readonly MvpFact[],
  askedNegatives: readonly string[] = [],
): HeardResolution {
  const heardWordList = wordsOf(spoken.heardText);
  const heardWords = new Set(heardWordList);
  const heardNorm = normaliseChars(spoken.heardText);
  const heardLower = spoken.heardText.toLowerCase();
  const events: string[] = [];
  const decide = (id: string, matched: boolean): boolean => {
    if (matched) return true;
    if (spoken.interrupted) return false;
    events.push(`unconfirmed_release:${id}`);
    return true;
  };
  const heardFacts = new Set<FactId>();
  for (const r of plan.releases) {
    const fact = facts.get(r.id);
    const matched =
      matchesWording(heardWords, heardNorm, r.say) || keywordHits(heardWordList, heardLower, fact?.keywords) > 0;
    if (decide(r.id, matched)) heardFacts.add(r.id);
  }
  const heardIce = new Set<IceId>();
  for (const r of plan.iceReleases) {
    const text = ice.find((i) => i.id === r.id)?.text ?? r.text;
    // The template speaker says the first-person shift of the note (#158), so accept either wording.
    const matched = matchesWording(heardWords, heardNorm, text) || matchesWording(heardWords, heardNorm, toFirstPerson(text));
    if (decide(r.id, matched)) heardIce.add(r.id);
  }
  // #151: words the turn legitimately released (e.g. "a few minutes", "then it eases" of F-relief) are no evidence
  // that a different, still hidden fact (F-duration) leaked; only the distinctive overlap counts.
  const releasedWords = new Set<string>([
    ...plan.releases.flatMap((r) => wordsOf(r.say)),
    ...plan.iceReleases.flatMap((r) => {
      const t = ice.find((i) => i.id === r.id)?.text ?? r.text;
      return [...wordsOf(t), ...wordsOf(toFirstPerson(t))];
    }),
  ]);
  const leakText = withoutNegativeAnswers(spoken.heardText, askedNegatives);
  const leakWords = wordsOf(leakText);
  const leakWordSet = new Set(leakWords);
  const leakNorm = normaliseChars(leakText);
  for (const fact of hiddenUnreleased) {
    const wordings = [fact.lay, fact.vague, fact.untruth?.kind === "contradiction" ? undefined : fact.untruth?.stated];
    const leaked =
      wordings.some((w) => w !== undefined && matchesWording(leakWordSet, leakNorm, w, releasedWords)) ||
      keywordHits(leakWords, leakText.toLowerCase(), fact.keywords, releasedWords) >= 2;
    if (leaked) events.push(`leak_suspect:${fact.id}`);
  }
  return { facts: heardFacts, ice: heardIce, events };
}
