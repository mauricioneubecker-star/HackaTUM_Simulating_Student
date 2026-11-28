/**
 * `npm run eval -w @vip/engine -- <turn-log.jsonl ...>` (T-CM7): consistency check over turn logs.
 * Writes `logs/eval/<sessionId>.report.json`, prints a markdown table and a per-persona summary.
 * The logic lives in `runEval` (./report.ts); this file only wires argv and paths.
 * Relative paths resolve against `INIT_CWD` (the folder npm was started in; `npm run -w` itself runs in the
 * workspace folder). Exit codes: 0 clean, 1 leaks found, 2 usage / unreadable / unparsable input / no lines.
 */
import { isAbsolute, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { findRepoRoot } from "../engine/config.js";
import { runEval } from "./report.js";

/** Environment of {@link main} (injectable for tests). */
export interface CliEnv {
  /** Folder relative input paths resolve against. */
  cwd: string;
  /** Repo root (`cases/`, `logs/eval/`). */
  root: string;
  /** Report folder (default `<root>/logs/eval`). */
  outDir?: string;
  /** Stdout / stderr writers. */
  out: (s: string) => void;
  err: (s: string) => void;
}

/**
 * CLI entry point.
 * @param argv Turn-log file paths.
 * @param env Working folder, repo root and output writers (default: process values).
 * @returns Process exit code: 0 clean, 1 leaks found, 2 usage error / unreadable or unparsable input / zero lines.
 */
export function main(argv: string[], env: CliEnv = defaultEnv()): number {
  const at = argv.indexOf("--case-at");
  const caseAt = at >= 0 ? argv[at + 1] : undefined;
  const paths = at >= 0 ? argv.filter((_, i) => i !== at && i !== at + 1) : argv;
  if (paths.length === 0 || (at >= 0 && !caseAt)) {
    env.err("usage: npm run eval -w @vip/engine -- [--case-at <git-sha>] <turn-log.jsonl ...>");
    return 2;
  }
  const files = paths.map((p) => (isAbsolute(p) ? p : resolve(env.cwd, p)));
  const outDir = env.outDir ?? join(env.root, "logs", "eval");
  let result: ReturnType<typeof runEval>;
  try {
    result = runEval(files, { outDir, casesDir: join(env.root, "cases"), ...(caseAt ? { caseAt } : {}) });
  } catch (e) {
    env.err(`eval: ${e instanceof Error ? e.message : String(e)}`);
    return 2;
  }
  if (result.reports.length === 0) {
    env.err("eval: no turn-log lines in the given files");
    return 2;
  }
  env.out(result.markdown);
  env.out(`\nReports: ${result.written.length} file(s) in ${outDir}`);
  return result.summaries.some((s) => s.leaks > 0) ? 1 : 0;
}

/**
 * @returns The real environment: INIT_CWD (or cwd), the repo root, console writers.
 */
function defaultEnv(): CliEnv {
  return {
    cwd: process.env.INIT_CWD ?? process.cwd(),
    root: findRepoRoot(),
    out: (s) => console.log(s),
    err: (s) => console.error(s),
  };
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) process.exitCode = main(process.argv.slice(2));
