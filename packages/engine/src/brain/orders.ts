/**
 * #135 (T-LM9, D-LM4 / D-CM53): diagnostic orders in the brain's decision. Everything the brain prompt and the brain
 * schema need for the optional `orders` key lives here, so `prompt.ts` and `schema.ts` only point to this file:
 * the shape fragment, the label lines, the rule line, the zod item schema and the silent repair.
 *
 * An order is a proposal like every other part of the decision: the guard (`diagnostics/orderGuard.ts`, called from
 * `director/brainGuard.ts`) keeps it only when its evidence is found in the utterance, and the Encounter places it.
 * Orders never change what the patient knows.
 */
import { z } from "zod";
import { DIAGNOSTIC_METHODS, IMAGING_REGIONS } from "@vip/shared";

/** The top-level key of the decision that carries the orders (in `OUTPUT_KEYS` after `deflections`). */
export const ORDERS_KEY = "orders";

/** Fragment of the prompt's one-line output shape, placed after `deflections` (placeholders only). */
export const ORDERS_SHAPE = '"orders":[{"method":"<method>","region":"<region>","evidence":"<quote>"}],';

/**
 * What the brain writes as `region` when the student names a body part outside `IMAGING_REGIONS` ("an X-ray of your
 * shoulder"). Not a valid region: the parser drops it like any unknown region and marks the order `regionUnknown`.
 */
export const OTHER_REGION = "other";

/** Label lines of the prompt's output section, built from the shared constants. */
export const ORDER_LABEL_LINES: readonly string[] = [
  `method: ${DIAGNOSTIC_METHODS.join(", ")}`,
  `region (xray, mri only): ${IMAGING_REGIONS.join(", ")}; any other named body part: ${OTHER_REGION}`,
];

/** The one rule line of the prompt's rules section. */
export const ORDER_RULE_LINE =
  '- Orders: only when the student says a test is being arranged now ("let\'s get an ECG", "I\'ll order a chest X-ray"); quote those words as evidence. ' +
  "Questions about past tests or results are past_history, never orders. " +
  'region only if named, also when the student answers the patient\'s "of what?". ' +
  "Order words are no topic evidence and release nothing.";

/**
 * Strict schema of one `BrainDecision.orders` item. A bad item is dropped by the lenient pass
 * (`brain_lenient:orders.<n>`); a bad region alone only loses the region (`brain_lenient:orders.<n>.region`), and
 * `regionUnknown` (set by {@link repairOrders}) then says that a body part was named.
 */
export const orderItemSchema = z.strictObject({
  method: z.enum(DIAGNOSTIC_METHODS),
  region: z.enum(IMAGING_REGIONS).optional(),
  regionUnknown: z.literal(true).optional(),
  evidence: z.string(),
});

const KNOWN_REGIONS: ReadonlySet<string> = new Set(IMAGING_REGIONS);

/**
 * Silent repairs of the `orders` key on a freshly parsed decision object (mutated in place), run before the schema:
 * `orders: null` and an empty list are removed (the key is absent when nothing is ordered) and `region: null` on an
 * item is removed (strict structured outputs write `null` for unused keys). A named region that is not one of
 * `IMAGING_REGIONS` (`"other"`, "shoulder") marks its item `regionUnknown: true` and stays in place, so the lenient
 * pass still drops it with its event: the order then tells "a body part we do not have" from "no body part named"
 * (the patient asks back only for the latter). A `regionUnknown` that is not `true` is removed. Anything else is
 * left for the schema.
 * @param obj Top-level object from JSON.parse.
 */
export function repairOrders(obj: Record<string, unknown>): void {
  const orders = obj[ORDERS_KEY];
  if (orders === null) delete obj[ORDERS_KEY];
  if (!Array.isArray(orders)) return;
  for (const item of orders) {
    if (typeof item !== "object" || item === null) continue;
    const o = item as Record<string, unknown>;
    if (o.region === null) delete o.region;
    if ("regionUnknown" in o && o.regionUnknown !== true) delete o.regionUnknown;
    if (typeof o.region === "string" && o.region.trim() !== "" && !KNOWN_REGIONS.has(o.region)) o.regionUnknown = true;
  }
  if (orders.length === 0) delete obj[ORDERS_KEY];
}

/**
 * The part to drop for a schema issue inside `orders` (lenient pass): the region of an item when only that is bad
 * (`brain_lenient:orders.<n>.region`; the order then has no region: `order_incomplete` for imaging, and its evidence
 * still protects topics and releases), else the bad item, or the whole key when it is not a list.
 * @param path The zod issue path.
 * @returns Path of the part to delete, or undefined when the issue is not about `orders`.
 */
export function orderDropTarget(path: readonly PropertyKey[]): PropertyKey[] | undefined {
  if (path[0] !== ORDERS_KEY) return undefined;
  if (typeof path[1] !== "number") return [ORDERS_KEY];
  // Only the region is bad ("lungs", ""): the order stays without one, so the guard still sees it.
  return path[2] === "region" ? [ORDERS_KEY, path[1], "region"] : [ORDERS_KEY, path[1]];
}
