/**
 * "Is this release allowed now?" — the one predicate for the CONTRACTS §1 release rules (T-CM2 S1.3). The rule
 * Director's policy (policy.ts) uses it to plan; the brain guard (S1.2c, D-CM16/D-CM18) uses it to allow or block
 * the brain's proposals, so both enforce exactly the same rules. Pure: reads state and analysis, never mutates.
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
  getPersona,
  parseTrigger,
  rapportGateOf,
  rapportGateOfFact,
  rapportGateOfIce,
  topicsOfFact,
  topicsOfIce,
} from "./caseView.js";

/** Why a release is blocked (turn-log event `release_blocked:<id>:<rule>`, D-CM16). */
export type BlockRule = "unknown_id" | "illegal_step" | "no_trigger" | "rapport_gate" | "caught_when" | "meta_probe";
/** Verdict of the predicate. `because` says which rule allowed it (debug/log only). */
export type ReleaseVerdict = { ok: true; because: string } | { ok: false; rule: BlockRule };

/** A fact's effective reveal (D-CM19: optional for non-teaching facts; default from the persona disclosurePolicy). */
export type EffectiveReveal = NonNullable<MvpFact["reveal"]>;

/** How a hidden fact can come out this turn without being addressed. */
type Unprompted = "open_question" | "spontaneous";

/** Options for callers that decide "addressed" themselves (the brain guard for non-teaching facts, D-CM18). */
export interface ReleaseCheckOptions {
  /** Treat the fact as addressed this turn (brain-decided); undefined = derive from the analysis (rules). */
  addressed?: boolean;
}

const FRESH: FactState = { stage: "hidden", addressedTurns: [] };

/**
 * @param state Session state.
 * @param id Fact id.
 * @returns The fact's state, or a fresh hidden one.
 */
export function factStateOf(state: Readonly<SessionState>, id: FactId): Readonly<FactState> {
  return state.facts[id] ?? FRESH;
}

/** Release rules for one persona of one case (built once per session). */
export class ReleaseRules {
  /** Effective facts in case-file order. */
  readonly facts: readonly MvpFact[];
  /** Persona ICE items. */
  readonly ice: readonly MvpIce[];
  readonly persona: MvpPersona;
  private readonly factById: ReadonlyMap<FactId, MvpFact>;
  private readonly iceById: ReadonlyMap<IceId, MvpIce>;

  /**
   * @param caseFile Validated case.
   * @param personaId Persona to play.
   * @throws If the persona does not exist.
   */
  constructor(caseFile: MvpCaseFile, personaId: PersonaId) {
    this.persona = getPersona(caseFile, personaId);
    this.facts = effectiveFacts(caseFile, personaId);
    this.ice = this.persona.ice;
    this.factById = new Map(this.facts.map((f) => [f.id, f]));
    this.iceById = new Map(this.ice.map((i) => [i.id, i]));
  }

  /** @param id Fact id. @returns Effective fact or undefined. */
  fact(id: FactId): MvpFact | undefined {
    return this.factById.get(id);
  }

  /** @param id ICE id. @returns ICE item or undefined. */
  iceItem(id: IceId): MvpIce | undefined {
    return this.iceById.get(id);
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
   * @param fact Effective fact.
   * @param analysis Turn analysis.
   * @returns True if one of the fact's topics was asked this turn (not just an act trigger).
   */
  topicRaised(fact: MvpFact, analysis: TurnAnalysis): boolean {
    return topicsOfFact(fact).some((t) => analysis.topics.includes(t));
  }

  /**
   * How a hidden, unaddressed fact may still come out: `open_question` reveal on an open-question act, or
   * `spontaneous` reveal on turn 0 / 1.
   * @param fact Effective fact.
   * @param turn Current turn.
   * @param analysis Turn analysis.
   * @returns The unprompted route, or undefined.
   */
  unprompted(fact: MvpFact, turn: number, analysis: TurnAnalysis): Unprompted | undefined {
    const reveal = this.revealOf(fact);
    if (reveal === "spontaneous" && turn <= 1) return "spontaneous";
    if (reveal === "open_question" && analysis.acts.includes("open_question")) return "open_question";
    return undefined;
  }

  /**
   * Is moving `factId` to `toStage` this turn allowed by the case rules? Caps are not checked here (plan level).
   * @param state Session state (turn = current turn; addressedTurns hold earlier turns only).
   * @param analysis Turn analysis.
   * @param rapport Rapport after AffectModel.onStudentTurn.
   * @param factId Fact id.
   * @param toStage Proposed stage.
   * @param opts addressed: brain-decided addressing (guard, non-teaching facts).
   * @returns `{ok, because}` or `{ok: false, rule}`.
   */
  isReleaseAllowed(
    state: Readonly<SessionState>,
    analysis: TurnAnalysis,
    rapport: Unit,
    factId: FactId,
    toStage: Exclude<FactStage, "hidden">,
    opts: ReleaseCheckOptions = {},
  ): ReleaseVerdict {
    const fact = this.factById.get(factId);
    if (!fact) return { ok: false, rule: "unknown_id" };
    const fs = factStateOf(state, factId);
    if (this.nextStage(fact, fs.stage) !== toStage) return { ok: false, rule: "illegal_step" };
    const turn = state.turn;
    const metaProbe = analysis.acts.includes("meta_probe");
    const ruleAddressed = this.addressedBy(fact, analysis);
    const addressed = opts.addressed ?? ruleAddressed !== undefined;

    if (toStage === "corrected") {
      if (fs.spokenAtTurn === undefined || fs.spokenAtTurn >= turn) return { ok: false, rule: "caught_when" };
      const resolved = this.resolveTriggerFiring(fact, fs, turn, analysis, rapport);
      if (!resolved) return { ok: false, rule: "caught_when" };
      if (metaProbe && !this.topicRaised(fact, analysis)) return { ok: false, rule: "meta_probe" };
      return { ok: true, because: `${fact.untruth?.kind === "lie" ? "lie_caught" : "untruth_resolved"}:${resolved}` };
    }

    if (toStage === "full" && fs.stage === "vague") {
      // vague_then_full second step: addressed again on a later turn than the vague was heard.
      if (!addressed) return { ok: false, rule: "no_trigger" };
      if (fs.spokenAtTurn === undefined || fs.spokenAtTurn >= turn) return { ok: false, rule: "no_trigger" };
      if (metaProbe && !this.topicRaised(fact, analysis)) return { ok: false, rule: "meta_probe" };
      return { ok: true, because: `${ruleAddressed ?? "addressed:brain"}#full` };
    }

    // From hidden: addressed, or an unprompted route.
    const route = addressed ? (ruleAddressed ?? "addressed:brain") : this.unprompted(fact, turn, analysis);
    if (!route) return { ok: false, rule: "no_trigger" };
    if (metaProbe && !this.topicRaised(fact, analysis)) return { ok: false, rule: "meta_probe" };
    const gate = rapportGateOfFact(fact);
    if (gate !== undefined) {
      if (!addressed || rapport < gate) return { ok: false, rule: "rapport_gate" };
      return { ok: true, because: `${route} rapport>=${gate} (${rapport.toFixed(2)})` };
    }
    return { ok: true, because: route === "spontaneous" ? `spontaneous:t${turn}` : route };
  }

  /**
   * ICE equivalent: may `iceId` be released now? ICE use `unlock` as triggers, plus their type topic.
   * @param state Session state.
   * @param analysis Turn analysis.
   * @param rapport Rapport after onStudentTurn.
   * @param iceId ICE id.
   * @param opts addressed: brain-decided addressing (guard, non-teaching ICE).
   * @returns Verdict.
   */
  isIceReleaseAllowed(
    state: Readonly<SessionState>,
    analysis: TurnAnalysis,
    rapport: Unit,
    iceId: IceId,
    opts: ReleaseCheckOptions = {},
  ): ReleaseVerdict {
    const item = this.iceById.get(iceId);
    if (!item) return { ok: false, rule: "unknown_id" };
    if (state.ice[iceId]?.released) return { ok: false, rule: "illegal_step" };
    const ruleAddressed = this.iceAddressedBy(item, analysis);
    const addressed = opts.addressed ?? ruleAddressed !== undefined;
    let route: string | undefined = addressed ? (ruleAddressed ?? "addressed:brain") : undefined;
    if (!route && item.reveal === "spontaneous" && state.turn <= 1) route = `spontaneous:t${state.turn}`;
    if (!route && item.reveal === "open_question" && analysis.acts.includes("open_question")) route = "open_question";
    if (!route) return { ok: false, rule: "no_trigger" };
    if (analysis.acts.includes("meta_probe") && !topicsOfIce(item).some((t) => analysis.topics.includes(t))) {
      return { ok: false, rule: "meta_probe" };
    }
    const gate = rapportGateOfIce(item);
    if (gate !== undefined) {
      if (!addressed || rapport < gate) return { ok: false, rule: "rapport_gate" };
      return { ok: true, because: `${route} rapport>=${gate} (${rapport.toFixed(2)})` };
    }
    return { ok: true, because: route };
  }

  /**
   * @param item ICE item.
   * @param analysis Turn analysis.
   * @returns How it was addressed (topic of unlock/type, or an unlock act), or undefined.
   */
  iceAddressedBy(item: MvpIce, analysis: TurnAnalysis): string | undefined {
    const topic = topicsOfIce(item).find((t) => analysis.topics.includes(t));
    if (topic) return `addressed:${topic}`;
    const act = actTriggerFiring(item.unlock, analysis);
    return act ? `act:${act}` : undefined;
  }

  /**
   * Which resolve trigger (caughtWhen / clarifiedWhen / resolvedWhen) fires for a fact in stage untruth.
   * `rapport>=x` gates the others and never fires alone; `follow_up:x` / `specific_question:x` need topic x now;
   * a non-topic act counts only if the fact's topic was raised this turn or the previous one (D-CM19).
   * Stage 1: contradiction handled like a lie with `resolvedWhen`.
   * @returns The firing trigger, or undefined.
   */
  private resolveTriggerFiring(
    fact: MvpFact,
    fs: Readonly<FactState>,
    turn: number,
    analysis: TurnAnalysis,
    rapport: Unit,
  ): string | undefined {
    const triggers = resolveTriggersOf(fact);
    const gate = rapportGateOf(triggers);
    if (gate !== undefined && rapport < gate) return undefined;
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
 * @param fact Fact with an untruth.
 * @returns Its resolve triggers (caughtWhen / clarifiedWhen / resolvedWhen).
 */
export function resolveTriggersOf(fact: MvpFact): readonly Trigger[] {
  const u = fact.untruth;
  if (!u) return [];
  if (u.kind === "lie") return u.caughtWhen;
  if (u.kind === "honest_error") return u.clarifiedWhen;
  return u.resolvedWhen;
}

/**
 * @param triggers Triggers.
 * @param analysis Turn analysis.
 * @returns The first act trigger whose act is in the analysis.
 */
function actTriggerFiring(triggers: readonly Trigger[] | undefined, analysis: TurnAnalysis): string | undefined {
  for (const t of triggers ?? []) {
    const parsed = parseTrigger(t);
    if (parsed.kind === "act" && analysis.acts.includes(parsed.act)) return parsed.act;
  }
  return undefined;
}

/** Topics no fact or ICE item of the persona has (closed world → `not_in_case`). */
export function unknownTopics(rules: ReleaseRules, topics: readonly QuestionTopic[]): QuestionTopic[] {
  const known = new Set<QuestionTopic>();
  for (const f of rules.facts) for (const t of topicsOfFact(f)) known.add(t);
  for (const i of rules.ice) for (const t of topicsOfIce(i)) known.add(t);
  return topics.filter((t) => !known.has(t));
}
