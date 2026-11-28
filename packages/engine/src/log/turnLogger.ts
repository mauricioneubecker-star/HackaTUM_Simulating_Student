/**
 * JSONL turn-log writer (T-CM2). Real in S1.0b: one TurnLogLine per line in `${dir}/<YYYY-MM-DD>/<sessionId>.jsonl`.
 */
import type { CreateTurnLogger } from "@vip/shared";
import { notImplemented } from "../engine/stubs.js";

/**
 * @param _opts dir: absolute log folder (config.logDir); sessionId: file name.
 * @returns Logger with non-blocking `write` and `close`.
 */
export const createTurnLogger: CreateTurnLogger = (_opts) => {
  throw notImplemented("S1.0b");
};
