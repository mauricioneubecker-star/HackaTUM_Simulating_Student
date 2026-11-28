/**
 * Find and read a session's turn log for the score card (#119). Works for text and voice sessions and after the
 * session left the store: the log is `<logDir>/<YYYY-MM-DD>/<sessionId>.jsonl` (the date folder is the writer's UTC
 * day, so every day folder is searched).
 */
import { readdir, readFile, stat } from "node:fs/promises";
import { join } from "node:path";
import type { TurnLogLine } from "@vip/shared";

/** Session ids the score route accepts (UUIDs in practice); no dots or separators, so no path escape. */
export const SESSION_ID_RE = /^[A-Za-z0-9_-]{1,80}$/;

/**
 * @param logDir Turn log folder.
 * @param sessionId Validated session id (SESSION_ID_RE).
 * @returns The turn lines of the session (lines with a `kind` or without a turn are skipped), in file order;
 *   empty when there is no log yet.
 */
export async function readSessionTurns(logDir: string, sessionId: string): Promise<TurnLogLine[]> {
  return (await readSessionLog(logDir, sessionId)).turns;
}

/** A session's log as the score route needs it. */
export interface SessionLog {
  turns: TurnLogLine[];
  /** True once the Encounter wrote its `{kind:"session", phase:"end"}` line (#103). */
  ended: boolean;
  /** Last write time of the log file(s) in ms since epoch (0 when there is no log). */
  lastWriteMs: number;
}

/**
 * @param logDir Turn log folder.
 * @param sessionId Validated session id (SESSION_ID_RE).
 * @returns Turn lines, whether the session end line is there, and the last write time.
 */
export async function readSessionLog(logDir: string, sessionId: string): Promise<SessionLog> {
  let days: string[];
  try {
    days = await readdir(logDir);
  } catch {
    return { turns: [], ended: false, lastWriteMs: 0 };
  }
  const out: TurnLogLine[] = [];
  let ended = false;
  let lastWriteMs = 0;
  for (const day of days.sort()) {
    let text: string;
    const file = join(logDir, day, `${sessionId}.jsonl`);
    try {
      text = await readFile(file, "utf8");
      lastWriteMs = Math.max(lastWriteMs, (await stat(file)).mtimeMs);
    } catch {
      continue;
    }
    for (const raw of text.split("\n")) {
      if (raw.trim() === "") continue;
      try {
        const o = JSON.parse(raw) as Partial<TurnLogLine> & { kind?: string; phase?: string };
        if (o.kind === "session" && o.phase === "end") ended = true;
        if (o.kind === undefined && Number.isInteger(o.turn) && typeof o.caseId === "string") out.push(o as TurnLogLine);
      } catch {
        // a half-written last line: ignore it
      }
    }
  }
  return { turns: out, ended, lastWriteMs };
}
