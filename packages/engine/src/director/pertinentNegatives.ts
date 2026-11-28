/**
 * Pertinent-negative helpers shared by the brain guard's rule floor (#116) and the rule analyzer (#130): a student
 * question that names only symptoms from `medical.pertinentNegatives` ("Any fever or cough?", "sweating or nausea?")
 * is no evidence that a fact of the broad topic (`associated_symptoms`) was asked for; the patient denies instead.
 */

/**
 * Lower-case, apostrophes unified, everything but letters and digits collapsed to one space.
 * @param text Any text.
 * @returns Normalised text.
 */
function norm(text: string): string {
  return text
    .toLowerCase()
    .replace(/[‘’ʼ]/g, "'")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}

/**
 * Symptom terms of the case's pertinent negatives: "no fever" -> "fever"; "no sweating or nausea with the pain" ->
 * "sweating", "nausea" (split at "or" / "and" / commas, trailing "with ..." qualifier cut).
 * @param pertinentNegatives `medical.pertinentNegatives` of the case.
 * @returns Normalised terms of at least 3 characters.
 */
export function pertinentNegativeTerms(pertinentNegatives: readonly string[]): string[] {
  return pertinentNegatives
    .flatMap((n) =>
      n
        .split(/,|\b(?:or|and)\b/iu)
        .map((part) => norm(part).replace(/^(no|not|without|denies)\s+/u, "").replace(/\s+with\s+.*$/u, "")),
    )
    .filter((t) => t.length >= 3);
}

/**
 * Does the span name a pertinent negative and none of the given keywords? (#116 / #130)
 * @param span Student wording that matched the topic (any case).
 * @param negativeTerms Terms from {@link pertinentNegativeTerms}.
 * @param keywords Normalised keywords of the fact that would be released (empty: no fact check).
 * @returns True when the span names only pertinent negatives.
 */
export function namesOnlyNegatives(span: string, negativeTerms: readonly string[], keywords: readonly string[] = []): boolean {
  const sp = ` ${norm(span)} `;
  if (keywords.some((k) => sp.includes(` ${k}`))) return false;
  return negativeTerms.some((t) => sp.includes(` ${t}`));
}
