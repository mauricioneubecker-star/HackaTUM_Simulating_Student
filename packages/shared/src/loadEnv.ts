/**
 * Env file loading shared by every Node entry point (#210, D-CM96). Node-only: not exported from the package
 * index (the web bundle imports it); use `@vip/shared/loadEnv`.
 *
 * Non-secret settings live in the committed `<root>/.env.shared`; secrets and personal overrides live in the
 * gitignored `<root>/.env`. Precedence: real process env > `.env` > `.env.shared`.
 */
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import dotenv from "dotenv";

/** Options of {@link loadEnv}. */
export interface LoadEnvOptions {
  /** Environment to read and fill (default `process.env`). */
  env?: Record<string, string | undefined>;
  /** Warning sink (default `console.warn`); receives key names only, never values. */
  warn?: (message: string) => void;
}

/** What {@link loadEnv} did (names only). */
export interface LoadEnvResult {
  /** Keys that the local `.env` set to a different value than `.env.shared`. */
  overridden: string[];
  /** Whether `.env.shared` / `.env` existed. */
  sharedFound: boolean;
  localFound: boolean;
}

/**
 * Parse one env file with dotenv's `parse` (the same parser as before: inline comments, quotes).
 * @param path File path.
 * @returns The key/value map, or null if the file does not exist.
 */
function parseFile(path: string): Record<string, string> | null {
  return existsSync(path) ? dotenv.parse(readFileSync(path, "utf8")) : null;
}

/**
 * Load `<root>/.env.shared`, then `<root>/.env`, into the environment without overriding anything already set.
 * Precedence: real process env > `.env` > `.env.shared`. When `.env` gives a key a different value than
 * `.env.shared` (and the process env does not already decide it), one warning names the key (never the value).
 * A missing file is fine.
 * @param root Repo root holding the env files.
 * @param opts Optional env object and warning sink (tests).
 * @returns Which files were found and which keys were overridden.
 */
export function loadEnv(root: string, opts: LoadEnvOptions = {}): LoadEnvResult {
  const env = opts.env ?? process.env;
  const warn = opts.warn ?? ((m: string) => console.warn(m));
  const shared = parseFile(join(root, ".env.shared"));
  const local = parseFile(join(root, ".env"));
  const fromProcess = new Set(Object.keys(env).filter((k) => env[k] !== undefined));
  const overridden: string[] = [];
  for (const [k, v] of Object.entries(local ?? {})) {
    if (fromProcess.has(k)) continue;
    if (shared && k in shared && shared[k] !== v) overridden.push(k);
    env[k] = v;
  }
  for (const [k, v] of Object.entries(shared ?? {})) {
    if (!fromProcess.has(k) && !(local && k in local)) env[k] = v;
  }
  for (const k of overridden) warn(`[env] ${k}: local .env overrides .env.shared`);
  return { overridden, sharedFound: shared !== null, localFound: local !== null };
}
