/**
 * Lie under challenge (#30, research 16 §5 #7): when the student questions a scripted untruth again and its
 * resolve trigger did not fire, the actor gets a stance line — keep the statement, react in character, admit
 * nothing, add no details. Graded by earlier challenges since #84 (`FactState.challengeCount`, written by the
 * engine). Pure; carries only the stated wording, never the truth.
 */
import type { FactId, MvpFact, SessionState, SpeakerContext, TurnPlan } from "@vip/shared";
import { isDoubt } from "../director/analyzer.js";
import { topicsOfFact } from "../director/caseView.js";

/**
 * How many turns after the untruth was spoken, or last challenged, a doubt or a points_out_discrepancy still counts
 * as a challenge without a topic of the fact (#104, D-CM70).
 */
export const DOUBT_WINDOW_TURNS = 2;

/** Stance when the case gives no `maintainStance`. */
export const DEFAULT_LIE_STANCE = "You stay with what you said, a little defensive; you don't admit anything";

/**
 * The untruth the student challenges this turn, if any (#30, #84): a heard lie (or a Stage-1 contradiction) whose
 * topic is asked again, or a points_out_discrepancy while its topic was raised this or the previous turn, and that
 * the plan does not correct now. Since #104 (D-CM70) also a doubt ({@link isDoubt}) or a points_out_discrepancy
 * while the untruth was spoken or challenged within the last {@link DOUBT_WINDOW_TURNS} turns, whatever topics the
 * turn carries (the 1851 lie-pressure run lost "Really? It doesn't add up." because the turn before was tagged with
 * another topic). The window chains: every counted challenge sets `FactState.challengedAtTurn`, so a run of doubts
 * one or two turns apart keeps the untruth under challenge for as long as it goes on (each challenge resets the
 * 2-turn window). Honest errors are sincere and never count.
 * @param facts Effective facts by id.
 * @param state State before this turn's commit.
 * @param plan This turn's plan.
 * @param utterance The student's words this turn (for the doubt check); undefined = no doubt by wording.
 * @returns The first challenged untruth's id, or undefined.
 */
export function challengedUntruth(
  facts: ReadonlyMap<FactId, MvpFact>,
  state: Readonly<SessionState>,
  plan: TurnPlan,
  utterance?: string,
): FactId | undefined {
  const turn = plan.turn;
  const correctedNow = new Set(plan.releases.filter((r) => r.toStage === "corrected").map((r) => r.id));
  const pointsOut = plan.analysis.acts.includes("points_out_discrepancy");
  const doubt = pointsOut || isDoubt(utterance);
  for (const [id, fact] of facts) {
    const u = fact.untruth;
    if (!u || u.kind === "honest_error" || correctedNow.has(id)) continue;
    const fs = state.facts[id];
    if (!fs || fs.stage !== "untruth" || fs.spokenAtTurn === undefined || fs.spokenAtTurn >= turn) continue;
    const topicNow = topicsOfFact(fact).some((t) => plan.analysis.topics.includes(t));
    const discrepancy = pointsOut && (topicNow || fs.addressedTurns.includes(turn - 1));
    const lastTouched = Math.max(fs.spokenAtTurn, fs.challengedAtTurn ?? fs.spokenAtTurn);
    const recentDoubt = doubt && turn - lastTouched <= DOUBT_WINDOW_TURNS;
    if (topicNow || discrepancy || recentDoubt) return id;
  }
  return undefined;
}

/**
 * Stance level from the earlier challenges of an untruth (#84): 0 maintain, 1 waver, 2 close to giving in.
 * @param challengeCount `FactState.challengeCount` before this turn (unset = 0).
 * @returns `min(2, challengeCount)`.
 */
export function stanceLevel(challengeCount: number | undefined): 0 | 1 | 2 {
  const n = challengeCount ?? 0;
  return n >= 2 ? 2 : n === 1 ? 1 : 0;
}

/**
 * The stance for this turn, if a heard lie (or a Stage-1 contradiction) is challenged and not caught (see
 * {@link challengedUntruth}). The level grades by earlier challenges; it never releases or corrects anything.
 * @param facts Effective facts by id.
 * @param state State before this turn's commit (`challengeCount` = earlier challenges).
 * @param plan This turn's plan.
 * @param utterance The student's words this turn (see {@link challengedUntruth}).
 * @returns The stance of the first challenged untruth, or undefined.
 */
export function lieStanceFor(
  facts: ReadonlyMap<FactId, MvpFact>,
  state: Readonly<SessionState>,
  plan: TurnPlan,
  utterance?: string,
): SpeakerContext["lieStance"] {
  const id = challengedUntruth(facts, state, plan, utterance);
  const fact = id ? facts.get(id) : undefined;
  const fs = id ? state.facts[id] : undefined;
  const u = fact?.untruth;
  if (!u || !fs || u.kind === "honest_error") return undefined;
  const level = stanceLevel(fs.challengeCount);
  if (u.kind === "lie") {
    return {
      stated: u.stated,
      stance: u.maintainStance ?? DEFAULT_LIE_STANCE,
      ...(u.doNotAdd?.length ? { doNotAdd: [...u.doNotAdd] } : {}),
      level,
    };
  }
  return { stated: u.statements[fs.contradictionIndex ?? 0] ?? u.statements[0], stance: DEFAULT_LIE_STANCE, level };
}
