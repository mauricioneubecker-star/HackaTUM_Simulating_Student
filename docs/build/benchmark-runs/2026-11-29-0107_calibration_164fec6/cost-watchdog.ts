/**
 * Cost watchdog for a paid test-server run (#139). Every 5 s it sums the priced usage records written since the
 * watchdog started (`<usage dir>/<day>/*.jsonl`, `ts >= since`), with `priceUsage` from `@vip/shared`, writes the
 * running total to a status file and, at the cap, kills the processes listening on the given port (and an optional
 * extra PID). Unpriced models count at the gpt-5.4 rate (pessimistic), so they can never slip under the cap.
 *
 *   npx tsx docs/build/benchmark-runs/2026-11-28-2259_claude-students_eef9b96/cost-watchdog.ts --dir logs/usage --port 8788 --cap 0.75 --status <file> [--pid <n>] [--since <iso>]
 *   npx tsx docs/build/benchmark-runs/2026-11-28-2259_claude-students_eef9b96/cost-watchdog.ts --dir logs/usage --since <iso> --once     (print the total and exit; no kill)
 */
import { execSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { priceUsage, type UsageRecord } from "@vip/shared";

/**
 * Read a `--name value` CLI argument.
 * @param name Flag name without dashes.
 * @returns The value or undefined.
 */
function arg(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

/**
 * Price one record; unknown models are priced as gpt-5.4 so the total errs high.
 * @param r Usage record.
 * @returns USD.
 */
export function priceRecord(r: UsageRecord): number {
  try {
    return priceUsage(r);
  } catch {
    return priceUsage({ ...r, model: "gpt-5.4" });
  }
}

/**
 * Sum all usage records at or after `sinceMs` under `dir`.
 * @param dir Usage folder holding day folders.
 * @param sinceMs Epoch ms; older records are ignored.
 * @returns Total USD, call count and per-kind split.
 */
export function sumUsage(dir: string, sinceMs: number): { usd: number; calls: number; byKind: Record<string, number> } {
  let usd = 0;
  let calls = 0;
  const byKind: Record<string, number> = {};
  if (!existsSync(dir)) return { usd, calls, byKind };
  for (const day of readdirSync(dir)) {
    const dayDir = join(dir, day);
    let files: string[];
    try {
      files = readdirSync(dayDir).filter((f) => f.endsWith(".jsonl"));
    } catch {
      continue;
    }
    for (const f of files) {
      for (const line of readFileSync(join(dayDir, f), "utf8").split("\n")) {
        if (!line.trim()) continue;
        let r: UsageRecord;
        try {
          r = JSON.parse(line) as UsageRecord;
        } catch {
          continue; // a half-written last line; read again next tick
        }
        if (Date.parse(r.ts) < sinceMs) continue;
        const c = priceRecord(r);
        usd += c;
        calls += 1;
        byKind[r.kind] = (byKind[r.kind] ?? 0) + c;
      }
    }
  }
  return { usd, calls, byKind };
}

/**
 * Kill everything listening on `port`, plus an optional PID.
 * @param port TCP port.
 * @param pid Extra PID (e.g. the npx/tsx parent).
 * @returns Nothing.
 */
function killServer(port: string, pid?: string): void {
  let pids: string[] = [];
  try {
    pids = execSync(`lsof -ti tcp:${port} -sTCP:LISTEN`, { encoding: "utf8" }).split("\n").filter(Boolean);
  } catch {
    /* nothing listening */
  }
  if (pid) pids.push(pid);
  for (const p of pids) {
    try {
      process.kill(Number(p), "SIGKILL");
    } catch {
      /* already gone */
    }
  }
}

const dir = arg("dir") ?? "logs/usage";
const since = arg("since") ? Date.parse(arg("since") as string) : Date.now();
if (process.argv.includes("--once")) {
  const t = sumUsage(dir, since);
  console.log(JSON.stringify({ ...t, usd: Number(t.usd.toFixed(5)) }));
  process.exit(0);
}
const port = arg("port") ?? "8788";
const cap = Number(arg("cap") ?? "0.75");
const status = arg("status") ?? "watchdog-status.json";
const pid = arg("pid");

/**
 * One check: sum, write the status file, kill at the cap.
 * @returns Nothing.
 */
const tick = (): void => {
  const t = sumUsage(dir, since);
  const out = { at: new Date().toISOString(), since: new Date(since).toISOString(), cap, ...t, killed: t.usd >= cap };
  writeFileSync(status, `${JSON.stringify(out)}\n`);
  if (t.usd >= cap) {
    killServer(port, pid);
    console.log(`[watchdog] cap $${cap} reached ($${t.usd.toFixed(4)}): server on :${port} killed`);
    process.exit(0);
  }
};
tick();
setInterval(tick, 5000);
