/**
 * Tutor view only (#33): timeline of scripted untruths, so a judge reads an intended lie as acting, not as a bug.
 * Derived from the session's `turn_debug` events (empty in student mode): a commit that reveals a fact at stage
 * `untruth` = stated, at stage `corrected` = caught / clarified. No engine or contract change.
 */
import type { TurnDebugEvent } from "./session.js";

/** One scripted untruth and when it was stated and caught (turn numbers). */
export interface UntruthLine {
  id: string;
  statedAt?: number;
  caughtAt?: number;
}

/**
 * @param events Raw `turn_debug` events of the session, oldest first.
 * @returns Untruths in order of first appearance, each with the first turn stated / caught.
 */
export function scriptedUntruths(events: readonly TurnDebugEvent[]): UntruthLine[] {
  const lines = new Map<string, UntruthLine>();
  for (const event of events) {
    for (const heard of event.commit.revealed) {
      if (heard.stage !== "untruth" && heard.stage !== "corrected") continue;
      const line = lines.get(heard.id) ?? { id: heard.id };
      if (heard.stage === "untruth") line.statedAt ??= event.debug.turn;
      else line.caughtAt ??= event.debug.turn;
      lines.set(heard.id, line);
    }
  }
  return [...lines.values()];
}

/**
 * @param line One untruth.
 * @returns Badge text, e.g. "Scripted untruth F-alcohol: stated at turn 5, caught at turn 7".
 */
export function untruthText(line: UntruthLine): string {
  const parts: string[] = [];
  if (line.statedAt !== undefined) parts.push(`stated at turn ${line.statedAt}`);
  parts.push(line.caughtAt !== undefined ? `caught at turn ${line.caughtAt}` : "still held");
  return `Scripted untruth ${line.id}: ${parts.join(", ")}`;
}
