/**
 * Per-hop latency helpers for the tutor view (T-CM5 S1.8, README §9 "Latency tracking per hop"): which
 * hops of a `TurnLatency` are present and in which order, and running percentiles over the session.
 * Pure functions; absent hops are omitted, never turned into 0.
 */
import type { TurnLatency } from "@vip/shared";

/** The hops shown per turn, in pipeline order. */
export const HOPS = [
  { key: "endpointingMs", label: "Endpointing" },
  { key: "sttMs", label: "Speech to text" },
  { key: "brainMs", label: "Brain" },
  { key: "guardMs", label: "Guard" },
  { key: "actorFirstTokenMs", label: "Actor first token" },
  { key: "firstSentenceMs", label: "First sentence" },
  { key: "ttsFirstAudioMs", label: "Text to speech first audio" },
] as const;

/** Key of one hop of {@link HOPS}. */
export type HopKey = (typeof HOPS)[number]["key"];

/** One displayed row: a hop, or the turn's total `firstAudioMs`. */
export interface LatencyRow {
  key: HopKey | "firstAudioMs";
  label: string;
  ms: number;
}

/**
 * Read one hop; the actor hop falls back to the older `llmFirstTokenMs` field.
 * @param l Latency of one turn.
 * @param key Hop.
 * @returns The milliseconds, or undefined if the hop was not measured (or is not a finite number).
 */
function hopValue(l: TurnLatency, key: HopKey): number | undefined {
  const v = key === "actorFirstTokenMs" ? (l.actorFirstTokenMs ?? l.llmFirstTokenMs) : l[key];
  return typeof v === "number" && Number.isFinite(v) ? v : undefined;
}

/**
 * The hops that were measured in one turn, in pipeline order (absent ones omitted).
 * @param l Latency of one turn.
 * @returns One row per present hop.
 */
export function latencyRows(l: TurnLatency): LatencyRow[] {
  const rows: LatencyRow[] = [];
  for (const hop of HOPS) {
    const ms = hopValue(l, hop.key);
    if (ms !== undefined) rows.push({ key: hop.key, label: hop.label, ms });
  }
  return rows;
}

/**
 * Nearest-rank percentile.
 * @param values Samples (any order, not modified).
 * @param p 50 or 95.
 * @returns The percentile, or undefined without samples.
 */
export function percentile(values: readonly number[], p: 50 | 95): number | undefined {
  if (values.length === 0) return undefined;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.max(0, Math.ceil((p / 100) * sorted.length) - 1)];
}

/** Running p50 / p95 of one hop (or of `firstAudioMs`) over the session. */
export interface LatencyStat {
  key: HopKey | "firstAudioMs";
  label: string;
  /** Number of turns that measured it. */
  n: number;
  p50: number;
  p95: number;
}

/**
 * Running percentiles per hop over several turns; hops never measured are omitted.
 * @param turns Latency of each turn so far.
 * @returns One stat per measured hop, in pipeline order, `firstAudioMs` last.
 */
export function latencyStats(turns: readonly TurnLatency[]): LatencyStat[] {
  const stats: LatencyStat[] = [];
  const add = (key: LatencyStat["key"], label: string, values: number[]): void => {
    const p50 = percentile(values, 50);
    const p95 = percentile(values, 95);
    if (p50 !== undefined && p95 !== undefined) stats.push({ key, label, n: values.length, p50, p95 });
  };
  for (const hop of HOPS) {
    add(hop.key, hop.label, turns.flatMap((t) => hopValue(t, hop.key) ?? []));
  }
  add("firstAudioMs", "First audio (total)", turns.flatMap((t) => (typeof t.firstAudioMs === "number" ? [t.firstAudioMs] : [])));
  return stats;
}
