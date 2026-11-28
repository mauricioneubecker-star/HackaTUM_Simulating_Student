/**
 * Body-figure points of `patient_body` (CONTRACTS §2 0.3.5 / §5 0.1.20, T-LM1 #47, D-LM3): student-safe by
 * construction. Only the `felt` wording of facts the student has heard in full (stage `full` or `corrected`)
 * leaves this function; fact ids, stages and truth never do. Pure.
 */
import type { BodyPoint, FactStage, MvpFact, SessionSnapshot } from "@vip/shared";

/** Stages at which a fact's body point is shown (a vague answer or an untruth does not place it yet). */
const SHOWN_STAGES: ReadonlySet<FactStage> = new Set<FactStage>(["full", "corrected"]);

/**
 * Build the current body-figure list.
 * @param facts The persona's effective facts in case-file order (only those with `body` matter).
 * @param stages Fact stages after the commit (`SessionSnapshot.facts`).
 * @returns One point per region. Regions are ordered by the case-file position of their first shown fact (not by
 *   the turn in which a fact was shown); felt texts within a region are in case-file order.
 */
export function buildBodyPoints(facts: readonly MvpFact[], stages: SessionSnapshot["facts"]): BodyPoint[] {
  const points: BodyPoint[] = [];
  for (const fact of facts) {
    const stage = stages[fact.id]?.stage;
    if (!fact.body || stage === undefined || !SHOWN_STAGES.has(stage)) continue;
    const point = points.find((p) => p.region === fact.body!.region);
    if (point) point.felt.push(fact.body.felt);
    else points.push({ region: fact.body.region, felt: [fact.body.felt] });
  }
  return points;
}
