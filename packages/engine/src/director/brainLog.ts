/**
 * Turn-log record of what the brain proposed (CONTRACTS §3 0.2.16, #102): `director.brain`. Pure; reads the raw
 * `BrainDecision` (after parser leniency, before the guard) and the guard's outcome. Log / tutor only: nothing built
 * here may reach the SpeakerContext.
 */
import type { BrainDecision, BrainLog, BrainPart } from "@vip/shared";

/** Max characters of `BrainLog.reason`. */
export const BRAIN_LOG_REASON_MAX_CHARS = 160;

/** What the guard did with the decision, as far as the log needs it. */
export interface BrainOutcome {
  /** The guarded direction exists (not dropped by the guard). */
  directionKept: boolean;
  /** The guarded plan ends the encounter (an end trigger fired). */
  endHonoured: boolean;
}

/**
 * Keep only finite numeric deltas of a raw appraisal, unclamped.
 * @param appraisal The brain's appraisal (untrusted shape).
 * @returns The numeric deltas, or undefined when there are none.
 */
function rawDeltas(appraisal: BrainDecision["appraisal"]): BrainLog["appraisalRaw"] {
  const deltas = appraisal?.deltas as Record<string, unknown> | undefined;
  if (!deltas || typeof deltas !== "object") return undefined;
  const out: Record<string, number> = {};
  for (const [k, v] of Object.entries(deltas)) if (typeof v === "number" && Number.isFinite(v)) out[k] = v;
  return Object.keys(out).length ? (out as BrainLog["appraisalRaw"]) : undefined;
}

/**
 * Build `director.brain` for one llm turn.
 * @param decision The brain's decision as parsed (before the guard).
 * @param outcome What the guard did with the direction and the end.
 * @returns The log record; `reason` is cut to {@link BRAIN_LOG_REASON_MAX_CHARS}.
 */
export function buildBrainLog(decision: BrainDecision, outcome: BrainOutcome): BrainLog {
  const parts: BrainPart[] = [];
  if (decision.appraisal) parts.push("appraisal");
  if (decision.direction) parts.push("direction");
  if (decision.lie) parts.push("lie");
  if (decision.end !== undefined) parts.push("end");
  if (decision.deflections?.length) parts.push("deflections");
  if (decision.iceReleases?.length) parts.push("iceReleases");
  const raw = rawDeltas(decision.appraisal);
  const reason = typeof decision.reason === "string" ? decision.reason.slice(0, BRAIN_LOG_REASON_MAX_CHARS) : "";
  return {
    parts,
    ...(raw ? { appraisalRaw: raw } : {}),
    ...(decision.direction ? { direction: { intent: decision.direction.intent, kept: outcome.directionKept } } : {}),
    // The engine does not consume BrainDecision.lie yet, so it is never applied (see BrainLog.lie).
    ...(decision.lie ? { lie: { factId: decision.lie.factId, action: decision.lie.action, applied: false } } : {}),
    ...(decision.end !== undefined
      ? { end: { proposed: decision.end === true, honoured: decision.end === true && outcome.endHonoured } }
      : {}),
    ...(reason ? { reason } : {}),
    ...(typeof decision.raw === "string" ? { raw: decision.raw } : {}), // stripped outside mode "eval" (buildTurnLogLine)
  };
}
