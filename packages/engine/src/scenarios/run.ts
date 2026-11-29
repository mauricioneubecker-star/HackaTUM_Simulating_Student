/**
 * `npm run scenario -w @vip/engine -- [--scripts <dir>] [--only <id,...>] [--out <dir>] [--live] [--max-usd <n>] [--label <s>]`
 * (T-CM39, #70): scripted text scenarios through the real engine, turn logs as JSONL for `npm run eval`.
 * The RUNBOOK §4 demo rows are ordinary scripts (`evals/angina-runbook-*.json`), so no `--runbook` flag exists.
 * Logic lives in ./core.ts; this file loads `.env` and wires argv.
 */
import { loadEnv } from "@vip/shared/loadEnv";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { findRepoRoot } from "../engine/config.js";
import { formatSummary, parseScenarioArgs, runScenarios, SCENARIO_USAGE } from "./core.js";

/**
 * Entry point.
 * @returns Resolves when the run is done.
 */
async function main(): Promise<void> {
  const args = parseScenarioArgs(process.argv.slice(2));
  if (args.help) {
    console.log(SCENARIO_USAGE);
    return;
  }
  const repoRoot = findRepoRoot();
  loadEnv(repoRoot); // .env.shared + .env, process env wins (#210)
  const result = await runScenarios(args, { env: process.env, repoRoot, cwd: process.env.INIT_CWD ?? process.cwd() });
  for (const l of formatSummary(result)) console.log(l);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((err: unknown) => {
    console.error(err instanceof Error ? err.message : err);
    process.exitCode = 1;
  });
}
