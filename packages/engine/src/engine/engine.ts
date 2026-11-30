/**
 * The real PatientEngine (T-CM2 S1.4a / S1.4d / S1.5b; brief §4.4, CONTRACTS §5).
 *
 * open / respond: Director step (rules, or brain + guard with rule fallback) → SpeakerContext (released wording
 * only) → Speaker → MarkupParser → clean deltas; or, with `externalSpeaker`, `speakerPrompt` and no text.
 * Every student turn runs the TurnFlagger (`flag:<kind>` events, a flagged turn releases nothing) and advances
 * `SessionState.gateRapport` from the RuleAnalyzer's acts (D-CM19, #31; rollback restores it with the whole state).
 * commit: advances stages only for what was heard (markers for our Speaker, heard-text matching for an external
 * one); unheard releases stay releasable. Single writer of SessionState; calls are sequential.
 */
import { randomUUID } from "node:crypto";
import {
  DEFAULT_BRAIN_TIMEOUT_MS,
  DEFAULT_SPEAKER_MODE,
  DEFAULT_SPEC_STRICTNESS,
  type AffectModel,
  type CommitResult,
  type DisclosurePolicy,
  type EngineConfig,
  type FactId,
  type AffectState,
  type FactStage,
  type IceId,
  type LlmClient,
  type MvpCaseFile,
  type MvpFact,
  type MvpPersona,
  type ParsedSentence,
  type PatientEngine,
  type PatientReply,
  type PersonaId,
  type PersonaProfile,
  type QuestionTopic,
  type ReplyResult,
  type SessionSnapshot,
  type SessionState,
  type Speaker,
  type SpeakerContext,
  type SpecStrictness,
  type SpeculationLog,
  type SpokenReport,
  type StageIntent,
  type TurnAnalysis,
  type TurnAnalyzer,
  type TurnLogLine,
  type TurnPlan,
  type Unit,
} from "@vip/shared";
import { AMBIENT_CUES, expressCue } from "../affect/expression.js";
import { inferStyle } from "../persona/presets.js";
import { buildCaseLexicon, effectiveFacts, getPersona } from "../director/caseView.js";
import { flagInfos, type TurnFlagger } from "../director/flags.js";
import { createDefaultFlagger } from "../director/fuzzyFlags.js";
import { buildActorMonitorView, checkActorText, type ActorMonitorView } from "../speaker/actorMonitor.js";
import { ANTI_REPEAT_MAX, mostRepeatedGrams } from "../slowbrain/antiRepeat.js";
import { SlowPlanKeeper } from "../slowbrain/keeper.js";
import { caseStems, caseWording } from "../slowbrain/memoryChecks.js";
import type { AffectTrailEntry, SlowBrainInput } from "../slowbrain/prompt.js";
import { SlowBrain } from "../slowbrain/slowBrain.js";
import { canaryLine, createCanary, withCanaryCut, withSystemLine } from "../speaker/canary.js";
import { askedNegatives } from "../speaker/askedNegatives.js";
import { DEFAULT_HISTORY_TURNS } from "./config.js";
import { buildSpeakerContext, plainSpeakerPrompt, speakerOrders, withoutOrders } from "./context.js";
import { challengedUntruth } from "./lieStance.js";
import { runDirector, type DirectorHooks, type DirectorParts, type DirectorResult } from "./director.js";
import type { ImagingMethod } from "../diagnostics/orderMatcher.js";
import { resolveMarked, resolveUnmarked, type HeardResolution } from "./heard.js";
import { emptyReply, startReply, type ReplyBase, type ReplyRun } from "./replyStream.js";
import { addressedFactIds, createSessionState, toSnapshot, wordingOf } from "./session.js";
import { normaliseForSpec, SpecBreaker, specDiff, startSpeculation, type SpeculativeSpeech } from "./speculate.js";
import type { AddressAwarePolicy, BrainGuard, EngineInternalDeps } from "./types.js";

/** #218: a speculation running for the current turn, handed to `reply()` for the verdict. */
interface TurnSpeculation {
  speech: SpeculativeSpeech;
  strictness: SpecStrictness;
}

/** #218: what `finishPlan` derived from a Director result (the state changes went into the given state). */
interface FinishedPlan {
  plan: TurnPlan;
  /** T-LM13: imaging methods the patient asks back for this turn (empty = none). */
  askBack: ImagingMethod[];
}

/** A reply that waits for its commit. */
interface Pending {
  plan: TurnPlan;
  run: ReplyRun;
  external: boolean;
  askedNegatives: string[];
  /** Reply-owned abort (linked to the caller's signal); aborted on commit / autocommit so a late Speaker stops. */
  abort: AbortController;
  /** Removes the abort listener from the caller's signal (a long-lived signal must not collect one per turn). */
  unlink: () => void;
}

/**
 * Thrown when `open()` / `respond()` is called while another `open()` / `respond()` is still running (before its
 * reply was returned): overlapping turns would break the transaction's rollback. CONTRACTS §5: calls are sequential.
 */
export class EngineBusyError extends Error {
  readonly code = "engine_busy";

  /**
   * @param method The method that was called while busy.
   */
  constructor(method: "open" | "respond") {
    super(
      `PatientEngine.${method}() called while another open()/respond() is still running; ` +
        "await the previous call first (CONTRACTS §5: calls are sequential)",
    );
    this.name = "EngineBusyError";
  }
}

/** Everything `create()` resolved for one session. */
export interface EngineParts {
  caseFile: MvpCaseFile;
  personaId: PersonaId;
  sessionId: string;
  config: EngineConfig;
  llm: LlmClient;
  deps: EngineInternalDeps;
  analyzer: TurnAnalyzer;
  policy: DisclosurePolicy;
  profile: PersonaProfile;
  affect: AffectModel;
  speaker: Speaker;
  /** Turn flagger (deps.flagger, else the keyword flagger). */
  flagger: TurnFlagger;
  brain?: DirectorParts["brain"];
  /** The session's canary marker (D-CM33 b, #49), in the actor and brain system prompts. */
  canary: string;
}

/**
 * @param policy Disclosure policy.
 * @returns True if it exposes `addressedFacts` (RuleDisclosurePolicy does).
 */
function isAddressAware(policy: DisclosurePolicy): policy is DisclosurePolicy & AddressAwarePolicy {
  return typeof (policy as Partial<AddressAwarePolicy>).addressedFacts === "function";
}

/**
 * Finish a pending reply's run: abort its Speaker and drop the listener on the caller's signal.
 * @param p The pending reply (already removed from the map).
 * @returns Nothing.
 */
function release(p: Pending): void {
  p.abort.abort();
  p.unlink();
}

/**
 * T-LM13: the imaging methods the patient asks back for this turn (orders without a body part), each once.
 * @param orders The turn's speaker orders.
 * @returns E.g. `["xray"]`; empty without an ask-back.
 */
export function askBackMethodsOf(orders: SpeakerContext["orders"]): ImagingMethod[] {
  const out: ImagingMethod[] = [];
  for (const o of orders ?? []) {
    if (o.needsRegion && (o.method === "xray" || o.method === "mri") && !out.includes(o.method)) out.push(o.method);
  }
  return out;
}

/**
 * What the plan-finishing steps need besides the Director's result (#218: the engine, its speculation and
 * `scripts/spec-agreement.ts` run the same steps).
 */
export interface TurnPlanEnv {
  profile: PersonaProfile;
  policy: DisclosurePolicy;
  /** The persona's effective facts (addressed facts when the policy is not address-aware). */
  facts: readonly MvpFact[];
  /** `EngineConfig.orderSpeech`; `false` = the kill switch (#135). */
  orderSpeech?: boolean;
  /** #157: the last turn that showed an ambient cue; undefined = none. */
  ambientCueTurn: number | undefined;
}

/**
 * The turn's plan from a Director result: orders kill switch (#135) and the cue step (#95 / #157). Reads `state.affect`
 * (the affect after the last turn), writes nothing.
 * @param result The Director's plan and guarded direction.
 * @param state The state before this turn's writes.
 * @param turn This turn.
 * @param env Profile, kill switch, cue cooldown.
 * @returns The plan the Speaker gets.
 */
export function cuedPlan(
  result: Pick<DirectorResult, "plan" | "direction">,
  state: Readonly<SessionState>,
  turn: number,
  env: TurnPlanEnv,
): TurnPlan {
  // #135: with the kill switch (`config.orderSpeech === false`) the plan carries no orders, so the patient does
  // not ask back or acknowledge a test that nobody places.
  const directed = env.orderSpeech === false ? withoutOrders(result.plan) : result.plan;
  const { profile } = env;
  // #95: a positive / reactive Anam cue when no negative feeling is on (expression.ts); dimensions unchanged.
  // #157: "no negative feeling" = at the persona's fixed baseline, none rose since the last turn; ambient cooldown.
  return {
    ...directed,
    affect: expressCue(directed.affect, {
      acts: directed.analysis.acts,
      intent: result.direction?.intent,
      rapport: directed.rapport,
      style: profile.style ?? inferStyle(profile.baselineAffect, profile.timing.minEndpointingMs),
      baseline: profile.baselineAffect,
      previous: state.affect, // the affect after the last turn
      turnsSinceAmbientCue: env.ambientCueTurn === undefined ? undefined : turn - env.ambientCueTurn,
    }),
  };
}

/**
 * Write a turn's plan into a state (the engine's, or a copy for the speculation, #218): gate rapport (#31, rule acts
 * only), addressed facts, capped facts (#181), rapport and affect.
 * @param plan The turn's plan (after `cuedPlan`).
 * @param gateRapport `DirectorResult.gateRapport`, if any.
 * @param state The state to write into.
 * @param turn This turn.
 * @param env Policy and facts.
 * @returns Nothing.
 */
export function writePlanState(plan: TurnPlan, gateRapport: Unit | undefined, state: SessionState, turn: number, env: TurnPlanEnv): void {
  if (gateRapport !== undefined) state.gateRapport = gateRapport;
  // Addressed facts: after the plan, so the policy sees earlier turns only.
  const ids = isAddressAware(env.policy) ? env.policy.addressedFacts(plan.analysis) : addressedFactIds(env.facts, plan.analysis);
  for (const id of ids) {
    const fs = state.facts[id];
    if (fs && !fs.addressedTurns.includes(turn)) fs.addressedTurns.push(turn);
  }
  // #181: the facts the per-turn cap dropped are carried by the next turn (rolled back with the turn's transaction).
  for (const id of plan.capped ?? []) {
    const fs = state.facts[id];
    if (fs) fs.cappedAtTurn = turn;
  }
  state.rapport = plan.rapport;
  state.affect = { ...plan.affect };
}

/**
 * `resolveMarked` for a reply's run; if the markup parser throws on `sentences()`, the reply counts as heard-nothing
 * (every release unheard and releasable again), so commit() / autocommit never throw out of respond() outside its
 * transaction. The stream's `done` already reports `speaker_error` when the parser failed during the stream.
 * @param plan The turn's plan.
 * @param run The reply's run.
 * @param spoken Heard text and interruption flag.
 * @returns Heard facts / ICE and events.
 */
function resolveMarkedSafely(plan: TurnPlan, run: ReplyRun, spoken: SpokenReport): HeardResolution {
  let sentences: ParsedSentence[];
  try {
    sentences = run.sentences();
  } catch {
    return { facts: new Set(), ice: new Set(), events: [] };
  }
  return resolveMarked(plan, sentences, spoken, run.completed());
}

/** One encounter with one persona. */
export class RealPatientEngine implements PatientEngine {
  readonly sessionId: string;
  readonly profile: PersonaProfile;
  private readonly persona: MvpPersona;
  private readonly facts: MvpFact[];
  private readonly factMap: Map<FactId, MvpFact>;
  private readonly caseLexicon: Partial<Record<QuestionTopic, string[]>>;
  private readonly state: SessionState;
  private readonly pending = new Map<string, Pending>();
  private previousTopics: QuestionTopic[] = [];
  /** #135: the last turn whose plan held an X-ray / MRI order without a body part (the patient asked back); 0 = none. */
  private askBackTurn = 0;
  /** T-LM13: the imaging methods of that ask-back (a bare body part on the next turn completes them). */
  private askBackMethods: ImagingMethod[] = [];
  /** #157: the last turn that showed an ambient cue (warm / happy / curious); undefined = none (cue cooldown). */
  private ambientCueTurn: number | undefined;
  /** True while open()/respond() runs (until its reply is returned or rolled back); see EngineBusyError. */
  private busy = false;
  private readonly historyTurns: number;
  private readonly monitor: ActorMonitorView;
  /** #105: the slow brain (undefined = off, the default) and what the engine keeps of its plans. */
  private readonly slow: SlowBrain | undefined;
  private readonly slowKeeper: SlowPlanKeeper;
  /** #105: rapport and affect after each turn, for the slow brain's input (last entry per turn). */
  private readonly trail: AffectTrailEntry[] = [];
  /** #105: scripted student turns (text runner), so no slow call starts that no later turn can use. */
  private plannedTurns: number | undefined;
  /** #218: turns speculation off for the session when it rarely hits. */
  private readonly specBreaker = new SpecBreaker();

  /** @param parts Case, persona, config and the resolved per-session parts. */
  constructor(private readonly parts: EngineParts) {
    this.sessionId = parts.sessionId;
    this.profile = parts.profile;
    this.persona = getPersona(parts.caseFile, parts.personaId);
    this.facts = effectiveFacts(parts.caseFile, parts.personaId);
    this.factMap = new Map(this.facts.map((f) => [f.id, f]));
    this.caseLexicon = buildCaseLexicon(parts.caseFile, parts.personaId);
    this.historyTurns = parts.config.historyTurns ?? DEFAULT_HISTORY_TURNS;
    this.monitor = buildActorMonitorView(parts.caseFile, parts.personaId);
    const sb = parts.config.slowBrain;
    this.slow = sb?.enabled
      ? new SlowBrain({
          llm: parts.llm,
          model: sb.model,
          reasoning: sb.reasoning,
          timeoutMs: sb.timeoutMs,
          now: parts.deps.now,
          cacheKey: `vip:${parts.caseFile.caseId}:${parts.personaId}:slow`,
        })
      : undefined;
    // #159: memory checks: grounding in heard patient lines, case wording, social history (memoryChecks.ts).
    this.slowKeeper = new SlowPlanKeeper(sb?.every ?? 3, {
      leaks: (text) => this.leakCheck(text),
      patientLines: () => this.state.history.filter((t) => t.role === "patient").map((t) => t.text),
      caseStems: this.slow ? caseStems(caseWording(parts.caseFile, parts.personaId)) : [],
    });
    this.state = createSessionState({
      sessionId: parts.sessionId,
      caseId: parts.caseFile.caseId,
      persona: this.persona,
      facts: this.facts,
      profile: parts.profile,
    });
  }

  /** @returns Case id. */
  get caseId(): string {
    return this.parts.caseFile.caseId;
  }

  /** @returns Persona id. */
  get personaId(): PersonaId {
    return this.persona.id;
  }

  /**
   * Turn 0: opener + spontaneous facts / ICE via the policy (no analyzer, no brain).
   * @param signal Aborts the Speaker.
   * @returns The opener in flight.
   */
  async open(signal?: AbortSignal): Promise<PatientReply> {
    const { deps, policy, affect } = this.parts;
    const now = deps.now;
    const t0 = now();
    if (this.busy) throw new EngineBusyError("open");
    return this.transaction(() => {
      const analysis: TurnAnalysis = { topics: [], acts: [], source: "rules", ms: 0 };
      const planned = policy.plan(this.state, analysis, this.state.rapport);
      const after = affect.onReleases(
        { rapport: this.state.rapport, affect: this.state.affect },
        planned.releases,
        planned.iceReleases,
      );
      const plan: TurnPlan = { ...planned, rapport: after.rapport, affect: after.affect };
      const tPlan = now() - t0;
      this.applyAffect(plan);
      return this.reply(plan, undefined, signal, t0, {
        analyzeMs: 0,
        planMs: tPlan,
        brainMs: 0,
        guardMs: tPlan,
        marks: { brainEnd: 0, guardEnd: tPlan },
        events: [],
      });
    });
  }

  /**
   * One student turn (brief §4.4).
   * @param studentText Final transcript or typed text.
   * @param opts signal aborts the brain and the Speaker; studentInterrupted feeds the affect model.
   * @returns The reply in flight.
   */
  async respond(
    studentText: string,
    opts: { signal?: AbortSignal; studentInterrupted?: boolean } = {},
  ): Promise<PatientReply> {
    const now = this.parts.deps.now;
    const t0 = now();
    if (this.busy) throw new EngineBusyError("respond");
    this.busy = true; // from here: the transaction clears it once the reply is returned or rolled back
    let events: string[];
    try {
      events = this.autocommit();
    } catch (err) {
      this.busy = false;
      throw err;
    }
    return this.transaction(async () => {
      this.state.turn += 1;
      const turn = this.state.turn;
      const slowEvents = this.collectSlow(turn);
      const lastPatient = [...this.state.history].reverse().find((t) => t.role === "patient");
      this.state.history.push({ role: "student", text: studentText, turn });
      // #218: with the speculative speaker, the rule plan starts a Speaker call while the brain decides (held inside).
      const spec = this.specSettings();
      let speculation: SpeculativeSpeech | undefined;
      let directed = false;
      const hooks: DirectorHooks = spec
        ? {
            onRulePlan: (rule) => {
              if (directed || speculation) return;
              speculation = this.speculate(rule, studentText, opts.signal, t0, spec.strictness);
            },
          }
        : {};
      try {
        const result: DirectorResult = await this.runDirectorFor(studentText, lastPatient?.text, opts, t0, this.slowKeeper.active(turn)?.moodTarget, hooks);
        directed = true;
        const { plan, askBack } = this.finishPlan(result, this.state, turn);
        if (AMBIENT_CUES.has(plan.affect.label)) this.ambientCueTurn = turn;
        if (askBack.length) {
          this.askBackTurn = turn;
          this.askBackMethods = askBack;
        }
        this.previousTopics = [...plan.analysis.topics];
        this.pushTrail(plan, result.direction?.intent);
        const challenged = challengedUntruth(this.factMap, this.state, plan, studentText); // before the context, same state
        const reply = this.reply(
          plan,
          studentText,
          opts.signal,
          t0,
          {
            ...result.timings,
            events: [...events, ...slowEvents.events, ...result.events],
            ...(result.director || slowEvents.block ? { director: { ...result.director, ...(slowEvents.block ? { slowBrain: slowEvents.block } : {}) } } : {}),
            ...(result.flags.length ? { flags: flagInfos(result.flags) } : {}),
          },
          result.direction,
          speculation && spec ? { speech: speculation, strictness: spec.strictness } : undefined,
        );
        this.recordChallenge(challenged, turn);
        return reply;
      } finally {
        directed = true; // a rule plan announced from here on starts nothing
        speculation?.drop(); // no-op once adopted; a turn that threw or missed never speaks it
      }
    });
  }

  /**
   * #218: whether this turn may speculate, and with which predicate.
   * @returns The strictness, or undefined when the switch is off, the brain is not in use, the Speaker has no
   *   fingerprint, the speaker is external, or the session's breaker turned speculation off.
   */
  private specSettings(): { strictness: SpecStrictness } | undefined {
    const { config, brain, speaker } = this.parts;
    const cfg = config.speculativeSpeaker;
    if (!cfg?.enabled || config.director !== "llm" || !brain || config.externalSpeaker === true) return undefined;
    if (typeof speaker.fingerprint !== "function" || !this.specBreaker.open) return undefined;
    return { strictness: cfg.strictness ?? DEFAULT_SPEC_STRICTNESS };
  }

  /**
   * #218: start the Speaker on the rule Director's plan, on a copy of the state (the engine's state is not touched):
   * the same `finishPlan` and `contextFor` steps as the final plan takes, so equal plans give equal requests.
   * @param rule The rule Director's result (`onRulePlan`).
   * @param studentText Student utterance.
   * @param signal The turn's signal.
   * @param t0 `now()` when respond() was called.
   * @param strictness Predicate strictness.
   * @returns The running speculation, or undefined (no fingerprint, or building the context threw).
   */
  private speculate(
    rule: DirectorResult,
    studentText: string,
    signal: AbortSignal | undefined,
    t0: number,
    strictness: SpecStrictness,
  ): SpeculativeSpeech | undefined {
    try {
      const state = structuredClone(this.state);
      const { plan } = this.finishPlan(rule, state, state.turn);
      const ctx = this.contextFor(plan, studentText, rule.direction, state);
      return startSpeculation({ speaker: this.parts.speaker, ctx, strictness, ...(signal ? { signal } : {}), now: this.parts.deps.now, t0 });
    } catch {
      return undefined; // no speculation; the turn runs as without the switch
    }
  }

  /**
   * The turn's plan from a Director result (`cuedPlan`), and its state changes written into `state` (the engine's
   * state, or a copy for the speculation, #218; `writePlanState`). Engine fields (cue cooldown, ask-back, topics,
   * trail) are left to the caller.
   * @param result The Director's result.
   * @param state The state to write into.
   * @param turn This turn.
   * @returns The plan and the ask-back methods.
   */
  private finishPlan(result: DirectorResult, state: SessionState, turn: number): FinishedPlan {
    const env = this.planEnv();
    const plan = cuedPlan(result, state, turn, env);
    writePlanState(plan, result.gateRapport, state, turn, env);
    return { plan, askBack: askBackMethodsOf(speakerOrders(plan)) };
  }

  /**
   * @returns The plan-finishing inputs of this session (`cuedPlan`, `writePlanState`).
   */
  private planEnv(): TurnPlanEnv {
    return {
      profile: this.profile,
      policy: this.parts.policy,
      facts: this.facts,
      ...(this.parts.config.orderSpeech === false ? { orderSpeech: false } : {}),
      ambientCueTurn: this.ambientCueTurn,
    };
  }

  /**
   * Run one turn's state changes all-or-nothing: if anything throws before the reply is registered (Director,
   * context, parser, TTS instructions, speaker prompt), state, `previousTopics` and the pending map are restored,
   * so a retry neither skips a turn nor autocommits a reply the student never got. Marks the engine busy until the
   * reply is returned or rolled back (re-entrant calls throw EngineBusyError).
   * @param body The turn; mutates the state and ends by calling `reply()`.
   * @returns The body's reply.
   */
  private async transaction(body: () => PatientReply | Promise<PatientReply>): Promise<PatientReply> {
    this.busy = true;
    const backup = structuredClone(this.state);
    const topics = [...this.previousTopics];
    const askBackTurn = this.askBackTurn;
    const askBackMethods = this.askBackMethods;
    const ambientCueTurn = this.ambientCueTurn;
    const pendingBefore = new Set(this.pending.keys());
    try {
      return await body();
    } catch (err) {
      Object.assign(this.state, backup);
      this.previousTopics = topics;
      this.askBackTurn = askBackTurn;
      this.askBackMethods = askBackMethods;
      this.ambientCueTurn = ambientCueTurn;
      for (const [id, p] of [...this.pending]) {
        if (pendingBefore.has(id)) continue;
        this.pending.delete(id);
        release(p);
      }
      throw err;
    } finally {
      this.busy = false;
    }
  }

  /**
   * Run the Director step for the current turn.
   * @param studentText Student utterance.
   * @param lastPatientText Last patient line as heard, if any.
   * @param opts Signal and studentInterrupted.
   * @param t0 `now()` when respond() was called.
   * @param moodTarget #105: the active slow-brain plan's mood target, if any.
   * @param hooks #218: Director observers (`onRulePlan` for the speculative speaker).
   * @returns The Director's result.
   */
  private runDirectorFor(
    studentText: string,
    lastPatientText: string | undefined,
    opts: { signal?: AbortSignal; studentInterrupted?: boolean },
    t0: number,
    moodTarget?: NonNullable<ReturnType<SlowPlanKeeper["active"]>>["moodTarget"],
    hooks: DirectorHooks = {},
  ): Promise<DirectorResult> {
    return runDirector(this.directorParts(), {
      state: this.state,
      utterance: studentText,
      analyzerContext: {
        previousTopics: [...this.previousTopics],
        caseLexicon: this.caseLexicon,
        pertinentNegatives: this.parts.caseFile.medical.pertinentNegatives,
        ...(lastPatientText !== undefined ? { lastPatientText } : {}),
      },
      caseFile: this.parts.caseFile,
      personaId: this.persona.id,
      studentInterrupted: opts.studentInterrupted ?? false,
      historyTurns: this.historyTurns,
      ...(opts.signal ? { signal: opts.signal } : {}),
      t0,
      ...(this.askBackTurn > 0 && this.askBackTurn === this.state.turn - 1
        ? { askBackPending: true, askBackMethods: [...this.askBackMethods] }
        : {}),
      ...(moodTarget ? { moodTarget } : {}),
    }, hooks);
  }

  /**
   * Report what was heard (brief §4.4 commit; CONTRACTS §5 0.1.3 for the external speaker).
   * @param replyId Reply to commit.
   * @param spoken Heard text and interruption flag.
   * @returns Revealed / unheard items and commit events; an empty result for unknown ids.
   */
  commit(replyId: string, spoken: SpokenReport): CommitResult {
    const p = this.pending.get(replyId);
    if (!p) return { revealed: [], iceRevealed: [], unheard: [] };
    this.pending.delete(replyId);
    release(p); // a Speaker still streaming stops here; completed() stays false for it
    const { plan } = p;
    const released = new Set<string>(plan.releases.map((r) => r.id));
    const heard = p.external
      ? resolveUnmarked(
          plan,
          spoken,
          this.factMap,
          this.persona.ice,
          this.facts.filter((f) => this.state.facts[f.id]?.stage === "hidden" && !released.has(f.id)),
          p.askedNegatives,
        )
      : resolveMarkedSafely(plan, p.run, spoken);
    const result: CommitResult = { revealed: [], iceRevealed: [], unheard: [] };
    for (const r of plan.releases) {
      if (!heard.facts.has(r.id)) {
        result.unheard.push(r.id);
        continue;
      }
      const prev = this.state.facts[r.id] ?? { stage: "hidden", addressedTurns: [] };
      const fact = this.factMap.get(r.id);
      const contradiction = fact?.untruth?.kind === "contradiction" && r.toStage === "untruth";
      this.state.facts[r.id] = {
        ...prev,
        stage: r.toStage,
        spokenAtTurn: plan.turn,
        ...(contradiction ? { contradictionIndex: 0 } : {}),
      };
      result.revealed.push({ id: r.id, stage: r.toStage });
    }
    for (const r of plan.iceReleases) {
      if (!heard.ice.has(r.id)) {
        result.unheard.push(r.id);
        continue;
      }
      this.state.ice[r.id] = { released: true, spokenAtTurn: plan.turn };
      result.iceRevealed.push(r.id as IceId);
    }
    // Trimmed: the canary cut forwards a sentence with its trailing space, so a cut or aborted last sentence would
    // otherwise leave one in the history (#49).
    const text = (spoken.interrupted || spoken.heardText ? spoken.heardText : p.run.clean()).trim();
    this.state.history.push({
      role: "patient",
      text,
      turn: plan.turn,
      ...(spoken.interrupted ? { interrupted: true } : {}),
    });
    if (plan.end) this.state.ended = true;
    const slowStart = this.startSlow(plan.turn);
    // T-CM22 actor-text monitor on what was heard, against the stages after this commit; both sources may emit
    // `leak_suspect:<id>`, so the merged list is deduplicated (CONTRACTS §3 0.2.7).
    const stages: Record<string, FactStage> = {};
    for (const [id, fs] of Object.entries(this.state.facts)) stages[id] = fs.stage;
    const events = [...new Set([...heard.events, ...checkActorText(text, this.monitor, { released: stages, askedNegatives: p.askedNegatives }), ...slowStart])];
    return events.length ? { ...result, events } : result;
  }

  /** @returns Read-only copy of the state. */
  snapshot(): SessionSnapshot {
    return toSnapshot(this.state);
  }

  /**
   * Commit every uncommitted reply as fully heard (CONTRACTS §5 single-writer rule): what was forwarded so far counts
   * as heard (the canary cut forwards whole sentences, so a sentence still held back is not, #49); a Speaker still
   * streaming is aborted, and releases it never produced stay releasable.
   * @returns `["autocommit"]` if something was committed, else `[]`.
   */
  private autocommit(): string[] {
    if (this.pending.size === 0) return [];
    for (const [id, p] of [...this.pending]) this.commit(id, { heardText: p.run.clean(), interrupted: false });
    return ["autocommit"];
  }

  /**
   * Count a challenge of a heard, uncaught untruth (#84) after this turn's SpeakerContext was built, so the stance
   * level reads the earlier challenges only. Rolled back with the turn's transaction.
   * @param id The untruth challenged this turn (`challengedUntruth`), if any.
   * @param turn This turn (`FactState.challengedAtTurn`, #104 D-CM70).
   * @returns Nothing.
   */
  private recordChallenge(id: FactId | undefined, turn: number): void {
    const fs = id ? this.state.facts[id] : undefined;
    if (!fs) return;
    fs.challengeCount = (fs.challengeCount ?? 0) + 1;
    fs.challengedAtTurn = turn;
  }

  /**
   * Write the turn's final rapport and affect into the state. `gateRapport` (#31) is not written here: the Director
   * advances it from the RuleAnalyzer's acts before planning (so this turn's gates read it) and `respond()` stores
   * the value from the Director's result.
   * @param plan Plan with rapport/affect after both affect steps.
   * @param intent #159: the fast brain's stage intent of the turn (kept direction), for the slow brain's trail.
   * @returns Nothing.
   */
  private applyAffect(plan: TurnPlan, intent?: StageIntent): void {
    this.state.rapport = plan.rapport;
    this.state.affect = { ...plan.affect };
    this.pushTrail(plan, intent);
  }

  /**
   * #105: rapport and affect of the turn for the slow brain's trail (last entry per turn). Nothing when it is off.
   * @param plan Plan with rapport/affect after both affect steps.
   * @param intent #159: the fast brain's stage intent of the turn (kept direction).
   * @returns Nothing.
   */
  private pushTrail(plan: TurnPlan, intent?: StageIntent): void {
    if (this.slow) {
      if (this.trail.at(-1)?.turn === plan.turn) this.trail.pop();
      this.trail.push({
        turn: plan.turn,
        rapport: plan.rapport,
        affect: { ...plan.affect },
        acts: [...plan.analysis.acts],
        ...(intent ? { intent } : {}),
      });
    }
  }

  /**
   * #105: take a finished slow-brain call (text runner: only one that started at or before turn - 2, the 1-turn lag)
   * and report the plan in force. Costs nothing when the slow brain is off.
   * @param turn The turn that is starting.
   * @returns Turn events (`slow_brain_plan` / `_error` / `_dropped` / `_applied`) and the `director.slowBrain` log block.
   */
  private collectSlow(turn: number): { events: string[]; block?: NonNullable<NonNullable<TurnLogLine["director"]>["slowBrain"]> } {
    if (!this.slow) return { events: [] };
    const lag = this.parts.config.slowBrain?.lockstep ? turn - 2 : Infinity;
    const result = this.slow.take(lag);
    const events = result ? this.slowKeeper.ingest(result, turn).events : [];
    const applied = this.slowKeeper.applied(turn);
    return { events: [...events, ...applied.events], ...(applied.block ? { block: applied.block } : {}) };
  }

  /**
   * #105: start a slow-brain call after a committed turn when it is due (every N-th turn, not the opener, not at the end).
   * Never throws: the commit must not fail because of it.
   * @param turn The committed turn.
   * @returns Events for the committed turn's log line (`slow_brain_start:<model>`, `slow_brain_skip:busy`, or
   *   `slow_brain_skip:end` when lockstep and the script has no turn t+2 to use the plan).
   */
  private startSlow(turn: number): string[] {
    const cfg = this.parts.config.slowBrain;
    if (!this.slow || !cfg || turn < 1 || turn % cfg.every !== 0 || this.state.ended) return [];
    if (cfg.lockstep && this.plannedTurns !== undefined && turn + 2 > this.plannedTurns) return ["slow_brain_skip:end"];
    try {
      return this.slow.start(this.slowInput(turn)) ? [`slow_brain_start:${cfg.model}`] : ["slow_brain_skip:busy"];
    } catch {
      return ["slow_brain_error:input"];
    }
  }

  /**
   * #105: what the slow brain may see: the heard dialogue, the wording of facts already said, the affect trail, its
   * improvised details and previous plan. Never hidden facts, stages, truths or the case. #159 (D-CM61): no ICE ids
   * (they name topics); adds the persona's behaviour fields, its normal mood (the trail is shown relative to it) and,
   * per trail turn, the student's acts and the fast brain's intent.
   * @param turn The committed turn.
   * @returns The call's input.
   */
  private slowInput(turn: number): SlowBrainInput {
    const saidFacts: string[] = [];
    for (const [id, fs] of Object.entries(this.state.facts)) {
      const fact = this.factMap.get(id as FactId);
      if (fact && fs.stage !== "hidden") saidFacts.push(wordingOf(fact, fs.stage, fs.contradictionIndex));
    }
    const previous = this.slowKeeper.latest();
    return {
      turn,
      person: { name: this.persona.person.name, age: this.persona.person.age, biography: this.persona.person.biography, mood: this.persona.mood },
      behaviour: {
        style: this.persona.personality.behaviour.style,
        verbosity: this.persona.personality.behaviour.verbosity,
        disclosure: this.persona.personality.behaviour.disclosurePolicy,
      },
      normal: { ...pickDims(this.profile.baselineAffect), rapport: this.profile.baselineRapport },
      history: this.state.history.map((t) => ({ ...t })),
      saidFacts,
      trail: this.trail.map((e) => ({ ...e, ...(e.acts ? { acts: [...e.acts] } : {}) })),
      improvised: this.slowKeeper.improvisedPairs(),
      ...(previous ? { previous } : {}),
    };
  }

  /**
   * #105: the actor-text monitor on slow-brain text (a note or detail that names a hidden fact, diagnosis or banned term).
   * @param text Text to check.
   * @returns Monitor events (empty = clean).
   */
  private leakCheck(text: string): string[] {
    const stages: Record<string, FactStage> = {};
    for (const [id, fs] of Object.entries(this.state.facts)) stages[id] = fs.stage;
    return checkActorText(text, this.monitor, { released: stages });
  }

  /**
   * #105: lets the text scenario runner wait for the slow call started after turn t before turn t+2 (`lockstep` only).
   * @param opts `all`: wait for any pending call (session end), so its usage is metered.
   * @returns Resolves when the call the next turn would use has finished; at once otherwise.
   */
  async settleSlowBrain(opts?: { all?: boolean }): Promise<void> {
    if (!this.slow || !this.parts.config.slowBrain?.lockstep) return;
    await this.slow.settle(opts?.all ? Infinity : this.state.turn - 1);
  }

  /**
   * #105: the text runner's script length (see `PatientEngine.expectTurns`).
   * @param n Number of scripted student turns.
   */
  expectTurns(n: number): void {
    this.plannedTurns = n;
  }

  /**
   * The Director's parts for this session.
   * @returns Analyzer, policy, affect, flagger, brain (llm mode) and clock.
   */
  private directorParts(): DirectorParts {
    const { analyzer, policy, affect, brain, config, deps, flagger } = this.parts;
    const llmMode = config.director === "llm";
    return {
      analyzer,
      policy,
      affect,
      flagger,
      ...(llmMode && brain ? { brain } : {}),
      ...(llmMode && !brain ? { brainMissing: true } : {}),
      ...(config.orderSpeech === false ? { orderSpeech: false } : {}), // T-LM13: kill switch, no matcher at all
      now: deps.now,
    };
  }

  /**
   * #105: the per-turn extras of the speaker context: the plan's note, improvised memory, and with `speakerAntiRepeat`
   * the avoid list (the patient's most repeated 3/4-grams, at most 8; #159: the slow brain no longer adds phrases).
   * Empty with both features off.
   * @param turn The turn.
   * @param state The state the context is built from (the engine's, or the speculation's copy, #218).
   * @returns Fields for `buildSpeakerContext`.
   */
  private slowExtras(turn: number, state: SessionState): { memory?: string[]; slowNote?: string; avoidPhrases?: string[] } {
    const active = this.slowKeeper.active(turn);
    const avoid = this.parts.config.speakerAntiRepeat ? mostRepeatedGrams(state.history) : [];
    const unique = [...new Set(avoid)].slice(0, ANTI_REPEAT_MAX);
    const memory = this.slowKeeper.memory();
    return {
      ...(memory.length ? { memory } : {}),
      ...(active?.note ? { slowNote: active.note } : {}),
      ...(unique.length ? { avoidPhrases: unique } : {}),
    };
  }

  /**
   * The SpeakerContext of a plan, built from a state (the engine's, or the speculation's copy, #218).
   * @param plan The turn's plan.
   * @param studentUtterance Student text (undefined on the opener).
   * @param direction Guarded stage direction, if any.
   * @param state The state (stages = what was heard so far).
   * @returns The context.
   */
  private contextFor(
    plan: TurnPlan,
    studentUtterance: string | undefined,
    direction: SpeakerContext["direction"] | undefined,
    state: SessionState,
  ): SpeakerContext {
    return buildSpeakerContext({
      persona: this.persona,
      profile: this.parts.profile,
      facts: this.factMap,
      negatives: this.parts.caseFile.medical.pertinentNegatives,
      state,
      plan,
      ...(studentUtterance !== undefined ? { studentUtterance } : {}),
      historyTurns: this.historyTurns,
      ...(direction ? { direction } : {}),
      canary: this.parts.canary,
      ...this.slowExtras(plan.turn, state),
    });
  }

  /**
   * #218: the verdict on a speculation. Equal fingerprints (both contexts normalised) and a usable call → keep it: the
   * reply streams the speculated items. Otherwise drop it (its text is never read) and use the Speaker as usual. The
   * breaker outcome is returned, not recorded: the caller records it once the reply is registered (a turn that throws
   * after the verdict is rolled back and must not count). Never throws.
   * @param spec The turn's speculation.
   * @param ctx The final context.
   * @param replySignal The reply's abort signal.
   * @returns The Speaker for the reply, the turn events, the log block and the breaker outcome (`hit`; undefined = does
   *   not count).
   */
  private judgeSpeculation(
    spec: TurnSpeculation,
    ctx: SpeakerContext,
    replySignal: AbortSignal,
  ): { speaker: Speaker; events: string[]; log: SpeculationLog; hit?: boolean } {
    const { speech, strictness } = spec;
    const finalCtx = normaliseForSpec(ctx, strictness);
    let equal = false;
    try {
      equal = this.parts.speaker.fingerprint?.(finalCtx) === speech.fingerprint;
    } catch {
      equal = false;
    }
    /** The breaker events of recording this outcome (`spec_off:low_hit_rate` when it would trip). */
    const offEvents = (hit: boolean): string[] => (this.specBreaker.wouldTrip(hit) ? ["spec_off:low_hit_rate"] : []);
    if (equal && speech.adoptable()) {
      // The actor does not see a neutral direction the predicate ignored (it speaks the speculated request).
      const ignored = finalCtx !== ctx && ctx.direction !== undefined;
      return {
        speaker: speech.adopt(replySignal),
        events: ["spec_kept", ...offEvents(true)],
        log: { outcome: "kept", strictness, ...(ignored ? { directionIgnored: true as const } : {}) },
        hit: true,
      };
    }
    const state = speech.state;
    speech.drop();
    const diff = equal ? undefined : specDiff(speech.ctx, finalCtx);
    if (state === "aborted" || state === "error") {
      // A failed call whose request also differed would have missed anyway: a miss for the breaker, diff logged.
      return diff
        ? { speaker: this.parts.speaker, events: offEvents(false), log: { outcome: state, strictness, diff }, hit: false }
        : { speaker: this.parts.speaker, events: [], log: { outcome: state, strictness } };
    }
    return {
      speaker: this.parts.speaker,
      events: ["spec_mismatch", ...offEvents(false)],
      log: { outcome: "mismatch", strictness, diff: diff ?? ["other"] },
      hit: false,
    };
  }

  /**
   * #218: the reply result with the speculation block and marks; a dropped call's tokens if it has already ended (no
   * wait: the Encounter gives `done` only a short time). Never rejects.
   * @param result The reply's result.
   * @param speech The turn's speculation.
   * @param log The verdict's log block.
   * @returns The result with `speculation` and the `spec*` marks.
   */
  private withSpeculation(result: ReplyResult, speech: SpeculativeSpeech, log: SpeculationLog): ReplyResult {
    try {
      const wasted = log.outcome === "kept" ? undefined : speech.endedUsage();
      return {
        ...result,
        speculation: { ...log, ...(wasted ? { wasted } : {}) },
        timings: { ...result.timings, marks: { ...result.timings.marks, ...speech.timings() } },
      };
    } catch {
      return { ...result, speculation: log };
    }
  }

  /**
   * Build the SpeakerContext, start the Speaker (or render the external prompt), register the pending reply.
   * @param plan The turn's plan.
   * @param studentUtterance Student text (undefined on the opener).
   * @param signal Abort signal of the turn.
   * @param t0 `now()` when open()/respond() was called.
   * @param base Timings, events and director block so far.
   * @param direction Guarded stage direction, if any.
   * @param spec #218: the turn's speculation, if one runs; the verdict happens here, right before the Speaker starts.
   * @returns The reply in flight.
   */
  private reply(
    plan: TurnPlan,
    studentUtterance: string | undefined,
    signal: AbortSignal | undefined,
    t0: number,
    base: ReplyBase,
    direction?: SpeakerContext["direction"],
    spec?: TurnSpeculation,
  ): PatientReply {
    const { deps, profile, config } = this.parts;
    const ctx = this.contextFor(plan, studentUtterance, direction, this.state);
    const replyId = `${this.sessionId}-r${plan.turn}`;
    const external = config.externalSpeaker === true;
    // Everything that can throw comes before the Speaker starts and before the reply is registered.
    const tts = {
      voice: profile.voice.ttsVoice,
      instructions: deps.voiceStyler.instructions(profile.voice, plan.affect),
      speed: deps.voiceStyler.speed?.(profile.voice, plan.affect) ?? profile.voice.speed, // #75: speed follows affect
    };
    // #75 step 6: the speech-to-speech model gets the same affect-driven delivery wording as the cascade's TTS.
    const speakerPrompt = external ? `${(deps.renderSpeakerPrompt ?? plainSpeakerPrompt)(ctx)}\n\nHow you sound this turn: ${tts.instructions}` : undefined;
    // Canary cut on the reply stream (D-CM33 b, #49): a sentence holding the marker never reaches the transport.
    const parser = external ? undefined : withCanaryCut(deps.markupParser(profile.voice.allowedTags), this.parts.canary);
    const abort = new AbortController();
    /** Forward the caller's abort to the reply. */
    const onAbort = (): void => abort.abort(signal?.reason);
    if (signal?.aborted) abort.abort(signal.reason);
    else signal?.addEventListener("abort", onAbort, { once: true });
    const unlink = (): void => signal?.removeEventListener("abort", onAbort);
    const asked = askedNegatives(ctx);
    // #218: the verdict comes right before the Speaker starts. If anything from here to the registration throws, the
    // reply's abort stops an adopted speculation (it never speaks; the transaction rolls the turn back), and the breaker
    // records the outcome only once the reply is registered.
    const verdict = parser && spec ? this.judgeSpeculation(spec, ctx, abort.signal) : undefined;
    let run: ReplyRun;
    try {
      run = parser
        ? startReply({
            speaker: verdict?.speaker ?? this.parts.speaker,
            ctx,
            parser,
            signal: abort.signal,
            now: deps.now,
            t0,
            base: verdict ? { ...base, events: [...base.events, ...verdict.events] } : base,
            canaryLeaks: parser.leaks,
            sentencesSettled: true, // the canary cut lists decided sentences only
            segmentInstructions: (tags) => deps.voiceStyler.instructions(profile.voice, plan.affect, tags),
          })
        : emptyReply({ now: deps.now, t0, base });
      this.pending.set(replyId, { plan, run, external, abort, unlink, askedNegatives: asked });
    } catch (err) {
      abort.abort();
      unlink();
      throw err;
    }
    if (verdict?.hit !== undefined) this.specBreaker.record(verdict.hit);
    return {
      replyId,
      turn: plan.turn,
      plan,
      tts,
      text: run.text,
      ...(run.segments ? { segments: run.segments } : {}),
      ...(speakerPrompt !== undefined ? { speakerPrompt } : {}),
      done: verdict && spec ? run.done.then((r) => this.withSpeculation(r, spec.speech, verdict.log)) : run.done,
    };
  }
}

/**
 * Resolve the per-session parts and build an engine. Stub errors ("not implemented (T-CM2 …)") win over any other
 * error, so callers that probe `create()` to detect missing parts (test skip guards) keep working until every stub
 * is replaced.
 * @param deps Resolved dependency bundle.
 * @param opts Case, persona, LLM client, config, session id.
 * @returns The engine.
 */
export function createRealEngine(
  deps: EngineInternalDeps,
  opts: { caseFile: MvpCaseFile; personaId: PersonaId; llm: LlmClient; config: EngineConfig; sessionId?: string },
): RealPatientEngine {
  const errors: unknown[] = [];
  /**
   * Run a build step; remember its error instead of throwing.
   * @param build Step.
   * @returns Its value, or undefined after an error.
   */
  const attempt = <T>(build: () => T): T | undefined => {
    try {
      return build();
    } catch (err) {
      errors.push(err);
      return undefined;
    }
  };
  const analyzer = attempt(() => deps.analyzer(opts.caseFile, opts.config, opts.llm));
  const profile = attempt(() => deps.personaFactory.build(opts.caseFile, opts.personaId));
  const policy = attempt(() => deps.policy(opts.caseFile, opts.personaId, profile as PersonaProfile));
  if (errors.length) {
    throw errors.find((e) => e instanceof Error && /^not implemented \(T-CM2 /.test(e.message)) ?? errors[0];
  }
  const p = profile as PersonaProfile;
  const config = opts.config;
  const canary = createCanary();
  let brain: DirectorParts["brain"];
  if (config.director === "llm" && deps.brain) {
    const guard: BrainGuard = deps.brainGuard(opts.caseFile, opts.personaId, p, config.seed === undefined ? {} : { seed: config.seed });
    brain = {
      // Canary hook for the brain (D-CM33 b): the marker line is appended to its system message here, engine-side,
      // so brain/prompt.ts stays unchanged; the brain's output is never spoken, a leak shows only via the actor.
      director: deps.brain(opts.caseFile, config, withSystemLine(opts.llm, canaryLine(canary))),
      guard,
      timeoutMs: config.brainTimeoutMs ?? DEFAULT_BRAIN_TIMEOUT_MS,
    };
  }
  return new RealPatientEngine({
    caseFile: opts.caseFile,
    personaId: opts.personaId,
    sessionId: opts.sessionId ?? randomUUID(),
    config,
    llm: opts.llm,
    deps,
    analyzer: analyzer as TurnAnalyzer,
    policy: policy as DisclosurePolicy,
    profile: p,
    affect: deps.affectModel(p),
    speaker: deps.speakers[config.speaker ?? DEFAULT_SPEAKER_MODE](opts.llm, config),
    flagger: deps.flagger ?? createDefaultFlagger(),
    ...(brain ? { brain } : {}),
    canary,
  });
}

/**
 * #159: the five mood dimensions of an affect state (label and intensity left out).
 * @param a Affect state.
 * @returns The dimensions.
 */
function pickDims(a: AffectState): Pick<AffectState, "anxiety" | "irritation" | "sadness" | "pain" | "embarrassment"> {
  return { anxiety: a.anxiety, irritation: a.irritation, sadness: a.sadness, pain: a.pain, embarrassment: a.embarrassment };
}
