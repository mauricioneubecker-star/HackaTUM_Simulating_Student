/**
 * Debug-level log lines of the agent (#3 review): written through LiveKit's worker logger (pino), so they show up next
 * to LiveKit's own DEBUG lines when the worker runs at debug level and are dropped otherwise. `console.debug` is not
 * used: in Node it prints to stdout at every level.
 */
import { log } from "@livekit/agents";

/**
 * Write one debug line through LiveKit's logger; a no-op where the logger is not initialised (tests, scripts).
 * @param msg Message (prefixed with `[vip]`).
 * @param fields Extra structured fields.
 * @returns Nothing.
 */
export function debugLog(msg: string, fields: Record<string, unknown> = {}): void {
  let logger: ReturnType<typeof log>;
  try {
    logger = log();
  } catch {
    return; // "logger not initialized" outside a worker
  }
  logger.debug(fields, `[vip] ${msg}`);
}
