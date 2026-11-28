// TODO(T-CM2 #1): delete when @vip/engine exports it
import { existsSync, readFileSync } from "node:fs";
import { dirname, isAbsolute, join, resolve } from "node:path";
import dotenv from "dotenv";
import type { EngineEnvConfig } from "@vip/shared";

/**
 * Walk up to the first package.json that has a `"workspaces"` field.
 * @param from Start directory (default: this module's folder, so it works from any cwd).
 * @returns Absolute repo root.
 */
export function findRepoRoot(from: string = import.meta.dirname): string {
  let dir = resolve(from);
  for (;;) {
    const pkg = join(dir, "package.json");
    if (existsSync(pkg)) {
      try {
        if ((JSON.parse(readFileSync(pkg, "utf8")) as { workspaces?: unknown }).workspaces) return dir;
      } catch {
        /* unreadable package.json: keep walking */
      }
    }
    const parent = dirname(dir);
    if (parent === dir) throw new Error(`no package.json with "workspaces" above ${from}`);
    dir = parent;
  }
}

/**
 * Load the repo-root `.env` into `process.env` (cwd of `npm run -w` is apps/agent, so no `dotenv/config`).
 * @param root Repo root.
 * @returns Nothing.
 */
export function loadEnv(root: string): void {
  dotenv.config({ path: join(root, ".env"), quiet: true });
}

/**
 * Minimal engine config until `loadEngineConfig` exists.
 * @param env Environment.
 * @param root Repo root.
 * @returns A template-speaker config with absolute paths.
 */
export function loadEngineConfigStub(env: NodeJS.ProcessEnv, root: string): EngineEnvConfig {
  const abs = (p: string): string => (isAbsolute(p) ? p : join(root, p));
  return {
    speaker: "template",
    speakerModel: env.SPEAKER_MODEL ?? "none",
    repoRoot: root,
    casesDir: abs(env.CASES_DIR ?? "cases"),
    logDir: abs(env.VIP_LOG_DIR ?? "logs"),
    allowDebug: ["true", "1"].includes((env.ALLOW_DEBUG ?? "").toLowerCase()),
  };
}
