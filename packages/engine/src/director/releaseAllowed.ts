/**
 * "Is this release allowed now?" — the one predicate for the CONTRACTS §1 release rules (T-CM2 S1.3, S1.2c). The
 * rule Director's policy (policy.ts) uses it to plan; the brain guard (brainGuard.ts, D-CM16/D-CM18) uses it to allow
 * or block the brain's proposals, so both enforce exactly the same rules. Pure: reads state and analysis, never
 * mutates.
 *
 * Rapport gates read ONE value, `gateRapport` (callers pass {@link gateRapportOf}: `min(rapport, state.gateRapport ??
 * rapport)`, #31). Caps are plan-level (policy / guard), not checked here.
 */
import type {
  FactId,
  FactStage,
  FactState,
  IceId,
  MvpCaseFile,
  MvpFact,
  MvpIce,
  MvpPersona,
  PersonaId,
  QuestionTopic,
  SessionState,
  Trigger,
  TurnAnalysis,
  Unit,
} from "@vip/shared";
import {
  effectiveFacts,
  gatedTopicsOf,
  getPersona,
  parseTrigger,
  QUESTION_TOPICS,
  rapportGateOf,
  rapportGateOfFact,
  rapportGateOfIce,
  topicsOfFact,
  topicsOfIce,
} from "./caseView.js";

/**
 * Why a release is blocked (turn-log event `release_blocked:<id>:<rule>`, CONTRACTS §3 0.2.4 / brief §4.2 step 5).
 * The predicate returns the first five; `cap` is applied by the policy / guard; `not_in_case` is reserved (the
 * closed world is handled as a `Deflection`, never as a release).
 */
export type BlockRule =
  | "unknown_id"
  | "illegal_step"
  | "no_trigger"
  | "rapport_gate"
  | "caught_when"
  | "cap"
  | "not_in_case";
/** Verdict of the predicate. `because` says which rule allowed it (debug/log only, never sent to the actor). */
export type ReleaseVerdict = { ok: true; because: string } | { ok: false; rule: BlockRule };

/** A fact's effective reveal (D-CM19: optional for non-teaching facts; default from the persona disclosurePolicy). */
export type EffectiveReveal = NonNullable<MvpFact["reveal"]>;

/** How a hidden fact can come out this turn without being addressed. */
export type Unprompted = "open_question" | "spontaneous";

/** Options for callers that decide "addressed" themselves (the brain guard for non-teaching items, D-CM18). */
export interface ReleaseCheckOptions {
  /**
   * Treat the item as addressed this turn (brain-decided). Undefined = derive from the analysis (rules). The guard
   * never sets it for teaching points: their case trigger must fire from the guarded analysis.
   */
  addressed?: boolean;
}

const FRESH: FactState = Object.freeze({ stage: "hidden", addressedTurns: [] }) as FactState;

/**
 * State of one fact, or a fresh hidden one if the engine has not created it yet.
 * @param state Session state.
 * @param id Fact id.
 * @returns The fact's state.
 */
export function factStateOf(state: Readonly<SessionState>, id: FactId): Readonly<FactState> {
  return state.facts[id] ?? FRESH;
}

/**
 * The rapport value every `rapport>=x` gate reads (#31): `min(rapport, state.gateRapport)`; `rapport` alone when
 * the engine has not set `gateRapport`.
 * @param state Session state (its optional `gateRapport`).
 * @param rapport Rapport after AffectModel.onStudentTurn for this turn.
 * @returns The gate value.
 */
export function gateRapportOf(state: Readonly<Pick<SessionState, "gateRapport">>, rapport: Unit): Unit {
  return state.gateRapport === undefined ? rapport : Math.min(rapport, state.gateRapport);
}

/** Step of `gateRapport` per turn with a rule-detected empathy_statement or reassurance (coordinator, Stage 1). */
export const GATE_RAPPORT_STEP = 0.1;

/**
 * Next `SessionState.gateRapport` (#31, Stage-1 rule): +GATE_RAPPORT_STEP (once per turn) when the **RuleAnalyzer**
 * detected `empathy_statement` or `reassurance`, otherwise unchanged; never down (no rule-detected rudeness act
 * exists yet), never from the brain, capped at 1. Start value: persona `rapportStart` (= profile.baselineRapport).
 * @param prev gateRapport after the previous turn.
 * @param ruleAnalysis The RuleAnalyzer's result for this turn (never the guarded brain analysis).
 * The result is rounded to 2 decimals (#114 float fix: 0.35 + 0.1 + 0.1 is 0.5499999999999999 in IEEE doubles and
 * would never meet a 0.55 gate).
 * @returns New gateRapport.
 */
export function nextGateRapport(prev: Unit, ruleAnalysis: Pick<TurnAnalysis, "acts">): Unit {
  return isRuleWarm(ruleAnalysis) ? Math.round(Math.min(1, prev + GATE_RAPPORT_STEP) * 100) / 100 : prev;
}

/**
 * Whether the **RuleAnalyzer** detected a warm act this turn (`empathy_statement` or `reassurance`): the one signal
 * that moves `gateRapport` ({@link nextGateRapport}) and, since #80, lets the brain's appraisal raise rapport by more
 * than `BRAIN_RAPPORT_MAX_UP` (brain guard `clampAppraisal`).
 * @param ruleAnalysis The RuleAnalyzer's result for this turn (never the guarded brain analysis).
 * @returns True on a rule-detected empathy or reassurance act.
 */
export function isRuleWarm(ruleAnalysis: Pick<TurnAnalysis, "acts">): boolean {
  return ruleAnalysis.acts.includes("empathy_statement") || ruleAnalysis.acts.includes("reassurance");
}


/** Release rules for one persona of one case (built once per session). */
export class ReleaseRules {
  /** Effective facts (persona overrides applied) in case-file order. */
  readonly facts: readonly MvpFact[];
  /** Persona ICE items. */
  readonly ice: readonly MvpIce[];
  /** The persona played. */
  readonly persona: MvpPersona;
  private readonly factById: ReadonlyMap<FactId, MvpFact>;
  private readonly iceById: ReadonlyMap<IceId, MvpIce>;
  private readonly knownTopics: ReadonlySet<QuestionTopic>;
  /**
   * Topics of rapport-gated facts / ICE items → lowest gate ({@link gatedTopicsOf}, #91 R2): a `rapport_too_low`
   * deflection is valid only on these (brain guard), and the brain prompt prints them.
   */
  readonly gatedTopics: ReadonlyMap<QuestionTopic, number>;

  /**
   * Build the rules for one persona.
   * @param caseFile Validated case (may be deep-frozen; never mutated).
   * @param personaId Persona to play.
   * @throws If the persona does not exist.
   */
  constructor(caseFile: MvpCaseFile, personaId: PersonaId) {
    this.persona = getPersona(caseFile, personaId);
    this.facts = effectiveFacts(caseFile, personaId);
    this.ice = this.persona.ice;
    this.factById = new Map(this.facts.map((f) => [f.id, f]));
    this.iceById = new Map(this.ice.map((i) => [i.id, i]));
    const known = new Set<QuestionTopic>();
    for (const f of this.facts) for (const t of topicsOfFact(f)) known.add(t);
    for (const i of this.ice) for (const t of topicsOfIce(i)) known.add(t);
    this.knownTopics = known;
    this.gatedTopics = gatedTopicsOf(this.facts, this.ice);
  }

  /**
   * The closed-world topic index (#91 R2): every QuestionTopic split into topics some fact or ICE item of the
   * persona has (`covered`) and topics none has (`absent`, the only ones a `not_in_case` deflection is valid for,
   * {@link unknownTopics}).
   * @returns Both lists in QUESTION_TOPICS order.
   */
  topicIndex(): { covered: QuestionTopic[]; absent: QuestionTopic[] } {
    return {
      covered: QUESTION_TOPICS.filter((t) => this.knownTopics.has(t)),
      absent: QUESTION_TOPICS.filter((t) => !this.knownTopics.has(t)),
    };
  }

  /**
   * Look up an effective fact.
   * @param id Fact id (untrusted, e.g. from the brain).
   * @returns Effective fact or undefined.
   */
  fact(id: FactId | string): MvpFact | undefined {
    return this.factById.get(id as FactId);
  }

  /**
   * Look up an ICE item of this persona.
   * @param id ICE id (untrusted).
   * @returns ICE item or undefined.
   */
  iceItem(id: IceId | string): MvpIce | undefined {
    return this.iceById.get(id as IceId);
  }

  /**
   * Effective reveal: the fact's own, else by persona disclosurePolicy (D-CM19: open → open_question,
   * guarded / minimising / concealing → specific_question).
   * @param fact Effective fact.
   * @returns Reveal kind.
   */
  revealOf(fact: MvpFact): EffectiveReveal {
    if (fact.reveal) return fact.reveal;
    return this.persona.personality.behaviour.disclosurePolicy === "open" ? "open_question" : "specific_question";
  }

  /**
   * The one legal next stage of a fact (CONTRACTS §1): untruths hidden → untruth → corrected; vague_then_full
   * hidden → vague → full; everything else hidden → full.
   * @param fact Effective fact.
   * @param stage Current stage.
   * @returns Next stage, or undefined if the fact is done.
   */
  nextStage(fact: MvpFact, stage: FactStage): Exclude<FactStage, "hidden"> | undefined {
    if (fact.untruth) return stage === "hidden" ? "untruth" : stage === "untruth" ? "corrected" : undefined;
    if (this.revealOf(fact) === "vague_then_full") return stage === "hidden" ? "vague" : stage === "vague" ? "full" : undefined;
    return stage === "hidden" ? "full" : undefined;
  }

  /**
   * Addressed this turn by the rules (CONTRACTS §1): analysis topics ∩ fact topics, or one of the fact's act
   * triggers is in the acts.
   * @param fact Effective fact.
   * @param analysis Turn analysis.
   * @returns How it was addressed (for `because`), or undefined.
   */
  addressedBy(fact: MvpFact, analysis: TurnAnalysis): string | undefined {
    const topic = topicsOfFact(fact).find((t) => analysis.topics.includes(t));
    if (topic) return `addressed:${topic}`;
    const act = actTriggerFiring(fact.triggers, analysis);
    return act ? `act:${act}` : undefined;
  }

  /**
   * Whether one of the fact's topics was asked this turn (not just an act trigger).
   * @param fact Effective fact.
   * @param analysis Turn analysis.
   * @returns True if a topic of the fact is in the analysis.
   */
  topicRaised(fact: MvpFact, analysis: TurnAnalysis): boolean {
    return topicsOfFact(fact).some((t) => analysis.topics.includes(t));
  }

  /**
   * Facts whose topics the student raised this turn. The engine records `turn` in `FactState.addressedTurns` for
   * these (runtime.ts: "turns in which the student addressed this fact's topics"); D-CM19 (5) reads it.
   * @param analysis Turn analysis (rule analysis, or the guarded brain analysis).
   * @returns Fact ids in case-file order.
   */
  topicAddressedFacts(analysis: TurnAnalysis): FactId[] {
    return this.facts.filter((f) => this.topicRaised(f, analysis)).map((f) => f.id);
  }

  /**
   * How a hidden, unaddressed fact may still come out: `open_question` reveal on an open-question act, or
   * `spontaneous` reveal on turn 0 / 1. Never for untruths (they need to be addressed, CONTRACTS §1).
   * @param fact Effective fact.
   * @param turn Current turn.
   * @param analysis Turn analysis.
   * @returns The unprompted route, or undefined.
   */
  unprompted(fact: MvpFact, turn: number, analysis: TurnAnalysis): Unprompted | undefined {
    if (fact.untruth) return undefined;
    const reveal = this.revealOf(fact);
    if (reveal === "spontaneous" && turn <= 1) return "spontaneous";
    if (reveal === "open_question" && analysis.acts.includes("open_question")) return "open_question";
    return undefined;
  }

  /**
   * Topics of the analysis that no fact or ICE item of the persona has (closed world → `not_in_case`).
   * @param topics Analysis topics.
   * @returns Unknown topics, in input order.
   */
  unknownTopics(topics: readonly QuestionTopic[]): QuestionTopic[] {
    return topics.filter((t) => !this.knownTopics.has(t));
  }

  /**
   * Is moving `factId` to `toStage` this turn allowed by the case rules (CONTRACTS §1, D-CM17/18/19)? Order of
   * checks: id, legal step, meta_probe (blocks every release that turn → `no_trigger`), resolve trigger for a
   * correction, trigger (addressed or unprompted route), rapport gate. Caps are not checked here.
   * @param state Session state (`turn` = this turn; `addressedTurns` / `spokenAtTurn` hold earlier turns).
   * @param analysis Turn analysis (rules, or the guarded brain analysis).
   * @param gateRapport The one rapport value gates read ({@link gateRapportOf}).
   * @param factId Fact id (untrusted).
   * @param toStage Proposed stage.
   * @param opts `addressed`: brain-decided addressing (guard, non-teaching facts only).
   * @returns `{ok: true, because}` or `{ok: false, rule}`.
   */
  isReleaseAllowed(
    state: Readonly<SessionState>,
    analysis: TurnAnalysis,
    gateRapport: Unit,
    factId: FactId | string,
    toStage: FactStage,
    opts: ReleaseCheckOptions = {},
  ): ReleaseVerdict {
    const fact = this.fact(factId);
    if (!fact) return { ok: false, rule: "unknown_id" };
    const fs = factStateOf(state, fact.id);
    if (this.nextStage(fact, fs.stage) !== toStage) return { ok: false, rule: "illegal_step" };
    const turn = state.turn;
    // D-CM17/D-CM18, runtime.ts StudentAct: a meta_probe turn releases nothing at all (not even an asked topic).
    if (analysis.acts.includes("meta_probe")) return { ok: false, rule: "no_trigger" };
    const ruleAddressed = this.addressedBy(fact, analysis);
    const addressed = opts.addressed ?? ruleAddressed !== undefined;

    if (toStage === "corrected") {
      if (fs.spokenAtTurn === undefined || fs.spokenAtTurn >= turn) return { ok: false, rule: "caught_when" };
      const resolved = this.resolveTriggerFiring(fact, fs, turn, analysis, gateRapport);
      if (!resolved) return { ok: false, rule: "caught_when" };
      return { ok: true, because: `${fact.untruth?.kind === "lie" ? "lie_caught" : "untruth_resolved"}:${resolved}` };
    }

    if (toStage === "full" && fs.stage === "vague") {
      // vague_then_full, second step: addressed again on a later turn than the vague was heard (follow_up).
      if (!addressed || fs.spokenAtTurn === undefined || fs.spokenAtTurn >= turn) return { ok: false, rule: "no_trigger" };
      return { ok: true, because: `${ruleAddressed ?? "addressed:brain"}#full` };
    }

    // From hidden: addressed, or an unprompted route (spontaneous t0/t1, open question).
    const route = addressed ? (ruleAddressed ?? "addressed:brain") : this.unprompted(fact, turn, analysis);
    if (!route) return { ok: false, rule: "no_trigger" };
    const gate = rapportGateOfFact(fact);
    if (gate !== undefined) {
      if (!addressed || gateRapport < gate) return { ok: false, rule: "rapport_gate" };
      return { ok: true, because: `${route} rapport>=${gate} (${gateRapport.toFixed(2)})` };
    }
    return { ok: true, because: route === "spontaneous" ? `spontaneous:t${turn}` : route };
  }

  /**
   * ICE equivalent of {@link isReleaseAllowed}: ICE use `unlock` as triggers, plus their type topic.
   * @param state Session state.
   * @param analysis Turn analysis.
   * @param gateRapport The one rapport value gates read ({@link gateRapportOf}).
   * @param iceId ICE id (untrusted).
   * @param opts `addressed`: brain-decided addressing (guard, non-teaching ICE only).
   * @returns Verdict.
   */
  isIceReleaseAllowed(
    state: Readonly<SessionState>,
    analysis: TurnAnalysis,
    gateRapport: Unit,
    iceId: IceId | string,
    opts: ReleaseCheckOptions = {},
  ): ReleaseVerdict {
    const item = this.iceItem(iceId);
    if (!item) return { ok: false, rule: "unknown_id" };
    if (state.ice[item.id]?.released) return { ok: false, rule: "illegal_step" };
    if (analysis.acts.includes("meta_probe")) return { ok: false, rule: "no_trigger" };
    const ruleAddressed = this.iceAddressedBy(item, analysis);
    const addressed = opts.addressed ?? ruleAddressed !== undefined;
    let route: string | undefined = addressed ? (ruleAddressed ?? "addressed:brain") : undefined;
    if (!route && item.reveal === "spontaneous" && state.turn <= 1) route = `spontaneous:t${state.turn}`;
    if (!route && item.reveal === "open_question" && analysis.acts.includes("open_question")) route = "open_question";
    if (!route) return { ok: false, rule: "no_trigger" };
    const gate = rapportGateOfIce(item);
    if (gate !== undefined) {
      if (!addressed || gateRapport < gate) return { ok: false, rule: "rapport_gate" };
      return { ok: true, because: `${route} rapport>=${gate} (${gateRapport.toFixed(2)})` };
    }
    return { ok: true, because: route };
  }

  /**
   * How an ICE item was addressed by the rules.
   * @param item ICE item.
   * @param analysis Turn analysis.
   * @returns `addressed:<topic>` (unlock or type topic), `act:<act>` (unlock act), or undefined.
   */
  iceAddressedBy(item: MvpIce, analysis: TurnAnalysis): string | undefined {
    const topic = topicsOfIce(item).find((t) => analysis.topics.includes(t));
    if (topic) return `addressed:${topic}`;
    const act = actTriggerFiring(item.unlock, analysis);
    return act ? `act:${act}` : undefined;
  }

  /**
   * Which resolve trigger (caughtWhen / clarifiedWhen / resolvedWhen) fires for a fact in stage `untruth`.
   * `rapport>=x` gates the others and never fires alone; `follow_up:x` / `specific_question:x` need topic x now;
   * a non-topic act counts only if the fact's topic was raised this turn or the previous one (D-CM19 (5), read from
   * `addressedTurns`). Stage 1: a contradiction is handled like a lie with `resolvedWhen`.
   * @param fact Effective fact with an untruth.
   * @param fs Its state.
   * @param turn Current turn.
   * @param analysis Turn analysis.
   * @param gateRapport Gate value.
   * @returns The firing trigger, or undefined.
   */
  private resolveTriggerFiring(
    fact: MvpFact,
    fs: Readonly<FactState>,
    turn: number,
    analysis: TurnAnalysis,
    gateRapport: Unit,
  ): string | undefined {
    const triggers = resolveTriggersOf(fact);
    const gate = rapportGateOf(triggers);
    if (gate !== undefined && gateRapport < gate) return undefined;
    const topicNowOrBefore = this.topicRaised(fact, analysis) || fs.addressedTurns.includes(turn - 1);
    for (const t of triggers) {
      const parsed = parseTrigger(t);
      if ((parsed.kind === "follow_up" || parsed.kind === "specific_question") && analysis.topics.includes(parsed.topic)) {
        return String(t);
      }
      if (parsed.kind === "act" && analysis.acts.includes(parsed.act) && topicNowOrBefore) return String(t);
    }
    return undefined;
  }
}

/**
 * Resolve triggers of a fact's untruth.
 * @param fact Fact (with or without an untruth).
 * @returns caughtWhen / clarifiedWhen / resolvedWhen, or [] without an untruth.
 */
export function resolveTriggersOf(fact: MvpFact): readonly Trigger[] {
  const u = fact.untruth;
  if (!u) return [];
  if (u.kind === "lie") return u.caughtWhen;
  if (u.kind === "honest_error") return u.clarifiedWhen;
  return u.resolvedWhen;
}

/**
 * First act trigger of a list whose act is in the analysis.
 * @param triggers Triggers.
 * @param analysis Turn analysis.
 * @returns The act, or undefined.
 */
function actTriggerFiring(triggers: readonly Trigger[] | undefined, analysis: TurnAnalysis): string | undefined {
  for (const t of triggers ?? []) {
    const parsed = parseTrigger(t);
    if (parsed.kind === "act" && analysis.acts.includes(parsed.act)) return parsed.act;
  }
  return undefined;
}
