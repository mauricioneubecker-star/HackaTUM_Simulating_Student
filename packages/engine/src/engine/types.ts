/**
 * Engine-internal seams (T-CM2). Not part of the shared contract: the brain guard is owned by T-CM2 itself
 * (`director/brainGuard.ts`, S1.2c), so its shape lives here and reaches the engine through
 * `createEngineFactory({ brainGuard })` / `defaultDeps()` next to the shared `EngineDeps`.
 */
import type {
  BrainDecision,
  EngineDeps,
  FactId,
  MvpCaseFile,
  PersonaId,
  PersonaProfile,
  SessionState,
  SpeakerContext,
  TurnAnalysis,
  TurnPlan,
  Unit,
} from "@vip/shared";

/**
 * Guard over one `BrainDecision` (D-CM16, brief §4.2). Two phases, because the rapport gate must be checked against
 * the engine's rapport *after* `AffectModel.onStudentTurn`, which itself needs the guarded analysis (incl. the
 * clamped appraisal):
 *
 *   decision → analysis() → AffectModel.onStudentTurn → rapport → plan()
 *
 * Both phases are pure (no mutation of `state`) and never throw for a bad proposal: blocked parts become events.
 */
export interface BrainGuard {
  /**
   * Phase 1: topic evidence check (union with the rule topics), acts (rule `meta_probe` / `closing` kept), clamped
   * appraisal on `analysis.appraisal`.
   * @param input The brain's decision, the RuleAnalyzer's result for the same utterance, the utterance and state.
   * @returns The guarded analysis (`source: "llm"`) and events such as `topic_dropped_no_evidence:<topic>`.
   */
  analysis(input: {
    decision: BrainDecision;
    ruleAnalysis: TurnAnalysis;
    utterance: string;
    state: Readonly<SessionState>;
  }): { analysis: TurnAnalysis; events: string[] };
  /**
   * Phase 2: ids, legal steps, case rules via the shared release predicate (rapport = engine rapport), caps,
   * deflections, end trigger, guarded direction (refs + note leak check).
   * @param input The decision, the guarded analysis of phase 1, state (`turn` = this turn) and rapport.
   * @returns Plan parts like `DisclosurePolicy.plan`, the guarded direction and events (`release_blocked:<id>:<rule>`,
   *   `direction_dropped_leak`).
   */
  plan(input: {
    decision: BrainDecision;
    analysis: TurnAnalysis;
    state: Readonly<SessionState>;
    rapport: Unit;
  }): { plan: Omit<TurnPlan, "affect" | "rapport">; direction?: SpeakerContext["direction"]; events: string[] };
}

/** Builds the brain guard for one session (like `EngineDeps.policy`). */
export type BrainGuardFactory = (caseFile: MvpCaseFile, personaId: PersonaId, profile: PersonaProfile) => BrainGuard;

/** Engine-only extras on top of the shared `EngineDeps`. */
export interface EngineExtras {
  /** Brain guard (T-CM2 S1.2c); used only with `config.director === "llm"` and `deps.brain`. */
  brainGuard: BrainGuardFactory;
}

/** Everything `createEngineFactory` resolves: the shared bundle plus the engine-only extras. */
export type EngineInternalDeps = EngineDeps & EngineExtras;

/**
 * Optional capability of a `DisclosurePolicy` (the RuleDisclosurePolicy has it): which facts the analysis addresses,
 * by the policy's own definition. The engine records `FactState.addressedTurns` for them; without it the engine
 * uses the same CONTRACTS §1 definition from `director/caseView.ts`.
 */
export interface AddressAwarePolicy {
  addressedFacts(analysis: TurnAnalysis): FactId[];
}
