#!/usr/bin/env node
/**
 * `npm run env:reset` (#144): rebuild `.env` from `.env.example` (order, comments, new variables, defaults)
 * while keeping secrets and machine-specific values from the old `.env`.
 *
 * Usage: node scripts/env-reset.mjs [--dry-run] [--keep VAR1,VAR2] [--root DIR]
 * Never prints a variable's value, only names (CLAUDE.md §4). The old file is copied to `.env.bak` first.
 */
import { copyFileSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const ASSIGN = /^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=(.*)$/;
const ALWAYS_KEPT = new Set(["LIVEKIT_URL"]);
const KEPT_SUFFIX = /(_KEY|_SECRET|_TOKEN)$/;
const APPENDIX_HEADER = "# --- kept from previous .env ---";

/**
 * Whether a variable is secret or machine-specific and therefore survives a reset.
 * @param {string} name Variable name.
 * @param {Set<string>} extra Names given with `--keep`.
 * @returns {boolean} True if the old value is kept.
 */
export function isKept(name, extra) {
  return ALWAYS_KEPT.has(name) || KEPT_SUFFIX.test(name) || extra.has(name);
}

/**
 * Parse `NAME=value` lines of a dotenv file into a map of name to the raw text after `=`.
 * Later duplicates win; comments and blank lines are ignored.
 * @param {string} text File content.
 * @returns {Map<string, string>} Raw right-hand sides.
 */
export function parseAssignments(text) {
  const out = new Map();
  for (const line of text.split(/\r?\n/)) {
    const m = ASSIGN.exec(line);
    if (m) out.set(m[1], m[2]);
  }
  return out;
}

/**
 * Build the new `.env` text and the per-variable change report (names only, never values).
 * A kept variable with an empty old value counts as unset and gets the default.
 * @param {string} example Content of `.env.example`.
 * @param {string | null} old Content of the old `.env`, or null if none exists.
 * @param {Set<string>} extra Names given with `--keep`.
 * @returns {{ text: string, report: { name: string, status: string }[] }} New file text and report lines.
 */
export function buildEnv(example, old, extra) {
  const oldVars = old === null ? new Map() : parseAssignments(old);
  const report = [];
  const seen = new Set();
  const lines = example.split(/\r?\n/).map((line) => {
    const m = ASSIGN.exec(line);
    if (!m) return line;
    const [, name, def] = m;
    seen.add(name);
    const prev = oldVars.get(name);
    if (prev !== undefined && prev.trim() !== "" && isKept(name, extra)) {
      report.push({ name, status: "default → kept" });
      return `${name}=${prev}`;
    }
    if (prev !== undefined && prev.trim() !== def.trim()) report.push({ name, status: "changed" });
    return line;
  });
  const extras = [...oldVars].filter(([name, v]) => !seen.has(name) && v.trim() !== "" && isKept(name, extra));
  let text = lines.join("\n");
  if (extras.length > 0) {
    text = `${text.replace(/\n*$/, "\n")}\n${APPENDIX_HEADER}\n${extras.map(([n, v]) => `${n}=${v}`).join("\n")}\n`;
    for (const [name] of extras) report.push({ name, status: "kept (not in .env.example)" });
  }
  return { text, report };
}

/**
 * Run the reset in a directory containing `.env.example` (and maybe `.env`).
 * @param {string} root Directory with the env files.
 * @param {{ dryRun: boolean, keep: Set<string> }} opts Options.
 * @param {(line: string) => void} log Output sink; receives names and statuses only.
 * @returns {number} Process exit code.
 */
export function run(root, opts, log) {
  const examplePath = join(root, ".env.example");
  const envPath = join(root, ".env");
  if (!existsSync(examplePath)) {
    log(`error: ${examplePath} not found`);
    return 1;
  }
  const hasOld = existsSync(envPath);
  const { text, report } = buildEnv(readFileSync(examplePath, "utf8"), hasOld ? readFileSync(envPath, "utf8") : null, opts.keep);
  for (const { name, status } of report) log(`${opts.dryRun ? "[dry-run] " : ""}${name}: ${status}`);
  if (!hasOld) log(`${opts.dryRun ? "[dry-run] would create" : "created"} .env from .env.example (no previous .env)`);
  if (opts.dryRun) return 0;
  if (hasOld) copyFileSync(envPath, join(root, ".env.bak"));
  writeFileSync(envPath, text);
  log(`wrote .env${hasOld ? " (previous saved as .env.bak)" : ""}; ${report.length} variable(s) listed above`);
  return 0;
}

/**
 * Parse CLI arguments.
 * @param {string[]} argv Arguments after the script name.
 * @returns {{ dryRun: boolean, keep: Set<string>, root: string }} Parsed options.
 */
export function parseArgs(argv) {
  const opts = { dryRun: false, keep: new Set(), root: resolve(dirname(fileURLToPath(import.meta.url)), "..") };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--dry-run") opts.dryRun = true;
    else if (a === "--keep") for (const n of (argv[++i] ?? "").split(",")) n.trim() && opts.keep.add(n.trim());
    else if (a === "--root") opts.root = resolve(argv[++i] ?? ".");
    else throw new Error("unknown argument (usage: [--dry-run] [--keep A,B] [--root DIR])");
  }
  return opts;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const { root, ...opts } = parseArgs(process.argv.slice(2));
    process.exitCode = run(root, opts, (l) => console.log(l));
  } catch (e) {
    console.error(`error: ${e instanceof Error ? e.message.split("\n")[0] : "failed"}`);
    process.exitCode = 1;
  }
}
