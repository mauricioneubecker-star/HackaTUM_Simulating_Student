/**
 * `npm run latency` (T-CM6 S1.1c): per-hop latency report over turn logs (README §9 "Latency tracking per hop").
 *
 * Reads `logs/** /*.jsonl` (TurnLogLine v0.2) or the paths given, prints p50 / p95 / max / n per hop, grouped by
 * pipeline / director source / persona / models. Turn 0 (the opener) is reported separately. Pure functions are
 * exported for tests; `main()` is the thin CLI.
 *
 * Usage: tsx scripts/latency.ts [paths...] [--since YYYY-MM-DD] [--by pipeline,director,persona,models] [--csv]
 */
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import type { LatencyMarkName, TurnLatency, TurnLogLine } from "@vip/shared";

/** Hop fields reported, in pipeline order. */
export const HOPS = [
  "endpointingMs",
  "sttMs",
  "handoffMs",
  "brainMs",
  "guardMs",
  "actorFirstTokenMs",
  "firstSentenceMs",
  "ttsFirstAudioMs",
] as const;
export type Hop = (typeof HOPS)[number];
/** Metrics printed as rows: hops, the unaccounted gap, end-to-end numbers. */
export const METRICS = [...HOPS, "unaccounted", "firstAudioMs", "totalMs"] as const;
export type Metric = (typeof METRICS)[number];

/** Grouping dimensions selectable with `--by`. */
export const GROUP_KEYS = ["pipeline", "director", "persona", "models"] as const;
export type GroupKey = (typeof GROUP_KEYS)[number];

/** Minimal view of a log line that the report needs. */
export type LogLine = Pick<TurnLogLine, "ts" | "turn" | "personaId" | "mode" | "models"> &
  Partial<Pick<TurnLogLine, "pipeline" | "director" | "latency">>;

/** Percentile summary of one metric. */
export interface Stat {
  n: number;
  p50?: number;
  p95?: number;
  max?: number;
}

/**
 * Nearest-rank percentile of a sample.
 * @param values Sample (any order, not mutated).
 * @param p Percentile in (0, 100].
 * @returns The value at rank ceil(p/100 * n), or undefined for an empty sample.
 */
export function percentile(values: readonly number[], p: number): number | undefined {
  if (values.length === 0) return undefined;
  const sorted = [...values].sort((a, b) => a - b);
  const rank = Math.max(1, Math.ceil((p / 100) * sorted.length));
  return sorted[Math.min(rank, sorted.length) - 1];
}

/**
 * Summarise a sample.
 * @param values Sample.
 * @returns n, p50, p95 and max (undefined when empty).
 */
export function stat(values: readonly number[]): Stat {
  return {
    n: values.length,
    p50: percentile(values, 50),
    p95: percentile(values, 95),
    max: values.length ? Math.max(...values) : undefined,
  };
}

/**
 * Parse JSONL text. Lines that are malformed JSON or carry no `latency` object are counted as skipped. Lines with a
 * `kind` property (e.g. `OrderLogLine`, §3 0.2.13, #77, or a `logs/usage/` spend record) are not turns: ignored, not
 * counted as skipped.
 * @param text File content.
 * @returns Usable lines and the number of skipped non-empty lines.
 */
export function parseLines(text: string): { lines: LogLine[]; skipped: number } {
  const lines: LogLine[] = [];
  let skipped = 0;
  for (const raw of text.split("\n")) {
    if (!raw.trim()) continue;
    try {
      const obj = JSON.parse(raw) as LogLine;
<<<<<<< HEAD
      if (obj && typeof obj === "object" && "kind" in obj) continue;
=======
      if (obj && typeof obj === "object" && (obj as { kind?: unknown }).kind !== undefined) continue; // order / session lines (§3 0.2.13, 0.2.17)
>>>>>>> af9d525 (feat(eval): session start/end lines, per-turn withheld, eval summary row (#103))
      if (obj && typeof obj === "object" && obj.latency && typeof obj.latency === "object") lines.push(obj);
      else skipped++;
    } catch {
      skipped++;
    }
  }
  return { lines, skipped };
}

/**
 * Value of a hop for one line: the hop field, else derived from `marks` (README §9 table).
 * @param lat The line's latency.
 * @param hop Hop field name.
 * @returns Milliseconds, or undefined if neither field nor both marks exist.
 */
export function hopValue(lat: TurnLatency, hop: Hop): number | undefined {
  const direct = hop === "actorFirstTokenMs" ? (lat.actorFirstTokenMs ?? lat.llmFirstTokenMs) : lat[hop];
  if (typeof direct === "number") return direct;
  const m = lat.marks;
  if (!m) return undefined;
  const diff = (from: LatencyMarkName, to: LatencyMarkName): number | undefined =>
    m[from] !== undefined && m[to] !== undefined ? m[to]! - m[from]! : undefined;
  switch (hop) {
    case "endpointingMs":
      return m.eou;
    case "sttMs":
      return m.transcriptFinal;
    case "handoffMs":
      return m.brainStart;
    case "brainMs":
      return diff("brainStart", "brainEnd");
    case "guardMs":
      return diff("brainEnd", "guardEnd");
    case "actorFirstTokenMs":
      return diff("actorRequest", "actorFirstToken");
    case "firstSentenceMs":
      return diff("actorRequest", "firstSentenceReady");
    case "ttsFirstAudioMs":
      return diff("ttsRequest", "ttsFirstAudio");
  }
}

/**
 * End-to-end number of a line (`firstAudioMs` / `totalMs`), field first, then marks.
 * @param lat The line's latency.
 * @param key Which one.
 * @returns Milliseconds or undefined.
 */
function endValue(lat: TurnLatency, key: "firstAudioMs" | "totalMs"): number | undefined {
  return lat[key] ?? (key === "firstAudioMs" ? lat.marks?.firstAudio : lat.marks?.replyEnd);
}

/**
 * Gap between `firstAudioMs` and the hops that precede first audio on that line. Hops overlap (handoff is
 * cumulative since t0, `actorFirstToken` and `firstSentence` both start at `actorRequest`), so the sum uses the
 * sequential chain: handoff (else max of endpointing/stt) + brain + guard + [firstSentence + ttsFirstAudio if TTS
 * ran, else actorFirstToken]. Missing hops count 0, which shows up as unaccounted time.
 * @param lat The line's latency.
 * @returns firstAudio minus that sum, or undefined if the line has no firstAudio.
 */
export function unaccounted(lat: TurnLatency): number | undefined {
  const first = endValue(lat, "firstAudioMs");
  if (first === undefined) return undefined;
  const h = (k: Hop): number | undefined => hopValue(lat, k);
  const input = h("handoffMs") ?? Math.max(h("endpointingMs") ?? 0, h("sttMs") ?? 0);
  const tts = h("ttsFirstAudioMs");
  const tail = tts !== undefined ? (h("firstSentenceMs") ?? 0) + tts : (h("actorFirstTokenMs") ?? 0);
  return first - (input + (h("brainMs") ?? 0) + (h("guardMs") ?? 0) + tail);
}

/**
 * Value of one metric on one line.
 * @param lat Latency.
 * @param metric Metric row name.
 * @returns Milliseconds or undefined.
 */
export function metricValue(lat: TurnLatency, metric: Metric): number | undefined {
  if (metric === "unaccounted") return unaccounted(lat);
  if (metric === "firstAudioMs" || metric === "totalMs") return endValue(lat, metric);
  return hopValue(lat, metric);
}

/**
 * Group label of a line for the chosen dimensions.
 * @param line Log line.
 * @param by Dimensions.
 * @returns e.g. `pipeline=text director=rules persona=P-x models=tpl/-/-`.
 */
export function groupLabel(line: LogLine, by: readonly GroupKey[]): string {
  const parts = by.map((k) => {
    switch (k) {
      case "pipeline":
        return `pipeline=${line.pipeline ?? (line.mode === "text" || line.mode === "cli" ? "text" : "?")}`;
      case "director":
        return `director=${line.director?.source ?? "rules"}`;
      case "persona":
        return `persona=${line.personaId}`;
      case "models":
        return `models=${line.models?.speaker ?? "-"}/${line.models?.stt ?? "-"}/${line.models?.tts ?? "-"}`;
    }
  });
  return parts.join(" ");
}

/** Stats of one group. */
export interface GroupReport {
  group: string;
  turns: number;
  stats: Record<Metric, Stat>;
}

/**
 * Compute stats per group.
 * @param lines Log lines (all of one kind: opener or student turns).
 * @param by Grouping dimensions.
 * @returns Reports sorted by group label.
 */
export function buildReports(lines: readonly LogLine[], by: readonly GroupKey[]): GroupReport[] {
  const groups = new Map<string, LogLine[]>();
  for (const l of lines) {
    const g = groupLabel(l, by);
    groups.set(g, [...(groups.get(g) ?? []), l]);
  }
  return [...groups.keys()].sort().map((group) => {
    const ls = groups.get(group)!;
    const stats = {} as Record<Metric, Stat>;
    for (const m of METRICS) {
      stats[m] = stat(ls.flatMap((l) => metricValue(l.latency!, m) ?? []));
    }
    return { group, turns: ls.length, stats };
  });
}

/**
 * Keep lines on or after a date (by `ts`, else by the `YYYY-MM-DD` folder of the file).
 * @param line Log line.
 * @param since `YYYY-MM-DD` or undefined.
 * @param fileDate Date folder of the file, if any.
 * @returns True if the line passes.
 */
export function passesSince(line: LogLine, since: string | undefined, fileDate?: string): boolean {
  if (!since) return true;
  const d = typeof line.ts === "string" ? line.ts.slice(0, 10) : fileDate;
  return d === undefined || d >= since;
}

const fmt = (v: number | undefined): string => (v === undefined ? "-" : String(Math.round(v)));

/**
 * Render a report set as text tables.
 * @param title Heading, e.g. "Student turns".
 * @param reports Group reports.
 * @returns Text block.
 */
export function formatTable(title: string, reports: readonly GroupReport[]): string {
  const out: string[] = [`== ${title} ==`];
  if (reports.length === 0) out.push("(no lines)");
  for (const r of reports) {
    out.push("", `[${r.group}] turns=${r.turns}`);
    out.push(["hop".padEnd(20), "n".padStart(5), "p50".padStart(8), "p95".padStart(8), "max".padStart(8)].join(" "));
    for (const m of METRICS) {
      const s = r.stats[m];
      out.push(
        [m.padEnd(20), String(s.n).padStart(5), fmt(s.p50).padStart(8), fmt(s.p95).padStart(8), fmt(s.max).padStart(8)].join(" "),
      );
    }
  }
  return out.join("\n");
}

/**
 * Render CSV: `set` (turns / turn0), one column per grouping key, then metric stats.
 * @param sets Named report sets.
 * @param by Grouping dimensions (column names).
 * @returns CSV text with a header row.
 */
export function formatCsv(
  sets: readonly { set: string; reports: readonly GroupReport[] }[],
  by: readonly GroupKey[],
): string {
  const rows = [["set", ...by, "metric", "n", "p50", "p95", "max"].join(",")];
  for (const { set, reports } of sets) {
    for (const r of reports) {
      const cols = r.group.split(" ").map((kv) => kv.slice(kv.indexOf("=") + 1));
      for (const m of METRICS) {
        const s = r.stats[m];
        rows.push([set, ...cols, m, s.n, s.p50 ?? "", s.p95 ?? "", s.max ?? ""].join(","));
      }
    }
  }
  return rows.join("\n");
}

/**
 * Parse CLI arguments.
 * @param argv Arguments after the script name.
 * @returns Paths and options.
 */
export function parseArgs(argv: readonly string[]): { paths: string[]; since?: string; by: GroupKey[]; csv: boolean } {
  const paths: string[] = [];
  let since: string | undefined;
  let by: GroupKey[] = [...GROUP_KEYS];
  let csv = false;
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]!;
    if (a === "--csv") csv = true;
    else if (a === "--since") since = argv[++i];
    else if (a === "--by") {
      by = (argv[++i] ?? "")
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean) as GroupKey[];
      const bad = by.filter((k) => !GROUP_KEYS.includes(k));
      if (bad.length || by.length === 0) {
        throw new Error(`--by: unknown field(s) ${bad.join(",")}; use ${GROUP_KEYS.join(",")}`);
      }
    } else paths.push(a);
  }
  return { paths, since, by, csv };
}

/**
 * Collect `.jsonl` files from files and directories (recursive).
 * @param paths Files or directories.
 * @returns Sorted file list.
 */
export function collectFiles(paths: readonly string[]): string[] {
  const out: string[] = [];
  const walk = (p: string): void => {
    if (!existsSync(p)) return;
    if (statSync(p).isDirectory()) for (const e of readdirSync(p)) walk(join(p, e));
    else if (p.endsWith(".jsonl")) out.push(p);
  };
  paths.forEach(walk);
  return out.sort();
}

/**
 * Build the full report text from raw JSONL contents.
 * @param files Map of file path to content.
 * @param opts Options from `parseArgs`.
 * @returns Report text (table or CSV).
 */
export function report(
  files: ReadonlyMap<string, string>,
  opts: { since?: string; by: GroupKey[]; csv: boolean },
): string {
  const turns: LogLine[] = [];
  const openers: LogLine[] = [];
  let skipped = 0;
  for (const [path, text] of files) {
    const { lines, skipped: s } = parseLines(text);
    skipped += s;
    const fileDate = /(\d{4}-\d{2}-\d{2})/.exec(dirname(path))?.[1];
    for (const l of lines) {
      if (!passesSince(l, opts.since, fileDate)) continue;
      (l.turn === 0 ? openers : turns).push(l);
    }
  }
  const t = buildReports(turns, opts.by);
  const o = buildReports(openers, opts.by);
  if (opts.csv) {
    return formatCsv(
      [
        { set: "turns", reports: t },
        { set: "turn0", reports: o },
      ],
      opts.by,
    );
  }
  return [
    `files=${files.size} turns=${turns.length} turn0=${openers.length} skipped(malformed or no latency)=${skipped}`,
    "",
    formatTable("Student turns (turn >= 1)", t),
    "",
    formatTable("Turn 0 (opener)", o),
  ].join("\n");
}

/**
 * CLI entry: reads files and prints the report.
 * @param argv Arguments after the script name.
 * @returns Nothing.
 */
export function main(argv: readonly string[]): void {
  const opts = parseArgs(argv);
  const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
  const paths = opts.paths.length ? opts.paths : [join(root, "logs")];
  const files = new Map(collectFiles(paths).map((f) => [f, readFileSync(f, "utf8")] as const));
  console.log(report(files, opts));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main(process.argv.slice(2));
