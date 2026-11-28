/**
 * Session state helpers (T-CM2 S1.4a, brief §4.4): initial state, read-only snapshot, the wording a fact has in a
 * given stage, and the engine's fallback definition of "addressed" (CONTRACTS §1). Pure, no I/O.
 */
import type {
  FactId,
  FactStage,
  MvpFact,
  MvpIce,
  MvpPersona,
  PersonaProfile,
  SessionSnapshot,
  SessionState,
  TurnAnalysis,
} from "@vip/shared";
import { parseTrigger, topicsOfFact } from "../director/caseView.js";

/**
 * Fresh state at turn 0: every fact hidden, every ICE item unreleased, baseline rapport and affect; `gateRapport`
 * (#31, D-CM19) starts at the persona's baseline rapport too.
 * @param args Session id, case id, persona, effective facts and the persona profile.
 * @returns The initial session state.
 */
export function createSessionState(args: {
  sessionId: string;
  caseId: string;
  persona: MvpPersona;
  facts: readonly MvpFact[];
  profile: PersonaProfile;
}): SessionState {
  const facts: SessionState["facts"] = {};
  for (const f of args.facts) facts[f.id] = { stage: "hidden", addressedTurns: [] };
  const ice: SessionState["ice"] = {};
  for (const item of args.persona.ice) ice[item.id] = { released: false };
  return {
    sessionId: args.sessionId,
    caseId: args.caseId,
    personaId: args.persona.id,
    turn: 0,
    rapport: args.profile.baselineRapport,
    gateRapport: args.profile.baselineRapport,
    affect: { ...args.profile.baselineAffect },
    facts,
    ice,
    history: [],
    ended: false,
  };
}

/**
 * Read-only copy for debug panel, logs and eval (no history, no addressedTurns).
 * @param state Session state.
 * @returns A deep copy shaped as SessionSnapshot.
 */
export function toSnapshot(state: Readonly<SessionState>): SessionSnapshot {
  const facts: Record<FactId, { stage: FactStage; spokenAtTurn?: number }> = {};
  for (const [id, fs] of Object.entries(state.facts) as [FactId, SessionState["facts"][FactId]][]) {
    facts[id] = { stage: fs.stage, ...(fs.spokenAtTurn !== undefined ? { spokenAtTurn: fs.spokenAtTurn } : {}) };
  }
  return structuredClone({
    sessionId: state.sessionId,
    caseId: state.caseId,
    personaId: state.personaId,
    turn: state.turn,
    rapport: state.rapport,
    affect: state.affect,
    ended: state.ended,
    facts,
    ice: state.ice,
  });
}

/**
 * The wording a fact has in a stage (what the student heard, for `SpeakerContext.factsSaid`).
 * Stage 1: a `contradiction` says `statements[contradictionIndex ?? 0]` in stage `untruth` (brief §4.3 fallback).
 * @param fact Effective fact (after persona overrides).
 * @param stage Stage other than hidden.
 * @param contradictionIndex Index of the contradiction statement said last.
 * @returns The wording.
 */
export function wordingOf(fact: MvpFact, stage: Exclude<FactStage, "hidden">, contradictionIndex?: number): string {
  if (stage === "vague") return fact.vague ?? fact.lay;
  if (stage === "untruth" && fact.untruth) {
    if (fact.untruth.kind === "contradiction") {
      return fact.untruth.statements[contradictionIndex ?? 0] ?? fact.untruth.statements[0];
    }
    return fact.untruth.stated;
  }
  return fact.lay;
}

/**
 * Engine fallback for "addressed" (CONTRACTS §1): a topic of the fact is in `analysis.topics`, or one of the fact's
 * non-topic act triggers is in `analysis.acts`. Used only when the policy does not expose `addressedFacts`.
 * @param facts Effective facts.
 * @param analysis This turn's analysis.
 * @returns Ids of the addressed facts.
 */
export function addressedFactIds(facts: readonly MvpFact[], analysis: TurnAnalysis): FactId[] {
  const topics = new Set(analysis.topics);
  const acts = new Set<string>(analysis.acts);
  return facts
    .filter(
      (f) =>
        topicsOfFact(f).some((t) => topics.has(t)) ||
        (f.triggers ?? []).some((t) => {
          const p = parseTrigger(t);
          return p.kind === "act" && acts.has(p.act);
        }),
    )
    .map((f) => f.id);
}

/**
 * ICE item by id.
 * @param persona Persona.
 * @param id ICE id.
 * @returns The item or undefined.
 */
export function iceOf(persona: MvpPersona, id: string): MvpIce | undefined {
  return persona.ice.find((i) => i.id === id);
}
