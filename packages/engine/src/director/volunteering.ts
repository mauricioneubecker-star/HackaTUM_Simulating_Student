/** #180 / D-RM5: one reproducible volunteering opportunity per turn, never a symptom generator. */
import { createHash } from "node:crypto";
import type { MvpFact, SessionState } from "@vip/shared";
import { isTeachingPoint } from "./caseView.js";

export const BACKGROUND_VOLUNTEER_PROBABILITY = 0.3;

/** Only the case author can designate a fact as unrelated. A rapport gate, untruth or key relevance wins. */
export function canVolunteer(fact: MvpFact): boolean {
  return fact.volunteer === "unrelated" && (fact.relevance === "background" || fact.relevance === "red_herring") && !isTeachingPoint(fact);
}

/**
 * Stateless seeded draw, shared by all candidates of one turn (not a separate 30% roll per fact).
 * An explicit engine seed makes replays independent of generated session ids; otherwise the session id is the seed.
 */
export function volunteerDraw(state: Pick<SessionState, "sessionId" | "turn">, seed?: number): number {
  const key = seed === undefined ? `session:${state.sessionId}` : `seed:${seed}`;
  return createHash("sha256").update(`${key}\0volunteer\0${state.turn}`).digest().readUInt32BE(0) / 0x1_0000_0000;
}
