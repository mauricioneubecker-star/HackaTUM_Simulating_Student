/**
 * Per-run counts of the brain's optional output fields, read from `director.brain` (CONTRACTS §3 0.2.16, #102).
 */
import type { BrainPart, TurnLogLine } from "@vip/shared";

/** Counts over the llm turns of a run. */
export interface BrainUsage {
  /** Turns with `director.source === "llm"`. */
  llmTurns: number;
  /** Of those, turns that carry `director.brain` (older logs have none). */
  withBrain: number;
  /** Turns per optional part the model sent. */
  parts: Record<BrainPart, number>;
  directionKept: number;
  directionDropped: number;
  /** Lie proposals per action (`state` / `maintain` / `correct`). */
  lieActions: Record<string, number>;
  lieApplied: number;
  /** Turns whose raw appraisal had a nonzero rapport delta. */
  appraisalRapportNonzero: number;
  endProposed: number;
  endHonoured: number;
}

/**
 * An all-zero {@link BrainUsage}.
 * @returns Fresh counts.
 */
export function emptyBrainUsage(): BrainUsage {
  return {
    llmTurns: 0,
    withBrain: 0,
    parts: { appraisal: 0, direction: 0, lie: 0, end: 0, deflections: 0, iceReleases: 0 },
    directionKept: 0,
    directionDropped: 0,
    lieActions: {},
    lieApplied: 0,
    appraisalRapportNonzero: 0,
    endProposed: 0,
    endHonoured: 0,
  };
}

/**
 * Add `b` into `a`.
 * @param a Target, mutated.
 * @param b Counts to add.
 * @returns `a`.
 */
export function addBrainUsage(a: BrainUsage, b: BrainUsage): BrainUsage {
  a.llmTurns += b.llmTurns;
  a.withBrain += b.withBrain;
  for (const k of Object.keys(a.parts) as BrainPart[]) a.parts[k] += b.parts[k];
  a.directionKept += b.directionKept;
  a.directionDropped += b.directionDropped;
  for (const [k, v] of Object.entries(b.lieActions)) a.lieActions[k] = (a.lieActions[k] ?? 0) + v;
  a.lieApplied += b.lieApplied;
  a.appraisalRapportNonzero += b.appraisalRapportNonzero;
  a.endProposed += b.endProposed;
  a.endHonoured += b.endHonoured;
  return a;
}

/**
 * Count the brain's optional parts over turn-log lines. Lines with a `kind` (order lines) are skipped.
 * @param lines Turn-log lines.
 * @returns The counts (all zero when there are no llm turns).
 */
export function summariseBrain(lines: readonly TurnLogLine[]): BrainUsage {
  const u = emptyBrainUsage();
  for (const line of lines) {
    if ((line as { kind?: unknown }).kind !== undefined) continue;
    if (line.director?.source !== "llm") continue;
    u.llmTurns++;
    const b = line.director.brain;
    if (!b) continue;
    u.withBrain++;
    for (const p of b.parts) u.parts[p]++;
    if (b.direction) b.direction.kept ? u.directionKept++ : u.directionDropped++;
    if (b.lie) {
      u.lieActions[b.lie.action] = (u.lieActions[b.lie.action] ?? 0) + 1;
      if (b.lie.applied) u.lieApplied++;
    }
    if (b.appraisalRaw?.rapport) u.appraisalRapportNonzero++;
    if (b.end?.proposed) u.endProposed++;
    if (b.end?.honoured) u.endHonoured++;
  }
  return u;
}

/**
 * One markdown line per persona/run for the summary.
 * @param u Counts.
 * @returns Text, e.g. `llm turns 114; parts appraisal 80, ...`.
 */
export function renderBrainUsage(u: BrainUsage): string {
  const parts = (Object.entries(u.parts) as [BrainPart, number][]).map(([k, v]) => `${k} ${v}`).join(", ");
  const lies = Object.entries(u.lieActions).map(([k, v]) => `${k} ${v}`).join(", ") || "none";
  return (
    `llm turns ${u.llmTurns} (${u.withBrain} with brain log); parts: ${parts}; direction kept/dropped ` +
    `${u.directionKept}/${u.directionDropped}; lie: ${lies} (applied ${u.lieApplied}); ` +
    `appraisal rapport nonzero ${u.appraisalRapportNonzero}; end proposed/honoured ${u.endProposed}/${u.endHonoured}`
  );
}
