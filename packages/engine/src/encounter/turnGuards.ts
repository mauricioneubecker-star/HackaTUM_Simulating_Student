/**
 * Guard fields of `TurnDebug` (CONTRACTS §2 0.3.5, D-CM33, #49): the turn's story-layer bypass flags and the
 * releases the brain guard blocked, for the tutor panel and the CLI `--debug` view. The Encounter calls this only
 * while debug is on; student mode never sees either list (it never gets a `turn_debug`).
 */
import type { ReplyResult, TurnBlockedRelease, TurnDebug } from "@vip/shared";
import { GUARD_EVENT } from "../director/brainGuard.js";

/**
 * Parse one `release_blocked:<id>:<rule>` turn-log event (CONTRACTS §3 0.2.4). Ids never contain `:` (the guard
 * logs ids that fail its id shape as `?`), so the first `:` after the prefix separates id and rule.
 * @param event A turn-log event.
 * @returns The blocked release, or undefined for any other event or a malformed one.
 */
export function parseReleaseBlocked(event: string): TurnBlockedRelease | undefined {
  if (!event.startsWith(GUARD_EVENT.RELEASE_BLOCKED)) return undefined;
  const rest = event.slice(GUARD_EVENT.RELEASE_BLOCKED.length);
  const i = rest.indexOf(":");
  if (i <= 0 || i === rest.length - 1) return undefined;
  return { factId: rest.slice(0, i), rule: rest.slice(i + 1) };
}

/**
 * The optional guard fields of a `TurnDebug`: `flags` from `ReplyResult.flags`, `blocked` from the turn's
 * `release_blocked:*` events. Each field is set only when non-empty, so unflagged turns keep the old shape.
 * @param result The engine's reply result (may be missing when the transport never consumed the stream).
 * @param events The turn's merged log events.
 * @returns `{ flags?, blocked? }` to spread into `TurnDebug`.
 */
export function turnGuards(
  result: Pick<ReplyResult, "flags"> | undefined,
  events: readonly string[],
): Pick<TurnDebug, "flags" | "blocked"> {
  const flags = (result?.flags ?? []).map((f) => ({ kind: f.kind, evidence: f.evidence }));
  const blocked: TurnBlockedRelease[] = [];
  for (const e of events) {
    const b = parseReleaseBlocked(e);
    if (b && !blocked.some((x) => x.factId === b.factId && x.rule === b.rule)) blocked.push(b);
  }
  return {
    ...(flags.length ? { flags } : {}),
    ...(blocked.length ? { blocked } : {}),
  };
}
