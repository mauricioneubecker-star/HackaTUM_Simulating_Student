// TODO(T-CM2 #1): delete when @vip/engine exports it
import { appendFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import type { TurnLogger, TurnLogLine } from "@vip/shared";

/**
 * JSONL turn logger writing `<dir>/<YYYY-MM-DD>/<sessionId>.jsonl`.
 * @param opts Log folder and session id.
 * @returns A TurnLogger (synchronous appends, close is a no-op).
 */
export function createTurnLogger(opts: { dir: string; sessionId: string }): TurnLogger {
  const folder = join(opts.dir, new Date().toISOString().slice(0, 10));
  const file = join(folder, `${opts.sessionId}.jsonl`);
  return {
    write(line: TurnLogLine): void {
      mkdirSync(folder, { recursive: true });
      appendFileSync(file, JSON.stringify(line) + "\n");
    },
    async close(): Promise<void> {},
  };
}
