/**
 * `TurnLogLine.engine` label `engine@<sha>` (CONTRACTS §3; #66): ties every turn log to the commit that produced it.
 * The SHA comes from `VIP_GIT_SHA` (deployments without git) or `git rev-parse --short=7 HEAD`, read once per
 * process; without either it falls back to `dev`. Never throws.
 */
import { execFileSync } from "node:child_process";

let cachedSha: string | undefined;

/**
 * Short git SHA of the running code.
 * @param opts `env` (default process.env), `cwd` for git, `exec` (tests).
 * @returns 7-char SHA, or `dev`.
 */
export function gitShortSha(
  opts: {
    env?: Record<string, string | undefined>;
    cwd?: string;
    exec?: (cmd: string, args: string[], o: { cwd?: string; encoding: "utf8" }) => string;
  } = {},
): string {
  const fromEnv = (opts.env ?? process.env).VIP_GIT_SHA?.trim();
  if (fromEnv) return fromEnv.slice(0, 7);
  try {
    const exec = opts.exec ?? ((cmd, args, o) => execFileSync(cmd, args, { ...o, stdio: ["ignore", "pipe", "ignore"] }));
    const sha = exec("git", ["rev-parse", "--short=7", "HEAD"], { ...(opts.cwd ? { cwd: opts.cwd } : {}), encoding: "utf8" }).trim();
    return /^[0-9a-f]{7,40}$/.test(sha) ? sha.slice(0, 7) : "dev";
  } catch {
    return "dev";
  }
}

/**
 * Turn-log engine label for this process (SHA cached after the first call).
 * @param kind `engine` (real engine) or `fake` (keyword mock).
 * @returns e.g. `engine@3f2a1c9`, `fake@3f2a1c9`, or `engine@dev`.
 */
export function engineLabel(kind: "engine" | "fake" = "engine"): string {
  cachedSha ??= gitShortSha();
  return `${kind}@${cachedSha}`;
}
