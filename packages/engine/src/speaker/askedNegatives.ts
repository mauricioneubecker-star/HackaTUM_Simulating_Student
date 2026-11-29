/** #180: case-authored denials requested this turn; no hidden positive facts or synthetic reference ids. */
import type { SpeakerContext } from "@vip/shared";
import { negativeRequested } from "../debrief/negativeMatch.js";
import { fallbackOrders, withoutOrderWords } from "../diagnostics/orderMatcher.js";

/** Existing context fields needed to select asked negatives; partial for legacy prompt callers. */
export type AskedNegativeContext = Partial<Pick<SpeakerContext,
  "negatives" | "studentUtterance" | "isOpening" | "deflections" | "orders"
>>;

/**
 * Select requested negatives without shortening the authored wording or changing the cached case list.
 * Opening and story-layer bypass turns get no targets. Recognised diagnostic-order words ask no questions.
 * @param ctx Existing public Speaker context; omitted fields yield no targets.
 * @returns Original pertinent-negative entries, in case order, each at most once.
 */
export function askedNegatives(ctx: AskedNegativeContext): string[] {
  if (ctx.isOpening || !ctx.studentUtterance || ctx.deflections?.some((d) => d.reason === "meta_probe")) return [];
  const orders = ctx.orders?.length
    ? fallbackOrders(ctx.studentUtterance, []).filter((o) => ctx.orders!.some((p) => p.method === o.method))
    : [];
  const question = withoutOrderWords(ctx.studentUtterance, orders);
  return [...new Set((ctx.negatives ?? []).filter((n) => negativeRequested(n, question)))];
}

/**
 * Fixed free-speaker wording: one sentence, retaining every selected entry's qualifiers.
 * @param negatives Selected original case entries.
 * @returns Joined authored denials, or undefined for no targets.
 */
export function negativeReply(negatives: readonly string[]): string | undefined {
  if (!negatives.length) return undefined;
  const joined = negatives.map((n) => n.trim().replace(/[.!?]+$/u, "")).join("; ");
  return `${joined[0]!.toUpperCase()}${joined.slice(1)}.`;
}

/** Free speaker: avoid repeating a complete authored denial already present in a released negative sentence. */
export function remainingNegatives(negatives: readonly string[], facts: SpeakerContext["factsNow"]): string[] {
  const norm = (text: string): string => text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
  return negatives.filter((negative) => {
    const full = norm(negative);
    const body = full.replace(/^no\s+/u, "");
    return !facts.some((fact) => {
      const said = norm(fact.say);
      return said === full || (/^no\s/u.test(said) && new RegExp(`(?:^| )(?:no|or|nor|and) ${body}(?: |$)`, "u").test(said));
    });
  });
}

/** Remove only complete, literal authorised denials before leak-keyword matching; never ignore their words globally. */
export function withoutNegativeAnswers(text: string, negatives: readonly string[]): string {
  let remaining = text;
  for (const negative of negatives) {
    const literal = negative.trim().replace(/[.!?]+$/u, "");
    if (!literal) continue;
    // Preserve authored punctuation: "No. Leg pain ..." must not become the denial "no leg pain ...".
    const escaped = literal.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/\s+/gu, "\\s+");
    const pattern = `(?<![\\p{L}\\p{N}])${escaped}(?![\\p{L}\\p{N}])`;
    remaining = remaining.replace(new RegExp(pattern, "giu"), " ");
  }
  return remaining;
}
