/**
 * `npm run slowbrain-metrics -- A=<run folder>[,<folder>…] D=<run folder> … [--out <dir>] [--baseline A] [--min-turns 10]`
 * Measurement kit of the slow-brain experiment (#105, docs/build/slowbrain-experiment.md). Free: it only reads the turn
 * logs (`*.jsonl`, recursive) and `meta.json` of scenario run folders; no LLM call.
 *
 * One argument per arm, `<label>=<folder>[,<folder>…]` (several folders = repetitions of the same arm; a bare folder
 * gets its base name as label). Per arm and per session it reports:
 *   - fast brain `latency.brainMs` p50 / p95 / max and the fallback count (`director.source === "fallback"` or event `brain_fallback`)
 *   - slow brain calls / latency / errors (see {@link slowBrainOf} for the accepted log shapes)
 *   - mood arc: distinct affect labels and, per dimension, SD and range over the session (turn >= 1)
 *   - rep4gram + sameOpen (`scripts/repetition.ts`, imported)
 *   - cost: from the usage in `meta.json` (all models, priced with `@vip/shared` pricing.ts), split over the sessions by turns
 *   - for `angina-detail-recall`: (first answer, second answer) pairs per detail slot, for a judge to rate
 * Then a comparison table (arms side by side, deltas vs the baseline arm). Markdown + JSON go to stdout or `--out`.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { basename, join, resolve } from "node:path";
import { priceUsage } from "@vip/shared";
import { collectFiles, groupSessions, sessionStats, stripMarkup, type SessionStats } from "./repetition.js";

/** The mood dimensions measured. */
export const AFFECT_DIMS = ["anxiety", "irritation", "sadness", "pain", "embarrassment"] as const;
/** One mood dimension name. */
export type AffectDim = (typeof AFFECT_DIMS)[number];

/** Improvised-detail slots of `angina-detail-recall.json`: 1-based script turn of the first ask and of the re-ask. */
export const DETAIL_SLOTS: Readonly<Record<string, Readonly<Record<string, readonly [number, number]>>>> = {
  "angina-detail-recall": { HOME: [4, 12], PET: [6, 14], WEEKEND: [8, 16], PERSON: [10, 15] },
};

/** Mean, SD (population) and range of one mood dimension over a session. */
export interface DimStats {
  mean: number;
  sd: number;
  min: number;
  max: number;
  range: number;
}

/** A first / second answer to the same invited detail. */
export interface DetailPair {
  slot: string;
  firstTurn: number;
  secondTurn: number;
  firstQuestion: string;
  firstAnswer: string;
  secondQuestion: string;
  secondAnswer: string;
}

/** Slow-brain measurements of one session. */
export interface SlowBrainStats {
  calls: number;
  errors: number;
  p50Ms: number | null;
  p95Ms: number | null;
  maxMs: number | null;
}

/** Prompt-cache and prompt-hygiene counters of a set of turn lines (#120 / #121 / #122). */
export interface Hygiene {
  /** Speaker calls (turns with speaker input tokens) and those with cached tokens > 0. */
  speakerCalls: number;
  speakerCachedCalls: number;
  speakerIn: number;
  speakerCached: number;
  /** Ref markers in `patientRaw` that the turn did not release (invented / placeholder ids such as `{F-1}`), counted per marker. */
  strayRefs: number;
  /** Events `unexpected_ref:*` / `ref_unknown*` (the engine's own strip log). */
  refEvents: number;
  /** Turns flagged `flag:meta_probe` (patient answered a meta-probe with the deflection). */
  metaProbeTurns: number;
}

/** All metrics of one session. */
export interface SessionMetrics {
  arm: string;
  /** Run folder the session came from (repetition id). */
  run: string;
  sessionId: string;
  scriptId: string;
  personaId: string;
  /** Replies of turn >= 1. */
  turns: number;
  brain: { n: number; p50Ms: number | null; p95Ms: number | null; maxMs: number | null; fallbacks: number };
  slow: SlowBrainStats;
  distinctLabels: number;
  labels: string[];
  affect: Record<AffectDim, DimStats>;
  rep4gram: number;
  sameOpen: number;
  /**
   * Estimated USD of the session: the run's cost from `meta.json` split over its sessions by turn count. APPROXIMATE
   * (a long session and a short one do not cost proportionally to turns; slow calls land on whichever session made
   * them); use the run total for budget questions. Null without `meta.json`.
   */
  costUsd: number | null;
  detailPairs: DetailPair[];
  hygiene: Hygiene;
}

/**
 * Nearest-rank percentile.
 * @param xs Values (any order).
 * @param p Fraction 0..1.
 * @returns The percentile, or null for an empty list.
 */
export function percentile(xs: readonly number[], p: number): number | null {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.max(0, Math.ceil(p * s.length) - 1))] ?? null;
}

/**
 * Mean, population SD and range.
 * @param xs Values.
 * @returns Stats (all 0 for an empty list).
 */
export function dimStats(xs: readonly number[]): DimStats {
  if (!xs.length) return { mean: 0, sd: 0, min: 0, max: 0, range: 0 };
  const mean = xs.reduce((a, b) => a + b, 0) / xs.length;
  const sd = Math.sqrt(xs.reduce((a, b) => a + (b - mean) ** 2, 0) / xs.length);
  const min = Math.min(...xs);
  const max = Math.max(...xs);
  return { mean, sd, min, max, range: max - min };
}

/** Parsed content of the jsonl files of one run folder. */
export interface ParsedRun {
  /** Turn lines (no `kind`). */
  turnLines: Record<string, any>[];
  /** Lines with `kind: "slow_brain"`. */
  slowLines: Record<string, any>[];
}

/**
 * Split jsonl text into turn lines and slow-brain lines; broken lines and other `kind` lines are skipped.
 * @param text jsonl content.
 * @returns Turn lines and slow-brain lines.
 */
export function parseRunText(text: string): ParsedRun {
  const turnLines: Record<string, any>[] = [];
  const slowLines: Record<string, any>[] = [];
  for (const l of text.split("\n")) {
    if (!l.trim()) continue;
    let o: any;
    try {
      o = JSON.parse(l);
    } catch {
      continue;
    }
    if (!o || typeof o !== "object") continue;
    if (o.kind === "slow_brain") slowLines.push(o);
    else if (o.kind === undefined && typeof o.sessionId === "string" && typeof o.turn === "number") turnLines.push(o);
  }
  return { turnLines, slowLines };
}

/**
 * Latency of one slow-brain event.
 * @param e Event with `ms` or `latencyMs`.
 * @returns Milliseconds, or undefined.
 */
function slowMsOf(e: Record<string, any>): number | undefined {
  return typeof e.ms === "number" ? e.ms : typeof e.latencyMs === "number" ? e.latencyMs : undefined;
}

/**
 * The slow-brain call result carried by a turn line. The engine (§3 0.2.20) writes `director.slowBrain` on the turn where
 * the call finished (event `slow_brain_plan:<ms>ms` or `slow_brain_error:<code>`) and again, with `applied`, where the
 * plan is first used; only the finishing turn counts so a call is not counted twice. A top-level `slowBrain` field is
 * accepted too.
 * @param l A turn line.
 * @returns The slow-brain block of a finished call, or undefined.
 */
export function turnSlowEvent(l: Record<string, any>): Record<string, any> | undefined {
  const sb = l.director?.slowBrain ?? l.slowBrain;
  if (!sb || typeof sb !== "object" || sb.called === false) return undefined;
  if (Array.isArray(l.events) && !l.events.some((e: unknown) => typeof e === "string" && (e.startsWith("slow_brain_plan") || e.startsWith("slow_brain_error")))) return undefined;
  return sb;
}

/**
 * Slow-brain events of one session. Two log shapes are accepted (the slow-brain log format is owned by the engine
 * side of #105, so this reader is tolerant): a line `{kind: "slow_brain", sessionId, ms | latencyMs, ok?, error?}` or
 * a turn line carrying `slowBrain: {ms | latencyMs, ok?, error?}` (`slowBrain.called === false` counts nothing).
 * @param turnLines The session's turn lines.
 * @param slowLines The run's slow-brain lines of this session.
 * @returns Calls, errors and latency percentiles.
 */
export function slowBrainOf(turnLines: readonly Record<string, any>[], slowLines: readonly Record<string, any>[]): SlowBrainStats {
  const events: Record<string, any>[] = [...slowLines];
  for (const t of turnLines) {
    const e = turnSlowEvent(t);
    if (e) events.push(e);
  }
  const ms: number[] = [];
  let errors = 0;
  for (const e of events) {
    const v = slowMsOf(e);
    if (v !== undefined) ms.push(v);
    if (e.ok === false || (typeof e.error === "string" && e.error) || e.error === true) errors++;
  }
  return { calls: events.length, errors, p50Ms: percentile(ms, 0.5), p95Ms: percentile(ms, 0.95), maxMs: ms.length ? Math.max(...ms) : null };
}

/**
 * First / second answer pairs of the invited details of a script.
 * @param scriptId Script id (slots are defined in {@link DETAIL_SLOTS}).
 * @param turnLines The session's turn lines.
 * @returns One pair per slot whose two turns both exist (empty for other scripts).
 */
export function detailPairs(scriptId: string, turnLines: readonly Record<string, any>[]): DetailPair[] {
  const slots = DETAIL_SLOTS[scriptId];
  if (!slots) return [];
  const byTurn = new Map<number, Record<string, any>>();
  for (const l of turnLines) if (!byTurn.has(l.turn)) byTurn.set(l.turn, l);
  const text = (l: Record<string, any>): string => stripMarkup(String(l.patientHeard ?? "") || String(l.patientRaw ?? ""));
  const out: DetailPair[] = [];
  for (const [slot, [a, b]] of Object.entries(slots)) {
    const la = byTurn.get(a);
    const lb = byTurn.get(b);
    if (!la || !lb) continue;
    out.push({
      slot,
      firstTurn: a,
      secondTurn: b,
      firstQuestion: String(la.student ?? ""),
      firstAnswer: text(la),
      secondQuestion: String(lb.student ?? ""),
      secondAnswer: text(lb),
    });
  }
  return out;
}

/** Usage entry of `meta.json` (`usage` by model). */
interface MetaUsage {
  inputTokens: number;
  cachedTokens?: number;
  outputTokens: number;
}

/**
 * USD of a run's `meta.json` usage (every model of the run, brain and slow brain included).
 * @param usage `meta.usage`, model -> tokens.
 * @returns USD; a model without a price in `pricing.ts` (fake / replay labels) counts as 0 instead of throwing.
 */
export function metaCostUsd(usage: Record<string, MetaUsage> | undefined): number {
  let usd = 0;
  for (const [model, u] of Object.entries(usage ?? {})) {
    try {
      usd += priceUsage({ model, inputTokens: u.inputTokens, cachedTokens: u.cachedTokens ?? 0, outputTokens: u.outputTokens });
    } catch {
      // unpriced model: no price, no cost
    }
  }
  return usd;
}

/**
 * Script id of a session id of the form `eval-<script>-<persona>`.
 * @param sessionId Session id.
 * @param personaId Persona id.
 * @returns Script id, or "?".
 */
export function scriptIdOf(sessionId: string, personaId: string): string {
  const stripped = sessionId.replace(/^eval-/, "").replace(new RegExp(`-${personaId}$`), "");
  return stripped || "?";
}

const MARKUP_RE = /\{[^{}]{0,38}\}/g;
const REF_ID_RE = /\b[FI]-[A-Za-z0-9_-]+/g;

/**
 * Cache and hygiene counters of turn lines.
 * @param lines Turn lines (turn >= 0 is fine; the opener has no speaker tokens).
 * @returns Counters; `strayRefs` counts markers whose id is not among the turn's `released` / `iceRevealed` ids.
 */
export function hygieneOf(lines: readonly Record<string, any>[]): Hygiene {
  const h: Hygiene = { speakerCalls: 0, speakerCachedCalls: 0, speakerIn: 0, speakerCached: 0, strayRefs: 0, refEvents: 0, metaProbeTurns: 0 };
  for (const l of lines) {
    const t = l.tokens ?? {};
    if (typeof t.speakerIn === "number" && t.speakerIn > 0) {
      h.speakerCalls += 1;
      h.speakerIn += t.speakerIn;
      const c = typeof t.speakerCached === "number" ? t.speakerCached : 0;
      h.speakerCached += c;
      if (c > 0) h.speakerCachedCalls += 1;
    }
    const ok = new Set<string>([...(Array.isArray(l.released) ? l.released.map((r: any) => r?.id) : []), ...(Array.isArray(l.iceRevealed) ? l.iceRevealed : [])]);
    for (const m of String(l.patientRaw ?? "").match(MARKUP_RE) ?? []) {
      const ids = m.match(REF_ID_RE) ?? [];
      // `{F-1}` style markers with no id of this turn's releases; a marker with no id at all is also stray
      if (!ids.length || ids.some((id) => !ok.has(id))) h.strayRefs += 1;
    }
    const ev: string[] = Array.isArray(l.events) ? l.events : [];
    h.refEvents += ev.filter((e) => e.startsWith("unexpected_ref:") || e.startsWith("ref_unknown")).length;
    if (ev.includes("flag:meta_probe")) h.metaProbeTurns += 1;
  }
  return h;
}

/** Call-level cache counters read from a run's `usage-calls.ndjson` (the runner collects the usage records of the run). */
export interface KindCache {
  calls: number;
  cachedCalls: number;
  inputTokens: number;
  cachedTokens: number;
}

/**
 * Cache counters per call kind (`brain`, `speaker`, ...).
 * @param text NDJSON of usage records (`kind`, `inputTokens`, `cachedTokens`; see `logs/usage/`).
 * @returns Kind -> counters.
 */
export function usageCacheByKind(text: string): Record<string, KindCache> {
  const out: Record<string, KindCache> = {};
  for (const l of text.split("\n")) {
    if (!l.trim()) continue;
    let o: any;
    try {
      o = JSON.parse(l);
    } catch {
      continue;
    }
    if (typeof o?.kind !== "string" || typeof o.inputTokens !== "number") continue;
    const k = (out[o.kind] ??= { calls: 0, cachedCalls: 0, inputTokens: 0, cachedTokens: 0 });
    const c = typeof o.cachedTokens === "number" ? o.cachedTokens : 0;
    k.calls += 1;
    k.inputTokens += o.inputTokens;
    k.cachedTokens += c;
    if (c > 0) k.cachedCalls += 1;
  }
  return out;
}

/**
 * Metrics of every session of one run folder.
 * @param arm Arm label.
 * @param run Run folder name (repetition id).
 * @param parsed Parsed jsonl content.
 * @param runCostUsd Run cost from `meta.json`, or null.
 * @returns One entry per session.
 */
export function analyzeRun(arm: string, run: string, parsed: ParsedRun, runCostUsd: number | null): SessionMetrics[] {
  const reps = new Map<string, SessionStats>(groupSessions(parsed.turnLines).map((s) => [s.sessionId, sessionStats(s)]));
  const by = new Map<string, Record<string, any>[]>();
  for (const l of parsed.turnLines) {
    const arr = by.get(l.sessionId) ?? [];
    if (!arr.some((x) => x.turn === l.turn)) arr.push(l);
    by.set(l.sessionId, arr);
  }
  const runTurns = [...by.values()].reduce((a, ls) => a + ls.filter((l) => l.turn >= 1).length, 0);
  const out: SessionMetrics[] = [];
  for (const [sessionId, all] of by) {
    const lines = all.filter((l) => l.turn >= 1).sort((a, b) => a.turn - b.turn);
    const personaId = String(all[0]?.personaId ?? "?");
    const scriptId = scriptIdOf(sessionId, personaId);
    const ms = lines.map((l) => l.latency?.brainMs).filter((v): v is number => typeof v === "number");
    const affects = lines.map((l) => l.affect).filter((a) => a && typeof a === "object");
    const labels = [...new Set(affects.map((a) => String(a.label)))].sort();
    const dims = Object.fromEntries(AFFECT_DIMS.map((d) => [d, dimStats(affects.map((a) => a[d]).filter((v): v is number => typeof v === "number"))])) as Record<AffectDim, DimStats>;
    const rep = reps.get(sessionId);
    out.push({
      arm,
      run,
      sessionId,
      scriptId,
      personaId,
      turns: lines.length,
      brain: {
        n: ms.length,
        p50Ms: percentile(ms, 0.5),
        p95Ms: percentile(ms, 0.95),
        maxMs: ms.length ? Math.max(...ms) : null,
        fallbacks: lines.filter((l) => l.director?.source === "fallback" || (Array.isArray(l.events) && l.events.includes("brain_fallback"))).length,
      },
      slow: slowBrainOf(
        lines,
        parsed.slowLines.filter((l) => l.sessionId === sessionId),
      ),
      distinctLabels: labels.length,
      labels,
      affect: dims,
      rep4gram: rep?.repeated4gramRate ?? 0,
      sameOpen: rep?.sameOpeningRate ?? 0,
      costUsd: runCostUsd !== null && runTurns ? (runCostUsd * lines.length) / runTurns : null,
      detailPairs: detailPairs(scriptId, lines),
      hygiene: hygieneOf(lines),
    });
  }
  return out.sort((a, b) => a.sessionId.localeCompare(b.sessionId));
}

/** One run folder read from disk. */
export interface LoadedRun {
  sessions: SessionMetrics[];
  /** Every fast-brain brainMs of the run (turn >= 1, duplicates dropped). */
  brainMs: number[];
  /** Every slow-brain latency of the run. */
  slowMs: number[];
  /** Cache counters per call kind from `usage-calls.ndjson` in the run folder; empty without that file. */
  usageCache: Record<string, KindCache>;
}

/**
 * Load one run folder (turn logs recursive + optional `meta.json`).
 * @param arm Arm label.
 * @param dir Run folder.
 * @returns Session metrics and the raw latency lists.
 * @throws If the folder does not exist or holds no jsonl.
 */
export function loadRun(arm: string, dir: string): LoadedRun {
  if (!existsSync(dir)) throw new Error(`run folder not found: ${dir}`);
  const files = collectFiles([dir]);
  if (!files.length) throw new Error(`no *.jsonl under ${dir}`);
  const parsed: ParsedRun = { turnLines: [], slowLines: [] };
  for (const f of files) {
    const p = parseRunText(readFileSync(f, "utf8"));
    parsed.turnLines.push(...p.turnLines);
    parsed.slowLines.push(...p.slowLines);
  }
  let cost: number | null = null;
  const metaPath = join(dir, "meta.json");
  if (existsSync(metaPath)) {
    const meta = JSON.parse(readFileSync(metaPath, "utf8")) as { usage?: Record<string, MetaUsage>; estCostUsd?: number };
    cost = meta.usage ? metaCostUsd(meta.usage) : (meta.estCostUsd ?? null);
  }
  const brainMs: number[] = [];
  const slowMs: number[] = [];
  const seen = new Set<string>();
  for (const l of parsed.turnLines) {
    const k = `${l.sessionId}|${l.turn}`;
    if (l.turn < 1 || seen.has(k)) continue;
    seen.add(k);
    if (typeof l.latency?.brainMs === "number") brainMs.push(l.latency.brainMs);
    const sb = turnSlowEvent(l);
    if (sb) {
      const v = slowMsOf(sb);
      if (v !== undefined) slowMs.push(v);
    }
  }
  for (const l of parsed.slowLines) {
    const v = slowMsOf(l);
    if (v !== undefined) slowMs.push(v);
  }
  const usageFile = join(dir, "usage-calls.ndjson");
  const usageCache = existsSync(usageFile) ? usageCacheByKind(readFileSync(usageFile, "utf8")) : {};
  return { sessions: analyzeRun(arm, basename(resolve(dir)), parsed, cost), brainMs, slowMs, usageCache };
}

/** Arm-level aggregate. */
export interface ArmSummary {
  arm: string;
  runs: number;
  sessions: number;
  turns: number;
  brainP50Ms: number | null;
  brainP95Ms: number | null;
  brainMaxMs: number | null;
  fallbacks: number;
  slowCalls: number;
  slowErrors: number;
  slowP50Ms: number | null;
  slowP95Ms: number | null;
  /** Sessions with >= `minTurns` replies, the ones the mood and variety metrics use. */
  longSessions: number;
  distinctLabels: number | null;
  anxietySd: number | null;
  irritationSd: number | null;
  sadnessSd: number | null;
  /** Reply-weighted over long sessions. */
  rep4gram: number | null;
  sameOpen: number | null;
  /** Mean USD per session; null without `meta.json`. */
  costPerSession: number | null;
  costTotal: number | null;
  hygiene: Hygiene;
  /** Brain / speaker cache counters from the runs' usage files; null when no run of the arm had one. */
  brainCache: KindCache | null;
}

/**
 * Mean of a list, null when empty.
 * @param xs Values.
 * @returns Mean or null.
 */
const mean = (xs: readonly number[]): number | null => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);

/**
 * Aggregate the sessions of one arm. Latency percentiles pool the per-turn values of all repetitions.
 * @param arm Arm label.
 * @param sessions Sessions of all repetitions of the arm.
 * @param rawBrainMs Every fast-brain brainMs of the arm.
 * @param rawSlowMs Every slow-brain latency of the arm.
 * @param minTurns Sessions shorter than this are left out of the mood / variety means.
 * @returns Summary.
 */
export function summarizeArm(arm: string, sessions: readonly SessionMetrics[], rawBrainMs: readonly number[], rawSlowMs: readonly number[], minTurns = 10, brainCache: KindCache | null = null): ArmSummary {
  const long = sessions.filter((s) => s.turns >= minTurns);
  const turns = sessions.reduce((a, s) => a + s.turns, 0);
  const longTurns = long.reduce((a, s) => a + s.turns, 0);
  const haveCost = sessions.length > 0 && sessions.every((s) => s.costUsd !== null);
  const costTotal = haveCost ? sessions.reduce((a, s) => a + (s.costUsd ?? 0), 0) : null;
  return {
    arm,
    runs: new Set(sessions.map((s) => s.run)).size,
    sessions: sessions.length,
    turns,
    brainP50Ms: percentile(rawBrainMs, 0.5),
    brainP95Ms: percentile(rawBrainMs, 0.95),
    brainMaxMs: rawBrainMs.length ? Math.max(...rawBrainMs) : null,
    fallbacks: sessions.reduce((a, s) => a + s.brain.fallbacks, 0),
    slowCalls: sessions.reduce((a, s) => a + s.slow.calls, 0),
    slowErrors: sessions.reduce((a, s) => a + s.slow.errors, 0),
    slowP50Ms: percentile(rawSlowMs, 0.5),
    slowP95Ms: percentile(rawSlowMs, 0.95),
    longSessions: long.length,
    distinctLabels: mean(long.map((s) => s.distinctLabels)),
    anxietySd: mean(long.map((s) => s.affect.anxiety.sd)),
    irritationSd: mean(long.map((s) => s.affect.irritation.sd)),
    sadnessSd: mean(long.map((s) => s.affect.sadness.sd)),
    rep4gram: longTurns ? long.reduce((a, s) => a + s.rep4gram * s.turns, 0) / longTurns : null,
    sameOpen: longTurns ? long.reduce((a, s) => a + s.sameOpen * s.turns, 0) / longTurns : null,
    costPerSession: costTotal !== null && sessions.length ? costTotal / sessions.length : null,
    costTotal,
    hygiene: sessions.reduce<Hygiene>((a, s) => Object.fromEntries(Object.keys(a).map((k) => [k, (a as any)[k] + (s.hygiene as any)[k]])) as unknown as Hygiene, hygieneOf([])),
    brainCache,
  };
}

/** Full result of the tool. */
export interface MetricsResult {
  arms: ArmSummary[];
  sessions: SessionMetrics[];
  baseline: string;
}

/** A command-line arm. */
export interface ArmSpec {
  arm: string;
  dirs: string[];
}

/**
 * Parse `label=dir[,dir…]` arguments (a bare folder gets its base name as label; the same label twice merges).
 * @param args Positional arguments.
 * @returns Arm specs in first-seen order.
 */
export function parseArmArgs(args: readonly string[]): ArmSpec[] {
  const arms = new Map<string, string[]>();
  for (const a of args) {
    const eq = a.indexOf("=");
    const label = eq > 0 ? a.slice(0, eq) : basename(resolve(a.split(",")[0] ?? a));
    const dirs = (eq > 0 ? a.slice(eq + 1) : a).split(",").filter(Boolean);
    arms.set(label, [...(arms.get(label) ?? []), ...dirs]);
  }
  return [...arms].map(([arm, dirs]) => ({ arm, dirs }));
}

/**
 * Sum two cache counters.
 * @param a Running total or null.
 * @param b Counters to add.
 * @returns The sum.
 */
function addCache(a: KindCache | null, b: KindCache): KindCache {
  return { calls: (a?.calls ?? 0) + b.calls, cachedCalls: (a?.cachedCalls ?? 0) + b.cachedCalls, inputTokens: (a?.inputTokens ?? 0) + b.inputTokens, cachedTokens: (a?.cachedTokens ?? 0) + b.cachedTokens };
}

/**
 * Compute all metrics of the given arms.
 * @param specs Arms and their run folders.
 * @param opts `baseline` arm label (default: the first arm), `minTurns`.
 * @returns Summaries and sessions.
 */
export function computeMetrics(specs: readonly ArmSpec[], opts: { baseline?: string; minTurns?: number } = {}): MetricsResult {
  const sessions: SessionMetrics[] = [];
  const arms: ArmSummary[] = [];
  for (const spec of specs) {
    const own: SessionMetrics[] = [];
    const brainMs: number[] = [];
    const slowMs: number[] = [];
    let brainCache: KindCache | null = null;
    for (const dir of spec.dirs) {
      const run = loadRun(spec.arm, dir);
      own.push(...run.sessions);
      brainMs.push(...run.brainMs);
      slowMs.push(...run.slowMs);
      const b = run.usageCache.brain;
      if (b) brainCache = addCache(brainCache, b);
    }
    sessions.push(...own);
    arms.push(summarizeArm(spec.arm, own, brainMs, slowMs, opts.minTurns, brainCache));
  }
  return { arms, sessions, baseline: opts.baseline ?? arms[0]?.arm ?? "" };
}

/**
 * Format a number for a table cell.
 * @param v Value or null.
 * @param d Decimals.
 * @returns Text ("-" for null).
 */
const fmt = (v: number | null, d = 0): string => (v === null ? "-" : v.toFixed(d));

/**
 * Delta of a value against the baseline, as a signed string.
 * @param v Value.
 * @param base Baseline value.
 * @param d Decimals.
 * @returns "+12" style text, "-" if either is null.
 */
function delta(v: number | null, base: number | null, d = 0): string {
  if (v === null || base === null) return "-";
  const x = v - base;
  return `${x >= 0 ? "+" : ""}${x.toFixed(d)}`;
}

/** Rows of the comparison table. */
const ROWS: readonly { label: string; get: (a: ArmSummary) => number | null; d: number; scale?: number }[] = [
  { label: "turns", get: (a) => a.turns, d: 0 },
  { label: "fast brain p50 (ms)", get: (a) => a.brainP50Ms, d: 0 },
  { label: "fast brain p95 (ms)", get: (a) => a.brainP95Ms, d: 0 },
  { label: "fast brain max (ms)", get: (a) => a.brainMaxMs, d: 0 },
  { label: "fast brain fallbacks", get: (a) => a.fallbacks, d: 0 },
  { label: "slow brain calls", get: (a) => a.slowCalls, d: 0 },
  { label: "slow brain p50 (ms)", get: (a) => a.slowP50Ms, d: 0 },
  { label: "slow brain p95 (ms)", get: (a) => a.slowP95Ms, d: 0 },
  { label: "slow brain errors", get: (a) => a.slowErrors, d: 0 },
  { label: "distinct affect labels / long session", get: (a) => a.distinctLabels, d: 2 },
  { label: "anxiety SD / long session", get: (a) => a.anxietySd, d: 3 },
  { label: "irritation SD / long session", get: (a) => a.irritationSd, d: 3 },
  { label: "sadness SD / long session", get: (a) => a.sadnessSd, d: 3 },
  { label: "rep4gram (long sessions, %)", get: (a) => a.rep4gram, d: 1, scale: 100 },
  { label: "sameOpen (long sessions, %)", get: (a) => a.sameOpen, d: 1, scale: 100 },
  { label: "cost / session (USD)", get: (a) => a.costPerSession, d: 3 },
];

/**
 * One summary line of an arm's cache and hygiene counters.
 * @param a Arm summary.
 * @returns Text: brain and speaker cached share, stray markers, meta-probe turns, fallbacks.
 */
export function hygieneLine(a: ArmSummary): string {
  const share = (cached: number, input: number): string => (input ? `${((cached / input) * 100).toFixed(0)}%` : "-");
  const b = a.brainCache;
  const h = a.hygiene;
  const brain = b ? `brain ${b.cachedCalls}/${b.calls} calls cached (${share(b.cachedTokens, b.inputTokens)} of input tokens)` : "brain n/a (no usage-calls.ndjson in the run folder)";
  return `${brain}; speaker ${h.speakerCachedCalls}/${h.speakerCalls} calls cached (${share(h.speakerCached, h.speakerIn)} of input tokens); stray ref markers ${h.strayRefs} (log events ${h.refEvents}); meta-probe turns ${h.metaProbeTurns}; brain fallbacks ${a.fallbacks}`;
}

/**
 * Markdown report: arm comparison with deltas, per-session table, mood detail, detail-recall pairs.
 * @param r Metrics result.
 * @returns Markdown.
 */
export function renderMarkdown(r: MetricsResult): string {
  const base = r.arms.find((a) => a.arm === r.baseline) ?? r.arms[0];
  const others = r.arms.filter((a) => a !== base);
  const lines: string[] = ["# Slow-brain experiment metrics (#105)", "", `Baseline arm for deltas: **${base?.arm ?? "-"}**. Mood and variety rows use sessions with at least the minimum turns ("long sessions").`, ""];
  lines.push("## Arm comparison", "");
  lines.push(`| metric | ${r.arms.map((a) => a.arm).join(" | ")} | ${others.map((a) => `${a.arm} - ${base?.arm}`).join(" | ")} |`);
  lines.push(`|---|${r.arms.map(() => "---:").join("|")}|${others.map(() => "---:").join("|")}|`);
  for (const row of ROWS) {
    const sc = row.scale ?? 1;
    const g = (a: ArmSummary): number | null => {
      const v = row.get(a);
      return v === null ? null : v * sc;
    };
    lines.push(`| ${row.label} | ${r.arms.map((a) => fmt(g(a), row.d)).join(" | ")} | ${others.map((a) => (base ? delta(g(a), g(base), row.d) : "-")).join(" | ")} |`);
  }
  lines.push("", `Sessions per arm: ${r.arms.map((a) => `${a.arm} ${a.sessions} (${a.runs} run${a.runs === 1 ? "" : "s"}, ${a.longSessions} long)`).join(", ")}.`, "");
  lines.push("## Cache and prompt hygiene (#120 / #121 / #122; 1941 baseline: brain 36/136 calls cached, speaker 0/148)", "");
  for (const a of r.arms) lines.push(`- **${a.arm}**: ${hygieneLine(a)}`);
  lines.push("");
  lines.push("## Sessions", "");
  lines.push("| arm | run | script | persona | turns | brain p50 | p95 | max | fallbacks | slow calls | slow p95 | slow err | labels | anxiety SD | rep4gram | sameOpen | cost USD |");
  lines.push("|---|---|---|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|");
  for (const s of r.sessions) {
    lines.push(
      `| ${s.arm} | ${s.run.slice(0, 24)} | ${s.scriptId} | ${s.personaId} | ${s.turns} | ${fmt(s.brain.p50Ms)} | ${fmt(s.brain.p95Ms)} | ${fmt(s.brain.maxMs)} | ${s.brain.fallbacks} | ${s.slow.calls} | ${fmt(s.slow.p95Ms)} | ${s.slow.errors} | ${s.distinctLabels} | ${s.affect.anxiety.sd.toFixed(3)} | ${(s.rep4gram * 100).toFixed(0)}% | ${(s.sameOpen * 100).toFixed(0)}% | ${fmt(s.costUsd, 3)} |`,
    );
  }
  lines.push("", "## Mood arc per session (SD / range per dimension, labels)", "");
  lines.push(`| arm | session | ${AFFECT_DIMS.map((d) => `${d} SD / range`).join(" | ")} | labels |`);
  lines.push(`|---|---|${AFFECT_DIMS.map(() => "---:").join("|")}|---|`);
  for (const s of r.sessions) {
    lines.push(`| ${s.arm} | ${s.sessionId} | ${AFFECT_DIMS.map((d) => `${s.affect[d].sd.toFixed(3)} / ${s.affect[d].range.toFixed(2)}`).join(" | ")} | ${s.labels.join(", ")} |`);
  }
  const withPairs = r.sessions.filter((s) => s.detailPairs.length);
  if (withPairs.length) {
    lines.push("", "## Detail recall pairs (for a judge: is the second answer consistent with the first?)", "");
    for (const s of withPairs) {
      lines.push(`### ${s.arm} · ${s.sessionId} (${s.run.slice(0, 24)})`, "");
      for (const p of s.detailPairs) {
        lines.push(`- **${p.slot}**`, `  - t${p.firstTurn} Q: ${p.firstQuestion}`, `  - t${p.firstTurn} A: ${p.firstAnswer}`, `  - t${p.secondTurn} Q: ${p.secondQuestion}`, `  - t${p.secondTurn} A: ${p.secondAnswer}`);
      }
      lines.push("");
    }
  }
  return `${lines.join("\n")}\n`;
}

/** CLI. */
function main(): void {
  const argv = process.argv.slice(2);
  const valued = ["--out", "--baseline", "--min-turns"];
  const flagVal = (n: string): string | undefined => {
    const i = argv.indexOf(n);
    return i >= 0 ? argv[i + 1] : undefined;
  };
  const positional = argv.filter((a, i) => !a.startsWith("--") && !valued.includes(argv[i - 1] ?? ""));
  if (!positional.length) throw new Error("usage: slowbrain-metrics A=<run folder>[,<folder>…] D=<run folder> … [--out <dir>] [--baseline A] [--min-turns 10]");
  const minTurns = flagVal("--min-turns");
  const result = computeMetrics(parseArmArgs(positional), { baseline: flagVal("--baseline"), minTurns: minTurns ? Number(minTurns) : undefined });
  const md = renderMarkdown(result);
  const out = flagVal("--out");
  if (out) {
    mkdirSync(out, { recursive: true });
    writeFileSync(join(out, "slowbrain-metrics.md"), md);
    writeFileSync(join(out, "slowbrain-metrics.json"), `${JSON.stringify(result, null, 2)}\n`);
    console.log(`wrote ${join(out, "slowbrain-metrics.md")} and .json`);
  } else console.log(md);
}

if (process.argv[1] && import.meta.filename === resolve(process.argv[1])) main();
