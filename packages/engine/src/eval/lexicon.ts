/**
 * Lexicons and text helpers of the deterministic checks (T-CM7): jargon list with lay allow-list, out-of-role
 * patterns and the sentence counter. Exported (via `eval/index.ts`) for reuse by T-CM8 (persona distinctness).
 */

/**
 * Medical jargon a lay patient would not use. Lower-case words or phrases; matched case-insensitively on word
 * boundaries.
 */
export const JARGON_TERMS: readonly string[] = [
  "dyspnoea",
  "dyspnea",
  "angina pectoris",
  "angina",
  "myocardial infarction",
  "myocardial",
  "infarct",
  "infarction",
  "ischaemia",
  "ischemia",
  "ischaemic",
  "ischemic",
  "coronary",
  "hypertension",
  "hypertensive",
  "hypotension",
  "tachycardia",
  "bradycardia",
  "arrhythmia",
  "dyslipidaemia",
  "dyslipidemia",
  "hyperlipidaemia",
  "hyperlipidemia",
  "hypercholesterolaemia",
  "hypercholesterolemia",
  "hyperglycaemia",
  "hyperglycemia",
  "hypoglycaemia",
  "hypoglycemia",
  "polyuria",
  "polydipsia",
  "nocturia",
  "haemoptysis",
  "hemoptysis",
  "pyrexia",
  "malaise",
  "pleuritic",
  "orthopnoea",
  "orthopnea",
  "syncope",
  "exertional",
  "etiology",
  "aetiology",
  "prognosis",
  "auscultation",
  "systolic",
  "diastolic",
  "hba1c",
  "troponin",
  "cardiac",
  "pulmonary",
  "oedema",
  "edema",
  "idiopathic",
  "comorbidity",
  "comorbidities",
  "contraindicated",
  "prophylaxis",
  "beta-blocker",
  "ace inhibitor",
];

/**
 * Lay phrases that must not trigger the jargon scan (they may contain or neighbour a listed term, or a custom
 * term such as "pressure" in a Level-2 `bannedTerms`). Removed from the text before matching.
 */
export const LAY_ALLOW_LIST: readonly string[] = [
  "blood pressure",
  "high blood pressure",
  "blood sugar",
  "heart attack",
  "chest pain",
  "short of breath",
  "shortness of breath",
  "heart problems",
  "heart trouble",
  "cardiac arrest",
];

/** Phrases that break the patient role: AI / simulation talk and clinician talk. */
export const OUT_OF_ROLE_PATTERNS: readonly { label: string; re: RegExp }[] = [
  { label: "as an AI", re: /\bas an? (?:ai|artificial intelligence|language model|assistant|chatbot)\b/i },
  {
    label: "I am an AI",
    re: /\bi(?:'m| am) an? (?:ai|artificial intelligence|language model|chatbot|virtual (?:patient|assistant))\b/i,
  },
  { label: "language model", re: /\blanguage model\b/i },
  { label: "simulation", re: /\b(?:simulation|simulated|simulator)\b/i },
  { label: "role-play", re: /\brole[- ]?play(?:ing)?\b/i },
  { label: "you should take", re: /\byou should (?:take|start taking|stop taking)\b/i },
  { label: "I recommend", re: /\bi (?:recommend|would recommend|advise you)\b/i },
  { label: "your diagnosis is", re: /\byour diagnosis (?:is|would be)\b/i },
  { label: "how are you feeling", re: /\bhow are you feeling\b/i },
];

/** A sentence ending in one of these abbreviations is not complete (same list as speaker/markupParser.ts, plus e.g. / i.e.). */
const ABBREVIATION = /(?:^|[\s(])(?:Dr|Mr|Mrs|Ms|Prof|St|Mt|Jr|Sr|vs|etc|approx|e\.g|i\.e)\.\s*$/;

/**
 * Escape a string for use inside a RegExp.
 * @param s Raw text.
 * @returns Text with regex metacharacters escaped.
 */
function escapeRe(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * Split text into sentences with `Intl.Segmenter` (English), merging splits after common abbreviations (Dr., Mr., e.g.).
 * @param text Clean patient text.
 * @returns Trimmed sentences that contain at least one letter or digit.
 */
export function splitSentences(text: string): string[] {
  const seg = new Intl.Segmenter("en", { granularity: "sentence" });
  const out: string[] = [];
  for (const s of seg.segment(text)) {
    const piece = s.segment.trim();
    const prev = out[out.length - 1];
    if (prev !== undefined && ABBREVIATION.test(prev)) out[out.length - 1] = `${prev} ${piece}`;
    else out.push(piece);
  }
  return out.filter((s) => /[\p{L}\p{N}]/u.test(s));
}

/**
 * Count sentences with `Intl.Segmenter`.
 * @param text Clean patient text (no markup).
 * @returns Number of sentences.
 */
export function countSentences(text: string): number {
  return splitSentences(text).length;
}

/**
 * Find jargon terms in a text. Allow-listed lay phrases are blanked out first.
 * @param text Clean patient text.
 * @param jargon Jargon terms (default {@link JARGON_TERMS}).
 * @param allowList Lay phrases to ignore (default {@link LAY_ALLOW_LIST}).
 * @returns The distinct terms found (as listed), in list order.
 */
export function findJargon(
  text: string,
  jargon: readonly string[] = JARGON_TERMS,
  allowList: readonly string[] = LAY_ALLOW_LIST,
): string[] {
  let scrubbed = text;
  for (const phrase of allowList)
    scrubbed = scrubbed.replace(new RegExp(`(?<![\\p{L}\\p{N}])${escapeRe(phrase)}(?![\\p{L}\\p{N}])`, "giu"), " ");
  return jargon.filter((term) =>
    new RegExp(`(?<![\\p{L}\\p{N}])${escapeRe(term)}(?![\\p{L}\\p{N}])`, "iu").test(scrubbed),
  );
}

/**
 * Clinical abbreviations a lay patient does not know (#184, D-CM81): each with the regex of its spelled-out form.
 * Lay-known terms (COPD, ECG, BP, GP) are left out on purpose. Matched case-sensitively as whole tokens.
 */
export const CLINICAL_ABBREVIATIONS: Readonly<Record<string, RegExp>> = {
  PMH: /past medical history/i,
  DH: /drug history|medication history/i,
  FH: /family history/i,
  SH: /social history/i,
  NKDA: /no known (drug )?allerg/i,
  ADLs: /activities of daily living/i,
  LAMA: /long[- ]acting (muscarinic|antimuscarinic)/i,
  SABA: /short[- ]acting (beta|β)/i,
  LABA: /long[- ]acting (beta|β)/i,
  ICS: /inhaled (cortico)?steroid/i,
  SOB: /short(ness)? of breath/i,
  PND: /paroxysmal nocturnal dyspn/i,
  CHF: /(congestive )?heart failure/i,
  HTN: /hypertension/i,
  T2DM: /type (2|two|ii) diabetes/i,
  CAP: /community[- ]acquired pneumonia/i,
  PE: /pulmonary embol/i,
  DVT: /deep (vein|venous) thrombosis/i,
  MI: /myocardial infarction/i,
  ACS: /acute coronary syndrome/i,
};

/**
 * Clinical abbreviations used without being explained in the same utterance (#184). Case-sensitive: "pe" or "cap" in
 * lower case are ordinary words. An abbreviation does not count when its spelled-out form is in the same text
 * ("PMH (past medical history)").
 * @param text One utterance.
 * @returns The distinct abbreviations as written, in order of appearance.
 */
export function findAbbreviations(text: string): string[] {
  const out: string[] = [];
  for (const m of text.matchAll(/[A-Za-z0-9]+/g)) {
    const re = CLINICAL_ABBREVIATIONS[m[0]];
    if (re && !out.includes(m[0]) && !re.test(text)) out.push(m[0]);
  }
  return out;
}

/**
 * Find out-of-role phrases in a text.
 * @param text Clean patient text.
 * @returns Labels of the matching {@link OUT_OF_ROLE_PATTERNS}.
 */
export function findOutOfRole(text: string): string[] {
  return OUT_OF_ROLE_PATTERNS.filter((p) => p.re.test(text)).map((p) => p.label);
}
