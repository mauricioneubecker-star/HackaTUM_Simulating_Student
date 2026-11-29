/**
 * Student-facing wording helpers for the score card and debrief (D-CM104 F4): readable pertinent-negative labels,
 * "Next time" hints as a sentence, and fact labels without case-authoring notes.
 */

/**
 * Readable label for one pertinent negative of the case.
 * @param text Entry of `medical.pertinentNegatives`, e.g. "not worse on coughing" or "no fever".
 * @returns Label such as "Asked whether it gets worse on coughing (it doesn't)".
 */
export function negativeLabel(text: string): string {
  const worse = /^not\s+worse\s+(.+)$/i.exec(text);
  if (worse) return `Asked whether it gets worse ${worse[1]} (it doesn't)`;
  const not = /^not\s+(.+)$/i.exec(text);
  if (not) return `Asked whether the patient is ${not[1]} (they are not)`;
  return `Asked about ${text.replace(/^no\s+/i, "")} (the patient has none)`;
}

/**
 * "Next time" sentence for a missed item. Hints that already start with a verb ("ask what ...", "greet, then ...",
 * "close with ...") are kept; a bare topic ("cough") becomes "ask about cough".
 * @param hint Item hint.
 * @returns Sentence ending in a full stop, e.g. "Next time, ask about cough."
 */
export function nextTimeSentence(hint: string): string {
  const verb = /^(ask|greet|close|show|kindly|explore|name)\b/i.test(hint);
  return `Next time, ${verb ? hint : `ask about ${hint}`}.`;
}

/**
 * Remove persona-variant authoring notes such as "(Nina: deadlines; Lea: night shifts)" from a fact truth.
 * @param truth Fact truth text.
 * @returns The text without such parentheticals.
 */
export function stripPersonaNotes(truth: string): string {
  return truth
    .replace(/\s*\([A-Z][\w'-]*:[^()]*\)/g, "")
    .replace(/\s+,/g, ",")
    .trim();
}
