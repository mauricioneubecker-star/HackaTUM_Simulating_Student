/**
 * Director step of one student turn (T-CM2 S1.4a + S1.4d, brief §4.4 steps 2–3; CONTRACTS §5 0.1.5 / 0.1.6).
 *
 * - Both modes: the TurnFlagger runs once on the utterance first (D-CM30 / D-CM32, #46); its flags become
 *   `flag:<kind>` events (first in the turn's events) and a blocking flag adds `meta_probe` to the planned analysis
 *   (`withFlags`), so nothing is released and the plan gets one in-role `meta_probe` deflection. `gateRapport`
 *   (D-CM19, #31) is advanced from the **RuleAnalyzer's** acts only (`nextGateRapport`, never the brain's appraisal)
 *   before planning, so this turn's gates already read it; the new value is returned for the engine to store.
 * - `rules`: RuleAnalyzer → AffectModel.onStudentTurn → DisclosurePolicy.plan → AffectModel.onReleases.
 * - `llm` (brain present): the brain runs within `brainTimeoutMs`, in parallel with the RuleAnalyzer; its decision
 *   goes through the two-phase BrainGuard (analysis → affect → plan), both phases get the flags. Timeout, abort,
 *   rejection or a throwing guard → the rule path for this turn, events `brain_fallback` + `brain_error:<code>`,
 *   `director.source = "fallback"`. #135: when the patient's reply before asked back for a body part
 *   (`DirectorTurn.askBackPending`) and the utterance is only a body part ("The chest."), the fallback plans from no
 *   topics (event `ask_back_answer_unplaced`): the rule Director knows no orders, and the body part is the answer to
 *   "of what?", not a question about it, so it releases nothing. No order is placed on such a turn.
 *
 * Timings (ms; marks are relative to `t0` = the moment `respond()` was called): `brainEnd` = the Director's reading
 * of the turn is ready (rules: analyzer done; llm: decision or fallback analysis), `guardEnd` = plan ready.
 */
import type {
  AffectModel,
  AffectSnapshot,
  AnalyzerContext,
  BrainDecision,
  BrainInput,
  DisclosurePolicy,
  LlmDirector,
  MvpCaseFile,
  PersonaId,
  SessionState,
  SpeakerContext,
  TurnAnalysis,
  TurnLogLine,
  TurnPlan,
  TurnAnalyzer,
  Unit,
} from "@vip/shared";
import { flagEvents, withFlags, type TurnFlag, type TurnFlagger } from "../director/flags.js";
import { buildBrainLog } from "../director/brainLog.js";
import { nextGateRapport } from "../director/releaseAllowed.js";
import { regionAnswer } from "../diagnostics/regionAnswer.js";
import { recentHistory } from "./context.js";
import type { BrainGuard } from "./types.js";

/** The slow brain's mood target (partial affect dimensions), as `AffectModel.onStudentTurn` takes it. */
type SlowMoodTarget = Parameters<AffectModel["onStudentTurn"]>[2]["moodTarget"];

/** Parts the Director step needs for one session. */
export interface DirectorParts {
  analyzer: TurnAnalyzer;
  policy: DisclosurePolicy;
  affect: AffectModel;
  /** Present only when `config.director === "llm"` and `deps.brain` exists. */
  brain?: { director: LlmDirector; guard: BrainGuard; timeoutMs: number };
  /** True when `config.director === "llm"` but no brain is wired (every turn falls back, visibly). */
  brainMissing?: boolean;
  /** Turn flagger (story-layer bypass, D-CM32), run once per student turn in both modes. */
  flagger: TurnFlagger;
  now: () => number;
}

/** One student turn as the Director sees it. */
export interface DirectorTurn {
  /** State with `turn` already incremented and the student line pushed. */
  state: Readonly<SessionState>;
  utterance: string;
  analyzerContext: AnalyzerContext;
  caseFile: MvpCaseFile;
  personaId: PersonaId;
  studentInterrupted: boolean;
  historyTurns: number;
  signal?: AbortSignal;
  /** `now()` when respond() was called. */
  t0: number;
  /** #135: the plan of the turn before held an X-ray / MRI order without a body part (the patient asked back). */
  askBackPending?: boolean;
  /** #105: the active slow-brain plan's mood target; the affect model drifts towards it (bounded). */
  moodTarget?: NonNullable<SlowMoodTarget>;
}

/** Result of the Director step. */
export interface DirectorResult {
  plan: TurnPlan;
  direction?: SpeakerContext["direction"];
  events: string[];
  director?: TurnLogLine["director"];
  /** The TurnFlagger's flags of this turn (empty when clean); the engine passes them on as `ReplyResult.flags` (#49). */
  flags: TurnFlag[];
  /** `SessionState.gateRapport` after this turn (undefined when the state does not track it); the engine stores it. */
  gateRapport?: Unit;
  timings: {
    analyzeMs: number;
    planMs: number;
    brainMs: number;
    guardMs: number;
    marks: { brainEnd: number; guardEnd: number };
  };
}

/**
 * Event of a brain-fallback turn (#135) whose utterance only answers the patient's "of what?" with a body part: it
 * releases nothing, and the order stays unplaced (the student repeats it or uses the menu).
 */
export const ASK_BACK_ANSWER_UNPLACED = "ask_back_answer_unplaced";

/** Rejection used when the engine's own brain timer fires or the turn is aborted. */
class BrainStop extends Error {
  /** @param code `timeout` or `aborted`. */
  constructor(readonly code: "timeout" | "aborted") {
    super(`brain ${code}`);
  }
}

/**
 * The RuleAnalyzer rejected on the brain path (`director: "llm"`). There is no reply for the turn (the engine undoes
 * it), so the distinct code travels on the error instead of an event: `code: "rule_analyzer_error"`, `cause` = the
 * analyzer's own error.
 */
export class RuleAnalyzerError extends Error {
  readonly code = "rule_analyzer_error";
  /** @param cause The analyzer's rejection reason. */
  constructor(cause: unknown) {
    super(`rule analyzer failed: ${cause instanceof Error ? cause.message : String(cause)}`, { cause });
    this.name = "RuleAnalyzerError";
  }
}

/**
 * Event code of a brain failure: `timeout` / `aborted` (engine), the `code` of T-CM11's BrainError, else `llm_error`.
 * A `schema` rejection carries the sanitised path of its first failing issue (#80): `schema:<path>`.
 * @param err Rejection reason.
 * @returns Code for `brain_error:<code>`.
 */
export function brainErrorCode(err: unknown): string {
  if (err instanceof BrainStop) return err.code;
  const { code, path } = (err ?? {}) as { code?: unknown; path?: unknown };
  if (typeof code !== "string" || !code) return "llm_error";
  return code === "schema" && typeof path === "string" && SAFE_ISSUE_PATH.test(path) ? `schema:${path}` : code;
}

/** Shape of a sanitised schema issue path (`issuePath` in brain/schema.ts) accepted into `brain_error:schema:<path>`. */
const SAFE_ISSUE_PATH = /^[A-Za-z0-9_.?]{1,80}$/u;
/**
 * Shape of a parser event accepted from `BrainDecision.events` (#80): `brain_lenient:<sanitised path>`, optionally
 * `=<sanitised bad value>` for a dropped release item (#91 R4, `badValueText` in brain/schema.ts).
 */
const SAFE_PARSE_EVENT = /^(?:brain_lenient:[A-Za-z0-9_.?]{1,80}(=[a-z_]{1,12})?|brain_early)$/u;

/**
 * The parser's events of a brain decision (#80, `BrainDecision.events`), filtered to the known safe shape so a
 * custom brain cannot inject arbitrary log text.
 * @param decision The brain's decision.
 * @returns `brain_lenient:<path>[=<value>]` and `brain_early` (#120: it was filtered out before, so the turn log
 *   never showed an early resolve) events, in order.
 */
export function parseEventsOf(decision: BrainDecision): string[] {
  const raw = (decision as { events?: unknown }).events;
  return Array.isArray(raw) ? raw.filter((e): e is string => typeof e === "string" && SAFE_PARSE_EVENT.test(e)) : [];
}

/**
 * Run the brain within the timeout. Never leaves an unhandled rejection behind, even if `decide` settles late.
 * @param brain The brain.
 * @param input Brain input.
 * @param timeoutMs Hard budget.
 * @param outer Turn signal (student keeps talking / cancel).
 * @returns The decision; rejects with BrainStop or the brain's error.
 */
async function decideWithin(
  brain: LlmDirector,
  input: BrainInput,
  timeoutMs: number,
  outer?: AbortSignal,
): Promise<BrainDecision> {
  const ac = new AbortController();
  let stop: BrainStop | undefined;
  let rejectStop!: (e: BrainStop) => void;
  const stopped = new Promise<never>((_, reject) => (rejectStop = reject));
  const halt = (code: "timeout" | "aborted"): void => {
    if (stop) return;
    stop = new BrainStop(code);
    ac.abort(stop);
    rejectStop(stop);
  };
  const onOuter = (): void => halt("aborted");
  if (outer?.aborted) halt("aborted");
  outer?.addEventListener("abort", onOuter, { once: true });
  const timer = setTimeout(() => halt("timeout"), timeoutMs);
  try {
    const pending = Promise.resolve().then(() => brain.decide(input, ac.signal));
    pending.catch(() => undefined); // a late rejection after the timeout must not surface as unhandled
    return await Promise.race([pending, stopped]);
  } finally {
    clearTimeout(timer);
    outer?.removeEventListener("abort", onOuter);
  }
}

/**
 * Advance `gateRapport` for this turn from the RuleAnalyzer's acts (D-CM19, #31) and give the Director a state view
 * that carries it, so this turn's gates read `min(rapport, gateRapport)` with the new value. The engine's state is
 * not touched (the engine stores `gateRapport` from the result).
 * @param turn The turn as the Director sees it.
 * @param ruleAnalysis The RuleAnalyzer's result for this utterance (never the brain's analysis, never flags).
 * @returns The turn with the updated state view, and the new gateRapport (undefined when the state has none).
 */
function advanceGate(turn: DirectorTurn, ruleAnalysis: TurnAnalysis): { turn: DirectorTurn; gateRapport?: Unit } {
  const prev = turn.state.gateRapport;
  if (prev === undefined) return { turn };
  const gateRapport = nextGateRapport(prev, ruleAnalysis);
  return { turn: { ...turn, state: { ...turn.state, gateRapport } }, gateRapport };
}

/**
 * The rule Director's plan for an analysis: affect before, policy, affect after.
 * @param parts Policy and affect model.
 * @param turn The turn.
 * @param analysis Analysis to plan from.
 * @returns Full plan (rapport/affect after both affect steps).
 */
function rulePlan(parts: DirectorParts, turn: DirectorTurn, analysis: TurnAnalysis): TurnPlan {
  const prev: AffectSnapshot = { rapport: turn.state.rapport, affect: turn.state.affect };
  const before = parts.affect.onStudentTurn(prev, analysis, {
    turn: turn.state.turn,
    studentInterrupted: turn.studentInterrupted,
    ...(turn.moodTarget ? { moodTarget: turn.moodTarget } : {}),
  });
  const planned = parts.policy.plan(turn.state, analysis, before.rapport);
  const after = parts.affect.onReleases(before, planned.releases, planned.iceReleases);
  return { ...planned, rapport: after.rapport, affect: after.affect };
}

/**
 * Cap events of a rule-path plan (#181), the same names the brain guard emits: `carry_over:<id>` for a fact carried
 * from the turn before (its `because` starts with `carry_over:`), `release_blocked:<id>:cap` for each fact the
 * per-turn cap dropped after the student asked for it (`plan.capped`). The rule path logs no other release blocks.
 * @param plan The rule policy's plan.
 * @returns Events in release order, then capped order.
 */
export function rulePlanCapEvents(plan: Pick<TurnPlan, "releases" | "capped">): string[] {
  return [
    ...plan.releases.filter((r) => r.because.startsWith("carry_over:")).map((r) => `carry_over:${r.id}`),
    ...(plan.capped ?? []).map((id) => `release_blocked:${id}:cap`),
  ];
}

/**
 * Run the Director for one student turn.
 * @param parts Analyzer, policy, affect, optional brain + guard, clock.
 * @param turn State, utterance, analyzer context, case, flags, signal, t0.
 * @returns Plan, guarded direction, events, `director` log block and timings.
 */
export async function runDirector(parts: DirectorParts, turn: DirectorTurn): Promise<DirectorResult> {
  const { now } = parts;
  const tA0 = now();
  let analyzeMs = 0;
  const ruleAnalysis = parts.analyzer.analyze(turn.utterance, turn.analyzerContext, turn.signal).then((a) => {
    analyzeMs = now() - tA0;
    return a;
  });
  ruleAnalysis.catch(() => undefined); // awaited below; this only stops an early rejection counting as unhandled
  // Once per student turn, both modes, before planning (flags.ts header; D-CM30 / D-CM32, #46).
  const flags: TurnFlag[] = parts.flagger.flag(turn.utterance, { caseFile: turn.caseFile, personaId: turn.personaId });
  const flagEv = flagEvents(flags);

  if (!parts.brain) {
    const analysis = await ruleAnalysis;
    const tBrainEnd = now();
    const gated = advanceGate(turn, analysis);
    const plan = rulePlan(parts, gated.turn, withFlags(analysis, flags));
    const tGuardEnd = now();
    return {
      plan,
      flags,
      events: [...flagEv, ...(parts.brainMissing ? ["brain_fallback", "brain_error:no_brain"] : []), ...rulePlanCapEvents(plan)],
      ...(parts.brainMissing ? { director: { source: "fallback" as const } } : {}),
      ...(gated.gateRapport !== undefined ? { gateRapport: gated.gateRapport } : {}),
      timings: {
        analyzeMs,
        planMs: tGuardEnd - tBrainEnd,
        brainMs: tBrainEnd - tA0,
        guardMs: tGuardEnd - tBrainEnd,
        marks: { brainEnd: tBrainEnd - turn.t0, guardEnd: tGuardEnd - turn.t0 },
      },
    };
  }

  const { director, guard, timeoutMs } = parts.brain;
  const input: BrainInput = {
    caseFile: turn.caseFile,
    personaId: turn.personaId,
    state: structuredClone(turn.state) as SessionState,
    history: recentHistory(turn.state.history, turn.state.turn, turn.historyTurns),
    utterance: turn.utterance,
    turn: turn.state.turn,
  };
  const events: string[] = [...flagEv];
  let failure: unknown;
  let decision: BrainDecision | undefined;
  try {
    decision = await decideWithin(director, input, timeoutMs, turn.signal);
  } catch (err) {
    failure = err;
  }

  if (decision) {
    // The RuleAnalyzer failing is not a guard bug and has no fallback (the fallback needs it): rethrow, tagged.
    const rules = await ruleAnalysis.catch((err: unknown) => {
      throw new RuleAnalyzerError(err);
    });
    try {
      const tBrainEnd = now();
      const gated = advanceGate(turn, rules);
      const state = gated.turn.state;
      const phase1 = guard.analysis({ decision, ruleAnalysis: rules, utterance: turn.utterance, state, flags });
      const prev: AffectSnapshot = { rapport: state.rapport, affect: state.affect };
      const before = parts.affect.onStudentTurn(prev, phase1.analysis, {
        turn: state.turn,
        studentInterrupted: turn.studentInterrupted,
        ...(turn.moodTarget ? { moodTarget: turn.moodTarget } : {}),
      });
      const phase2 = guard.plan({ decision, analysis: phase1.analysis, state, rapport: before.rapport, flags, utterance: turn.utterance });
      const after = parts.affect.onReleases(before, phase2.plan.releases, phase2.plan.iceReleases);
      const tGuardEnd = now();
      const appraisal = phase1.analysis.appraisal?.deltas;
      return {
        plan: { ...phase2.plan, rapport: after.rapport, affect: after.affect },
        ...(phase2.direction ? { direction: phase2.direction } : {}),
        flags,
        events: [...flagEv, ...parseEventsOf(decision), ...phase1.events, ...phase2.events],
        director: {
          source: "llm",
          brain: buildBrainLog(decision, { directionKept: !!phase2.direction, endHonoured: !!phase2.plan.end }),
          ...(appraisal && Object.keys(appraisal).length ? { appraisal: { ...appraisal } } : {}),
        },
        ...(gated.gateRapport !== undefined ? { gateRapport: gated.gateRapport } : {}),
        timings: {
          analyzeMs,
          planMs: tGuardEnd - tBrainEnd,
          brainMs: tBrainEnd - tA0,
          guardMs: tGuardEnd - tBrainEnd,
          marks: { brainEnd: tBrainEnd - turn.t0, guardEnd: tGuardEnd - turn.t0 },
        },
      };
    } catch (err) {
      // A throwing guard is a bug, not a reason to lose the student's turn: fall back, visibly.
      failure = Object.assign(new Error(String(err)), { code: "guard" });
    }
  }

  events.push("brain_fallback", `brain_error:${brainErrorCode(failure)}`);
  const heard = await ruleAnalysis.catch((err: unknown) => {
    throw new RuleAnalyzerError(err);
  });
  // #135: a bare body part right after the patient's "of what?" is the answer to it, not a question about that part.
  const regionOnly = turn.askBackPending === true && regionAnswer(turn.utterance) !== undefined;
  if (regionOnly) events.push(ASK_BACK_ANSWER_UNPLACED);
  const analysis: TurnAnalysis = regionOnly ? { ...heard, topics: [] } : heard;
  const tBrainEnd = now();
  const gated = advanceGate(turn, analysis);
  const plan = rulePlan(parts, gated.turn, withFlags(analysis, flags));
  const tGuardEnd = now();
  events.push(...rulePlanCapEvents(plan)); // #181
  return {
    plan,
    flags,
    events,
    director: { source: "fallback" },
    ...(gated.gateRapport !== undefined ? { gateRapport: gated.gateRapport } : {}),
    timings: {
      analyzeMs,
      planMs: tGuardEnd - tBrainEnd,
      brainMs: tBrainEnd - tA0,
      guardMs: tGuardEnd - tBrainEnd,
      marks: { brainEnd: tBrainEnd - turn.t0, guardEnd: tGuardEnd - turn.t0 },
    },
  };
}
