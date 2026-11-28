/**
 * #135 (T-LM9, D-LM4 / D-CM53): guard helpers for the diagnostic orders the brain heard in the student's words
 * (`BrainDecision.orders`). Called from `director/brainGuard.ts`; pure, no state, never throws for a bad item.
 *
 * Rules:
 *  - an order is kept only when its `evidence` is found in the utterance (the brain guard's own evidence check,
 *    passed in as {@link OrderGuardText}); else event `order_dropped_no_evidence:<method>`;
 *  - a region on labs / ecg is dropped (the order stays);
 *  - duplicates on (method, region) are dropped; at most {@link MAX_ORDERS_PER_TURN} orders per turn;
 *  - a topic or a release whose evidence lies inside a kept order's evidence is dropped by the caller
 *    ({@link insideOrderEvidence}; events `topic_dropped_order:<topic>`, `release_dropped_order:<id>`), so
 *    "I'll order a chest X-ray" cannot release the chest-pain fact through the word "chest".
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
    const { method, region, evidence } = item as Record<string, unknown>;
    if (typeof method !== "string" || !METHODS.has(method)) continue;
    const m = method as DiagnosticMethod;
    if (!text.inUtterance(evidence, utterance)) {
      events.push(`${ORDER_GUARD_EVENT.NO_EVIDENCE}${m}`);
      continue;
    }
    const r = isImagingMethod(m) && typeof region === "string" && REGIONS.has(region) ? (region as ImagingRegion) : undefined;
    const key = `${m}:${r ?? ""}`;
    if (seen.has(key) || orders.length >= MAX_ORDERS_PER_TURN) continue;
    seen.add(key);
    orders.push({ method: m, ...(r ? { region: r } : {}), evidence: evidence as string });
  }
  return { orders, events };
}

/**
 * Does a quoted span lie inside the evidence of one of the kept orders (normalised, whole words)?
 * @param evidence Evidence of a topic or a release (untrusted).
 * @param orders Kept orders of {@link guardOrders}.
 * @param text The brain guard's normalisation.
 * @returns True only for a non-empty span found inside an order's evidence.
 */
export function insideOrderEvidence(evidence: unknown, orders: readonly BrainOrder[], text: OrderGuardText): boolean {
  if (typeof evidence !== "string" || orders.length === 0) return false;
  const ev = text.normalise(evidence);
  if (!ev) return false;
  return orders.some((o) => ` ${text.normalise(o.evidence)} `.includes(` ${ev} `));
}

/**
 * The orders as they travel on the plan: method and region only, never the evidence.
 * @param orders Kept orders.
 * @returns `TurnPlan.orders`, or undefined when there is none (the field is set only when non-empty).
 */
export function planOrders(orders: readonly BrainOrder[]): TurnPlan["orders"] {
  if (orders.length === 0) return undefined;
  return orders.map((o) => ({ method: o.method, ...(o.region ? { region: o.region } : {}) }));
}
