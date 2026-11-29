/**
 * Session reports (T-CM7): read turn logs, run the checks, write `logs/eval/<sessionId>.report.json`, render a
 * markdown table and a per-persona summary. `runEval` is the testable core of the `eval` CLI (`./cli.ts`).
 */
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { MvpCaseFile, PersonaId, SessionEndLine, SessionLogLine, SessionStartLine, TurnLogLine } from "@vip/shared";
import { validateCase } from "../cases/validate.js";
import { hasStructuredObjectives, objectiveCoverage } from "../debrief/objectives.js";
import type { ObjectiveCoverage } from "../debrief/objectives.js";
import { buildScoreCard } from "../debrief/score.js";
import { lieCollapse } from "./lieCollapse.js";
import { inventedByCategory, inventedDetails } from "./invented.js";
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
  /** Override: the validated case for a case id, for the objective metric (#140); default reads `casesDir`. */
  caseFor?: (caseId: string) => MvpCaseFile | undefined;
  /**
   * #176: git revision whose case files the lie / invented metrics compare against (scenario logs carry no sha, their
   * run folder's `meta.json` has it). Default: the sha in the turn lines' `engine@<sha>` label when it is one, else the
   * current case file (the report then notes that findings may be case drift).
   */
  caseAt?: string;
  /** Override: read a case file at a git revision (tests); default `git show <rev>:cases/<caseId>.case.json`. */
  caseAtRevision?: (caseId: string, rev: string) => MvpCaseFile | undefined;
}

/** A git revision in an `engine@<sha>` label. */
const SHA = /^[0-9a-f]{7,40}$/;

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
    if (obj && typeof obj === "object" && (obj as { kind?: unknown }).kind === "session") {
      sessions.push(obj as SessionLogLine); // session start / end lines (§3 0.2.17)
      return;
    }
    if (obj && typeof obj === "object" && "kind" in obj) return; // order line etc., not a turn (§3 0.2.13)
    if (!obj || typeof obj !== "object" || (obj as { v?: unknown }).v !== "0.2")
      throw new Error(`${source}:${i + 1}: not a TurnLogLine v0.2`);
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
 * Learning-objective metric of one session (#140): the score card's objective statuses, free and deterministic, so it
 * runs on replayed logs.
 * @param lines The session's turn lines.
 * @param caseFile The validated case.
 * @returns Counts and coverage, or undefined when the case has no structured objective or the persona is unknown.
 */
export function sessionObjectives(lines: TurnLogLine[], caseFile: MvpCaseFile): ObjectiveCoverage | undefined {
  const personaId = lines[0]?.personaId as PersonaId | undefined;
  if (!personaId || !hasStructuredObjectives(caseFile) || !caseFile.personas.some((p) => p.id === personaId)) return undefined;
  const card = buildScoreCard(lines, caseFile, personaId);
  return card.objectives ? objectiveCoverage(card.objectives) : undefined;
}

/** Objective counts summed over sessions of one case and persona (#140). */
export interface ObjectiveSummary extends ObjectiveCoverage {
  caseId: string;
  personaId: string;
  sessions: number;
}

/**
 * Sum the objective metric per case and persona (#140). Coverage = (met + 0.5 partly) / assessable over all sessions.
 * @param reports Session reports (those without `objectives` are skipped).
 * @returns One row per (case, persona) that has objectives.
 */
export function summarizeObjectives(reports: readonly SessionReport[]): ObjectiveSummary[] {
  const by = new Map<string, ObjectiveSummary>();
  for (const r of reports) {
    if (!r.objectives) continue;
    const key = `${r.caseId}\u0000${r.personaId}`;
    const acc = by.get(key) ?? { caseId: r.caseId, personaId: r.personaId, sessions: 0, total: 0, met: 0, partly: 0, missed: 0, notAssessable: 0, coverage: null };
    acc.sessions += 1;
    acc.total += r.objectives.total;
    acc.met += r.objectives.met;
    acc.partly += r.objectives.partly;
    acc.missed += r.objectives.missed;
    acc.notAssessable += r.objectives.notAssessable;
    const assessable = acc.met + acc.partly + acc.missed;
    acc.coverage = assessable === 0 ? null : (acc.met + 0.5 * acc.partly) / assessable;
    by.set(key, acc);
  }
  return [...by.values()];
}

/**
 * Markdown table of the objective metric (#140).
 * @param rows Per case and persona.
 * @returns A heading and a table, or "" without rows.
 */
export function renderObjectives(rows: readonly ObjectiveSummary[]): string {
  if (rows.length === 0) return "";
  const out = [
    "## Learning objectives (met = 1, partly = 0.5)",
    "",
    "| case | persona | sessions | coverage | met | partly | missed | not assessable |",
    "|---|---|---|---|---|---|---|---|",
  ];
  for (const r of rows) {
    const cov = r.coverage === null ? "-" : `${Math.round(r.coverage * 100)}%`;
    out.push(`| ${cell(r.caseId)} | ${cell(r.personaId)} | ${r.sessions} | ${cov} | ${r.met} | ${r.partly} | ${r.missed} | ${r.notAssessable} |`);
  }
  return out.join("\n");
}

/**
 * Markdown section of #176: lie collapse per session and untruth fact, then the suspected invented details.
 * @param reports Session reports (those without the case file are skipped).
 * @returns A heading and tables, or "" when no session has the metrics.
 */
export function renderLiesAndInvented(reports: readonly SessionReport[]): string {
  const withMetrics = reports.filter((r) => r.lies || r.invented);
  if (withMetrics.length === 0) return "";
  const out = [
    "## Lie collapse and invented details (#176)",
    "",
    "Stated / corrected = the turn the untruth / the correction was heard. Probes = later turns that challenge the untruth as the engine's challenge detector does (topic asked again, discrepancy, or a doubt within 2 turns, D-CM70) or can fire its resolve trigger, up to the truth. Suspected text collapse = the leak monitor heard the truth's wording while the untruth stood.",
    "",
    `Case file compared: ${[...new Set(withMetrics.map((r) => r.metricsCaseAt ?? "current"))].join(", ")}${withMetrics.some((r) => (r.metricsCaseAt ?? "current") === "current") ? " (current case file: for older logs pass `--case-at <sha>` of the run, else a later case change looks like an invention)" : ""}.`,
    "",
    "| case | persona | session | fact | stated (turn) | probes to truth | corrected (turn) | release reason | suspected text collapse (turns) |",
    "|---|---|---|---|---|---|---|---|---|",
  ];
  for (const r of withMetrics) {
    for (const l of r.lies ?? []) {
      if (l.stated === null && l.corrected === null && l.textCollapse.length === 0) continue;
      const probes = l.probesToTruth === null ? (l.stated === null ? "-" : `held (${l.probes} probe${l.probes === 1 ? "" : "s"})`) : String(l.probesToTruth);
      out.push(
        `| ${cell(r.caseId)} | ${cell(r.personaId)} | ${cell(r.sessionId)} | ${cell(l.factId)} | ${l.stated ?? "-"} | ${probes} | ${l.corrected ?? "-"} | ${cell(l.because ?? "-")} | ${l.textCollapse.join(", ") || "-"} |`,
      );
    }
  }
  const invented = withMetrics.flatMap((r) => (r.invented ?? []).map((f) => ({ r, f })));
  const byCat = Object.entries(inventedByCategory(invented.map((x) => x.f))).map(([k, n]) => `${k} ${n}`).join(", ");
  out.push(
    "",
    `**Suspected invented medical details:** ${invented.length}${byCat ? ` (${byCat})` : ""}. Claims no single case text holds, denials of things the case lacks or of a gated fact (#183), and quantity answers the case does not give; a screening signal, not a verdict. Story hooks are out of scope.`,
  );
  if (invented.length) {
    out.push("", "| case | persona | turn | kind | anchored to | unmatched | sentence |", "|---|---|---|---|---|---|---|");
    for (const { r, f } of invented) {
      const terms = f.blocked ? `${f.terms.join(", ")} (gated ${f.blocked})` : f.terms.join(", ");
      out.push(`| ${cell(r.caseId)} | ${cell(r.personaId)} | ${f.turn} | ${f.category} | ${cell(f.anchor ?? "-")} | ${cell(terms)} | ${cell(f.sentence)} |`);
    }
  }
  return out.join("\n");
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

  const caseCache = new Map<string, MvpCaseFile | undefined>();
  const caseFor =
    opts.caseFor ??
    ((caseId: string): MvpCaseFile | undefined => {
      if (caseCache.has(caseId)) return caseCache.get(caseId);
      const file = join(opts.casesDir, `${caseId}.case.json`);
      const r = existsSync(file) ? validateCase(JSON.parse(readFileSync(file, "utf8"))) : undefined;
      const c = r?.ok ? r.caseFile : undefined;
      caseCache.set(caseId, c);
      return c;
    });

  if (opts.caseAt !== undefined && !SHA.test(opts.caseAt)) throw new Error(`--case-at needs a git sha (7-40 hex), got "${opts.caseAt}"`);
  // #176: the case as it was when the log was written (old logs against a since-changed case would look like inventions).
  const revCache = new Map<string, MvpCaseFile | undefined>();
  const caseAtRevision =
    opts.caseAtRevision ??
    ((caseId: string, rev: string): MvpCaseFile | undefined => {
      const key = `${rev}:${caseId}`;
      if (revCache.has(key)) return revCache.get(key);
      let c: MvpCaseFile | undefined;
      try {
        const raw = execFileSync("git", ["show", `${rev}:cases/${caseId}.case.json`], { cwd: opts.casesDir, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });
        const r = validateCase(JSON.parse(raw));
        c = r.ok ? r.caseFile : undefined;
      } catch {
        c = undefined;
      }
      revCache.set(key, c);
      return c;
    });
  /** The case for the #176 metrics and the revision it came from ("current" when none applied). */
  const metricCase = (lines: TurnLogLine[]): { caseFile: MvpCaseFile | undefined; rev: string } => {
    const caseId = lines[0]!.caseId;
    const label = lines[0]!.engine ?? "";
    const fromLabel = label.includes("@") ? label.slice(label.indexOf("@") + 1) : "";
    const rev = opts.caseAt ?? (SHA.test(fromLabel) ? fromLabel : undefined);
    const atRev = rev ? caseAtRevision(caseId, rev) : undefined;
    return atRev ? { caseFile: atRev, rev: rev! } : { caseFile: caseFor(caseId), rev: "current" };
  };

  mkdirSync(opts.outDir, { recursive: true });
  const reports: SessionReport[] = [];
  const written: string[] = [];
  for (const lines of bySession.values()) {
    const checked = checkSession(lines, contextFor(lines[0]!.caseId));
    const caseFile = caseFor(lines[0]!.caseId);
    const objectives = caseFile ? sessionObjectives(lines, caseFile) : undefined;
    const report: SessionReport = {
      ...checked,
      ...(objectives ? { objectives } : {}),
      // #176: lie collapse and suspected invented medical details, against the case at the log's revision.
      ...(() => {
        const m = metricCase(lines);
        return m.caseFile ? { lies: lieCollapse(lines, m.caseFile), invented: inventedDetails(lines, m.caseFile), metricsCaseAt: m.rev } : {};
      })(),
    };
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
  const objectivesMd = renderObjectives(summarizeObjectives(reports));
  const liesMd = renderLiesAndInvented(reports);
  const markdown =
    renderMarkdown(reports, summaries) +
    (bySource ? `\n\n${bySource}` : "") +
    (objectivesMd ? `\n\n${objectivesMd}` : "") +
    (liesMd ? `\n\n${liesMd}` : "");
  return { reports, summaries, written, rows, markdown };
}
