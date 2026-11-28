/**
 * T-CM11: shared fixtures for the brain tests (angina-stable-001 ids, repo cases, no network).
 */
import type { BrainDecision, BrainInput, DialogueTurn, MvpCaseFile, PersonaId, SessionState } from "@vip/shared";
import { personaFactory } from "../../src/persona/index.js";
import { getPersona } from "../../src/director/caseView.js";

/**
 * Session state at the start of an encounter: every fact hidden, every ICE item of the persona unreleased,
 * rapport = the persona's rapportStart, affect = the persona's baseline (personaFactory).
 * @param caseFile Case.
 * @param personaId Persona id.
 * @returns A fresh mutable SessionState (turn 0, empty history).
 */
export function freshState(caseFile: MvpCaseFile, personaId: PersonaId): SessionState {
  const profile = personaFactory.build(caseFile, personaId);
  return {
    sessionId: "test-session",
    caseId: caseFile.caseId,
    personaId,
    turn: 0,
    rapport: profile.baselineRapport,
    affect: { ...profile.baselineAffect },
    facts: Object.fromEntries(caseFile.medical.facts.map((f) => [f.id, { stage: "hidden", addressedTurns: [] }])),
    ice: Object.fromEntries(getPersona(caseFile, personaId).ice.map((i) => [i.id, { released: false }])),
    history: [],
    ended: false,
  };
}

/** Optional parts of a BrainInput for brainInput(). */
export interface BrainInputParts {
  /** State before the turn (default freshState). */
  state?: SessionState;
  /** Heard history (default: the persona's opener as patient turn 0). */
  history?: DialogueTurn[];
  /** Student utterance (default "What brings you in today?"). */
  utterance?: string;
  /** Turn number (default 1). */
  turn?: number;
}

/**
 * A BrainInput for one student turn.
 * @param caseFile Case.
 * @param personaId Persona id.
 * @param parts State, history, utterance and turn overrides.
 * @returns The input (state and history are the given objects, not copies).
 */
export function brainInput(caseFile: MvpCaseFile, personaId: PersonaId, parts: BrainInputParts = {}): BrainInput {
  const opener: DialogueTurn = { role: "patient", text: getPersona(caseFile, personaId).opener, turn: 0 };
  return {
    caseFile,
    personaId,
    state: parts.state ?? freshState(caseFile, personaId),
    history: parts.history ?? [opener],
    utterance: parts.utterance ?? "What brings you in today?",
    turn: parts.turn ?? 1,
  };
}

/**
 * Smallest decision the parser accepts as is: only the required keys.
 * @returns A fresh minimal BrainDecision (safe to mutate).
 */
export function minimalDecision(): BrainDecision {
  return {
    analysis: { topics: [], acts: [] },
    releases: [],
    iceReleases: [],
    deflections: [],
    reason: "",
  };
}

/**
 * A decision that uses every key of BrainDecision, as the brain would write it for
 * "Do you smoke at all?" on the downplayer persona.
 * @returns A fresh full BrainDecision (safe to mutate).
 */
export function fullDecision(): BrainDecision {
  return {
    analysis: {
      topics: [{ topic: "smoking", evidence: "do you smoke" }],
      acts: ["closed_question"],
    },
    releases: [{ factId: "F-smoking", toStage: "vague", addressedBy: "direct", evidence: "do you smoke" }],
    iceReleases: ["I-concern"],
    deflections: [{ topic: "alcohol", reason: "rapport_too_low" }],
    appraisal: { deltas: { irritation: 0.1, rapport: -0.05 }, reason: "feels judged" },
    direction: { intent: "minimise", note: "shrug it off", refs: ["F-smoking", "I-concern"] },
    end: false,
    reason: "asked about smoking; vague first",
  };
}

/**
 * A `lie` key as the brain wrote it before #104 (D-CM69). The brain no longer sends it; recorded answers and stray
 * model output may still hold it, and the parser must ignore it.
 */
export const STRAY_LIE = { factId: "F-smoking", action: "maintain" } as const;

/**
 * Raw brain output text for a valid decision.
 * @param overrides Top-level keys merged over the full decision (a value of `undefined` removes the key).
 * @returns The decision as a JSON string.
 */
export function validDecisionJson(overrides: Record<string, unknown> = {}): string {
  return JSON.stringify({ ...fullDecision(), ...overrides });
}

/**
 * Raw brain output with one release replaced (other release keys kept).
 * @param release Keys merged over the full decision's first release (`undefined` removes a key).
 * @returns The decision as a JSON string.
 */
export function decisionJsonWithRelease(release: Record<string, unknown>): string {
  const base = fullDecision();
  return validDecisionJson({ releases: [{ ...base.releases[0], ...release }] });
}

/**
 * Raw brain output with the direction replaced (other direction keys kept).
 * @param direction Keys merged over the full decision's direction (`undefined` removes a key).
 * @returns The decision as a JSON string.
 */
export function decisionJsonWithDirection(direction: Record<string, unknown>): string {
  return validDecisionJson({ direction: { ...fullDecision().direction, ...direction } });
}
