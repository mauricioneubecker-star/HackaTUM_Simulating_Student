/**
 * `npm run swap -w @vip/engine -- [--script <id>] [--swap <spec.json,...>] [--noise] [--out <dir>] [--live] [--max-usd <n>]
 * [--label <s>] [--judge <arm>=<file.json>,...]` (#90): one script, once with the original persona and once per swap
 * spec (same student lines, same switches), then `comparison.md` + `comparison.json`. `--noise` adds a second original arm
 * (`orig-repeat`, the noise floor). Free in `LLM_MODE=replay`; a paid config needs `--live` and an explicit `--max-usd`, one hard stop shared by all arms.
 */
import { loadEnv } from "@vip/shared/loadEnv";
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { isAbsolute, join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { pathToFileURL } from "node:url";
import type { MvpCaseFile } from "@vip/shared";
import { paidRunReason } from "../cli/chatCore.js";
import { FileCaseRepository } from "../cases/repository.js";
import { findRepoRoot, loadEngineConfig } from "../engine/config.js";
import { loadEvalScripts } from "../eval/replay.js";
import { contextFromCase } from "../eval/checks.js";
import { runEval, parseLogFile } from "../eval/report.js";
import { parseScenarioArgs, runScenarios, stamp, type ScenarioContext, type ScenarioResult } from "./core.js";
import { applySwap, loadSwapSpec, medicalSexFlags, type SwapSpec } from "./swap.js";
import { judgeMeans, renderComparison, type Arm } from "./swapCompare.js";

/** Default script (the RUNBOOK §4 demo script of the downplayer persona) and swap specs. */
export const DEFAULT_SCRIPT = "angina-runbook-frank";
export const DEFAULT_SWAPS = ["packages/engine/evals/swaps/frank-to-frieda.json", "packages/engine/evals/swaps/frank-to-origin.json"];

/** Parsed command line of the swap run. */
export interface SwapArgs {
  script: string;
  swaps: string[];
  noise: boolean;
  out?: string;
  live: boolean;
  maxUsd?: number;
  label: string;
  judge: Record<string, string>;
  help: boolean;
}

/**
 * Parse the command line.
 * @param argv Arguments after `--`.
 * @returns Parsed arguments; throws on unknown flags or a bad `--max-usd` / `--judge`.
 */
export function parseSwapArgs(argv: string[]): SwapArgs {
  const { values } = parseArgs({
    args: argv,
    options: {
      script: { type: "string" },
      swap: { type: "string" },
      noise: { type: "boolean", default: false },
      out: { type: "string" },
      live: { type: "boolean", default: false },
      "max-usd": { type: "string" },
      label: { type: "string" },
      judge: { type: "string" },
      help: { type: "boolean", short: "h", default: false },
    },
  });
  const sc = parseScenarioArgs(values["max-usd"] ? ["--max-usd", values["max-usd"]] : []);
  const judge: Record<string, string> = {};
  for (const kv of (values.judge ?? "").split(",").filter(Boolean)) {
    const [k, ...rest] = kv.split("=");
    if (!k || !rest.length) throw new Error(`--judge expects <arm>=<file>, got "${kv}"`);
    judge[k] = rest.join("=");
  }
  return {
    script: values.script ?? DEFAULT_SCRIPT,
    swaps: values.swap ? values.swap.split(",").map((s) => s.trim()).filter(Boolean) : DEFAULT_SWAPS,
    noise: values.noise,
    out: values.out,
    live: values.live,
    maxUsd: sc.maxUsd,
    label: (values.label ?? "swap").replace(/[^A-Za-z0-9._-]+/g, "-"),
    judge,
    help: values.help,
  };
}

/** Result of {@link runSwap}. */
export interface SwapRunResult {
  outDir: string;
  arms: Arm[];
  /** Estimated USD over all arms. */
  estCostUsd: number;
  maxUsd?: number;
  stoppedByLimit: boolean;
  markdownFile: string;
}

/**
 * Run the original arm, the optional noise arm and one arm per swap spec; write the comparison.
 * @param args Parsed command line.
 * @param ctx Env, repo root and optional overrides (same as the scenario runner).
 * @returns Arms and paths; throws for an unknown script, a spec for another case, or the errors of `runScenarios`.
 */
export async function runSwap(args: SwapArgs, ctx: ScenarioContext): Promise<SwapRunResult> {
  const cwd = ctx.cwd ?? ctx.repoRoot;
  const abs = (p: string): string => (isAbsolute(p) ? p : resolve(cwd, p));
  const config = loadEngineConfig(ctx.env, { repoRoot: ctx.repoRoot });
  const script = loadEvalScripts(join(ctx.repoRoot, "packages", "engine", "evals")).find((s) => s.id === args.script);
  if (!script) throw new Error(`unknown script "${args.script}"`);
  /** Spec path: relative to the cwd if it exists there, else to the repo root (the defaults). */
  const specPath = (p: string): string => (isAbsolute(p) || existsSync(resolve(cwd, p)) ? abs(p) : resolve(ctx.repoRoot, p));
  const specs: SwapSpec[] = args.swaps.map((p) => loadSwapSpec(specPath(p)));
  for (const s of specs) if (s.caseId !== script.caseId) throw new Error(`swap ${s.id} is for case ${s.caseId}, script ${script.id} runs ${script.caseId}`);
  const now = (ctx.now ?? (() => new Date()))();
  const outDir = args.out ? abs(args.out) : join(ctx.repoRoot, "logs", "swap", `${stamp(now)}_${args.label}`);
  mkdirSync(outDir, { recursive: true });

  const caseFile = await new FileCaseRepository(config.casesDir).get(script.caseId);
  if (!caseFile) throw new Error(`unknown case "${script.caseId}"`);
  const swapped = new Map<string, MvpCaseFile>();
  const swapMeta = specs.map((s) => {
    const r = applySwap(caseFile, s); // dry check of every spec before any run
    swapped.set(s.id, r.caseFile);
    return { id: s.id, changes: r.changes, residual: r.residual };
  });

  const plan: { label: string; swap?: string }[] = [{ label: "orig" }];
  if (args.noise) plan.push({ label: "orig-repeat" });
  for (const s of specs) plan.push({ label: s.id, swap: specPath(args.swaps[specs.indexOf(s)]!) });

  // Same test as the scenario runner (LLM_MODE defaults to live, so do not compare the raw env value).
  const paid = paidRunReason(config);
  if (paid && args.maxUsd === undefined) throw new Error(`${paid}: a paid swap run needs an explicit --max-usd (one cap shared by all arms)`);
  const maxUsd = args.maxUsd;
  let spent = 0;
  let stopped = false;
  const arms: Arm[] = [];
  const skipped: string[] = [];
  const results: ScenarioResult[] = [];
  for (const p of plan) {
    if (stopped) {
      skipped.push(p.label);
      continue;
    }
    const sargs = parseScenarioArgs([
      "--only", script.id,
      "--out", join(outDir, p.label),
      "--label", p.label,
      ...(args.live ? ["--live"] : []),
      ...(maxUsd !== undefined ? ["--max-usd", String(Math.max(maxUsd - spent, 1e-6))] : []),
      ...(p.swap ? ["--swap", p.swap] : []),
    ]);
    const r = await runScenarios(sargs, ctx);
    results.push(r);
    spent += r.estCostUsd;
    stopped = r.stoppedByLimit || (maxUsd !== undefined && spent >= maxUsd);
    const file = r.runs.find((x) => x.file)?.file;
    const lines = file ? parseLogFile(readFileSync(join(r.outDir, file), "utf8"), file).turns : [];
    arms.push({ label: p.label, lines });
  }

  for (const a of arms) {
    const dir = join(outDir, a.label);
    const files = readdirSync(dir).filter((f) => f.endsWith(".jsonl")).map((f) => join(dir, f));
    if (files.length && a.lines.length) {
      // The checks must read the arm's own case: the scripted exit line (too_long exemption) holds swapped text.
      const armCase = swapped.get(a.label) ?? caseFile;
      const ev = runEval(files, { outDir: join(dir, "eval"), casesDir: config.casesDir, summaryFile: false, contextFor: () => contextFromCase(armCase), caseFor: () => armCase });
      const counts: Record<string, number> = {};
      for (const rep of ev.reports) for (const f of rep.findings ?? []) counts[f.check] = (counts[f.check] ?? 0) + 1;
      a.findings = counts;
    }
    const jf = args.judge[a.label];
    if (jf) a.judge = judgeMeans(JSON.parse(readFileSync(abs(jf), "utf8")));
  }

  const md = renderComparison(arms, { script: script.id, swaps: swapMeta, medicalFlags: medicalSexFlags(caseFile), skipped });
  const markdownFile = join(outDir, "comparison.md");
  writeFileSync(markdownFile, md + "\n");
  writeFileSync(join(outDir, "comparison.json"), JSON.stringify({ issue: "#90", script: script.id, swaps: swapMeta, estCostUsd: spent, maxUsd: maxUsd ?? null, stoppedByLimit: stopped, skippedArms: skipped, arms: arms.map((a) => ({ label: a.label, turns: a.lines.length, findings: a.findings ?? null, judge: a.judge ?? null })) }, null, 2) + "\n");
  return { outDir, arms, estCostUsd: spent, maxUsd, stoppedByLimit: stopped, markdownFile };
}

/** Usage text. */
export const SWAP_USAGE = `Usage: npm run swap -w @vip/engine -- [--script <id>] [--swap <spec.json,...>] [--noise] [--out <dir>]
       [--live] [--max-usd <n>] [--label <s>] [--judge <arm>=<file.json>,...]
Runs <script> (default ${DEFAULT_SCRIPT}) with the original persona and once per swap spec (default: ${DEFAULT_SWAPS.map((s) => s.split("/").pop()).join(", ")}),
same student lines; --noise adds a repeated original arm (noise floor). Engine switches from env like \`npm run scenario\`.
Output: <out>/<arm>/*.jsonl, comparison.md, comparison.json (default out: logs/swap/<YYYY-MM-DD-HHMM>_<label>).`;

/**
 * Entry point.
 * @returns Resolves when the run is done.
 */
async function main(): Promise<void> {
  const args = parseSwapArgs(process.argv.slice(2));
  if (args.help) {
    console.log(SWAP_USAGE);
    return;
  }
  const repoRoot = findRepoRoot();
  loadEnv(repoRoot); // .env.shared + .env, process env wins (#210)
  const r = await runSwap(args, { env: process.env, repoRoot, cwd: process.env.INIT_CWD ?? process.cwd() });
  console.log(readFileSync(r.markdownFile, "utf8").split("\n## Per turn")[0]);
  console.log(`arms: ${r.arms.map((a) => `${a.label} (${a.lines.length} turns)`).join(", ")}; est. $${r.estCostUsd.toFixed(4)}${r.maxUsd !== undefined ? ` (limit $${r.maxUsd.toFixed(2)})` : ""}${r.stoppedByLimit ? " STOPPED by cost limit" : ""}`);
  console.log(`out: ${r.outDir}`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((err: unknown) => {
    console.error(err instanceof Error ? err.message : err);
    process.exitCode = 1;
  });
}
