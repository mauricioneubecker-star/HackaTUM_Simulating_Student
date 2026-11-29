/**
 * Score card parts from #196 (Mauricio, 2026-11-29): the tests the student ordered, rated by the case
 * (`medical.diagnostics.indications`, written onto each order log line since #132), with a deduction for tests that are
 * not indicated, and how efficiently the interview went. Deterministic, from the logs only (D-MN4: evidence-only).
 */
import type {
  DiagnosticMethod,
  EfficiencyScore,
  ImagingRegion,
  MvpCaseFile,
  OrderLogLine,
  OrdersScore,
  OrderScoreItem,
  ScoreItem,
  StudentAct,
  TurnLogLine,
} from "@vip/shared";

/** Points per rating. */
export const ORDER_POINTS = { must: 2, plausible: 1, not_relevant: -1 } as const;

/** Student-facing test names. */
const METHOD_LABEL: Record<DiagnosticMethod, string> = { labs: "Blood tests", ecg: "ECG", xray: "X-ray", mri: "MRI" };
const REGION_LABEL: Record<ImagingRegion, string> = {
  chest: "chest",
  head: "head",
  hand: "hand",
  knee: "knee",
  lumbar_spine: "lower back",
};

/**
 * Student-facing name of a test.
 * @param method Method.
 * @param region Imaging region, if any.
 * @returns E.g. "Blood tests", "Chest X-ray", "MRI (lower back)".
 */
export function orderLabel(method: DiagnosticMethod, region?: ImagingRegion): string {
  const base = METHOD_LABEL[method];
  if (!region) return base;
  const r = REGION_LABEL[region];
  return method === "xray" ? `${r.charAt(0).toUpperCase()}${r.slice(1)} X-ray` : `${base} (${r})`;
}

/**
 * Rate the session's orders against the case.
 * @param orders The session's order log lines (any order).
 * @param caseFile The case.
 * @returns The orders score, or undefined when the case rates no orders.
 */
export function scoreOrders(orders: readonly OrderLogLine[], caseFile: MvpCaseFile): OrdersScore | undefined {
  const indications = caseFile.medical.diagnostics?.indications;
  if (!indications?.length) return undefined;
  const key = (m: DiagnosticMethod, r?: ImagingRegion): string => `${m}:${r ?? ""}`;
  const seen = new Map<string, OrderScoreItem>();
  for (const o of [...orders].sort((a, b) => a.turn - b.turn || a.ts.localeCompare(b.ts))) {
    const k = key(o.method, o.region);
    if (seen.has(k)) continue; // ordered twice: counts once
    const listed = indications.find((i) => i.method === o.method && (i.region ?? undefined) === (o.region ?? undefined));
    const level = o.indication ?? listed?.level ?? "not_relevant";
    seen.set(k, {
      method: o.method,
      ...(o.region ? { region: o.region } : {}),
      label: orderLabel(o.method, o.region),
      level,
      points: ORDER_POINTS[level],
      turn: o.turn,
      ...(o.source ? { source: o.source } : {}),
    });
  }
  const ordered = [...seen.values()];
  const max = indications.reduce((s, i) => s + (i.level === "must" ? ORDER_POINTS.must : i.level === "plausible" ? ORDER_POINTS.plausible : 0), 0);
  const points = Math.max(0, ordered.reduce((s, o) => s + o.points, 0));
  const missingEssential = indications
    .filter((i) => i.level === "must" && !seen.has(key(i.method, i.region)))
    .map((i) => orderLabel(i.method, i.region));
  const unnecessary = ordered.filter((o) => o.level === "not_relevant");
  const parts: string[] = [];
  const essentials = ordered.filter((o) => o.level === "must");
  if (ordered.length === 0) parts.push("No tests ordered.");
  else if (essentials.length) parts.push(`Essential: ${essentials.map((o) => o.label).join(", ")}.`);
  if (missingEssential.length) parts.push(`Missing: ${missingEssential.join(", ")}.`);
  if (unnecessary.length) parts.push(`Not indicated (${unnecessary.length} point${unnecessary.length > 1 ? "s" : ""} off): ${unnecessary.map((o) => o.label).join(", ")}.`);
  return { points, max, ordered, missingEssential, summary: parts.join(" ") };
}

/** Acts that make a turn worthwhile even when it releases nothing (communication, structure). */
const COMMUNICATION_ACTS: ReadonlySet<StudentAct> = new Set<StudentAct>([
  "greeting",
  "empathy_statement",
  "reassurance",
  "summary",
  "closing",
  "small_talk",
  "points_out_discrepancy",
] as StudentAct[]);

/**
 * How efficiently the student worked.
 * @param scored The scored student turns (turn >= 1, not `unclear`), any order.
 * @param items The history checklist with results.
 * @param orders The orders score, if any.
 * @param orderTurns Turns in which a test was ordered (an order is not an empty turn).
 * @returns The efficiency part of the card.
 */
export function scoreEfficiency(
  scored: readonly TurnLogLine[],
  items: readonly ScoreItem[],
  orders: OrdersScore | undefined,
  orderTurns: ReadonlySet<number>,
): EfficiencyScore {
  const turns = scored.length;
  const itemsFound = items.filter((i) => i.status === "covered").length;
  const itemsPerTurn = turns === 0 ? 0 : Math.round((100 * itemsFound) / turns) / 100;
  const repeatedQuestions = scored.filter((l) => l.acts.includes("repeat_question")).length;
  const emptyTurns = scored.filter(
    (l) =>
      l.released.length === 0 &&
      l.iceRevealed.length === 0 &&
      !orderTurns.has(l.turn) &&
      !l.acts.some((a) => COMMUNICATION_ACTS.has(a)),
  ).length;
  const unnecessaryTests = orders?.ordered.filter((o) => o.level === "not_relevant").length ?? 0;
  const times = scored.map((l) => Date.parse(l.ts)).filter((t) => Number.isFinite(t));
  const minutes = times.length >= 2 ? Math.round((Math.max(...times) - Math.min(...times)) / 6000) / 10 : undefined;
  const wasted = repeatedQuestions + unnecessaryTests;
  const emptyShare = turns === 0 ? 0 : emptyTurns / turns;
  const rating: EfficiencyScore["rating"] =
    turns > 0 && itemsPerTurn >= 0.5 && wasted <= 1 && emptyShare <= 0.25
      ? "efficient"
      : itemsPerTurn < 0.25 || wasted >= 3 || emptyShare > 0.5
        ? "scattered"
        : "ok";
  const bits = [
    `${turns} question${turns === 1 ? "" : "s"}${minutes !== undefined ? ` in ${minutes} min` : ""}`,
    `${itemsFound} history item${itemsFound === 1 ? "" : "s"} found (${itemsPerTurn.toFixed(2)} per question)`,
    ...(repeatedQuestions ? [`${repeatedQuestions} repeated question${repeatedQuestions > 1 ? "s" : ""}`] : []),
    ...(emptyTurns ? [`${emptyTurns} question${emptyTurns > 1 ? "s" : ""} without new information`] : []),
    ...(unnecessaryTests ? [`${unnecessaryTests} test${unnecessaryTests > 1 ? "s" : ""} not indicated`] : []),
  ];
  return {
    rating,
    turns,
    ...(minutes !== undefined ? { minutes } : {}),
    itemsFound,
    itemsPerTurn,
    repeatedQuestions,
    emptyTurns,
    unnecessaryTests,
    summary: `${bits.join(", ")}.`,
  };
}
