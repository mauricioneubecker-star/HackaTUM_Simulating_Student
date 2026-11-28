/**
 * "Asked but withheld" per turn (CONTRACTS §3 0.2.17, #103): which facts / ICE items the student's topics point at
 * that the patient did not release, and why. Pure; built from the plan, the case rules, the post-commit snapshot and
 * the turn's `release_blocked:*` events. Log / eval only.
 */
import type { SessionSnapshot, TurnPlan, WithheldEntry } from "@vip/shared";
import { WITHHELD_MAX } from "@vip/shared";
import { rapportGateOfFact, rapportGateOfIce, topicsOfFact, topicsOfIce } from "../director/caseView.js";
import type { ReleaseRules } from "../director/releaseAllowed.js";
import { parseReleaseBlocked } from "./turnGuards.js";

/**
 * Build the `withheld` list of one turn.
 * @param rules Release rules of the played persona.
 * @param plan The turn's plan (analysis topics, releases, rapport).
 * @param snapshot Engine state after the commit (stages of facts, released ICE).
 * @param events The turn's merged log events (`release_blocked:<id>:<rule>`).
 * @returns Entries in case order (facts, then ICE), at most `WITHHELD_MAX`; one per item (first asked topic).
 */
export function buildWithheld(
  rules: ReleaseRules,
  plan: Pick<TurnPlan, "analysis" | "releases" | "iceReleases" | "rapport">,
  snapshot: SessionSnapshot,
  events: readonly string[],
): WithheldEntry[] {
  const asked = plan.analysis.topics;
  if (asked.length === 0) return [];
  const blocked = new Map<string, string>();
  for (const e of events) {
    const b = parseReleaseBlocked(e);
    if (b && !blocked.has(b.factId)) blocked.set(b.factId, b.rule);
  }
  const releasedNow = new Set<string>([...plan.releases.map((r) => r.id), ...plan.iceReleases.map((r) => r.id)]);
  const out: WithheldEntry[] = [];
  const add = (entry: WithheldEntry): void => {
    if (out.length < WITHHELD_MAX) out.push(entry);
  };

  for (const fact of rules.facts) {
    const topic = topicsOfFact(fact).find((t) => asked.includes(t));
    if (!topic || releasedNow.has(fact.id)) continue;
    const stage = snapshot.facts[fact.id]?.stage ?? "hidden";
    const gate = rapportGateOfFact(fact);
    const rule = blocked.get(fact.id);
    const why =
      rules.nextStage(fact, stage) === undefined
        ? "already_told"
        : rule
          ? (`blocked:${rule}` as const)
          : gate !== undefined && stage === "hidden" && plan.rapport < gate
            ? "rapport_gate"
            : "no_trigger";
    add({ id: fact.id, topic, why });
  }
  for (const item of rules.ice) {
    const topic = topicsOfIce(item).find((t) => asked.includes(t));
    if (!topic || releasedNow.has(item.id)) continue;
    const gate = rapportGateOfIce(item);
    const rule = blocked.get(item.id);
    const why = snapshot.ice[item.id]?.released
      ? "already_told"
      : rule
        ? (`blocked:${rule}` as const)
        : gate !== undefined && plan.rapport < gate
          ? "rapport_gate"
          : "no_trigger";
    add({ id: item.id, topic, why });
  }
  return out;
}
