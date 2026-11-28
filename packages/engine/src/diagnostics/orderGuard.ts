/**
 * #135 (T-LM9, D-LM4 / D-CM53): guard helpers for the diagnostic orders the brain heard in the student's words
 * (`BrainDecision.orders`). Called from `director/brainGuard.ts`; pure, no state, never throws for a bad item.
 *
 * Rules:
 *  - an order is kept only when its `evidence` is found in the utterance (the brain guard's own evidence check,
 *    passed in as {@link OrderGuardText}); else event `order_dropped_no_evidence:<method>`;
 *  - a region on labs / ecg is dropped (the order stays);
 *  - an X-ray / MRI order whose named region is not an `ImagingRegion` keeps `regionUnknown` (the parser's mark, or a
 *    non-empty unknown `region` from a brain that bypasses the parser): a body part was named, so nobody asks back;
 *  - duplicates on (method, region) are dropped; at most {@link MAX_ORDERS_PER_TURN} orders per turn;
 *  - a topic or a release whose evidence stands only in a kept order's words is dropped by the caller
 *    ({@link insideOrderEvidence}; events `topic_dropped_order:<topic>`, `release_dropped_order:<id>`), so
 *    "I'll order a chest X-ray" cannot release the chest-pain fact through the word "chest". The order's words are
 *    its evidence as found in the utterance, widened by the body / method words next to it in the same sentence
 *    (review of #135: the check must not depend on how the brain cuts its quotes).
 */
import { DIAGNOSTIC_METHODS, IMAGING_REGIONS } from "@vip/shared";
import type { BrainOrder, DiagnosticMethod, ImagingRegion, TurnPlan } from "@vip/shared";

/** Max orders taken from one utterance. */
export const MAX_ORDERS_PER_TURN = 4;

/** Turn-log event prefixes of the order guard (CONTRACTS §3; free-form strings). */
export const ORDER_GUARD_EVENT = {
  /** `order_dropped_no_evidence:<method>`: the order's evidence is not in the utterance. */
  NO_EVIDENCE: "order_dropped_no_evidence:",
  /** `topic_dropped_order:<topic>`: the topic's evidence lies inside an order's evidence. */
  TOPIC: "topic_dropped_order:",
  /** `release_dropped_order:<id>`: the release's evidence lies inside an order's evidence. */
  RELEASE: "release_dropped_order:",
} as const;

/** The brain guard's text helpers, passed in so this file does not import the guard back. */
export interface OrderGuardText {
  /** The guard's evidence check (`evidenceInUtterance`): a non-empty span found in the utterance, whole words. */
  inUtterance(evidence: unknown, utterance: string): boolean;
  /** The guard's text normalisation (`normaliseText`). */
  normalise(text: string): string;
}

const METHODS: ReadonlySet<string> = new Set(DIAGNOSTIC_METHODS);
const REGIONS: ReadonlySet<string> = new Set(IMAGING_REGIONS);

/**
 * Whether a method takes a region.
 * @param method Order method.
 * @returns True for xray / mri.
 */
export function isImagingMethod(method: DiagnosticMethod): boolean {
  return method === "xray" || method === "mri";
}

/**
 * Guard the brain's orders for one utterance.
 * @param raw `BrainDecision.orders` (untrusted; anything that is not a list counts as no orders).
 * @param utterance The student's utterance this turn; undefined (a caller without it) keeps no order.
 * @param text The brain guard's evidence check and normalisation.
 * @returns The kept orders (with their evidence, in the brain's order) and the drop events.
 */
export function guardOrders(
  raw: unknown,
  utterance: string | undefined,
  text: OrderGuardText,
): { orders: BrainOrder[]; events: string[] } {
  const orders: BrainOrder[] = [];
  const events: string[] = [];
  if (!Array.isArray(raw) || utterance === undefined) return { orders, events };
  const seen = new Set<string>();
  for (const item of raw as unknown[]) {
    if (typeof item !== "object" || item === null) continue;
    const { method, region, regionUnknown, evidence } = item as Record<string, unknown>;
    if (typeof method !== "string" || !METHODS.has(method)) continue;
    const m = method as DiagnosticMethod;
    if (!text.inUtterance(evidence, utterance)) {
      events.push(`${ORDER_GUARD_EVENT.NO_EVIDENCE}${m}`);
      continue;
    }
    const r = isImagingMethod(m) && typeof region === "string" && REGIONS.has(region) ? (region as ImagingRegion) : undefined;
    const named = regionUnknown === true || (typeof region === "string" && region.trim() !== "" && !REGIONS.has(region));
    const unknown = isImagingMethod(m) && !r && named;
    const key = `${m}:${r ?? (unknown ? "?" : "")}`;
    if (seen.has(key) || orders.length >= MAX_ORDERS_PER_TURN) continue;
    seen.add(key);
    orders.push({ method: m, ...(r ? { region: r } : {}), ...(unknown ? { regionUnknown: true as const } : {}), evidence: evidence as string });
  }
  return { orders, events };
}

/** Words that may stand between an order's quoted words and its body / method word ("an X-ray of your chest"). */
const ORDER_FILLERS: ReadonlySet<string> = new Set(["a", "an", "and", "for", "her", "his", "my", "of", "on", "the", "your"]);

/**
 * Body and method words that belong to an order when they stand next to its quoted words in the same sentence: the
 * shared regions' own words plus a few lay words. Only used to widen an order's span (never to detect an order).
 */
const ORDER_WORDS: ReadonlySet<string> = new Set([
  ...IMAGING_REGIONS.flatMap((r) => r.split("_")),
  ...["back", "brain", "hands", "heart", "knees", "lower", "lung", "lungs", "skull", "thorax", "wrist"],
  ...["x", "ray", "rays", "xray", "xrays", "mri", "scan", "ecg", "ekg", "lab", "labs", "blood", "bloods", "test", "tests"],
]);

/**
 * Start indices of a word sequence in a word list.
 * @param words The utterance's words.
 * @param span The words to find (non-empty).
 * @returns Every start index, in order.
 */
function occurrences(words: readonly string[], span: readonly string[]): number[] {
  const out: number[] = [];
  for (let i = 0; i + span.length <= words.length; i += 1) {
    if (span.every((w, k) => words[i + k] === w)) out.push(i);
  }
  return out;
}

/**
 * The utterance's words with the order words marked: every occurrence of a kept order's evidence, widened in both
 * directions inside its sentence over {@link ORDER_WORDS} (with {@link ORDER_FILLERS} between), so a short quote
 * ("X-ray") also covers "chest" in "a chest X-ray" and in "an X-ray of your chest".
 * @param orders Kept orders of {@link guardOrders}.
 * @param utterance The student's utterance.
 * @param text The brain guard's normalisation.
 * @returns The normalised words and, per word, whether it is an order word.
 */
function orderWords(orders: readonly BrainOrder[], utterance: string, text: OrderGuardText): { words: string[]; masked: boolean[] } {
  const words: string[] = [];
  const startsSentence: boolean[] = [];
  for (const sentence of utterance.split(/[.?!;]+(?=\s|$)/)) {
    const part = text.normalise(sentence).split(" ").filter(Boolean);
    part.forEach((w, k) => {
      words.push(w);
      startsSentence.push(k === 0);
    });
  }
  const masked = words.map(() => false);
  /**
   * Widen a marked span from one edge.
   * @param edge Index of the span's outermost marked word.
   * @param dir -1 to the left, 1 to the right.
   */
  const widen = (edge: number, dir: -1 | 1): void => {
    let last = edge;
    for (let k = edge + dir; k >= 0 && k < words.length; k += dir) {
      if (startsSentence[dir === 1 ? k : k + 1]) break;
      const w = words[k]!;
      if (ORDER_WORDS.has(w)) {
        for (let m = last; m !== k + dir; m += dir) masked[m] = true;
        last = k;
      } else if (!ORDER_FILLERS.has(w)) break;
    }
  };
  for (const o of orders) {
    const span = text.normalise(o.evidence).split(" ").filter(Boolean);
    if (span.length === 0) continue;
    for (const at of occurrences(words, span)) {
      for (let k = at; k < at + span.length; k += 1) masked[k] = true;
      widen(at, -1);
      widen(at + span.length - 1, 1);
    }
  }
  return { words, masked };
}

/**
 * Is a quoted span made of order words only, i.e. does every place where it stands in the utterance touch the words
 * of a kept order (the order's evidence, widened by the body / method words next to it)? Checked against the
 * utterance, not against the order's quote, so it does not depend on how the brain cuts its quotes: a shorter order
 * quote, a longer topic quote and a partial overlap all count as order words, while the same words in a real
 * question elsewhere in the utterance ("Does your chest hurt? I'll order a chest X-ray.") still count as evidence.
 * @param evidence Evidence of a topic or a release (untrusted).
 * @param orders Kept orders of {@link guardOrders}.
 * @param utterance The student's utterance this turn; undefined (no orders are kept then) gives false.
 * @param text The brain guard's normalisation.
 * @returns True only for a non-empty span that is found in the utterance and nowhere outside the order words.
 */
export function insideOrderEvidence(
  evidence: unknown,
  orders: readonly BrainOrder[],
  utterance: string | undefined,
  text: OrderGuardText,
): boolean {
  if (typeof evidence !== "string" || orders.length === 0 || utterance === undefined) return false;
  const span = text.normalise(evidence).split(" ").filter(Boolean);
  if (span.length === 0) return false;
  const { words, masked } = orderWords(orders, utterance, text);
  const found = occurrences(words, span);
  return found.length > 0 && found.every((at) => span.some((_, k) => masked[at + k]));
}

/**
 * The orders as they travel on the plan: method, region and `regionUnknown` only, never the evidence.
 * @param orders Kept orders.
 * @returns `TurnPlan.orders`, or undefined when there is none (the field is set only when non-empty).
 */
export function planOrders(orders: readonly BrainOrder[]): TurnPlan["orders"] {
  if (orders.length === 0) return undefined;
  return orders.map((o) => ({
    method: o.method,
    ...(o.region ? { region: o.region } : {}),
    ...(o.regionUnknown ? { regionUnknown: true as const } : {}),
  }));
}
