/**
 * Persona purity lint (#125 B7): persona text (biography, family, hobbies, speech) must contain no medical content.
 * Keyword lint, EN + DE (incl. doctor/Arzt, hospital/Krankenhaus, heart/Herz, blood/Blut). English terms match whole words (with simple plural/inflection endings) so "painting" does
 * not trip "pain"; German stems match as substrings because of compounds ("Brustschmerzen", "Blutdruckmittel").
 */

/** One purity finding. */
export interface PurityFinding {
  /** Field path of the offending text, e.g. "biography". */
  field: string;
  /** The matched text. */
  match: string;
  /** Readable reason. */
  reason: string;
}

/** Whole-word English terms (symptoms, diagnoses, drugs, labs). */
const EN_TERMS = [
  "symptom", "diagnosis", "diagnosed", "diagnose", "chest pain", "heart attack", "angina", "blood pressure", "hypertension",
  "cholesterol", "diabetes", "diabetic", "cancer", "tumour", "tumor", "stroke", "asthma", "depression", "anxiety disorder",
  "prescription", "prescribed", "medication", "medicine", "drug", "pill", "dose", "dosage", "tablet", "surgery",
  "nausea", "dizziness", "fever", "cough", "shortness of breath", "palpitation", "migraine", "allergy", "infection",
  "metformin", "insulin", "aspirin", "ibuprofen", "paracetamol", "statin", "ramipril", "bisoprolol", "amlodipine",
  "doctor", "physician", "hospital", "heart", "blood", "omeprazole", "nitroglycerin", "hba1c", "ecg", "ekg", "blood sugar", "glucose", "creatinine", "troponin", "ldl", "hdl",
];

/** German stems matched as substrings (lowercased). */
const DE_STEMS = [
  "schmerz", "symptom", "diagnos", "medikament", "tablette", "rezept", "blutdruck", "bluthochdruck", "cholesterin",
  "diabet", "krebs", "tumor", "herzinfarkt", "schlaganfall", "angina", "brustenge", "atemnot", "luftnot",
  "herzrasen", "schwindel", "übelkeit", "fieber", "husten", "migräne", "allergie", "infektion",
  "metformin", "insulin", "aspirin", "ibuprofen", "paracetamol", "ramipril", "bisoprolol", "hba1c", "ekg", "blutzucker",
  "kreatinin", "troponin", "krankheit", "erkrankung", "arzneimittel", "nitro-spray",
];

/** German whole words (no substring match: "Herzog", "Blutorange", "Tierarzt" are fine). */
const DE_WORDS = [
  "arzt", "arztes", "ärzte", "ärzten", "ärztin", "ärztinnen", "herz", "herzen", "herzens", "blut", "blutes", "blutung",
  "krankenhaus", "krankenhauses", "krankenhäuser", "hausarzt", "hausärztin",
];

/**
 * Escape a literal for use in a RegExp.
 * @param s Literal.
 * @returns Escaped literal.
 */
function esc(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

const EN_RE = new RegExp(`(?<![\\p{L}\\d])(?:${EN_TERMS.map((t) => esc(t).replace(/ /g, "\\s+")).join("|")})(?:s|es|ed|ing)?(?![\\p{L}\\d])`, "giu");
const DE_RE = new RegExp(DE_STEMS.map(esc).join("|"), "giu");
const DE_WORD_RE = new RegExp(`(?<![\\p{L}\\d])(?:${DE_WORDS.map(esc).join("|")})(?![\\p{L}\\d])`, "giu");

/**
 * Lint one text.
 * @param field Field name for the finding.
 * @param text Text to check.
 * @returns Findings (empty if pure).
 */
export function lintText(field: string, text: string): PurityFinding[] {
  const out: PurityFinding[] = [];
  for (const re of [EN_RE, DE_RE, DE_WORD_RE]) {
    re.lastIndex = 0;
    for (const m of text.matchAll(re)) {
      out.push({ field, match: m[0], reason: `"${m[0]}" in ${field} is medical vocabulary; persona cards must be non-medical (B7)` });
    }
  }
  return out;
}

/**
 * Lint every string inside a JSON-like value.
 * @param value Object, array or string.
 * @param path Path prefix for finding fields.
 * @returns All findings, in traversal order.
 */
export function purityLint(value: unknown, path = "persona"): PurityFinding[] {
  if (typeof value === "string") return lintText(path, value);
  if (Array.isArray(value)) return value.flatMap((v, i) => purityLint(v, `${path}[${i}]`));
  if (value && typeof value === "object") {
    return Object.entries(value).flatMap(([k, v]) => purityLint(v, `${path}.${k}`));
  }
  return [];
}
