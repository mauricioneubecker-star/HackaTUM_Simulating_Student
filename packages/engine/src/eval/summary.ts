/**
 * Eval summary row (#103): one JSON line per session appended to `<outDir>/summary.jsonl` by `runEval`, so runs can
 * be compared over time (run id, git sha, director.source mix and per-source numbers, check counts, latency,
 * fallback rate, deflections, withheld, brain-part counts of #102).
 */
import { appendFileSync, mkdirSync } from "node:fs";
import { dirname } from "node:path";
import type { SessionEndLine, SessionStartLine, TurnLogLine } from "@vip/shared";
import type { BrainUsage } from "./brainUsage.js";
import type { SessionReport } from "./types.js";
import { lieCollapseCounts } from "./lieCollapse.js";
import { inventedByCategory, type InventedCategory } from "./invented.js";

/** Director source of a turn line (`rules` when the line has no director block). */
export type DirectorSource = "llm" | "rules" | "fallback";

/** Numbers of the turns of one director source. */
export interface SourceStats {
  turns: number;
  leaks: number;
  /** Stray / invented ref markers (`ref_unknown`, #117). */
  refUnknown: number;
  jargonTurns: number;
  tooLong: number;
  stageRegressions: number;
  /** Latency over turns >= 1 (`firstAudioMs`, else `totalMs`), ms; undefined without a sample. */
  latencyP50?: number;
  latencyP95?: number;
}

/** One line of `summary.jsonl`. */
export interface SummaryRow {
  runId: string;
  ts: string;
  sessionId: string;
  caseId: string;
  personaId: string;
  mode: string;
  /** Git short sha from the `engine@<sha>` label. */
  gitSha: string;
  /** Turn lines per director source. */
  directorSource: Partial<Record<DirectorSource, number>>;
  turns: number;
  leaks: number;
  /** Stray / invented ref markers (`ref_unknown`, #117). */
  refUnknown: number;
  /** Turns with a jargon finding. */
  jargon: number;
  tooLong: number;
  stageRegression: number;
  latency: { n: number; p50?: number; p95?: number };
  /** fallback turns / (llm + fallback turns); 0 without a brain turn. */
  fallbackRate: number;
  deflections: number;
  withheld: number;
  /** Brain-part counts (#102); only for sessions with llm turns. */
  brain?: BrainUsage;
  /** #140: met 1, partly 0.5 over assessable objectives (null: none assessable); only with structured objectives. */
  objectiveCoverage?: number | null;
  /** #140: objectives that could not be scored (reasoning, plain strings, nothing applied). */
  objectivesNotAssessable?: number;
  /** #176: untruths stated / held / corrected, suspected text-collapse turns, probes to truth. */
  lies?: { stated: number; held: number; corrected: number; textCollapse: number; probesToTruth: number[] };
  /** #176: suspected invented medical details (findings). */
  invented?: number;
  /** #176: the same per kind (`medication`, `symptom`, `history`, `number`, `denial`, `unreleased_answer`). */
  inventedByKind?: Partial<Record<InventedCategory, number>>;
  /** Per `director.source` numbers (grouping key). */
  bySource: Partial<Record<DirectorSource, SourceStats>>;
  /** From the session lines, when the log has them. */
  switches?: SessionStartLine["switches"];
  end?: Pick<SessionEndLine, "reason" | "turns" | "durationMs" | "counts">;
}

/**
 * Nearest-rank percentile.
 * @param values Sample.
 * @param p Percentile in (0, 100].
 * @returns The value, or undefined for an empty sample.
 */
export function percentile(values: readonly number[], p: number): number | undefined {
  if (values.length === 0) return undefined;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length, Math.max(1, Math.ceil((p / 100) * sorted.length))) - 1];
}

/**
 * @param line A turn line.
 * @returns Its director source (`rules` when none is logged).
 */
export function sourceOf(line: TurnLogLine): DirectorSource {
  return line.director?.source ?? "rules";
}

/**
 * End-to-end latency of a turn line.
 * @param line A turn line.
 * @returns `firstAudioMs`, else `totalMs`, else undefined.
 */
function latencyOf(line: TurnLogLine): number | undefined {
  const l = line.latency as { firstAudioMs?: number; totalMs?: number } | undefined;
  return typeof l?.firstAudioMs === "number" ? l.firstAudioMs : typeof l?.totalMs === "number" ? l.totalMs : undefined;
}

/**
 * Build the summary row of one session.
 * @param report The session's check report.
 * @param lines The session's turn lines.
 * @param opts `runId`, `ts` (default now) and the session's start / end lines when the log has them.
 * @returns The row.
 */
export function buildSummaryRow(
  report: SessionReport,
  lines: readonly TurnLogLine[],
  opts: { runId: string; ts?: string; start?: SessionStartLine; end?: SessionEndLine },
): SummaryRow {
  const turnSource = new Map<number, DirectorSource>();
  const groups = new Map<DirectorSource, TurnLogLine[]>();
  for (const l of lines) {
    const src = sourceOf(l);
    turnSource.set(l.turn, src);
    groups.set(src, [...(groups.get(src) ?? []), l]);
  }
  const directorSource: SummaryRow["directorSource"] = {};
  const bySource: SummaryRow["bySource"] = {};
  for (const [src, ls] of groups) {
    directorSource[src] = ls.length;
    const turnsOf = new Set(ls.map((l) => l.turn));
    const finds = report.findings.filter((f) => turnsOf.has(f.turn));
    const lat = ls.filter((l) => l.turn >= 1).map(latencyOf).filter((x): x is number => x !== undefined);
    const p50 = percentile(lat, 50);
    const p95 = percentile(lat, 95);
    bySource[src] = {
      turns: ls.length,
      leaks: finds.filter((f) => f.check === "leak").length,
      refUnknown: finds.filter((f) => f.check === "ref_unknown").length,
      jargonTurns: new Set(finds.filter((f) => f.check === "jargon").map((f) => f.turn)).size,
      tooLong: finds.filter((f) => f.check === "too_long").length,
      stageRegressions: finds.filter((f) => f.check === "stage_regression").length,
      ...(p50 !== undefined ? { latencyP50: p50 } : {}),
      ...(p95 !== undefined ? { latencyP95: p95 } : {}),
    };
  }
  const lat = lines.filter((l) => l.turn >= 1).map(latencyOf).filter((x): x is number => x !== undefined);
  const brainTurns = (directorSource.llm ?? 0) + (directorSource.fallback ?? 0);
  const p50 = percentile(lat, 50);
  const p95 = percentile(lat, 95);
  const engine = lines[0]?.engine ?? opts.start?.engine ?? "";
  return {
    runId: opts.runId,
    ts: opts.ts ?? new Date().toISOString(),
    sessionId: report.sessionId,
    caseId: report.caseId,
    personaId: report.personaId,
    mode: report.modes.join(","),
    gitSha: engine.includes("@") ? engine.slice(engine.indexOf("@") + 1) : engine,
    directorSource,
    turns: report.metrics.turns,
    leaks: report.metrics.leaks,
    refUnknown: report.findings.filter((f) => f.check === "ref_unknown").length,
    jargon: report.metrics.jargonTurns,
    tooLong: report.metrics.tooLong,
    stageRegression: report.metrics.stageRegressions,
    latency: { n: lat.length, ...(p50 !== undefined ? { p50 } : {}), ...(p95 !== undefined ? { p95 } : {}) },
    fallbackRate: brainTurns ? (directorSource.fallback ?? 0) / brainTurns : 0,
    deflections: lines.reduce((s, l) => s + l.deflections.length, 0),
    withheld: lines.reduce((s, l) => s + (l.withheld?.length ?? 0), 0),
    ...(report.brain ? { brain: report.brain } : {}),
    ...(report.objectives
      ? { objectiveCoverage: report.objectives.coverage, objectivesNotAssessable: report.objectives.notAssessable }
      : {}),
    ...(report.lies ? { lies: lieCollapseCounts(report.lies) } : {}),
    ...(report.invented ? { invented: report.invented.length, inventedByKind: inventedByCategory(report.invented) } : {}),
    bySource,
    ...(opts.start ? { switches: opts.start.switches } : {}),
    ...(opts.end
      ? { end: { reason: opts.end.reason, turns: opts.end.turns, durationMs: opts.end.durationMs, counts: opts.end.counts } }
      : {}),
  };
}

/**
 * Append rows to a JSONL file (created with its folder).
 * @param file Path of `summary.jsonl`.
 * @param rows Rows to append, one line each.
 * @returns Nothing.
 */
export function appendSummaryRows(file: string, rows: readonly SummaryRow[]): void {
  if (rows.length === 0) return;
  mkdirSync(dirname(file), { recursive: true });
  appendFileSync(file, rows.map((r) => `${JSON.stringify(r)}\n`).join(""));
}

/**
 * Markdown table of the numbers per director source over all rows.
 * @param rows Summary rows.
 * @returns Markdown (a heading and a table), or "" when there are no rows.
 */
export function renderBySource(rows: readonly SummaryRow[]): string {
  const sources = (["llm", "fallback", "rules"] as const).filter((s) => rows.some((r) => r.bySource[s]));
  if (sources.length === 0) return "";
  const out = ["## Summary per director source", "", "| source | turns | leaks | ref unknown | jargon turns | too long | stage regr. | latency p50 / p95 ms |", "|---|---|---|---|---|---|---|---|"];
  for (const s of sources) {
    const st = rows.map((r) => r.bySource[s]).filter((x): x is SourceStats => x !== undefined);
    const sum = (f: (x: SourceStats) => number): number => st.reduce((a, x) => a + f(x), 0);
    const p50 = percentile(st.flatMap((x) => (x.latencyP50 !== undefined ? [x.latencyP50] : [])), 50);
    const p95 = percentile(st.flatMap((x) => (x.latencyP95 !== undefined ? [x.latencyP95] : [])), 95);
    out.push(
      `| ${s} | ${sum((x) => x.turns)} | ${sum((x) => x.leaks)} | ${sum((x) => x.refUnknown)} | ${sum((x) => x.jargonTurns)} | ${sum((x) => x.tooLong)} | ` +
        `${sum((x) => x.stageRegressions)} | ${p50 ?? "-"} / ${p95 ?? "-"} |`,
    );
  }
  return out.join("\n");
}
