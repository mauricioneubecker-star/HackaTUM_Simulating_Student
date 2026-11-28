/**
 * JSONL turn-log writer (T-CM2 S1.0b, brief §4.5): one TurnLogLine per line in
 * `${dir}/<YYYY-MM-DD>/<sessionId>.jsonl`, date in UTC (same as `TurnLogLine.ts` and scripts/latency-r1.ts).
 * Each line equals the TurnLogLine object. Since §3 0.2.13 (#77) `writeOrder` appends `OrderLogLine`s (`kind: "order"`) to
 * the same stream, so turn and order lines keep their write order; readers skip lines that have a `kind`.
 *
 * Deviation from brief §4.5 (recorded on #1): node:fs `createWriteStream` instead of pino. pino 10 emitted invalid
 * JSON (`{,"v":…}`) with `base: null` / `timestamp: false`, and its SonicBoom destination re-emits I/O errors
 * without a listener, which crashed the whole process (agent/server) on a bad log dir or a full disk.
 * Here a log I/O error only turns logging off for that session (one warning); `close()` always resolves.
 * The Encounter (T-CM6) is the only caller that builds the lines (`buildTurnLogLine`).
 */
import { createWriteStream, mkdirSync, type WriteStream } from "node:fs";
import { dirname, join } from "node:path";
import type { CreateTurnLogger, OrderLogLine, SessionLogLine, TurnLogLine } from "@vip/shared";

/**
 * Make a session id safe as a file name (ids are UUIDs in practice; this only guards against path separators).
 * @param sessionId Session id.
 * @returns File-name-safe id.
 */
function safeFileName(sessionId: string): string {
  return sessionId.replace(/[^A-Za-z0-9._-]/g, "_") || "session";
}

/**
 * @param err Thrown or emitted value.
 * @returns Its message.
 */
function messageOf(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

/**
 * Create the turn-log writer for one session.
 * @param opts dir: absolute log folder (config.logDir); sessionId: file name.
 * @returns Logger: `write` is non-blocking and never throws; `close` resolves once the file is flushed and closed
 *   (idempotent, also after an I/O error).
 */
export const createTurnLogger: CreateTurnLogger = ({ dir, sessionId }) => {
  const file = join(dir, new Date().toISOString().slice(0, 10), `${safeFileName(sessionId)}.jsonl`);
  let failed = false;
  let stream: WriteStream | undefined;
  let closing: Promise<void> | undefined;

  /**
   * Turn logging off for this session after an I/O error (never crash the host process).
   * @param err The error.
   */
  const fail = (err: unknown): void => {
    if (!failed) console.warn(`[turnlog] ${sessionId}: ${messageOf(err)}; turn log off for this session`);
    failed = true;
  };

  try {
    mkdirSync(dirname(file), { recursive: true });
    stream = createWriteStream(file, { flags: "a", flush: true });
    stream.on("error", fail);
  } catch (err) {
    fail(err);
  }

  /**
   * Append one JSON line unless closed or failed.
   * @param line Turn, order or session line.
   */
  const append = (line: TurnLogLine | OrderLogLine | SessionLogLine): void => {
    if (closing || failed || !stream) return;
    stream.write(`${JSON.stringify(line)}\n`);
  };

  return {
    write(line: TurnLogLine): void {
      append(line);
    },
    writeOrder(line: OrderLogLine): void {
      append(line);
    },
    writeSession(line: SessionLogLine): void {
      append(line);
    },
    close(): Promise<void> {
      closing ??= new Promise<void>((resolve) => {
        const s = stream;
        if (!s || s.destroyed) {
          resolve();
          return;
        }
        // The end callback runs after 'finish' (data flushed, fsync'd via `flush: true`) or with an error.
        s.end(() => resolve());
      });
      return closing;
    },
  };
};
