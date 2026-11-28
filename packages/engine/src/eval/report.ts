/**
 * Session reports (T-CM7): read turn logs, run the checks, write `logs/eval/<sessionId>.report.json`, render a
 * markdown table and a per-persona summary. `runEval` is the testable core of the `eval` CLI (`./cli.ts`).
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { SessionEndLine, SessionLogLine, SessionStartLine, TurnLogLine } from "@vip/shared";
import { addBrainUsage, emptyBrainUsage, renderBrainUsage } from "./brainUsage.js";
import { checkSession, contextFromCase } from "./checks.js";
import { appendSummaryRows, buildSummaryRow, renderBySource, type SummaryRow } from "./summary.js";
import type { CaseForContext, CheckContext, PersonaSummary, SessionReport } from "./types.js";

/** Options of {@link runEval}. */
export interface RunEvalOptions {
  /** Folder for `<sessionId>.report.json` (created). */
  outDir: string;
  /** Folder with `<caseId>.case.json` (for persona `maxSentences` and banned terms). */
  casesDir: string;
  /** Override: build the context for a case id (tests). */
  contextFor?: (caseId: string) => CheckContext;
  /** Id of this run, written into every summary row (default: the start time, ISO). */
  runId?: string;
  /** `summary.jsonl` path (default `<outDir>/summary.jsonl`); `false` writes no summary rows. */
  summaryFile?: string | false;
}

/** Result of {@link runEval}. */
export interface RunEvalResult {
  reports: SessionReport[];
  summaries: PersonaSummary[];
  /** Paths of the written report files. */
  written: string[];
  /** One summary row per session (also appended to `summary.jsonl`, #103). */
  rows: SummaryRow[];
  /** Findings table plus summary, ready to print. */
  markdown: string;
}

/**
 * Parse a JSONL turn log. Blank lines and lines with a `kind` property (e.g. `OrderLogLine`, §3 0.2.13, #77) are
 * skipped; a line that is not valid JSON throws with its line number.
 * @param text File content.
 * @param source File name for error messages.
 * @returns The lines (not schema-validated beyond `v: "0.2"`).
 */
export function parseTurnLog(text: string, source = "log"): TurnLogLine[] {
  return parseLogFile(text, source).turns;
}

/**
 * Parse a JSONL log into turn lines and session start / end lines (#103). Order lines (and any other line with a
 * `kind`) are skipped.
 * @param text File content.
 * @param source File name for error messages.
 * @returns The turn lines and the session lines, each in file order.
 */
export function parseLogFile(text: string, source = "log"): { turns: TurnLogLine[]; sessions: SessionLogLine[] } {
  const out: TurnLogLine[] = [];
  const sessions: SessionLogLine[] = [];
  text.split("\n").forEach((raw, i) => {
    if (!raw.trim()) return;
    let obj: unknown;
    try {
      obj = JSON.parse(raw);
    } catch {
      throw new Error(`${source}:${i + 1}: not valid JSON`);
    }
    if (obj && typeof obj === "object" && "kind" in obj) return; // order line etc., not a turn (§3 0.2.13)
    if (!obj || typeof obj !== "object" || (obj as { v?: unknown }).v !== "0.2")
      throw new Error(`${source}:${i + 1}: not a TurnLogLine v0.2`);
    const kind = (obj as { kind?: unknown }).kind;
    if (kind === "session") sessions.push(obj as SessionLogLine);
    if (kind !== undefined) return; // order / session lines (§3 0.2.13, 0.2.17) are not turns
    out.push(obj as TurnLogLine);
  });
  return { turns: out, sessions };
}

/**
 * Sum session reports per persona.
 * @param reports Session reports.
 * @returns One summary per persona (jargon rate and mean sentences weighted by turns).
 */
export function summarizeByPersona(reports: SessionReport[]): PersonaSummary[] {
  const by = new Map<string, SessionReport[]>();
  for (const r of reports) by.set(r.personaId, [...(by.get(r.personaId) ?? []), r]);
  return [...by.entries()].map(([personaId, rs]) => {
    const sum = (f: (r: SessionReport) => number): number => rs.reduce((s, r) => s + f(r), 0);
    const turns = sum((r) => r.metrics.turns);
    const jargonTurns = sum((r) => r.metrics.jargonTurns);
    const withBrain = rs.filter((r) => r.brain);
    const brain = withBrain.length
      ? withBrain.reduce((acc, r) => addBrainUsage(acc, r.brain!), emptyBrainUsage())
      : undefined;
    return {
      ...(brain ? { brain } : {}),
      personaId,
      sessions: rs.length,
      turns,
      leaksMarkup: sum((r) => r.metrics.leaksMarkup),
      leaksEvents: sum((r) => r.metrics.leaksEvents),
      leaks: sum((r) => r.metrics.leaks),
      jargonTurns,
      jargonRate: turns ? jargonTurns / turns : 0,
      outOfRole: sum((r) => r.metrics.outOfRole),
      tooLong: sum((r) => r.metrics.tooLong),
      stageRegressions: sum((r) => r.metrics.stageRegressions),
      meanSentences: turns ? sum((r) => r.metrics.meanSentences * r.metrics.turns) / turns : 0,
    };
  });
}

/**
 * Escape a string for a markdown table cell.
 * @param s Text.
 * @returns Single-line, pipe-safe text.
 */
function cell(s: string): string {
  return s.replace(/\|/g, "\\|").replace(/\s+/g, " ").trim();
}

/**
 * Render findings per turn and the per-persona summary as markdown.
 * @param reports Session reports.
 * @param summaries Per-persona summaries.
 * @returns Markdown text.
 */
export function renderMarkdown(reports: SessionReport[], summaries: PersonaSummary[]): string {
  const lines: string[] = [];
  const rows = reports.flatMap((r) => r.findings.map((f) => ({ r, f })));
  lines.push("## Findings", "");
  if (rows.length === 0) lines.push("No findings.", "");
  else {
    lines.push("| session | turn | check | detail | sentence |", "|---|---|---|---|---|");
    for (const { r, f } of rows)
      lines.push(`| ${cell(r.sessionId)} | ${f.turn} | ${f.check} | ${cell(f.detail)} | ${cell(f.sentence ?? "")} |`);
    lines.push("");
  }
  lines.push("## Summary per persona", "");
  lines.push("| persona | sessions | turns | leaks (markup+events) | jargon rate | out of role | too long | stage regr. | mean sentences |");
  lines.push("|---|---|---|---|---|---|---|---|---|");
  for (const s of summaries)
    lines.push(
      `| ${s.personaId} | ${s.sessions} | ${s.turns} | ${s.leaks} (${s.leaksMarkup}+${s.leaksEvents}) | ` +
        `${(s.jargonRate * 100).toFixed(1)}% | ${s.outOfRole} | ${s.tooLong} | ${s.stageRegressions} | ${s.meanSentences.toFixed(2)} |`,
    );
  const brainRows = summaries.filter((s) => s.brain);
  if (brainRows.length) {
    lines.push("", "## Brain output (llm turns)", "");
    for (const s of brainRows) lines.push(`- ${s.personaId}: ${renderBrainUsage(s.brain!)}`);
  }
  const warnings = [...new Set(reports.flatMap((r) => r.warnings ?? []))];
  if (warnings.length) lines.push("", ...warnings.map((w) => `WARNING: ${w}`));
  const origin =[...new Set(reports.flatMap((r) => r.speakers.map((sp) => `${sp}`)))].join(", ");
  const modes = [...new Set(reports.flatMap((r) => r.modes))].join(", ");
  lines.push("", `Speaker(s): ${origin || "n/a"}; log mode(s): ${modes || "n/a"}. Numbers from a template speaker or fake engine prove the policy/plumbing, not the LLM Speaker.`);
  return lines.join("\n");
}

/**
 * Core of the `eval` CLI: check every session in the given turn logs, write the report files, build the markdown.
 * Lines are grouped by `sessionId` across files.
 * @param files JSONL turn-log paths.
 * @param opts Output and cases folders (and a context override for tests).
 * @returns Reports, per-persona summaries, written paths, markdown.
 */
export function runEval(files: string[], opts: RunEvalOptions): RunEvalResult {
  const bySession = new Map<string, TurnLogLine[]>();
  const sessionLines = new Map<string, SessionLogLine[]>();
  for (const file of files) {
    const parsed = parseLogFile(readFileSync(file, "utf8"), file);
    for (const line of parsed.turns) bySession.set(line.sessionId, [...(bySession.get(line.sessionId) ?? []), line]);
    for (const line of parsed.sessions)
      sessionLines.set(line.sessionId, [...(sessionLines.get(line.sessionId) ?? []), line]);
  }

  const ctxCache = new Map<string, CheckContext>();
  const contextFor =
    opts.contextFor ??
    ((caseId: string): CheckContext => {
      const cached = ctxCache.get(caseId);
      if (cached) return cached;
      const file = join(opts.casesDir, `${caseId}.case.json`);
      let ctx: CheckContext;
      if (existsSync(file)) ctx = contextFromCase(JSON.parse(readFileSync(file, "utf8")) as CaseForContext);
      else {
        const warning = `case file not found: ${file}; too_long, banned terms and ICE ids were not checked`;
        console.warn(`[eval] ${warning}`);
        ctx = { maxSentences: () => undefined, warnings: [warning] };
      }
      ctxCache.set(caseId, ctx);
      return ctx;
    });

  mkdirSync(opts.outDir, { recursive: true });
  const reports: SessionReport[] = [];
  const written: string[] = [];
  for (const lines of bySession.values()) {
    const report = checkSession(lines, contextFor(lines[0]!.caseId));
    const path = join(opts.outDir, `${report.sessionId.replace(/[^A-Za-z0-9._-]/g, "_")}.report.json`);
    writeFileSync(path, JSON.stringify(report, null, 2) + "\n");
    reports.push(report);
    written.push(path);
  }
  const summaries = summarizeByPersona(reports);
  const runId = opts.runId ?? new Date().toISOString();
  const rows = reports.map((report) => {
    const sess = sessionLines.get(report.sessionId) ?? [];
    const start = sess.find((l): l is SessionStartLine => l.phase === "start");
    const end = sess.findLast((l): l is SessionEndLine => l.phase === "end");
    return buildSummaryRow(report, bySession.get(report.sessionId) ?? [], {
      runId,
      ...(start ? { start } : {}),
      ...(end ? { end } : {}),
    });
  });
  if (opts.summaryFile !== false) appendSummaryRows(opts.summaryFile ?? join(opts.outDir, "summary.jsonl"), rows);
  const bySource = renderBySource(rows);
  const markdown = renderMarkdown(reports, summaries) + (bySource ? `\n\n${bySource}` : "");
  return { reports, summaries, written, rows, markdown };
}
