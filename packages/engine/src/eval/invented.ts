/**
 * Suspected invented medical details (#176, research 16). A patient sentence that makes a medical claim (a symptom,
 * medication, number with a unit or frequency, or a history item) whose claim words appear nowhere in this persona's
 * case texts is reported as a suspected invention. Every sentence is checked, also those the Speaker anchored to a fact
 * with a marker (`…a bottle most evenings.{F-alcohol}`): the first check run found the real case of an anchored onset
 * sentence that said "six weeks … coming more often" for a fact that says "about 4 months, same pattern throughout".
 *
 * Deliberately conservative and deterministic: negated sentences ("Not that I've noticed", "No, never") are skipped,
 * because a lay negative is the rule for anything not in the case (CLAUDE.md §3); questions are skipped; a claim word
 * that occurs anywhere in the case texts (facts' truth / lay / vague / stated, overrides, pertinent negatives, ICE,
 * biography, opener, mood, inner monologue, example phrases, exit lines) counts as covered. It is a screening signal
 * for a human or judge, not a verdict.
 */
import type { MvpCaseFile, TurnLogLine } from "@vip/shared";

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
const NUMBER_WORDS = "one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|fifteen|twenty|thirty|forty|fifty|sixty|hundred";
const VALUE_RE = new RegExp(
  `\\b((?:\\d+(?:[.,]\\d+)?|${NUMBER_WORDS}|a couple of|a few))\\s+(mg|milligrams?|kg|kilos?|pounds|stone|degrees|°c?|years?|weeks?|days?|months?|times(?: a (?:day|week))?|a day|litres?|liters?|glasses|pints|bottles|cigarettes|units|puffs)\\b`,
  "gi",
);
/** A sentence that denies something (lay negatives are allowed for anything not in the case). */
const NEGATION = /\b(no|not|never|nothing|none|nope|don't|doesn't|didn't|haven't|hasn't|isn't|wasn't|aren't|can't|won't|without)\b|n't\b/i;
/** Speaker tags (`[sighs]`). */
const TAG = /\[[a-z_]+\]/g;

/**
 * All texts of the case the persona may legitimately say or build on, lower case.
 * @param caseFile Case.
 * @param personaId Persona.
 * @returns One string.
 */
export function caseCorpus(caseFile: MvpCaseFile, personaId: string): string {
  const parts: string[] = [];
  for (const f of caseFile.medical.facts) {
    parts.push(f.truth, f.lay, f.vague ?? "", ...(f.keywords ?? []));
    const u = f.untruth;
    if (u) parts.push(u.kind === "contradiction" ? u.statements.join(" ") : u.stated);
  }
  parts.push(...caseFile.medical.pertinentNegatives);
  const p = caseFile.personas.find((x) => x.id === personaId);
  if (p) {
    parts.push(p.person.biography ?? "", p.opener, p.mood, p.innerMonologue ?? "", ...p.ice.map((i) => i.text));
    parts.push(...(p.personality.rules.examplePhrases ?? []), ...(p.personality.rules.do ?? []));
    parts.push(...(p.endTriggers ?? []).map((e) => e.exitLine));
    for (const o of Object.values(p.factOverrides ?? {})) if (o) parts.push(JSON.stringify(o));
  }
  return parts.join(" \n ").toLowerCase();
}

/**
 * The sentences of a raw patient text with the marker they were anchored to (text up to a marker belongs to it).
 * @param raw `patientRaw` (Speaker markup).
 * @returns Sentences (tags removed) and their anchor id, if any.
 */
export function sentencesOf(raw: string): { sentence: string; anchor?: string }[] {
  const out: { sentence: string; anchor?: string }[] = [];
  let rest = raw;
  for (;;) {
    const m = /\{([FI]-[A-Za-z0-9_-]+)\}/.exec(rest);
    const chunk = m ? rest.slice(0, m.index) : rest;
    for (const s of chunk.replace(TAG, " ").split(/(?<=[.!?…])\s+/)) {
      const sentence = s.replace(/\s+/g, " ").trim();
      if (/\p{L}/u.test(sentence)) out.push(m ? { sentence, anchor: m[1]! } : { sentence });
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
 * @param corpus Lower-case case corpus.
 * @returns Uncovered claim words / values (empty when covered or no claim).
 */
export function uncoveredClaims(sentence: string, corpus: string): string[] {
  const s = sentence.toLowerCase();
  const out = new Set<string>();
  const covered = (w: string): boolean => new RegExp(`\\b${stem(w).replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`, "i").test(corpus);
  for (const m of s.matchAll(CLAIM_RE)) if (!covered(m[1]!)) out.add(m[1]!);
  for (const ph of CLAIM_PHRASES) if (s.includes(ph) && !corpus.includes(ph)) out.add(ph);
  for (const m of s.matchAll(VALUE_RE)) if (!corpus.includes(m[0]!.toLowerCase())) out.add(m[0]!.toLowerCase());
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
      if (sentence.endsWith("?") || NEGATION.test(sentence)) continue;
      const terms = uncoveredClaims(sentence, corpus);
      if (terms.length) out.push({ turn: l.turn, sentence, ...(anchor ? { anchor } : {}), terms });
    }
  }
  return out;
}
