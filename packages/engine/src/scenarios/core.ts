/**
 * Scripted text-scenario runner core (T-CM39, #70). Runs every eval script x persona through the real engine factory
 * (`replay` from T-CM7), writes one turn-log JSONL per run plus `meta.json`, and enforces the paid-run guard and the
 * cost hard stop. Pure of `process` state: env, repo root, clock and LLM client come in as parameters (tests).
 */
import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { isAbsolute, join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { priceUsage, type EngineEnvConfig, type PersonaId, type LlmClient, type LlmRequest, type LlmStreamItem, type PatientEngineFactory, type SessionLogLine, type TurnLogLine } from "@vip/shared";
import { FileCaseRepository } from "../cases/repository.js";
import { paidRunReason } from "../cli/chatCore.js";
import { loadEngineConfig } from "../engine/config.js";
import { pickSwitches } from "../encounter/switches.js";
import { createEngineFactory } from "../engine/factory.js";
import { createLlmClient } from "../engine/llmClient.js";
import { createUsageRecorder } from "../usage/index.js";
import { loadEvalScripts, replay, type EvalScript } from "../eval/replay.js";
import { lieCollapse, lieCollapseCounts } from "../eval/lieCollapse.js";
import { inventedDetails } from "../eval/invented.js";
import { applySwap, loadSwapSpec, type SwapSpec } from "./swap.js";

/** Default hard stop (USD) when `--live` is given without `--max-usd`. */
export const DEFAULT_MAX_USD_LIVE = 1;

/** Usage text. */
export const SCENARIO_USAGE = `Usage: npm run scenario -w @vip/engine -- [--scripts <dir[,dir…]>] [--only <id,...>] [--out <dir>]
       [--live] [--max-usd <n>] [--label <s>] [--swap <spec.json>]
Runs every script x persona of <dir>(s) (default packages/engine/evals, includes the RUNBOOK §4 scripts; not evals/experiments/) through the real
engine. Engine switches from env: SPEAKER, LLM_MODE, DIRECTOR, BRAIN_MODEL, BRAIN_TIMEOUT_MS, BRAIN_REASONING, SLOW_BRAIN[_MODEL|_REASONING|_EVERY|_TIMEOUT_MS], SPEAKER_ANTI_REPEAT (free by default).
A config that makes paid calls refuses to start without --live; --max-usd (default ${DEFAULT_MAX_USD_LIVE.toFixed(2)} with --live) stops before the next turn.
--swap overrides one persona's demographics at load time (#90, evals/swaps/*.json); cases on disk stay untouched.
Output: <out>/<scriptId>.<personaId>.jsonl + meta.json (default out: logs/scenarios/<YYYY-MM-DD-HHMM>_<label>).`;

/** Parsed command line. */
export interface ScenarioArgs {
  scripts?: string;
  only?: string[];
  out?: string;
  live: boolean;
  maxUsd?: number;
  label: string;
  /** #90: swap spec file; applied to the persona it names (the case on disk is not touched). */
  swap?: string;
  help: boolean;
}

/**
 * Parse the command line.
 * @param argv Arguments after `--`.
 * @returns Parsed arguments; throws on unknown flags or a bad `--max-usd`.
 */
export function parseScenarioArgs(argv: string[]): ScenarioArgs {
  const { values } = parseArgs({
    args: argv,
    options: {
      scripts: { type: "string" },
      only: { type: "string" },
      out: { type: "string" },
      live: { type: "boolean", default: false },
      "max-usd": { type: "string" },
      label: { type: "string" },
      swap: { type: "string" },
      help: { type: "boolean", short: "h", default: false },
    },
  });
  const maxUsd = values["max-usd"] === undefined ? undefined : Number(values["max-usd"]);
  if (maxUsd !== undefined && (!Number.isFinite(maxUsd) || maxUsd <= 0)) throw new Error(`--max-usd must be a positive number, got "${values["max-usd"]}"`);
  return {
    scripts: values.scripts,
    only: values.only?.split(",").map((s) => s.trim()).filter(Boolean),
    out: values.out,
    live: values.live,
    maxUsd,
    label: (values.label ?? "run").replace(/[^A-Za-z0-9._-]+/g, "-"),
    swap: values.swap,
    help: values.help,
  };
}

/** Token and cost totals of one model. */
export interface ModelUsage {
  inputTokens: number;
  cachedTokens: number;
  outputTokens: number;
  calls: number;
}

/** LLM client wrapper that adds up the usage items of all calls. */
export class UsageMeter implements LlmClient {
  /** Tokens per model name. */
  readonly byModel: Record<string, ModelUsage> = {};

  /**
   * @param inner Client to wrap.
   * @param priced True for live runs: cost is computed with `priceUsage` (@vip/shared pricing); otherwise tokens are only counted.
   */
  constructor(
    private readonly inner: LlmClient,
    private readonly priced: boolean,
  ) {}

  /**
   * Forward the call and record its usage item.
   * @param req Request.
   * @returns The inner stream, unchanged.
   */
  async *stream(req: LlmRequest): AsyncIterable<LlmStreamItem> {
    const u = (this.byModel[req.model] ??= { inputTokens: 0, cachedTokens: 0, outputTokens: 0, calls: 0 });
    u.calls += 1;
    for await (const item of this.inner.stream(req)) {
      if (item.type === "usage") {
        u.inputTokens += item.inputTokens;
        u.cachedTokens += item.cachedTokens ?? 0;
        u.outputTokens += item.outputTokens;
      }
      yield item;
    }
  }

  /**
   * @returns Estimated USD so far (0 when not priced); throws if a used model has no price.
   */
  costUsd(): number {
    if (!this.priced) return 0;
    let usd = 0;
    for (const [model, u] of Object.entries(this.byModel)) {
      usd += priceUsage({ model, ...u });
    }
    return usd;
  }
}

/**
 * The experiment-arm switches of a resolved config (#105), as strings like the env vars.
 * @param c Resolved config.
 * @returns `BRAIN_REASONING` (when overridden), `SLOW_BRAIN` and, with the slow brain on, its model / reasoning /
 *   cadence / budget, and `SPEAKER_ANTI_REPEAT`.
 */
export function armSwitches(c: EngineEnvConfig): Record<string, string | number> {
  const sb = c.slowBrain;
  return {
    ...(c.brainReasoning ? { BRAIN_REASONING: c.brainReasoning } : {}),
    SLOW_BRAIN: sb?.enabled ? "on" : "off",
    ...(sb?.enabled
      ? { SLOW_BRAIN_MODEL: sb.model, SLOW_BRAIN_REASONING: sb.reasoning, SLOW_BRAIN_EVERY: sb.every, SLOW_BRAIN_TIMEOUT_MS: sb.timeoutMs }
      : {}),
    SPEAKER_ANTI_REPEAT: c.speakerAntiRepeat ? "on" : "off",
  };
}

/**
 * Slow-brain totals of a run's turn lines (#105), kept apart from the fast brain's latency.
 * @param lines Turn-log lines.
 * @returns Calls with a plan / error, summed and max call latency (ms) and token usage.
 */
export function slowBrainSummary(lines: readonly TurnLogLine[]): { plans: number; errors: number; latencyMsTotal: number; latencyMsMax: number; inputTokens: number; outputTokens: number } {
  const out = { plans: 0, errors: 0, latencyMsTotal: 0, latencyMsMax: 0, inputTokens: 0, outputTokens: 0 };
  for (const l of lines) {
    const b = l.events.some((e) => e.startsWith("slow_brain_plan") || e.startsWith("slow_brain_error")) ? l.director?.slowBrain : undefined;
    if (!b) continue;
    if (b.error) out.errors += 1;
    else out.plans += 1;
    out.latencyMsTotal += b.latencyMs;
    out.latencyMsMax = Math.max(out.latencyMsMax, b.latencyMs);
    out.inputTokens += b.usage?.inputTokens ?? 0;
    out.outputTokens += b.usage?.outputTokens ?? 0;
  }
  return out;
}

/** Outcome of one (script, persona) run. */
export interface ScenarioRun {
  scriptId: string;
  personaId: string;
  /** Turn-log lines written (opener included); 0 when skipped. */
  turns: number;
  /** Scripted student turns the script has. */
  scriptTurns: number;
  /** Relative file name of the JSONL; absent when skipped. */
  file?: string;
  /** Event name (text before the first `:`) -> count. */
  events: Record<string, number>;
  /** Cut short or skipped because the cost limit was reached. */
  stoppedByLimit: boolean;
  /** #176: lie collapse counts (untruths stated / held / corrected / unjustified / text collapse, probes to truth). */
  lies?: ReturnType<typeof lieCollapseCounts>;
  /** #176: suspected invented medical details (sentences). */
  invented?: number;
  /** #105: slow-brain totals (only with `SLOW_BRAIN=on`). */
  slowBrain?: ReturnType<typeof slowBrainSummary>;
}

/** Result of {@link runScenarios}. */
export interface ScenarioResult {
  outDir: string;
  runs: ScenarioRun[];
  totalTurns: number;
  usage: Record<string, ModelUsage>;
  estCostUsd: number;
  maxUsd?: number;
  stoppedByLimit: boolean;
}

/** Environment of {@link runScenarios}. */
export interface ScenarioContext {
  env: Record<string, string | undefined>;
  repoRoot: string;
  /** Folder relative `--scripts` / `--out` resolve against (default `repoRoot`). */
  cwd?: string;
  /** Clock (default `new Date()`). */
  now?: () => Date;
  /** LLM client override (tests); default `createLlmClient(config)`. */
  llm?: LlmClient;
  /** Engine factory override (default the real one). */
  factory?: PatientEngineFactory;
}

/**
 * Format a date as `YYYY-MM-DD-HHMM` (local time).
 * @param d Date.
 * @returns Stamp.
 */
export function stamp(d: Date): string {
  const p = (n: number): string => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}`;
}

/**
 * Count the events of turn-log lines by name (`release_blocked:F-x:rule` counts as `release_blocked`).
 * @param lines Turn-log lines.
 * @returns Name -> count.
 */
export function countEvents(lines: readonly TurnLogLine[]): Record<string, number> {
  const out: Record<string, number> = {};
  for (const l of lines) for (const e of l.events) out[e.split(":")[0]!] = (out[e.split(":")[0]!] ?? 0) + 1;
  return out;
}

/**
 * Current git commit of the repo.
 * @param root Repo root.
 * @returns Short sha, or "unknown".
 */
function gitSha(root: string): string {
  try {
    return execFileSync("git", ["rev-parse", "--short", "HEAD"], { cwd: root, encoding: "utf8" }).trim();
  } catch {
    return "unknown";
  }
}

/**
 * Run the scripts x personas, write the JSONL files and `meta.json`.
 * @param args Parsed command line.
 * @param ctx Env, repo root, optional overrides.
 * @returns What was run; throws for a paid config without `--live`, a missing key, an unknown case or `--only` id.
 */
export async function runScenarios(args: ScenarioArgs, ctx: ScenarioContext): Promise<ScenarioResult> {
  const cwd = ctx.cwd ?? ctx.repoRoot;
  const config: EngineEnvConfig = loadEngineConfig(ctx.env, { repoRoot: ctx.repoRoot });
  const paid = paidRunReason(config);
  if (paid && !args.live) throw new Error(`${paid}. Refusing to start without --live (get your human's yes first, CLAUDE.md §4).`);
  if (paid && !ctx.llm && !ctx.env.OPENAI_API_KEY) throw new Error("--live needs OPENAI_API_KEY (.env at the repo root)");
  const maxUsd = args.maxUsd ?? (paid ? DEFAULT_MAX_USD_LIVE : undefined);

  const abs = (p: string): string => (isAbsolute(p) ? p : resolve(cwd, p));
  // `--scripts` takes one folder or a comma-separated list (#105: `evals` plus `evals/experiments`); ids must be unique.
  const scriptsDirs = args.scripts ? args.scripts.split(",").map((d) => abs(d.trim())).filter(Boolean) : [join(ctx.repoRoot, "packages", "engine", "evals")];
  let scripts = scriptsDirs.flatMap((d) => loadEvalScripts(d));
  const dup = scripts.map((s) => s.id).filter((id, i, a) => a.indexOf(id) !== i);
  if (dup.length) throw new Error(`duplicate script id(s) across --scripts folders: ${[...new Set(dup)].join(", ")}`);
  if (args.only) {
    const unknown = args.only.filter((id) => !scripts.some((s) => s.id === id));
    if (unknown.length) throw new Error(`unknown script id(s): ${unknown.join(", ")} (have ${scripts.map((s) => s.id).join(", ")})`);
    scripts = scripts.filter((s) => args.only!.includes(s.id));
  }
  const swapSpec: SwapSpec | undefined = args.swap ? loadSwapSpec(abs(args.swap)) : undefined;
  const swapNotes: string[] = [];
  // fail before any (possibly paid) run when the spec fits no selected script x persona
  if (swapSpec && !scripts.some((s) => s.caseId === swapSpec.caseId && s.personas.includes(swapSpec.personaId))) {
    throw new Error(`--swap ${swapSpec.id}: no run uses case ${swapSpec.caseId} with persona ${swapSpec.personaId}`);
  }
  const now = (ctx.now ?? (() => new Date()))();
  const outDir = args.out ? abs(args.out) : join(ctx.repoRoot, "logs", "scenarios", `${stamp(now)}_${args.label}`);
  mkdirSync(outDir, { recursive: true });

  const meter = new UsageMeter(ctx.llm ?? createLlmClient(config, { usage: createUsageRecorder({ source: "scenario" }) }), config.llmMode === "live");
  const factory = ctx.factory ?? createEngineFactory();
  const repo = new FileCaseRepository(config.casesDir);
  const overLimit = (): boolean => maxUsd !== undefined && meter.costUsd() >= maxUsd;
  const runs: ScenarioRun[] = [];
  let stopped = false;

  for (const script of scripts) {
    const original = await repo.get(script.caseId);
    if (!original) throw new Error(`${script.id}: unknown case "${script.caseId}"`);
    for (const personaId of script.personas) {
      const base = { scriptId: script.id, personaId, scriptTurns: script.turns.length };
      if (stopped || overLimit()) {
        stopped = true;
        runs.push({ ...base, turns: 0, events: {}, stoppedByLimit: true });
        continue;
      }
      const sessionLines: SessionLogLine[] = [];
      const switches = pickSwitches(ctx.env, {
        SPEAKER: config.speaker,
        SPEAKER_MODEL: config.speakerModel,
        LLM_MODE: config.llmMode,
        DIRECTOR: config.director,
        BRAIN_MODEL: config.brainModel,
        ANALYZER_MODEL: config.analyzerModel,
        ...armSwitches(config), // #105: resolved arm env (defaults included) so a run is reproducible from its meta
      });
      let caseFile = original;
      if (swapSpec && swapSpec.caseId === script.caseId && swapSpec.personaId === personaId) {
        const sw = applySwap(original, swapSpec);
        caseFile = sw.caseFile;
        swapNotes.push(`${script.id}/${personaId}: ${sw.changes.join("; ")}`);
      }
      const lines = await replay(script, factory, { caseFile, personaId: personaId as PersonaId, llm: meter, config, shouldStop: overLimit, switches, sessionLines });
      const file = `${script.id}.${personaId}.jsonl`;
      // #103: session start line, the turn lines, session end line (readers skip lines with a `kind`)
      const start = sessionLines.filter((l) => l.phase === "start");
      const end = sessionLines.filter((l) => l.phase === "end");
      writeFileSync(join(outDir, file), [...start, ...lines, ...end].map((l) => JSON.stringify(l)).join("\n") + "\n");
      const cut = lines.length < script.turns.length + 1 && overLimit();
      stopped ||= cut;
      runs.push({
        ...base,
        turns: lines.length,
        file,
        events: countEvents(lines),
        stoppedByLimit: cut,
        lies: lieCollapseCounts(lieCollapse(lines, caseFile)),
        invented: inventedDetails(lines, caseFile).length,
        ...(config.slowBrain?.enabled ? { slowBrain: slowBrainSummary(lines) } : {}),
      });
    }
  }

  const result: ScenarioResult = {
    outDir,
    runs,
    totalTurns: runs.reduce((n, r) => n + r.turns, 0),
    usage: meter.byModel,
    estCostUsd: meter.costUsd(),
    maxUsd,
    stoppedByLimit: stopped,
  };
  writeMeta(result, { args, config, scripts, gitSha: gitSha(ctx.repoRoot), now, env: ctx.env, swap: swapSpec ? { id: swapSpec.id, applied: swapNotes } : undefined });
  return result;
}

/**
 * Write `meta.json` (never contains the API key: only whitelisted switches).
 * @param r Run result.
 * @param m Inputs to record.
 * @returns Nothing.
 */
function writeMeta(
  r: ScenarioResult,
  m: { args: ScenarioArgs; config: EngineEnvConfig; scripts: EvalScript[]; gitSha: string; now: Date; env: Record<string, string | undefined>; swap?: { id: string; applied: string[] } },
): void {
  const c = m.config;
  const meta = {
    issue: m.env.VIP_ISSUE?.trim() || "#70", // #151: honour VIP_ISSUE (default: the scenario runner's own issue)
    startedAt: m.now.toISOString(),
    label: m.args.label,
    gitSha: m.gitSha,
    live: m.args.live,
    switches: {
      SPEAKER: c.speaker,
      SPEAKER_MODEL: c.speakerModel,
      LLM_MODE: c.llmMode,
      DIRECTOR: c.director,
      BRAIN_MODEL: c.brainModel ?? null,
      BRAIN_TIMEOUT_MS: c.brainTimeoutMs ?? null,
      ...armSwitches(c),
    },
    swap: m.swap ?? null,
    scripts: m.scripts.map((s) => s.id),
    runs: r.runs,
    totalTurns: r.totalTurns,
    usage: r.usage,
    estCostUsd: Number(r.estCostUsd.toFixed(6)),
    maxUsd: r.maxUsd ?? null,
    stoppedByLimit: r.stoppedByLimit,
  };
  writeFileSync(join(r.outDir, "meta.json"), JSON.stringify(meta, null, 2) + "\n");
}

/**
 * Short human summary.
 * @param r Run result.
 * @returns Lines to print.
 */
export function formatSummary(r: ScenarioResult): string[] {
  const out = r.runs.map((x) => {
    const note = x.stoppedByLimit ? " [stopped: cost limit]" : "";
    const l = x.lies;
    const lies = l && l.stated
      ? `, lies ${l.stated} (held ${l.held}, corrected ${l.corrected}${l.unjustified ? `, UNJUSTIFIED ${l.unjustified}` : ""}${l.probesToTruth.length ? `, probes to truth ${l.probesToTruth.join("/")}` : ""}${l.textCollapse ? `, text collapse ${l.textCollapse}` : ""})`
      : "";
    const invented = x.invented ? `, INVENTED? ${x.invented}` : "";
    return `${x.scriptId} / ${x.personaId}: ${x.turns} turns, brain_fallback ${x.events.brain_fallback ?? 0}, release_blocked ${x.events.release_blocked ?? 0}${lies}${invented}${note}`;
  });
  const tok = Object.values(r.usage).reduce((n, u) => n + u.inputTokens + u.outputTokens, 0);
  out.push(
    `total: ${r.totalTurns} turns, ${tok} LLM tokens, est. $${r.estCostUsd.toFixed(4)}${r.maxUsd !== undefined ? ` (limit $${r.maxUsd.toFixed(2)})` : ""}${r.stoppedByLimit ? " - STOPPED by cost limit" : ""}`,
    `out: ${r.outDir}`,
  );
  return out;
}
