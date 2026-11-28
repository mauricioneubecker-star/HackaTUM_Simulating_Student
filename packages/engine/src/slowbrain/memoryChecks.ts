/**
 * Slow brain memory checks (#159, D-CM61: "the LLM extracts, code verifies"). The slow brain proposes improvised
 * details (`improvised[]`); before one reaches the speaker's memory list, code checks that it
 *   - was really said: every distinctive word of the value occurs in one heard patient line (grounding),
 *   - is not case content: it does not repeat the wording of any fact, ICE item, biography, opener or inner monologue
 *     of the persona (released or not; the speaker already gets released wording under "Already said", and unreleased
 *     wording must never travel this way),
 *   - is not medical social history (D-CM38: smoking, alcohol, drugs, job exposures, travel, stress, sleep, sexual
 *     history are case-only) or medication,
 *   - has a label (key) that invents nothing either (`keyGrounded`).
 * Pure functions; the keeper applies them.
 */
import type { MvpCaseFile, MvpFact, PersonaId } from "@vip/shared";
import { effectiveFacts, getPersona } from "../director/caseView.js";
import { contentStems, lightStem } from "../speaker/actorMonitor.js";

/**
 * Social-history topics an improvised detail must not touch (D-CM38), as word patterns (a trailing `\\w*` covers the
 * other word forms), plus medication (medical content). Broader than the actor monitor's log-only list, because here a
 * false positive only costs one memory line (#159 cold review: favour breadth).
 */
export const SOCIAL_HISTORY_DENY: Readonly<Record<string, readonly string[]>> = {
  smoking: ["smok\\w*", "cig\\w*", "tobacco", "vap(?:e|es|ed|ing)", "fags?"],
  alcohol: ["alcohol\\w*", "beers?", "wines?", "drink\\w*", "drank", "drunk\\w*", "pints?", "whiske?y\\w*", "vodka", "spirits", "booze\\w*", "pubs?"],
  drugs: ["drugs?", "cannabis", "weed", "cocaine"],
  job_exposures: ["asbestos", "fumes?", "chemical\\w*", "solvent\\w*", "exposure\\w*", "dust"],
  travel: ["travel\\w*", "abroad", "flights?", "flew", "holiday\\w*", "trips?"],
  stress: ["stress\\w*"],
  sleep: ["sleep\\w*", "slept", "insomnia"],
  sexual_history: ["sex", "sexual\\w*"],
  medication: ["pills?", "tablets?", "medicine\\w*", "medication\\w*", "inhaler\\w*"],
};

const SOCIAL_RES: ReadonlyArray<[string, RegExp]> = Object.entries(SOCIAL_HISTORY_DENY).map(([topic, words]) => [
  topic,
  new RegExp(`(?<![\\p{L}\\p{N}])(?:${words.join("|")})(?![\\p{L}\\p{N}])`, "iu"),
]);

/**
 * The social-history topic an improvised detail touches, if any.
 * @param text Key and value of the detail.
 * @returns Topic name (a key of {@link SOCIAL_HISTORY_DENY}) or undefined.
 */
export function socialHistoryTopic(text: string): string | undefined {
  return SOCIAL_RES.find(([, re]) => re.test(text))?.[0];
}

/**
 * Collect every string inside a value (for untruth objects of any variant).
 * @param v Any value.
 * @returns Strings found, depth first.
 */
function stringsIn(v: unknown): string[] {
  if (typeof v === "string") return [v];
  if (Array.isArray(v)) return v.flatMap(stringsIn);
  if (v && typeof v === "object") return Object.values(v).flatMap(stringsIn);
  return [];
}

/**
 * All case wording of a persona: each fact's truth, lay, vague, untruth texts and felt wording (persona overrides
 * applied), and the persona's ICE texts, biography, opener and inner monologue. Each entry is one source text.
 * @param caseFile The case.
 * @param personaId Persona id.
 * @returns Non-empty source texts.
 */
export function caseWording(caseFile: MvpCaseFile, personaId: PersonaId): string[] {
  const persona = getPersona(caseFile, personaId);
  const ofFact = (f: MvpFact): string[] => [f.truth, f.lay, f.vague ?? "", ...stringsIn(f.untruth), f.body?.felt ?? ""];
  return [
    ...effectiveFacts(caseFile, personaId).flatMap(ofFact),
    ...persona.ice.map((i) => i.text),
    persona.person.biography,
    persona.opener,
    persona.innerMonologue ?? "",
  ].filter((t) => t.trim().length > 0);
}

/** Precomputed content stems of case wording (one set per source text). */
export type CaseStems = ReadonlyArray<ReadonlySet<string>>;

/**
 * Precompute the content stems of case wording once per session.
 * @param sources Case wording ({@link caseWording}).
 * @returns One stem set per source.
 */
export function caseStems(sources: readonly string[]): CaseStems {
  return sources.map((t) => contentStems(t));
}

/**
 * Whether an improvised detail repeats case wording: it shares at least 2 content stems with one source text, or
 * at least 1 that makes up half or more of the detail's own content stems. Checked on the value only (#159 cold
 * review: a generic key such as "hobby" would match "hobbies" in a biography).
 * @param text The detail's value.
 * @param sources Case stems ({@link caseStems}).
 * @returns True when the detail must be dropped.
 */
export function overlapsCaseWording(text: string, sources: CaseStems): boolean {
  const own = contentStems(text);
  if (own.size === 0) return false;
  return sources.some((src) => {
    let shared = 0;
    for (const s of own) if (src.has(s)) shared += 1;
    return shared >= 2 || (shared >= 1 && shared * 2 >= own.size);
  });
}

/** Words that carry no detail (left out of the grounding check). */
const GROUND_STOP = new Set([
  "a", "an", "the", "and", "or", "but", "of", "to", "in", "on", "at", "for", "with", "by", "from", "as", "is", "are", "was",
  "were", "be", "been", "he", "she", "they", "it", "his", "her", "hers", "him", "their", "them", "i", "me", "my", "mine",
  "we", "our", "us", "you", "your", "has", "have", "had", "who", "that", "this", "these", "those", "there", "called",
  "named", "name", "s", "not", "no", "patient", "patients", "very", "about", "some",
]);

/**
 * Lower-case word tokens of a text (curly apostrophes normalised, split at apostrophes), stop words dropped, each
 * reduced with the monitor's light stemmer.
 * @param text Text.
 * @returns Tokens in order.
 */
function groundTokens(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[‘’]/g, "'")
    .split(/[^\p{L}\p{N}]+/u)
    .filter((w) => w && !GROUND_STOP.has(w))
    .map(lightStem);
}

/**
 * Grounding: whether a detail's value was said by the patient. Some heard patient line must contain every name or
 * number of the value (capitalised words after the first word, and digits) and at least two thirds of its words
 * (stemmed). The first word is not an anchor, because values are often written sentence-style ("Likes gardening").
 * @param value The detail's value (the key is a label and is not checked).
 * @param patientLines Patient lines as heard so far.
 * @returns True when grounded; a value with no checkable word is not grounded.
 */
export function groundedInPatientLines(value: string, patientLines: readonly string[]): boolean {
  const words = groundTokens(value);
  if (words.length === 0) return false;
  const anchors = new Set(
    [...value.replace(/[‘’]/g, "'").matchAll(/[\p{L}\p{N}]+/gu)]
      .map((m) => m[0])
      .filter((w, i) => (i > 0 && /^\p{Lu}/u.test(w)) || /^\d+$/.test(w))
      .map((w) => lightStem(w.toLowerCase()))
      .filter((w) => !GROUND_STOP.has(w)),
  );
  const need = Math.ceil((words.length * 2) / 3);
  return patientLines.some((line) => {
    const have = new Set(groundTokens(line));
    for (const a of anchors) if (!have.has(a)) return false;
    return words.filter((w) => have.has(w)).length >= need;
  });
}

/**
 * Grounding of a key (#159 cold review): the key is shown to the speaker as `key: value`, so it must not invent
 * anything either. A one-word key is a label and passes; a longer key needs every capitalised word and digit, and at
 * least half of its words, somewhere in the heard patient lines.
 * @param key The detail's label.
 * @param patientLines Patient lines as heard so far.
 * @returns True when the key may be stored.
 */
export function keyGrounded(key: string, patientLines: readonly string[]): boolean {
  const words = groundTokens(key);
  if (words.length <= 1) return true;
  const heard = new Set(patientLines.flatMap(groundTokens));
  const names = [...key.matchAll(/[\p{L}\p{N}]+/gu)].map((m) => m[0]).filter((w) => /^\p{Lu}/u.test(w) || /^\d+$/.test(w));
  if (names.some((n) => !heard.has(lightStem(n.toLowerCase())))) return false;
  return words.filter((w) => heard.has(w)).length * 2 >= words.length;
}

/**
 * Whether two values of the same key mean the same detail (#159 cold review): equal after normalising, or one
 * contains the other ("dog Rex" / "a dog named Rex").
 * @param a Stored value.
 * @param b New value.
 * @returns True when the new value is no overwrite.
 */
export function sameDetail(a: string, b: string): boolean {
  const n = (v: string): string => groundTokens(v).join(" ");
  const x = n(a);
  const y = n(b);
  return x === y || (x.length > 0 && y.length > 0 && (` ${x} `.includes(` ${y} `) || ` ${y} `.includes(` ${x} `)));
}
