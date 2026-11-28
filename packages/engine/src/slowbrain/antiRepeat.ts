/**
 * Arm D (#105): deterministic anti-repetition list, no LLM. The patient's most repeated 3- and 4-word phrases over the
 * whole session so far, to be handed to the speaker as "avoid these".
 */
import type { DialogueTurn } from "@vip/shared";

/** Max phrases returned. */
export const ANTI_REPEAT_MAX = 8;
/** Smallest number of distinct patient replies a phrase must occur in. */
export const ANTI_REPEAT_MIN_REPLIES = 2;

/** Phrases with numbers are facts said again, not tics. */
const NUMBER_WORD = /\b(\d+|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|fifteen|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety|hundred|half|dozen|once|twice)\b/;

/**
 * Lower-case words of a line (apostrophes kept inside words).
 * @param text Line.
 * @returns Words.
 */
function words(text: string): string[] {
  return text.toLowerCase().replace(/[‘’]/g, "'").split(/[^\p{L}\p{N}']+/u).filter(Boolean);
}

/**
 * The patient's most repeated 3/4-grams so far.
 * @param history Heard dialogue (only patient lines count).
 * @returns Up to ANTI_REPEAT_MAX phrases occurring in at least ANTI_REPEAT_MIN_REPLIES different replies, most repeated
 *   first (ties: longer first, then first seen); a phrase inside a chosen longer one is left out. Pure and deterministic.
 */
export function mostRepeatedGrams(history: readonly DialogueTurn[]): string[] {
  const replies = history.filter((t) => t.role === "patient" && t.text.trim()).map((t) => words(t.text));
  const count = new Map<string, { replies: number; n: number; first: number }>();
  let order = 0;
  for (const w of replies) {
    const seen = new Set<string>();
    for (const n of [3, 4]) {
      for (let i = 0; i + n <= w.length; i++) {
        const g = w.slice(i, i + n).join(" ");
        if (seen.has(g)) continue;
        seen.add(g);
        const e = count.get(g);
        if (e) e.replies += 1;
        else count.set(g, { replies: 1, n, first: order++ });
      }
    }
  }
  const ranked = [...count.entries()]
    .filter(([g, e]) => e.replies >= ANTI_REPEAT_MIN_REPLIES && !NUMBER_WORD.test(g))
    .sort((a, b) => b[1].replies - a[1].replies || b[1].n - a[1].n || a[1].first - b[1].first)
    .map(([g]) => g);
  const out: string[] = [];
  const within = (inner: string, outer: string): boolean => ` ${outer} `.includes(` ${inner} `);
  for (const g of ranked) {
    if (out.some((o) => within(g, o))) continue;
    out.push(g);
    if (out.length >= ANTI_REPEAT_MAX) break;
  }
  return out;
}
