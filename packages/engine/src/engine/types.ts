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
import type { TurnFlag, TurnFlagger } from "../director/flags.js";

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
   * Phase 1 (D-CM30: structural only): the brain's topics with evidence in the utterance and its acts as stated,
   * clamped appraisal on `analysis.appraisal`; a release-blocking flag adds `meta_probe` (`withFlags`, D-CM32).
   * @param input The brain's decision, the RuleAnalyzer's result for the same utterance (not merged), the utterance,
   *   state and the turn's TurnFlagger flags.
   * @returns The guarded analysis (`source: "llm"`) and events such as `topic_dropped_no_evidence:<topic>`.
   */
  analysis(input: {
    decision: BrainDecision;
    ruleAnalysis: TurnAnalysis;
    utterance: string;
    state: Readonly<SessionState>;
    flags: readonly TurnFlag[];
  }): { analysis: TurnAnalysis; events: string[] };
  /**
   * Phase 2: ids, legal steps, case rules via the shared release predicate (rapport = engine rapport), caps,
   * deflections, end trigger, guarded direction (refs + note leak check).
   * @param input The decision, the guarded analysis of phase 1, state (`turn` = this turn, `gateRapport` already
   *   updated for this turn), rapport and the turn's flags.
   * @returns Plan parts like `DisclosurePolicy.plan`, the guarded direction and events (`release_blocked:<id>:<rule>`,
   *   `direction_dropped_leak`).
   */
  plan(input: {
    decision: BrainDecision;
    analysis: TurnAnalysis;
    state: Readonly<SessionState>;
    rapport: Unit;
    flags: readonly TurnFlag[];
    /** #135: the student's utterance, so the guard can check the evidence of `decision.orders`; without it no order is kept. */
    utterance?: string;
  }): { plan: Omit<TurnPlan, "affect" | "rapport">; direction?: SpeakerContext["direction"]; events: string[] };
}

/**
 * Builds the brain guard for one session (like `EngineDeps.policy`). Stream A's `createBrainGuard`
 * (`director/brainGuard.ts`) has this shape.
 */
export type BrainGuardFactory = (caseFile: MvpCaseFile, personaId: PersonaId, profile: PersonaProfile, opts?: { seed?: number }) => BrainGuard;

/** Engine-only extras on top of the shared `EngineDeps`. */
export interface EngineExtras {
  /** Brain guard (T-CM2 S1.2c); used only with `config.director === "llm"` and `deps.brain`. */
  brainGuard: BrainGuardFactory;
  /**
   * Turn flagger (D-CM30 / D-CM32, #46): runs once per student turn in both director modes, before planning; its
   * flags become `flag:<kind>` events and a blocking flag releases nothing. Optional and swappable (a local classifier
   * later, alone or via `combineFlaggers`); missing = `createDefaultFlagger()`.
   */
  flagger?: TurnFlagger;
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
