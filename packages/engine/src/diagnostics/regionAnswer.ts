/**
 * #135 (T-LM9), step A2: is an utterance nothing but a body part, i.e. the answer to the patient's "An X-ray of
 * what, doctor?" ("The chest.", "My knee.", "Lower back.")?
 *
 * This never detects an order by itself (detection is the brain's job, D-LM4). It is only read right after an
 * ask-back, on a turn the brain did not decide:
 *  - the replay brain (`llm/replay.ts`) completes the pending order for a wording it has no labelled line for;
 *  - the engine (`engine/director.ts`) keeps the rule Director from reading the body part as a question about it
 *    on a brain-fallback turn ("The chest." must not release the chest-pain fact).
 */
import type { ImagingRegion } from "@vip/shared";

/** Max words of a region answer ("it's the lower back please" is still one; a real question is longer). */
export const REGION_ANSWER_MAX_WORDS = 6;

/** Lay words for the imaging regions. */
const REGION_WORDS: Readonly<Record<string, ImagingRegion>> = {
  chest: "chest",
  thorax: "chest",
  lung: "chest",
  lungs: "chest",
  head: "head",
  skull: "head",
  brain: "head",
  hand: "hand",
  hands: "hand",
  wrist: "hand",
  knee: "knee",
  knees: "knee",
  back: "lumbar_spine",
  spine: "lumbar_spine",
  lumbar: "lumbar_spine",
};

/** Words that may stand around the body part in such an answer. */
const FILLERS: ReadonlySet<string> = new Set([
  "a", "an", "the", "my", "your", "his", "her", "of", "on", "for", "it", "its", "s", "is", "that", "this", "just",
  "please", "doctor", "left", "right", "lower", "both", "one",
]);

/**
 * Read a bare body-part answer.
 * @param utterance The student's utterance.
 * @returns The region when the utterance has at most {@link REGION_ANSWER_MAX_WORDS} words, all of them region or
 *   filler words, and names exactly one region; else undefined (a question, a sentence, two regions, no region).
 */
export function regionAnswer(utterance: string): ImagingRegion | undefined {
  const words = utterance.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim().split(" ").filter(Boolean);
  if (words.length === 0 || words.length > REGION_ANSWER_MAX_WORDS) return undefined;
  const regions = new Set<ImagingRegion>();
  for (const w of words) {
    const region = REGION_WORDS[w];
    if (region) regions.add(region);
    else if (!FILLERS.has(w)) return undefined;
  }
  return regions.size === 1 ? [...regions][0] : undefined;
}
