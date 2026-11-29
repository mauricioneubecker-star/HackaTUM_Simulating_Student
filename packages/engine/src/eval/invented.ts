/**
 * Suspected invented medical details (#176, research 16; reworked after CM-impl's plan review). Deterministic,
 * report-only screening signal for a human or judge, never a verdict. Per heard patient sentence (sentences the
 * student did not hear are skipped, `heardSentences`) and per clause, four signals:
 *
 * - **medication / symptom / history / number**: a non-negated clause makes a claim (a word of the short per-category
 *   vocabularies, a two-word phrase, or a number with a unit / frequency) and no single case text holds all its claims
 *   together. "Case text" = one effective fact (truth, lay, vague, keywords, stated untruth, onCaught; persona
 *   overrides applied), one ICE item, one pertinent negative, the chief complaint, one exam reaction, or one piece of
 *   persona wording (biography, opener, mood, inner monologue, one example phrase, one `do` rule, one exit line, name /
 *   age / occupation). Co-occurrence in one text stops case-wide coverage: "a pain tablet" is not covered by the
 *   blood-pressure tablet fact plus the chest-pain fact. A clause that conveys a case wording (`matchesWording`, the
 *   commit's matcher) is covered too. Case-wide (not per asked topic) on purpose: a hidden fact said unasked is a leak,
 *   which the leak monitor reports; counting it here again would double it.
 * - **denial** (D-CM77): a negated clause names a history, medication or symptom item that no case text has ("I've
 *   never had an operation", "no swelling" when the case is silent), or a knowledge denial ("I don't know about the
 *   family side", 3+ words, not the case's own wording) on a turn where a positive fact whose topic the student asked
 *   was withheld or blocked for want of a trigger / rapport (#183). Generic lay negatives that name nothing ("Not that
 *   I've noticed"), canned not-in-case lines (`NOT_IN_CASE_LINE`), clauses covered by a pertinent negative or a
 *   negative fact, and refusals ("I'd rather not get into that") are fine. "Not much of X" is no negation.
 * - **unreleased_answer**: the student asked how much / how often about a habit (alcohol, smoking, drugs, read from
 *   the student's words) that no fact of this persona covers, nothing was released, revealed or deflected, and a
 *   clause answers with a quantity hedge ("not much, though"): an answer the case does not give.
 *
 * Not covered: story hooks ("it feels so close to home") and inventions with no claim word or hedge. Words are matched
 * with the leak monitor's stemmer (`lightStem`) and the commit's tokeniser (`wordsOf`); the monitor's `contentStems`
 * is not used because its stop list drops exactly the generic claim words (pain, tablet, medicine) by design.
 */
import type { FactId, MvpCaseFile, MvpFact, ParsedSentence, TurnLogLine } from "@vip/shared";
import { effectiveFacts, topicsOfFact } from "../director/caseView.js";
import { heardSentences, matchesWording, normaliseChars, wordsOf } from "../engine/heard.js";
import { lightStem } from "../speaker/actorMonitor.js";
import { NOT_IN_CASE_LINE } from "../speaker/nonAnswer.js";
import { splitSentences } from "./lexicon.js";

/** Kind of a suspected invention. */
export type InventedCategory = "medication" | "symptom" | "history" | "number" | "denial" | "unreleased_answer";

/** One suspected invented sentence. */
export interface InventedFinding {
  turn: number;
  sentence: string;
  category: InventedCategory;
  /** Fact / ICE ids the Speaker anchored the sentence to (comma-joined), if any. */
  anchor?: string;
  /** Claim words / values / hedge of the clause that no case text covers. */
  terms: string[];
  /** For a #183 denial: the positive fact that was withheld or blocked on this turn. */
  blocked?: FactId;
}

/** One case text the patient may build on. */
export interface CaseUnit {
  id: string;
  /** Lower case, apostrophes normalised, plus a copy with number words as digits. */
  text: string;
  /** Raw wording (for `matchesWording`). */
  raw: string;
  stems: ReadonlySet<string>;
  /** A pertinent negative or a fact whose lay wording is a denial. */
  negative: boolean;
}

/** Short lay vocabularies per category (lower case; matched by stem, so plurals and -ing forms count). */
const VOCAB: Readonly<Record<"medication" | "symptom" | "history", readonly string[]>> = {
  medication: [
    "pill", "tablet", "medication", "medicine", "inhaler", "puffer", "insulin", "aspirin", "ibuprofen", "paracetamol",
    "painkiller", "antibiotic", "prescription", "statin", "steroid", "injection", "cream", "drops", "spray", "metformin",
  ],
  symptom: [
    "pain", "ache", "aching", "hurt", "sore", "tightness", "pressure", "burning", "stabbing", "cramp", "cough", "phlegm",
    "sputum", "fever", "temperature", "chills", "shivers", "sweats", "sweating", "nausea", "nauseous", "vomit", "dizzy",
    "dizziness", "faint", "fainted", "breathless", "wheeze", "wheezing", "palpitations", "numbness", "tingling",
    "swelling", "swollen", "rash", "itch", "itchy", "bleeding", "blood", "bruise", "bruising", "diarrhoea", "diarrhea",
    "constipation", "constipated", "thirst", "thirsty", "urine", "weight", "fatigue", "exhausted", "headache",
    "migraine", "blurry", "blurred", "seizure", "collapse", "collapsed", "appetite", "insomnia",
  ],
  history: [
    "operation", "surgery", "operated", "diagnosed", "hospital", "stroke", "diabetes", "diabetic", "cancer", "asthma",
    "allergy", "allergic", "cholesterol", "illness", "cigarette", "smoke", "smoker", "pint", "wine", "beer", "whisky",
    "vodka", "units", "vaccine", "jab",
  ],
};
/** Two-word claims single words would miss, with their category. */
const PHRASES: Readonly<Record<string, "symptom" | "history">> = {
  "heart attack": "history",
  "blood pressure": "history",
  "medical problems": "history",
  "out of breath": "symptom",
  "short of breath": "symptom",
  "racing heart": "symptom",
  "heart racing": "symptom",
  "threw up": "symptom",
};
/** Stem → category of the vocabularies (built once). */
const VOCAB_STEMS: ReadonlyMap<string, "medication" | "symptom" | "history"> = new Map(
  (Object.entries(VOCAB) as ["medication" | "symptom" | "history", readonly string[]][]).flatMap(([cat, words]) =>
    words.map((w) => [lightStem(w), cat] as const),
  ),
);

/** Number words as digits, so a value matches in either spelling ("four months" = "4 months"). */
const NUMBER_VALUES: Readonly<Record<string, string>> = {
  one: "1", two: "2", three: "3", four: "4", five: "5", six: "6", seven: "7", eight: "8", nine: "9", ten: "10",
  eleven: "11", twelve: "12", fifteen: "15", twenty: "20", thirty: "30", forty: "40", fifty: "50", sixty: "60", hundred: "100",
};
const NUMBER_WORD_RE = new RegExp(`\\b(${Object.keys(NUMBER_VALUES).join("|")})\\b`, "g");
/** A number (digits or a number word) followed by a unit or frequency. */
const VALUE_RE = new RegExp(
  `\\b(?!one day\\b)((?:\\d+(?:[.,]\\d+)?|${Object.keys(NUMBER_VALUES).join("|")}|a couple of|a few))\\s+(mg|milligrams?|kg|kilos?|pounds|stone|degrees|°c?|years?|weeks?|days?|months?|times(?: a (?:day|week))?|a day|litres?|liters?|glasses|pints|bottles|cigarettes|units|puffs)\\b`,
  "gi",
);
/** A clause that denies something (apostrophes normalised first). */
const NEGATION = /\b(no|not|never|nothing|none|nope|without)\b|n't\b/i;
/** "Not much of an appetite", "not many": a quantity, not a denial. */
const NOT_NEGATING = /\bnot (?:much|many|a lot|great|too)\b/gi;
/** Quantity hedges that answer a how-much question. */
const QUANTITY_HEDGE = /\b(not much|not many|a bit|a little|now and then|from time to time|the odd one|a few|a couple|occasionally|every so often|once in a while)\b/i;
/** A student line that asks how much / how often. */
const QUANTITY_QUESTION = /\b(how (?:much|many|often)|units?\b|per (?:day|week))/i;
/** Habit topics a how-much question can be about, by the student's words (the analyzer may tag no topic). */
const HABIT_TOPICS: Readonly<Record<string, RegExp>> = {
  alcohol: /\b(drink(?:ing|s)?|alcohol|units?|beers?|wine|pints?)\b/i,
  smoking: /\b(smok\w*|cigarettes?|tobacco)\b/i,
  drugs: /\b(drugs?|cannabis|weed)\b/i,
};
/** A gated fact's denial that claims not to know or never to have had it (#183), not a refusal or a meta answer. */
const KNOWLEDGE_DENIAL = /\b(?:(?:don't|do not) know (?:of|about)|not aware of|never (?:had|been)|(?:don't|do not) have any|(?:haven't|have not) (?:had|got) any)\b/i;
/** Clause breaks inside a sentence (not "or": "never had an operation or been in hospital" keeps its negation). */
const CLAUSE_BREAK = /\s*(?:[,;:—–]|\.\.\.|…)\s*|\s+(?:and|but|though|although)\s+/i;
/** Markup as the parser sees it (eval/checks.ts): any short `{...}`; every id inside is a ref (`{F-a, F-b}`). */
const MARKUP_RE = /\{[^{}]{0,38}\}/;
const REF_ID_RE = /[FI]-[A-Za-z0-9_-]+/g;
/** Speaker tags (`[sighs]`). */
const TAG = /\[[a-z_]+\]/g;
/** Withheld / blocked reasons that mean "a positive fact was there but gated", not "already told". */
const GATED = new Set(["no_trigger", "rapport_gate"]);
/** A refusal ("I'd rather not get into that") is in character for a gated fact, not a denial. */
const REFUSAL = /\b(rather not|not (?:get|go|going|getting) into|(?:don't|do not) want to|not talk(?:ing)? about|leave (?:it|that))\b/i;
/** Denials that name an item the case lacks (D-CM77: history, medication and symptoms, e.g. "no swelling" when the
 * case is silent). A generic lay negative ("Not that I've noticed") names nothing and is never flagged. */
const DENIAL_CATEGORIES: ReadonlySet<Claim["category"]> = new Set(["history", "medication", "symptom"]);

/** One claim of a clause. */
interface Claim {
  key: string;
  category: "medication" | "symptom" | "history" | "number";
  /** Stem (vocabulary words) or literal text (phrases, values). */
  match: { stem: string } | { text: string };
}

/**
 * Lower case, typographic apostrophes as `'`.
 * @param s Text.
 * @returns Normalised text.
 */
function norm(s: string): string {
  return s.toLowerCase().replace(/[‘’]/g, "'");
}

/**
 * Number words as digits.
 * @param s Lower-case text.
 * @returns The text with number words replaced.
 */
function digits(s: string): string {
  return s.replace(NUMBER_WORD_RE, (w) => NUMBER_VALUES[w] ?? w);
}

/**
 * A case text as a {@link CaseUnit}.
 * @param id Id for debugging.
 * @param raw Text.
 * @param negative Whether it is a denial.
 * @returns The unit.
 */
function unit(id: string, raw: string, negative = false): CaseUnit {
  const t = norm(raw);
  return { id, raw, text: `${t} \n ${digits(t)}`, stems: new Set(wordsOf(raw).map(lightStem)), negative };
}

/**
 * Whether a clause denies something ("not much of" is not a denial).
 * @param clause Normalised clause.
 * @returns True for a denial.
 */
function negated(clause: string): boolean {
  return NEGATION.test(clause.replace(NOT_NEGATING, " "));
}

/**
 * All case texts the persona may legitimately say or build on.
 * @param caseFile Case.
 * @param personaId Persona (base facts and no persona wording when unknown).
 * @returns One unit per text.
 */
export function caseUnits(caseFile: MvpCaseFile, personaId: string): CaseUnit[] {
  const p = caseFile.personas.find((x) => x.id === personaId);
  const facts: MvpFact[] = p ? effectiveFacts(caseFile, p.id) : caseFile.medical.facts;
  const out: CaseUnit[] = [];
  for (const f of facts) {
    const u = f.untruth;
    const stated = u ? (u.kind === "contradiction" ? u.statements.join(" ") : u.stated) : "";
    const caught = u?.kind === "lie" ? (u.onCaught ?? "") : "";
    out.push(unit(f.id, [f.truth, f.lay, f.vague ?? "", ...(f.keywords ?? []), stated, caught].join(" \n "), negated(norm(f.lay))));
  }
  caseFile.medical.pertinentNegatives.forEach((n, i) => out.push(unit(`negative:${i}`, n, true)));
  out.push(unit("chief_complaint", caseFile.medical.scenario.chiefComplaint));
  for (const e of caseFile.medical.exam) out.push(unit(`exam:${e.id}`, e.reaction));
  if (p) {
    const person = p.person;
    out.push(unit("person", `${person.name} ${person.age} years old ${person.occupation ?? ""}`));
    for (const [k, v] of [["biography", person.biography], ["opener", p.opener], ["mood", p.mood], ["inner", p.innerMonologue]] as const) {
      if (v) out.push(unit(`persona:${k}`, v));
    }
    p.ice.forEach((i) => out.push(unit(i.id, i.text)));
    (p.personality.rules.examplePhrases ?? []).forEach((x, i) => out.push(unit(`phrase:${i}`, x)));
    (p.personality.rules.do ?? []).forEach((x, i) => out.push(unit(`do:${i}`, x)));
    (p.endTriggers ?? []).forEach((e, i) => out.push(unit(`exit:${i}`, e.exitLine)));
  }
  return out;
}

/**
 * The claims of one clause.
 * @param clause Normalised clause.
 * @returns Vocabulary words, phrases and values.
 */
function claimsOf(clause: string): Claim[] {
  const out: Claim[] = [];
  const seen = new Set<string>();
  const add = (c: Claim): void => {
    if (!seen.has(c.key)) {
      seen.add(c.key);
      out.push(c);
    }
  };
  const phrases = Object.entries(PHRASES).filter(([ph]) => clause.includes(ph));
  for (const [ph, category] of phrases) add({ key: ph, category, match: { text: ph } });
  const inPhrase = new Set(phrases.flatMap(([ph]) => ph.split(" ").map(lightStem)));
  for (const w of wordsOf(clause)) {
    const s = lightStem(w);
    const category = VOCAB_STEMS.get(s);
    if (category && !inPhrase.has(s)) add({ key: w, category, match: { stem: s } });
  }
  for (const m of clause.matchAll(VALUE_RE)) add({ key: m[0]!, category: "number", match: { text: m[0]! } });
  return out;
}

/** Word forms the light stemmer does not join ("swollen" vs "swelling"). */
const SAME_AS: Readonly<Record<string, string>> = { swollen: lightStem("swelling") };

/**
 * Whether one unit holds a claim.
 * @param u Unit.
 * @param c Claim.
 * @returns True when covered.
 */
function holds(u: CaseUnit, c: Claim): boolean {
  if ("stem" in c.match) {
    if (u.stems.has(c.match.stem)) return true;
    const same = SAME_AS[c.key];
    if (same && u.stems.has(same)) return true;
    // The light stemmer is not closed over a word family ("shivers" → "shiv", "shivering" → "shiver"): fall back to
    // the singular form as a word start in the text.
    const base = c.key.replace(/(?:es|s)$/, "");
    return base.length >= 4 && new RegExp(`\\b${base.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`).test(u.text);
  }
  return u.text.includes(c.match.text) || u.text.includes(digits(c.match.text));
}

/**
 * The claims of a clause that no single unit holds together, or [] when covered.
 * @param clause Normalised clause.
 * @param claims Its claims.
 * @param units Candidate units.
 * @returns Uncovered claims: those no unit holds at all, or all of them when only the combination is new.
 */
function uncovered(clause: string, claims: readonly Claim[], units: readonly CaseUnit[]): Claim[] {
  if (claims.length === 0) return [];
  if (units.some((u) => claims.every((c) => holds(u, c)))) return [];
  const words = new Set(wordsOf(clause));
  const normClause = normaliseChars(clause);
  if (units.some((u) => matchesWording(words, normClause, u.raw))) return [];
  const alone = claims.filter((c) => !units.some((u) => holds(u, c)));
  return alone.length ? alone : [...claims];
}

/**
 * The units that can cover a claim: a pertinent negative ("no leg swelling") says the opposite of "my ankles are
 * swollen", so it only covers denials.
 * @param units Case units.
 * @returns Units without the pertinent negatives.
 */
function affirming(units: readonly CaseUnit[]): CaseUnit[] {
  return units.filter((u) => !u.id.startsWith("negative:"));
}

/**
 * The claim words of a sentence that the case texts do not cover (non-negated clauses only); a one-sentence view of
 * the claim signal of {@link inventedDetails}.
 * @param sentence One sentence.
 * @param units Case units ({@link caseUnits}).
 * @returns Uncovered claim words / values (empty when covered or no claim).
 */
export function uncoveredClaims(sentence: string, units: readonly CaseUnit[]): string[] {
  const out = new Set<string>();
  for (const clause of norm(sentence).split(CLAUSE_BREAK)) {
    if (!clause.trim() || negated(clause)) continue;
    for (const c of uncovered(clause, claimsOf(clause), affirming(units))) out.add(c.key);
  }
  return [...out];
}

/**
 * The sentences of a raw patient text with the refs they were anchored to (text up to a marker belongs to it).
 * @param raw `patientRaw` (Speaker markup; `{F-a}`, `{F-a, F-b}`, `{ F-a }` as the parser reads it).
 * @returns Parsed sentences (tags and markup removed; `refs` = the anchor ids, `tags` empty).
 */
export function sentencesOf(raw: string): ParsedSentence[] {
  const out: ParsedSentence[] = [];
  let rest = raw;
  for (;;) {
    const m = MARKUP_RE.exec(rest);
    const chunk = m ? rest.slice(0, m.index) : rest;
    const refs = (m ? (m[0].match(REF_ID_RE) ?? []) : []) as ParsedSentence["refs"];
    for (const text of splitSentences(chunk.replace(TAG, " ").replace(/\s+/g, " "))) out.push({ text, tags: [], refs: [...refs] });
    if (!m) return out;
    rest = rest.slice(m.index + m[0].length);
  }
}

/** Which category names a clause's finding when several claims are uncovered ("a pain tablet" is a medication). */
const CATEGORY_ORDER: readonly Claim["category"][] = ["medication", "history", "number", "symptom"];

/**
 * The category of a finding.
 * @param claims Uncovered claims of one clause (non-empty).
 * @returns The first category of {@link CATEGORY_ORDER} among them.
 */
function primaryCategory(claims: readonly Claim[]): Claim["category"] {
  return CATEGORY_ORDER.find((c) => claims.some((x) => x.category === c)) ?? claims[0]!.category;
}

/**
 * The first positive fact withheld or blocked for want of a trigger / rapport on a turn.
 * @param l Turn line.
 * @param positive The case's positive facts: id → topics.
 * @returns The fact id, or undefined.
 */
function gatedFact(l: TurnLogLine, positive: ReadonlyMap<string, ReadonlySet<string>>): FactId | undefined {
  const ids = [
    ...(l.withheld ?? []).filter((w) => GATED.has(w.why)).map((w) => w.id),
    ...l.events.flatMap((e) => {
      const m = /^release_blocked:(F-[A-Za-z0-9_-]+):([a-z_]+)$/.exec(e);
      return m && GATED.has(m[2]!) ? [m[1]!] : [];
    }),
  ];
  // The student must have asked the gated fact's topic: otherwise the denial answers something else.
  const asked = new Set<string>(l.topics ?? []);
  return ids.find((id) => [...(positive.get(id) ?? [])].some((t) => asked.has(t))) as FactId | undefined;
}

/**
 * Suspected invented medical details of one session.
 * @param lines The session's turn lines.
 * @param caseFile The case.
 * @returns Findings in turn order (at most one per sentence and category).
 */
export function inventedDetails(lines: readonly TurnLogLine[], caseFile: MvpCaseFile): InventedFinding[] {
  const first = lines[0];
  if (!first) return [];
  const units = caseUnits(caseFile, first.personaId);
  const negatives = units.filter((u) => u.negative);
  const positiveUnits = affirming(units);
  const positiveIds = new Set(units.filter((u) => /^F-/.test(u.id) && !u.negative).map((u) => u.id));
  const p = caseFile.personas.find((x) => x.id === first.personaId);
  const facts = p ? effectiveFacts(caseFile, p.id) : caseFile.medical.facts;
  const positive = new Map(facts.filter((f) => positiveIds.has(f.id)).map((f) => [f.id, new Set<string>(topicsOfFact(f))] as const));
  const scripted = units.map((u) => normaliseChars(u.raw));
  const wordSets = new Map(units.map((u) => [u, new Set(wordsOf(u.raw))] as const));
  const caseTopics = new Set<string>(facts.flatMap((f) => topicsOfFact(f)));
  const canned = new Set(Object.values(NOT_IN_CASE_LINE).flatMap((x) => [x, ...norm(x).split(CLAUSE_BREAK)].map((y) => normaliseChars(y))));
  const out: InventedFinding[] = [];
  for (const l of [...lines].sort((a, b) => a.turn - b.turn)) {
    const parsed = sentencesOf(l.patientRaw || l.patientHeard || "");
    const heard = l.patientHeard ? heardSentences(parsed, { heardText: l.patientHeard, interrupted: !!l.interrupted }) : parsed.map(() => true);
    const blocked = gatedFact(l, positive);
    const quiet = l.released.length === 0 && l.revealed.length === 0 && (l.iceRevealed ?? []).length === 0 && l.deflections.length === 0;
    // A how-much question on a habit the case says nothing about (no fact of this persona has the topic).
    const unanswered = QUANTITY_QUESTION.test(l.student ?? "")
      ? Object.entries(HABIT_TOPICS).filter(([t, re]) => re.test(l.student ?? "") && !caseTopics.has(t)).map(([t]) => t)
      : [];
    parsed.forEach((s, i) => {
      if (!heard[i] || s.text.endsWith("?") || canned.has(normaliseChars(s.text))) return;
      const found = new Map<InventedCategory, { terms: Set<string>; blocked?: FactId }>();
      const note = (cat: InventedCategory, terms: readonly string[], b?: FactId): void => {
        const f = found.get(cat) ?? { terms: new Set<string>(), ...(b ? { blocked: b } : {}) };
        for (const t of terms) f.terms.add(t);
        found.set(cat, f);
      };
      for (const clause of norm(s.text).split(CLAUSE_BREAK)) {
        if (!/\p{L}/u.test(clause) || canned.has(normaliseChars(clause))) continue;
        const claims = claimsOf(clause);
        if (negated(clause)) {
          if (REFUSAL.test(clause)) continue;
          const absent = claims.filter((c) => DENIAL_CATEGORIES.has(c.category) && !units.some((u) => holds(u, c)));
          if (absent.length) {
            note("denial", absent.map((c) => c.key));
            continue;
          }
          const n = normaliseChars(clause);
          const wordsN = wordsOf(clause).length;
          // The case's own wording, also reordered ("No time for exercise" ~ "Exercise? No time."): every content word
          // (4+ letters) of the clause in one case text.
          const content = wordsOf(clause).filter((w) => w.length >= 4);
          const own =
            (n.length >= 8 && scripted.some((x) => x.includes(n))) ||
            (content.length >= 2 && units.some((u) => content.every((w) => wordSets.get(u)!.has(w))));
          const byNegative = claims.length > 0 && uncovered(clause, claims, negatives).length === 0;
          if (blocked && wordsN >= 3 && KNOWLEDGE_DENIAL.test(clause) && !own && !byNegative) note("denial", [clause.trim()], blocked);
          continue;
        }
        const miss = uncovered(clause, claims, positiveUnits);
        if (miss.length) note(primaryCategory(miss), miss.map((c) => c.key));
        const hedge = QUANTITY_HEDGE.exec(clause);
        if (hedge && quiet && unanswered.length > 0 && claims.length === 0) note("unreleased_answer", [`${hedge[1]!} (${unanswered.join(", ")})`]);
      }
      const anchor = s.refs.length ? { anchor: s.refs.join(",") } : {};
      for (const [category, f] of found)
        out.push({ turn: l.turn, sentence: s.text, category, ...anchor, terms: [...f.terms], ...(f.blocked ? { blocked: f.blocked } : {}) });
    });
  }
  return out;
}

/**
 * Findings per category, for summary rows.
 * @param found Results of {@link inventedDetails}.
 * @returns Count per category that occurs.
 */
export function inventedByCategory(found: readonly InventedFinding[]): Partial<Record<InventedCategory, number>> {
  const out: Partial<Record<InventedCategory, number>> = {};
  for (const f of found) out[f.category] = (out[f.category] ?? 0) + 1;
  return out;
}
