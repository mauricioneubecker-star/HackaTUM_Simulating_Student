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
 * - T-LM13 (#135 follow-up, D-LM4 "matcher at Encounter level"): the deterministic order matcher
 *   (`diagnostics/orderMatcher.ts`) backs the brain up; the brain stays primary. On the brain path the region guard
 *   runs on the brain's orders first (a region the utterance does not name is dropped, `order_region_dropped:*`, so
 *   the patient asks back), and when none of the brain's orders survives the evidence check the matcher's orders in
 *   `explicit` mode replace them before the guard (`order_fallback:<method>[:<region>|:other]`): only a clause that
 *   starts with an explicit order trigger ("let's do", "I'll order", "can we get"), never a question or history talk
 *   the brain read as no order, nor talk about an existing study ("let's get the MRI back": the brain's call); their words still release nothing. On a fallback or rules turn the matcher's orders
 *   in `full` mode go onto the rule plan (same events), and the topics are read again from the utterance without the
 *   order words ("Let's do a chest X-ray." asks nothing about the chest). With the imaging methods the patient asked
 *   back for (`DirectorTurn.askBackMethods`), a bare body part ("The chest.", "My leg.") completes that order. With
 *   the kill switch (`DirectorParts.orderSpeech === false`, `ORDER_SPEECH=off`) none of this runs: no matching, no
 *   region guard, no topic re-reading.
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
import { guardOrders, planOrders } from "../diagnostics/orderGuard.js";
import {
  fallbackOrders,
  orderFallbackEvent,
  reconcileOrderRegions,
  withoutOrderWords,
  type ImagingMethod,
  type MatchedOrder,
} from "../diagnostics/orderMatcher.js";
import { evidenceInUtterance, normaliseText } from "../director/brainGuard.js";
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
  /**
   * T-LM13: `false` = the kill switch `ORDER_SPEECH=off` (`EngineConfig.orderSpeech`): the order matcher, the region
   * guard and the topic re-reading without order words are skipped. Absent = on.
   */
  orderSpeech?: boolean;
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
  /**
   * T-LM13: with `askBackPending`, the imaging methods the patient asked back for; a bare body part then completes
   * those orders. Absent (an older caller) keeps the #135 behaviour: such an answer is held back and places nothing.
   */
  askBackMethods?: readonly ImagingMethod[];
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

/** The brain guard's evidence check and normalisation, for the order guard (T-LM13). */
const ORDER_TEXT = { inUtterance: evidenceInUtterance, normalise: normaliseText };

/**
 * T-LM13: the imaging methods whose ask-back the utterance may answer.
 * @param turn The turn.
 * @returns The methods; empty when no ask-back is pending (or an older caller did not say which).
 */
function askBackOf(turn: DirectorTurn): readonly ImagingMethod[] {
  return turn.askBackPending === true ? (turn.askBackMethods ?? []) : [];
}

/**
 * T-LM13, brain path: the region guard on the brain's orders, and the matcher's `explicit` orders when none of the
 * brain's survives the evidence check. Runs before the brain guard, so the guard treats matched orders like the
 * brain's own (their words release nothing).
 * @param decision The brain's decision.
 * @param utterance The student's utterance.
 * @param askBack Methods of the pending ask-back.
 * @returns The decision to guard (the same object when nothing changed) and the events.
 */
function withMatchedOrders(
  decision: BrainDecision,
  utterance: string,
  askBack: readonly ImagingMethod[],
): { decision: BrainDecision; events: string[] } {
  const reconciled = reconcileOrderRegions(decision.orders, utterance, askBack);
  if (guardOrders(reconciled.orders, utterance, ORDER_TEXT).orders.length > 0) {
    return reconciled.events.length
      ? { decision: { ...decision, orders: reconciled.orders as BrainDecision["orders"] }, events: reconciled.events }
      : { decision, events: [] };
  }
  // The brain read the turn: only an explicit order clause may add an order it missed (never a question, history talk).
  const matched = fallbackOrders(utterance, askBack, "explicit");
  if (matched.length === 0) {
    return reconciled.events.length
      ? { decision: { ...decision, orders: reconciled.orders as BrainDecision["orders"] }, events: reconciled.events }
      : { decision, events: [] };
  }
  const orders = matched.map(({ start: _s, end: _e, ...o }) => o);
  return { decision: { ...decision, orders }, events: [...reconciled.events, ...matched.map(orderFallbackEvent)] };
}

/**
 * T-LM13, fallback / rules path: the matcher's `full` orders for a turn the rule Director plans (none with the kill
 * switch `parts.orderSpeech === false`). With orders, the topics are
 * read again from the utterance without the order words (the RuleAnalyzer, i.e. the session's analyzer), so "Let's
 * do a chest X-ray." releases nothing about the chest while "Does your chest hurt? Let's do an X-ray." still does.
 * @param parts Director parts (analyzer).
 * @param turn The turn.
 * @param heard The analyzer's reading of the whole utterance.
 * @returns The analysis to plan from, the matched orders (empty when none) and their events.
 */
async function ruleTurnOrders(
  parts: DirectorParts,
  turn: DirectorTurn,
  heard: TurnAnalysis,
): Promise<{ analysis: TurnAnalysis; orders: MatchedOrder[]; events: string[] }> {
  if (parts.orderSpeech === false) return { analysis: heard, orders: [], events: [] };
  const orders = fallbackOrders(turn.utterance, askBackOf(turn), "full");
  if (orders.length === 0) return { analysis: heard, orders, events: [] };
  const rest = withoutOrderWords(turn.utterance, orders);
  let topics: TurnAnalysis["topics"] = [];
  if (/[\p{L}\p{N}]/u.test(rest)) {
    try {
      topics = (await parts.analyzer.analyze(rest, turn.analyzerContext, turn.signal)).topics;
    } catch {
      topics = []; // the order words are known; reading less is the safe side
    }
  }
  return { analysis: { ...heard, topics }, orders, events: orders.map(orderFallbackEvent) };
}

/** What `ruleTurnOrders` found: the analysis to plan from, the matched orders and their events. */
type RuleOrders = Awaited<ReturnType<typeof ruleTurnOrders>>;

/**
 * The plan with the matched orders on it (T-LM13).
 * @param plan Rule plan.
 * @param orders Matched orders (empty = the plan unchanged).
 * @returns The plan.
 */
function withPlanOrders(plan: TurnPlan, orders: readonly MatchedOrder[]): TurnPlan {
  const planned = planOrders(orders);
  return planned ? { ...plan, orders: planned } : plan;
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
 * Observers of one Director step (#218). They never change the step's result.
 */
export interface DirectorHooks {
  /**
   * Brain path only: called at most once, as soon as the RuleAnalyzer resolved while the brain is still deciding, with
   * the plan the rule Director would make for this turn (exactly the brain-fallback plan, `director.source` =
   * `fallback`, without the `brain_fallback` / `brain_error:*` events). Not called when the brain settled first, when
   * the analyzer fails, or on the rules path. A throwing hook is ignored.
   */
  onRulePlan?: (rule: DirectorResult) => void;
}

/** The rule Director's plan for one turn and what it logged (`ruleDirectorResult`). */
export interface RuleDirectorPlan {
  plan: TurnPlan;
  /** The order matcher's events, `ask_back_answer_unplaced` (fallback only), then the cap events (#181). */
  events: string[];
  /** `SessionState.gateRapport` after this turn (undefined when the state does not track it). */
  gateRapport?: Unit;
  /** `now()` when the reading of the turn was ready and when the plan was ready. */
  tBrainEnd: number;
  tGuardEnd: number;
}

/**
 * The rule Director's plan for one turn (rules mode, brain fallback, and the speculative speaker's guess, #218): the
 * matcher's orders and the topics read again without the order words (T-LM13), on the fallback the #135 bare body
 * part answer, then the gate step, the rule plan with the flags and the orders, and the cap events.
 * @param parts Director parts.
 * @param turn The turn.
 * @param heard The RuleAnalyzer's reading of the utterance.
 * @param flags The turn's flags.
 * @param opts `unplacedAskBack`: apply #135 (a bare body part after "of what?" plans from no topics); brain path only.
 *   `orders`: #218, the turn's shared `ruleTurnOrders` result, so the speculation's rule plan and the fallback read the
 *   utterance without the order words once (with an LLM analyzer that is a paid call); absent = read here.
 * @returns The plan, its events, the new gate rapport and the two instants.
 */
export async function ruleDirectorResult(
  parts: DirectorParts,
  turn: DirectorTurn,
  heard: TurnAnalysis,
  flags: TurnFlag[],
  opts: { unplacedAskBack: boolean; orders?: () => Promise<RuleOrders> },
): Promise<RuleDirectorPlan> {
  const { now } = parts;
  // T-LM13: the matcher's orders (an order phrase, or the answer to a pending ask-back) go onto the rule plan.
  const matched = await (opts.orders ? opts.orders() : ruleTurnOrders(parts, turn, heard));
  const events = [...matched.events];
  // #135: a bare body part right after the patient's "of what?" is the answer to it, not a question about that part
  // (only reached when the methods asked back for are unknown, so the matcher could not complete the order).
  const regionOnly =
    opts.unplacedAskBack && matched.orders.length === 0 && turn.askBackPending === true && regionAnswer(turn.utterance) !== undefined;
  if (regionOnly) events.push(ASK_BACK_ANSWER_UNPLACED);
  const analysis: TurnAnalysis = regionOnly ? { ...matched.analysis, topics: [] } : matched.analysis;
  const tBrainEnd = now();
  const gated = advanceGate(turn, analysis);
  const plan = withPlanOrders(rulePlan(parts, gated.turn, withFlags(analysis, flags)), matched.orders);
  const tGuardEnd = now();
  events.push(...rulePlanCapEvents(plan)); // #181
  return { plan, events, ...(gated.gateRapport !== undefined ? { gateRapport: gated.gateRapport } : {}), tBrainEnd, tGuardEnd };
}

/**
 * Timings of a rule-planned turn.
 * @param rule The rule plan's instants.
 * @param analyzeMs RuleAnalyzer wall time.
 * @param tA0 `now()` when the Director step started.
 * @param t0 `now()` when respond() was called.
 * @returns `DirectorResult.timings`.
 */
function ruleTimings(rule: RuleDirectorPlan, analyzeMs: number, tA0: number, t0: number): DirectorResult["timings"] {
  return {
    analyzeMs,
    planMs: rule.tGuardEnd - rule.tBrainEnd,
    brainMs: rule.tBrainEnd - tA0,
    guardMs: rule.tGuardEnd - rule.tBrainEnd,
    marks: { brainEnd: rule.tBrainEnd - t0, guardEnd: rule.tGuardEnd - t0 },
  };
}

/**
 * #218: once the RuleAnalyzer resolved and the brain is still deciding, hand the rule plan to `onRulePlan`. Runs
 * detached: never throws, never rejects, and never changes the Director's own result.
 * @param parts Director parts.
 * @param turn The turn.
 * @param ruleAnalysis The RuleAnalyzer's pending reading.
 * @param flags The turn's flags.
 * @param brainSettled True once the brain's decision (or failure) is in.
 * @param onRulePlan The hook.
 * @param orders The turn's shared `ruleTurnOrders` reading (also used by the fallback).
 * @returns Nothing.
 */
function announceRulePlan(
  parts: DirectorParts,
  turn: DirectorTurn,
  ruleAnalysis: Promise<TurnAnalysis>,
  flags: TurnFlag[],
  brainSettled: () => boolean,
  onRulePlan: NonNullable<DirectorHooks["onRulePlan"]>,
  orders: (heard: TurnAnalysis) => Promise<RuleOrders>,
): void {
  const tA0 = parts.now();
  void ruleAnalysis
    .then(async (heard) => {
      if (brainSettled()) return;
      const rule = await ruleDirectorResult(parts, turn, heard, flags, { unplacedAskBack: true, orders: () => orders(heard) });
      if (brainSettled()) return;
      onRulePlan({
        plan: rule.plan,
        flags,
        events: [...flagEvents(flags), ...rule.events],
        director: { source: "fallback" },
        ...(rule.gateRapport !== undefined ? { gateRapport: rule.gateRapport } : {}),
        timings: ruleTimings(rule, 0, tA0, turn.t0),
      });
    })
    .catch(() => undefined); // the analyzer's failure surfaces on the Director's own path; a hook error is ignored
}

/**
 * Run the Director for one student turn.
 * @param parts Analyzer, policy, affect, optional brain + guard, clock.
 * @param turn State, utterance, analyzer context, case, flags, signal, t0.
 * @param hooks Optional observers (#218: `onRulePlan`, the rule plan while the brain is still deciding).
 * @returns Plan, guarded direction, events, `director` log block and timings.
 */
export async function runDirector(parts: DirectorParts, turn: DirectorTurn, hooks: DirectorHooks = {}): Promise<DirectorResult> {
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
    const rule = await ruleDirectorResult(parts, turn, await ruleAnalysis, flags, { unplacedAskBack: false });
    return {
      plan: rule.plan,
      flags,
      events: [...flagEv, ...(parts.brainMissing ? ["brain_fallback", "brain_error:no_brain"] : []), ...rule.events],
      ...(parts.brainMissing ? { director: { source: "fallback" as const } } : {}),
      ...(rule.gateRapport !== undefined ? { gateRapport: rule.gateRapport } : {}),
      timings: ruleTimings(rule, analyzeMs, tA0, turn.t0),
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
  let brainSettled = false;
  const decided = decideWithin(director, input, timeoutMs, turn.signal);
  /** Marks the brain as settled (#218: no rule plan is announced after that). */
  const settle = (): void => {
    brainSettled = true;
  };
  decided.then(settle, settle);
  // #218: the order matcher's reading is made once per turn and shared by the hook's rule plan and the fallback.
  let ordersOnce: Promise<RuleOrders> | undefined;
  /**
   * The turn's `ruleTurnOrders` result, read once.
   * @param heard The RuleAnalyzer's reading.
   * @returns The shared reading.
   */
  const sharedOrders = (heard: TurnAnalysis): Promise<RuleOrders> => (ordersOnce ??= ruleTurnOrders(parts, turn, heard));
  if (hooks.onRulePlan) announceRulePlan(parts, turn, ruleAnalysis, flags, () => brainSettled, hooks.onRulePlan, sharedOrders);
  try {
    decision = await decided;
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
      // T-LM13: region guard on the brain's orders, the matcher's orders when none of them holds.
      const matched =
        parts.orderSpeech === false ? { decision, events: [] } : withMatchedOrders(decision, turn.utterance, askBackOf(turn));
      const brainDecision = decision;
      decision = matched.decision;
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
        events: [...flagEv, ...parseEventsOf(brainDecision), ...matched.events, ...phase1.events, ...phase2.events],
        director: {
          source: "llm",
          brain: buildBrainLog(brainDecision, { directionKept: !!phase2.direction, endHonoured: !!phase2.plan.end }),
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
  const rule = await ruleDirectorResult(parts, turn, heard, flags, { unplacedAskBack: true, orders: () => sharedOrders(heard) });
  events.push(...rule.events);
  return {
    plan: rule.plan,
    flags,
    events,
    director: { source: "fallback" },
    ...(rule.gateRapport !== undefined ? { gateRapport: rule.gateRapport } : {}),
    timings: ruleTimings(rule, analyzeMs, tA0, turn.t0),
  };
}
