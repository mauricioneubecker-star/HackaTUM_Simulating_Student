/**
 * `npx tsx scripts/slowbrain-run.ts [--dry] [--from <step id>] [--only <id,...>] [--total 4] [--safety 0.1]`
 * Enforced-budget runner of the paid slow-vs-fast-brain pilot (#105, docs/build/slowbrain-experiment.md §6).
 *
 * Executes the plan steps strictly one after the other (never two at once). Before each step it computes
 * `--max-usd = min(step cap, TOTAL - spent so far - SAFETY)`; a step whose budget is below its `minUsd` is skipped (logged)
 * and so is every later step that does not fit either, so the TOTAL is a hard ceiling of the whole pilot. After each step
 * the real cost is read from the finished run's `meta.json` usage (priced with `@vip/shared` pricing.ts); the brain
 * latency probe step has no meta, its printed "Total upper bound" is charged instead (never less than real). A step that
 * fails without a readable cost is charged its full budget and the plan aborts. Every finished step is appended to a ledger
 * file, so `--from <step>` resumes with the money already spent counted. `--dry` runs the same plan free (replay client,
 * template speaker, rules Director; slow brain and arm switches kept), writes to a separate dry ledger and out folders.
 * Prints a spend table at the end.
 */
import { spawnSync } from "node:child_process";
import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { priceUsage } from "@vip/shared";

/** Hard stop of the whole pilot, USD (CM approved $4.00 TOTAL). */
export const TOTAL_CAP_USD = 4.0;
/** Headroom never spent, USD (a step's last turn can overshoot its `--max-usd` slightly). */
export const SAFETY_USD = 0.1;

/** One step of the plan. */
export interface PlanStep {
  /** Unique id, also the `--from` / `--only` argument. */
  id: string;
  /** Arm label (A, D, C1, C2, B). */
  arm: string;
  /** Repetition number (1-based). */
  rep: number;
  /** `scenario` = `npm run scenario`, `probe` = the brain latency probe (arm B). */
  kind: "scenario" | "probe";
  /** Env on top of the common base. */
  env: Record<string, string>;
  /** Largest `--max-usd` the step may get, USD. */
  capUsd: number;
  /** Expected cost, USD (documentation and the dry table; the cap is what is enforced). */
  estUsd: number;
  /** Smallest budget with which the step is still worth starting, USD. */
  minUsd: number;
}

/** Common env of the live scenario steps (as in the 1941 run). */
export const BASE_ENV: Record<string, string> = {
  ENGINE: "real",
  SPEAKER: "llm",
  LLM_MODE: "live",
  DIRECTOR: "llm",
  SPEAKER_MODEL: "gpt-5.4-mini",
  BRAIN_MODEL: "gpt-5.4-mini",
  BRAIN_TIMEOUT_MS: "2500",
  VIP_WHO: "CM",
  VIP_ISSUE: "105",
};
/** Scripts of the pilot: `evals/` and `evals/experiments/` (comma list, `--scripts` of the scenario runner). */
export const SCRIPT_DIRS = "packages/engine/evals,packages/engine/evals/experiments";
/** Script ids of the pilot (both personas each, about 106 turns per repetition). */
export const SCRIPT_IDS = "angina-long-session,angina-detail-recall";
const SLOW_C = { SLOW_BRAIN: "on", SLOW_BRAIN_REASONING: "medium", SLOW_BRAIN_EVERY: "4" };

/** The plan, in execution order (see the doc for the estimate behind each number). */
export const PLAN: readonly PlanStep[] = [
  { id: "C1-r1", arm: "C1", rep: 1, kind: "scenario", env: { ...SLOW_C, SLOW_BRAIN_MODEL: "gpt-5.4-mini" }, capUsd: 1.0, estUsd: 0.68, minUsd: 0.5 },
  { id: "A-r1", arm: "A", rep: 1, kind: "scenario", env: {}, capUsd: 0.6, estUsd: 0.39, minUsd: 0.3 },
  { id: "C2-r1", arm: "C2", rep: 1, kind: "scenario", env: { ...SLOW_C, SLOW_BRAIN_MODEL: "gpt-5.4" }, capUsd: 1.8, estUsd: 1.35, minUsd: 0.9 },
  { id: "A-r2", arm: "A", rep: 2, kind: "scenario", env: {}, capUsd: 0.6, estUsd: 0.39, minUsd: 0.3 },
  { id: "D-r1", arm: "D", rep: 1, kind: "scenario", env: { SPEAKER_ANTI_REPEAT: "on" }, capUsd: 0.6, estUsd: 0.39, minUsd: 0.3 },
  { id: "B-probe", arm: "B", rep: 1, kind: "probe", env: {}, capUsd: 0.6, estUsd: 0.37, minUsd: 0.4 },
];

/**
 * Budget a step may use right now.
 * @param step The step.
 * @param spent USD spent so far in the pilot.
 * @param total Pilot hard stop (default {@link TOTAL_CAP_USD}).
 * @param safety Headroom kept back (default {@link SAFETY_USD}).
 * @returns `min(step cap, total - spent - safety)`, never negative.
 */
export function stepBudget(step: PlanStep, spent: number, total = TOTAL_CAP_USD, safety = SAFETY_USD): number {
  return Math.max(0, Math.min(step.capUsd, total - spent - safety));
}

/** What an executor reports for a finished step. */
export interface StepOutcome {
  /** Real (or, for the probe, upper-bound) cost, USD. */
  costUsd: number;
  /** Where the output went, if any. */
  outDir?: string;
}

/** Runs one step with the given `--max-usd`; throws when the step failed (message only; no cost known). */
export type StepExecutor = (step: PlanStep, maxUsd: number) => Promise<StepOutcome>;

/** One row of the final spend table. */
export interface LedgerRow {
  id: string;
  status: "done" | "skipped" | "failed";
  budgetUsd: number;
  costUsd: number;
  note?: string;
}

/** Options of {@link runPlan}. */
export interface RunPlanOptions {
  steps?: readonly PlanStep[];
  executor: StepExecutor;
  /** USD already spent before this call (from the ledger when resuming). */
  spent0?: number;
  /** Start at this step id (earlier steps are not run). */
  from?: string;
  /** Run only these step ids. */
  only?: string[];
  total?: number;
  safety?: number;
  /** Called with each finished row (persist the ledger). */
  onRow?: (row: LedgerRow) => void;
  log?: (line: string) => void;
}

/**
 * Execute the plan sequentially under the total cap.
 * @param opts Steps, executor and limits.
 * @returns The rows (done / skipped / failed) and the total spent including `spent0`.
 */
export async function runPlan(opts: RunPlanOptions): Promise<{ rows: LedgerRow[]; spent: number }> {
  const steps = opts.steps ?? PLAN;
  const total = opts.total ?? TOTAL_CAP_USD;
  const safety = opts.safety ?? SAFETY_USD;
  const log = opts.log ?? ((l: string) => console.log(l));
  if (opts.from && !steps.some((s) => s.id === opts.from)) throw new Error(`unknown step "${opts.from}" (have ${steps.map((s) => s.id).join(", ")})`);
  let spent = opts.spent0 ?? 0;
  const rows: LedgerRow[] = [];
  const push = (r: LedgerRow): void => {
    rows.push(r);
    opts.onRow?.(r);
  };
  let started = opts.from === undefined;
  let aborted = false;
  for (const step of steps) {
    if (!started && step.id === opts.from) started = true;
    if (!started || (opts.only && !opts.only.includes(step.id))) continue;
    const budget = stepBudget(step, spent, total, safety);
    if (aborted) {
      push({ id: step.id, status: "skipped", budgetUsd: budget, costUsd: 0, note: "aborted after a failed step" });
      log(`skip ${step.id}: aborted after a failed step`);
      continue;
    }
    if (budget < step.minUsd) {
      push({ id: step.id, status: "skipped", budgetUsd: budget, costUsd: 0, note: `budget $${budget.toFixed(2)} < min $${step.minUsd.toFixed(2)}` });
      log(`skip ${step.id}: budget $${budget.toFixed(2)} left under this step's minimum $${step.minUsd.toFixed(2)} (spent $${spent.toFixed(2)} of $${total.toFixed(2)})`);
      continue;
    }
    log(`run ${step.id}: --max-usd ${budget.toFixed(2)} (cap ${step.capUsd.toFixed(2)}, spent so far $${spent.toFixed(2)})`);
    try {
      const out = await opts.executor(step, Number(budget.toFixed(2)));
      spent += out.costUsd;
      push({ id: step.id, status: "done", budgetUsd: budget, costUsd: out.costUsd, ...(out.outDir ? { note: out.outDir } : {}) });
      log(`done ${step.id}: $${out.costUsd.toFixed(4)}, total $${spent.toFixed(4)}`);
    } catch (err) {
      spent += budget; // unknown cost: assume the worst for this step
      aborted = true;
      const msg = err instanceof Error ? err.message : String(err);
      push({ id: step.id, status: "failed", budgetUsd: budget, costUsd: budget, note: msg });
      log(`FAILED ${step.id}: ${msg} (charged its budget $${budget.toFixed(2)}; remaining steps skipped)`);
    }
  }
  return { rows, spent };
}

/**
 * Final spend table.
 * @param rows Rows of the run.
 * @param spent Total spent including earlier runs.
 * @param total Pilot hard stop.
 * @returns Markdown table lines.
 */
export function spendTable(rows: readonly LedgerRow[], spent: number, total = TOTAL_CAP_USD): string[] {
  return [
    "| step | status | budget | cost | note |",
    "|---|---|---:|---:|---|",
    ...rows.map((r) => `| ${r.id} | ${r.status} | $${r.budgetUsd.toFixed(2)} | $${r.costUsd.toFixed(4)} | ${r.note ?? ""} |`),
    `| **total** | | | **$${spent.toFixed(4)}** of $${total.toFixed(2)} | |`,
  ];
}

/**
 * Real cost of a finished scenario run folder.
 * @param dir Run folder with `meta.json`.
 * @returns USD from `usage` priced by pricing.ts (unpriced models skipped), else `estCostUsd`; throws without a readable meta.
 */
export function costOfRunFolder(dir: string): number {
  const file = join(dir, "meta.json");
  if (!existsSync(file)) throw new Error(`no meta.json in ${dir}`);
  const meta = JSON.parse(readFileSync(file, "utf8")) as { usage?: Record<string, { inputTokens: number; cachedTokens?: number; outputTokens: number }>; estCostUsd?: number };
  if (!meta.usage) return meta.estCostUsd ?? 0;
  let usd = 0;
  for (const [model, u] of Object.entries(meta.usage)) {
    try {
      usd += priceUsage({ model, inputTokens: u.inputTokens, cachedTokens: u.cachedTokens ?? 0, outputTokens: u.outputTokens });
    } catch {
      // unpriced label (replay / fake): free
    }
  }
  return usd;
}

/**
 * Upper-bound cost printed by the brain probe.
 * @param stdout Probe output.
 * @returns USD of the "Total upper bound: $x" line; throws when absent.
 */
export function probeCostFromOutput(stdout: string): number {
  const m = /Total upper bound: \$([0-9.]+)/.exec(stdout);
  if (!m) throw new Error("probe printed no 'Total upper bound' line");
  return Number(m[1]);
}

/**
 * Command line of a step.
 * @param step The step.
 * @param maxUsd Budget for the step.
 * @param dry True for the free replay variant.
 * @returns Program, args and the extra env, plus the output folder for scenario steps.
 */
export function commandFor(step: PlanStep, maxUsd: number, dry: boolean): { cmd: string; args: string[]; env: Record<string, string>; outDir?: string } {
  const label = `sb-${step.arm}-r${step.rep}`;
  if (step.kind === "probe") {
    return {
      cmd: "npm",
      args: ["run", "latency:brain", "--", ...(dry ? [] : ["--live"]), "--models", "gpt-5.4-mini", "--reasoning", "none,low", "--max-usd", String(maxUsd), ...(dry ? [] : ["--gap-ms", "6000"])],
      env: {},
    };
  }
  const outDir = join("logs", "scenarios", `${dry ? "dry-" : ""}${label}`);
  const env = dry ? { ...BASE_ENV, ...step.env, SPEAKER: "template", LLM_MODE: "replay", DIRECTOR: "rules" } : { ...BASE_ENV, ...step.env };
  return {
    cmd: "npm",
    args: ["run", "scenario", "-w", "@vip/engine", "--", ...(dry ? [] : ["--live"]), "--scripts", SCRIPT_DIRS, "--only", SCRIPT_IDS, "--max-usd", String(maxUsd), "--label", label, "--out", outDir],
    env,
    outDir,
  };
}

/** #159 cold review: the mtime pre-filter stays loose (coarse filesystem mtimes); `recordSince` does the exact cut. */
export const MTIME_SLACK_MS = 2000;

/**
 * Collect the usage records written during a step (`logs/usage/<date>/scenario-*.jsonl`) into
 * `<outDir>/usage-calls.ndjson`, which `slowbrain-metrics` reads for the brain / speaker cached-token share.
 * #159 / #151 item 3: a record counts when its own `ts` is at or after the step start. Selecting whole files by mtime
 * double-counted, because the next step appends to (or touches) a file the previous step wrote. The mtime only skips
 * files untouched since well before the step started ({@link MTIME_SLACK_MS}); lines without a parseable `ts` are skipped.
 * @param root Repo root.
 * @param outDir Run folder (relative to root).
 * @param sinceMs Step start (epoch ms).
 * @returns Number of records copied.
 */
export function collectUsageCalls(root: string, outDir: string, sinceMs: number): number {
  const base = join(root, "logs", "usage");
  if (!existsSync(base)) return 0;
  const lines: string[] = [];
  for (const day of readdirSync(base).sort()) {
    const d = join(base, day);
    if (!statSync(d).isDirectory()) continue;
    for (const f of readdirSync(d).sort()) {
      if (!f.startsWith("scenario-") || !f.endsWith(".jsonl")) continue;
      if (statSync(join(d, f)).mtimeMs < sinceMs - MTIME_SLACK_MS) continue; // nothing written since the step started
      for (const line of readFileSync(join(d, f), "utf8").split("\n")) if (line.trim() && recordSince(line, sinceMs)) lines.push(line);
    }
  }
  if (lines.length) writeFileSync(join(root, outDir, "usage-calls.ndjson"), lines.join("\n") + "\n");
  return lines.length;
}

/**
 * #159: whether one usage line was written at or after a time.
 * @param line One JSON line of a usage file.
 * @param sinceMs Epoch ms.
 * @returns True when the line parses and its `ts` is at or after `sinceMs`.
 */
export function recordSince(line: string, sinceMs: number): boolean {
  try {
    const ts = Date.parse((JSON.parse(line) as { ts?: unknown }).ts as string);
    return Number.isFinite(ts) && ts >= sinceMs;
  } catch {
    return false;
  }
}

/**
 * Executor that spawns the real commands (one at a time, synchronously).
 * @param root Repo root (cwd of the commands).
 * @param dry Free replay variant.
 * @returns The executor.
 */
export function spawnExecutor(root: string, dry: boolean): StepExecutor {
  return async (step, maxUsd) => {
    const c = commandFor(step, maxUsd, dry);
    const startedMs = Date.now();
    const r = spawnSync(c.cmd, c.args, { cwd: root, env: { ...process.env, ...c.env }, encoding: "utf8", stdio: ["ignore", "pipe", "inherit"], maxBuffer: 64 * 1024 * 1024 });
    if (r.stdout) process.stdout.write(r.stdout);
    if (r.status !== 0) throw new Error(`exit ${r.status ?? r.signal}`);
    if (step.kind === "probe") return { costUsd: dry ? 0 : probeCostFromOutput(r.stdout) };
    if (!dry) collectUsageCalls(root, c.outDir!, startedMs); // #159: by record ts, no slack (steps run back to back)
    return { costUsd: costOfRunFolder(resolve(root, c.outDir!)), outDir: c.outDir! };
  };
}

/**
 * Money spent so far according to a ledger file (JSON lines of {@link LedgerRow}); every attempt counts.
 * @param file Ledger path.
 * @returns USD (0 without a file).
 */
export function ledgerSpent(file: string): number {
  if (!existsSync(file)) return 0;
  return readFileSync(file, "utf8").split("\n").filter(Boolean).reduce((a, l) => a + (JSON.parse(l) as LedgerRow).costUsd, 0);
}

/** CLI. */
async function main(): Promise<void> {
  const { values } = parseArgs({
    args: process.argv.slice(2),
    options: { dry: { type: "boolean", default: false }, from: { type: "string" }, only: { type: "string" }, total: { type: "string" }, safety: { type: "string" } },
  });
  const root = resolve(import.meta.dirname, "..");
  const total = values.total ? Number(values.total) : TOTAL_CAP_USD;
  const safety = values.safety ? Number(values.safety) : SAFETY_USD;
  if (!(total > 0 && total <= TOTAL_CAP_USD)) throw new Error(`--total must be in (0, ${TOTAL_CAP_USD}]`);
  const dir = join(root, "logs", "slowbrain-runs");
  mkdirSync(dir, { recursive: true });
  const ledger = join(dir, values.dry ? "ledger.dry.jsonl" : "ledger.jsonl");
  const spent0 = values.dry ? 0 : ledgerSpent(ledger); // the dry ledger is a log only: dry cost is notional
  if (!values.dry && values.from === undefined && spent0 > 0) throw new Error(`${ledger} already records $${spent0.toFixed(2)}: resume with --from <step> or move the ledger away for a fresh pilot`);
  if (!values.dry) {
    const key = existsSync(join(root, ".env")) && /^OPENAI_API_KEY=\S+/m.test(readFileSync(join(root, ".env"), "utf8"));
    if (!key && !process.env.OPENAI_API_KEY) throw new Error("live run needs OPENAI_API_KEY (.env at the repo root)");
  }
  console.log(`slow-brain pilot: ${values.dry ? "DRY (free replay)" : `LIVE, total hard stop $${total.toFixed(2)}`}, spent so far $${spent0.toFixed(2)}`);
  const { rows, spent } = await runPlan({
    executor: spawnExecutor(root, values.dry ?? false),
    spent0,
    total,
    safety,
    ...(values.from ? { from: values.from } : {}),
    ...(values.only ? { only: values.only.split(",") } : {}),
    onRow: (r) => appendFileSync(ledger, JSON.stringify(r) + "\n"),
  });
  console.log("\n" + spendTable(rows, spent, total).join("\n"));
  if (rows.some((r) => r.status === "failed")) process.exitCode = 1;
}

if (process.argv[1] && import.meta.filename === resolve(process.argv[1])) {
  main().catch((err: unknown) => {
    console.error(err instanceof Error ? err.message : err);
    process.exit(1);
  });
}
