/**
 * `npm run eval -w @vip/engine -- <turn-log.jsonl ...>` (T-CM7): consistency check over turn logs.
 * Writes `logs/eval/<sessionId>.report.json`, prints a markdown table and a per-persona summary.
 * The logic lives in `runEval` (./report.ts); this file only wires argv and paths.
 */
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { findRepoRoot } from "../engine/config.js";
import { runEval } from "./report.js";

/**
 * CLI entry point.
 * @param argv Turn-log file paths.
 * @returns Process exit code (0 ok, 2 usage error, 1 when leaks were found).
 */
export function main(argv: string[]): number {
  if (argv.length === 0) {
    console.error("usage: npm run eval -w @vip/engine -- <turn-log.jsonl ...>");
    return 2;
  }
  const root = findRepoRoot();
  const result = runEval(argv, { outDir: join(root, "logs", "eval"), casesDir: join(root, "cases") });
  console.log(result.markdown);
  console.log(`\nReports: ${result.written.length} file(s) in ${join(root, "logs", "eval")}`);
  return result.summaries.some((s) => s.leaks > 0) ? 1 : 0;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) process.exitCode = main(process.argv.slice(2));
