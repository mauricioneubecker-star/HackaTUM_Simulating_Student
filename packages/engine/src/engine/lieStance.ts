/**
 * Lie under challenge (#30, research 16 §5 #7): when the student questions a scripted untruth again and its
 * resolve trigger did not fire, the actor gets a stance line — keep the statement, react in character, admit
 * nothing, add no details. Pure; carries only the stated wording, never the truth.
 */
import type { FactId, MvpFact, SessionState, SpeakerContext, TurnPlan } from "@vip/shared";
import { topicsOfFact } from "../director/caseView.js";

/** Stance when the case gives no `maintainStance`. */
export const DEFAULT_LIE_STANCE = "You stay with what you said, a little defensive; you don't admit anything";

/**
 * The stance for this turn, if a heard lie (or a Stage-1 contradiction) is challenged and not caught.
 * Challenged = one of the fact's topics is asked this turn, or the student points out a discrepancy while the
 * topic was raised this or the previous turn. Honest errors are sincere and get no stance.
 * @param facts Effective facts by id.
 * @param state State before this turn's commit.
 * @param plan This turn's plan.
 * @returns The stance of the first challenged untruth, or undefined.
 */
export function lieStanceFor(
  facts: ReadonlyMap<FactId, MvpFact>,
  state: Readonly<SessionState>,
  plan: TurnPlan,
): SpeakerContext["lieStance"] {
  const turn = plan.turn;
  const correctedNow = new Set(plan.releases.filter((r) => r.toStage === "corrected").map((r) => r.id));
  for (const [id, fact] of facts) {
    const u = fact.untruth;
    if (!u || u.kind === "honest_error" || correctedNow.has(id)) continue;
    const fs = state.facts[id];
    if (!fs || fs.stage !== "untruth" || fs.spokenAtTurn === undefined || fs.spokenAtTurn >= turn) continue;
    const topicNow = topicsOfFact(fact).some((t) => plan.analysis.topics.includes(t));
    const discrepancy =
      plan.analysis.acts.includes("points_out_discrepancy") && (topicNow || fs.addressedTurns.includes(turn - 1));
    if (!topicNow && !discrepancy) continue;
    if (u.kind === "lie") {
      return {
        stated: u.stated,
        stance: u.maintainStance ?? DEFAULT_LIE_STANCE,
        ...(u.doNotAdd?.length ? { doNotAdd: [...u.doNotAdd] } : {}),
      };
    }
    return { stated: u.statements[fs.contradictionIndex ?? 0] ?? u.statements[0], stance: DEFAULT_LIE_STANCE };
  }
  return undefined;
}
