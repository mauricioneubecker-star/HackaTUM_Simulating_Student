/**
 * Suspected invented medical details (#176, research 16). A patient sentence that makes a medical claim (a symptom,
 * medication, number with a unit or frequency, or a history item) whose claim words appear nowhere in this persona's
 * case texts is reported as a suspected invention. Every sentence is checked, also those the Speaker anchored to a fact
 * with a marker (`…a bottle most evenings.{F-alcohol}`): the first check run found the real case of an anchored onset
 * sentence that said "six weeks … coming more often" for a fact that says "about 4 months, same pattern throughout".
 *
 * Deliberately conservative and deterministic: negated clauses ("Not that I've noticed", "No, never") are skipped,
 * because a lay negative is the rule for anything not in the case (CLAUDE.md §3); questions are skipped; a claim word
 * that occurs anywhere in the case texts (the persona's effective facts: truth / lay / vague / stated, pertinent
 * negatives, chief complaint, exam reactions, ICE, name / age / occupation, biography, opener, mood, inner monologue,
 * example phrases, exit lines) counts as covered. A value ("four months") is covered when the case has it in digits or
 * words. Details a lying patient must not add (`doNotAdd`) are not part of the corpus. It is a screening signal for a
 * human or judge, not a verdict: a family member's age ("my grandson is ten years old") still shows up.
 */
import type { MvpCaseFile, MvpFact, TurnLogLine } from "@vip/shared";
import { effectiveFacts } from "../director/caseView.js";

/** One suspected invented sentence. */
export interface InventedFinding {
  turn: number;
  sentence: string;
  /** Fact / ICE id the Speaker anchored the sentence to, if any. */
  anchor?: string;
  /** Claim words of the sentence that the case texts do not contain. */
  terms: string[];
}

/** Lay claim vocabulary: symptoms, medication, history (lower case; matched as whole words, plural `s` allowed). */
const CLAIM_WORDS = [
  // symptoms
  "pain", "ache", "aching", "hurt", "hurts", "sore", "tightness", "pressure", "burning", "stabbing", "cramp", "cramps",
  "cough", "coughing", "phlegm", "sputum", "fever", "temperature", "chills", "shivers", "shivering", "sweats",
  "sweating", "nausea", "nauseous", "vomit", "vomiting", "dizzy", "dizziness", "faint", "fainted", "fainting",
  "breathless", "wheeze", "wheezing", "palpitations", "numb", "numbness", "tingling", "swelling", "swollen", "rash",
  "itch", "itching", "itchy", "bleeding", "blood", "bruise", "bruising", "diarrhoea", "diarrhea", "constipation",
  "constipated", "thirst", "thirsty", "urine", "weight", "fatigue", "exhausted", "headache", "headaches", "migraine",
  "blurry", "blurred", "seizure", "fits", "collapse", "collapsed",
  // medication
  "pill", "tablet", "medication", "medicine", "inhaler", "insulin", "aspirin", "ibuprofen", "paracetamol",
  "antibiotic", "antibiotics", "prescription", "statin", "statins",
  // history and risk factors
  "operation", "surgery", "operated", "diagnosed", "hospital", "stroke", "diabetes", "diabetic", "cancer", "asthma",
  "allergy", "allergic", "cholesterol", "cigarette", "cigarettes", "smoke", "smoking", "smoker", "pint", "pints", "wine",
  "beer", "whisky", "vodka", "units",
] as const;
const CLAIM_RE = new RegExp(`\\b(${CLAIM_WORDS.join("|")})s?\\b`, "gi");
/** Two-word claims that single words would miss. */
const CLAIM_PHRASES = ["heart attack", "blood pressure", "out of breath", "short of breath", "chest pain", "threw up"];
/** A number (digits or a number word) followed by a unit or frequency. */
const NUMBER_WORD_LIST = [
  "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven", "twelve", "fifteen", "twenty",
  "thirty", "forty", "fifty", "sixty", "hundred",
] as const;
const NUMBER_VALUES: Readonly<Record<string, string>> = {
  one: "1", two: "2", three: "3", four: "4", five: "5", six: "6", seven: "7", eight: "8", nine: "9", ten: "10",
  eleven: "11", twelve: "12", fifteen: "15", twenty: "20", thirty: "30", forty: "40", fifty: "50", sixty: "60", hundred: "100",
};
const NUMBER_WORDS = NUMBER_WORD_LIST.join("|");
const NUMBER_WORD_RE = new RegExp(`\\b(${NUMBER_WORDS})\\b`, "g");
const VALUE_RE = new RegExp(
  `\\b((?:\\d+(?:[.,]\\d+)?|${NUMBER_WORDS}|a couple of|a few))\\s+(mg|milligrams?|kg|kilos?|pounds|stone|degrees|°c?|years?|weeks?|days?|months?|times(?: a (?:day|week))?|a day|litres?|liters?|glasses|pints|bottles|cigarettes|units|puffs)\\b`,
  "gi",
);
/** A clause that denies something (lay negatives are allowed for anything not in the case; apostrophes normalised). */
const NEGATION = /\b(no|not|never|nothing|none|nope|don't|doesn't|didn't|haven't|hasn't|isn't|wasn't|aren't|can't|won't|without)\b|n't\b/i;
/** Clause breaks inside a sentence ("No idea, but my ankles are swollen"). */
const CLAUSE_BREAK = /,\s*but\s+|;\s*|\s+but\s+/i;
/** Speaker tags (`[sighs]`). */
const TAG = /\[[a-z_]+\]/g;
/** Markup as the real parser sees it (eval/checks.ts): any short `{...}`; every id inside is a ref (`{F-a, F-b}`). */
const MARKUP_RE = /\{[^{}]{0,38}\}/;
const REF_ID_RE = /[FI]-[A-Za-z0-9_-]+/g;
/** Abbreviations whose dot does not end a sentence. */
const ABBREV_RE = /\b(Dr|Mr|Mrs|Ms|St)\.(?=\s)/g;

/**
 * Lower case, typographic apostrophes as `'`.
 * @param s Text.
 * @returns Normalised text.
 */
function norm(s: string): string {
  return s.toLowerCase().replace(/[\u2018\u2019]/g, "'");
}

/**
 * Number words as digits ("four months" → "4 months"), so a value matches in either spelling.
 * @param s Lower-case text.
 * @returns The text with number words replaced.
 */
function digits(s: string): string {
  return s.replace(NUMBER_WORD_RE, (w) => NUMBER_VALUES[w] ?? w);
}

/**
 * All texts of the case the persona may legitimately say or build on, lower case.
 * @param caseFile Case.
 * @param personaId Persona.
 * @returns One string.
 */
export function caseCorpus(caseFile: MvpCaseFile, personaId: string): string {
  const parts: string[] = [caseFile.medical.scenario.chiefComplaint];
  const p = caseFile.personas.find((x) => x.id === personaId);
  const facts: MvpFact[] = p ? effectiveFacts(caseFile, p.id) : caseFile.medical.facts;
  for (const f of facts) {
    parts.push(f.truth, f.lay, f.vague ?? "", ...(f.keywords ?? []));
    const u = f.untruth;
    if (u) parts.push(u.kind === "contradiction" ? u.statements.join(" ") : u.stated, u.kind === "lie" ? (u.onCaught ?? "") : "");
  }
  parts.push(...caseFile.medical.pertinentNegatives, ...caseFile.medical.exam.map((e) => e.reaction));
  if (p) {
    const person = p.person;
    parts.push(person.name, `${person.age} years old`, `${person.age} years`, person.occupation ?? "", person.biography ?? "");
    parts.push(p.opener, p.mood, p.innerMonologue ?? "", ...p.ice.map((i) => i.text));
    parts.push(...(p.personality.rules.examplePhrases ?? []), ...(p.personality.rules.do ?? []));
    parts.push(...(p.endTriggers ?? []).map((e) => e.exitLine));
  }
  const text = norm(parts.join(" \n "));
  return `${text} \n ${digits(text)}`;
}

/**
 * The sentences of a raw patient text with the marker they were anchored to (text up to a marker belongs to it).
 * @param raw `patientRaw` (Speaker markup; `{F-a}`, `{F-a, F-b}`, `{ F-a }` as the parser reads it).
 * @returns Sentences (tags and markup removed) and their anchor ids (comma-joined), if any.
 */
export function sentencesOf(raw: string): { sentence: string; anchor?: string }[] {
  const out: { sentence: string; anchor?: string }[] = [];
  let rest = raw;
  for (;;) {
    const m = MARKUP_RE.exec(rest);
    const chunk = m ? rest.slice(0, m.index) : rest;
    const ids = m ? (m[0].match(REF_ID_RE) ?? []) : [];
    const anchor = ids.length ? ids.join(",") : undefined;
    for (const s of chunk.replace(TAG, " ").replace(ABBREV_RE, "$1").split(/(?<=[.!?…])\s+/)) {
      const sentence = s.replace(/\s+/g, " ").trim();
      if (/\p{L}/u.test(sentence)) out.push(anchor ? { sentence, anchor } : { sentence });
    }
    if (!m) return out;
    rest = rest.slice(m.index + m[0].length);
  }
}

/**
 * A crude stem, so a paraphrase of a case word counts as covered ("tightness" ~ "tight", "coughing" ~ "cough").
 * @param w Lower-case word.
 * @returns The word without a common suffix (at least 4 letters kept).
 */
export function stem(w: string): string {
  const m = /^(.{4,}?)(?:ness|ing|ed|es|s|y)$/.exec(w);
  return m ? m[1]! : w;
}

/**
 * The claim words of a sentence the corpus does not contain.
 * @param sentence One sentence.
 * @param corpus Case corpus ({@link caseCorpus}).
 * @returns Uncovered claim words / values (empty when covered or no claim).
 */
export function uncoveredClaims(sentence: string, corpus: string): string[] {
  const s = norm(sentence);
  const out = new Set<string>();
  const covered = (w: string): boolean => new RegExp(`\\b${stem(w).replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`, "i").test(corpus);
  for (const m of s.matchAll(CLAIM_RE)) if (!covered(m[1]!)) out.add(m[1]!);
  for (const ph of CLAIM_PHRASES) if (s.includes(ph) && !corpus.includes(ph)) out.add(ph);
  for (const m of s.matchAll(VALUE_RE)) {
    const v = m[0]!;
    if (!corpus.includes(v) && !corpus.includes(digits(v))) out.add(v);
  }
  return [...out];
}

/**
 * Suspected invented medical details of one session.
 * @param lines The session's turn lines.
 * @param caseFile The case.
 * @returns Findings in turn order.
 */
export function inventedDetails(lines: readonly TurnLogLine[], caseFile: MvpCaseFile): InventedFinding[] {
  const first = lines[0];
  if (!first) return [];
  const corpus = caseCorpus(caseFile, first.personaId);
  const out: InventedFinding[] = [];
  for (const l of [...lines].sort((a, b) => a.turn - b.turn)) {
    const raw = l.patientRaw ?? l.patientHeard ?? "";
    for (const { sentence, anchor } of sentencesOf(raw)) {
      if (sentence.endsWith("?")) continue;
      const terms = new Set<string>();
      for (const clause of norm(sentence).split(CLAUSE_BREAK)) {
        if (!NEGATION.test(clause)) for (const t of uncoveredClaims(clause, corpus)) terms.add(t);
      }
      if (terms.size) out.push({ turn: l.turn, sentence, ...(anchor ? { anchor } : {}), terms: [...terms] });
    }
  }
  return out;
}
