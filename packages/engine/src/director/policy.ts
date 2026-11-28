/**
 * RuleDisclosurePolicy (T-CM2 S1.3a/b): decides per turn which facts and ICE items may be said, from the session
 * state, the turn analysis and the rapport — CONTRACTS §1 release rules, D-CM18/D-CM19, brief §4.3. Every release
 * goes through ReleaseRules.isReleaseAllowed (shared with the brain guard). `plan()` is pure and deterministic.
 * Scope (D-CM28): the rule Director is the free fallback and the test path; it is built as far as RUNBOOK §4 and
 * the release rules need, no extra heuristics.
 */
import type {
  Deflection,
  DisclosurePolicy,
  EngineDeps,
  FactId,
  FactRelease,
  IceRelease,
  MvpCaseFile,
  MvpFact,
  MvpIce,
  PersonaId,
  PersonaProfile,
  QuestionTopic,
  SessionState,
  TurnAnalysis,
  TurnPlan,
  Unit,
} from "@vip/shared";
import { parseTrigger, topicsOfFact } from "./caseView.js";
import { factStateOf, gateRapportOf, ReleaseRules } from "./releaseAllowed.js";

/** Max releases per turn regardless of the persona (CONTRACTS §1). */
export const MAX_RELEASES_PER_TURN = 3;
/** Max open-question picks per turn (facts with reveal open_question on an open question). */
export const MAX_OPEN_QUESTION_PICKS = 2;
/** Release order by relevance (CONTRACTS §1: key > risk_factor > background > red_herring). */
export const RELEVANCE_ORDER: Readonly<Record<MvpFact["relevance"], number>> = {
  key: 0,
  risk_factor: 1,
  background: 2,
  red_herring: 3,
};
const ICE_OPEN_ORDER: Record<MvpIce["type"], number> = { idea: 0, expectation: 1, concern: 2 };

/** A release candidate with the route that allowed it (ordering + caps). */
interface Candidate {
  release: FactRelease;
  route: "addressed" | "open_question" | "spontaneous";
  relevance: number;
  index: number;
}

/** Rule-based disclosure policy for one persona of one case. */
export class RuleDisclosurePolicy implements DisclosurePolicy {
  /** The shared release predicate (also used by the brain guard, S1.2c). */
  readonly rules: ReleaseRules;
  /** Max fact releases per turn: min(3, maxSentences), at least 1. */
  readonly maxReleases: number;

  /**
   * Build the policy for one persona.
   * @param caseFile Validated case.
   * @param personaId Persona to play.
   * @param profile Persona profile (maxSentences caps releases).
   */
  constructor(caseFile: MvpCaseFile, personaId: PersonaId, profile: Pick<PersonaProfile, "maxSentences">) {
    this.rules = new ReleaseRules(caseFile, personaId);
    this.maxReleases = Math.max(1, Math.min(MAX_RELEASES_PER_TURN, profile.maxSentences));
  }

  /**
   * Facts whose topics the student raised this turn. The engine records the turn in `FactState.addressedTurns`
   * for these (brief §4.4 step 3; runtime.ts: "turns in which the student addressed this fact's topics"), in both
   * Director modes (with `DIRECTOR=llm` pass the guarded analysis). D-CM19 (5) reads it.
   * @param analysis Turn analysis.
   * @returns Fact ids in case-file order.
   */
  addressedFacts(analysis: TurnAnalysis): FactId[] {
    return this.rules.topicAddressedFacts(analysis);
  }

  /**
   * Plan this turn's releases, ICE, deflections and end trigger.
   * @param state Current state (read-only; `turn` = this turn).
   * @param analysis Topics and acts of the student turn.
   * @param rapport Rapport after AffectModel.onStudentTurn; gates read `min(rapport, state.gateRapport)` (#31).
   * @returns The plan without affect/rapport (the engine fills them in).
   */
  plan(state: Readonly<SessionState>, analysis: TurnAnalysis, rapport: Unit): Omit<TurnPlan, "affect" | "rapport"> {
    const turn = state.turn;
    const gate = gateRapportOf(state, rapport);
    const candidates: Candidate[] = [];
    const withheldGatedTopics = new Set<QuestionTopic>();

    this.rules.facts.forEach((fact, index) => {
      const toStage = this.rules.nextStage(fact, factStateOf(state, fact.id).stage);
      if (!toStage) return;
      const verdict = this.rules.isReleaseAllowed(state, analysis, gate, fact.id, toStage);
      if (!verdict.ok) {
        if (verdict.rule === "rapport_gate") {
          for (const t of topicsOfFact(fact)) if (analysis.topics.includes(t)) withheldGatedTopics.add(t);
        }
        return;
      }
      const addressed = this.rules.addressedBy(fact, analysis) !== undefined || toStage === "corrected";
      candidates.push({
        release: releaseOf(fact, toStage, verdict.because),
        route: addressed ? "addressed" : (this.rules.unprompted(fact, turn, analysis) ?? "addressed"),
        relevance: RELEVANCE_ORDER[fact.relevance],
        index,
      });
    });

    const releases = this.applyCaps(candidates, turn);
    const iceReleases = this.planIce(state, analysis, gate);
    const deflections = this.deflections(analysis, releases, withheldGatedTopics, state);
    const end = this.endTrigger(analysis);
    return { turn, analysis, releases, iceReleases, deflections, ...(end ? { end } : {}) };
  }

  /**
   * Order (addressed by relevance, then open-question picks ≤ 2, then spontaneous; file order within) and cap
   * (min(3, maxSentences); turn 0: ≤ 1 spontaneous fact). The rest stays releasable.
   * @param candidates Allowed releases with their route.
   * @param turn Current turn.
   * @returns Capped releases in order.
   */
  private applyCaps(candidates: Candidate[], turn: number): FactRelease[] {
    const byRelevance = (a: Candidate, b: Candidate): number => a.relevance - b.relevance || a.index - b.index;
    const addressed = candidates.filter((c) => c.route === "addressed").sort(byRelevance);
    const open = candidates.filter((c) => c.route === "open_question").sort(byRelevance).slice(0, MAX_OPEN_QUESTION_PICKS);
    const spontaneous = candidates
      .filter((c) => c.route === "spontaneous")
      .sort((a, b) => a.index - b.index)
      .slice(0, turn === 0 ? 1 : undefined);
    return [...addressed, ...open, ...spontaneous].slice(0, this.maxReleases).map((c) => c.release);
  }

  /**
   * ICE: addressed items (unlock topics/acts, type topic) + ≤ 1 open-question pick; turn 0 / 1: ≤ 1 spontaneous.
   * @param state Session state.
   * @param analysis Turn analysis.
   * @param gate Gate rapport.
   * @returns ICE releases.
   */
  private planIce(state: Readonly<SessionState>, analysis: TurnAnalysis, gate: Unit): IceRelease[] {
    const out: IceRelease[] = [];
    const allowed = this.rules.ice
      .map((item) => ({ item, verdict: this.rules.isIceReleaseAllowed(state, analysis, gate, item.id) }))
      .filter((x): x is { item: MvpIce; verdict: { ok: true; because: string } } => x.verdict.ok);
    const addressed = allowed.filter((x) => this.rules.iceAddressedBy(x.item, analysis) !== undefined);
    const open = allowed
      .filter((x) => !addressed.includes(x) && x.verdict.because === "open_question")
      .sort((a, b) => ICE_OPEN_ORDER[a.item.type] - ICE_OPEN_ORDER[b.item.type])
      .slice(0, 1);
    const spontaneous = allowed.filter((x) => x.verdict.because.startsWith("spontaneous")).slice(0, 1);
    for (const { item, verdict } of [...addressed, ...open, ...spontaneous]) {
      if (!out.some((r) => r.id === item.id)) out.push(iceReleaseOf(item, verdict.because));
    }
    return out;
  }

  /**
   * not_in_case for asked topics no fact/ICE has; rapport_too_low for a topic whose gated fact was withheld and
   * no other fact of that topic is released this turn. No deflection for topics whose facts are all heard.
   * A meta_probe turn (flagged, D-CM30 / D-CM32) gets exactly one `meta_probe` deflection instead: the patient stays
   * in role (phrase bank `deflections.meta_probe`); its topic is the turn's first topic, else `chief_complaint`.
   * Never deny an undisclosed fact (#71, T-CM40): with `state`, every asked topic that has a still-hidden fact and
   * no fact of that topic released this turn (blocked brain release, unproposed, no trigger, cap) also gets
   * `rapport_too_low`, i.e. a vague, in-character non-answer instead of the closed-world lay negative that a later
   * reveal would contradict.
   * Shared with the brain guard.
   * @param analysis Turn analysis.
   * @param releases This turn's fact releases.
   * @param withheldGatedTopics Topics of addressed facts blocked by their rapport gate.
   * @param state Session state before this turn's commit; enables the hidden-fact rule above (omit: gated topics only).
   * @returns Deflections.
   */
  deflections(
    analysis: TurnAnalysis,
    releases: readonly FactRelease[],
    withheldGatedTopics: ReadonlySet<QuestionTopic>,
    state?: Readonly<SessionState>,
  ): Deflection[] {
    if (analysis.acts.includes("meta_probe")) return [{ topic: analysis.topics[0] ?? "chief_complaint", reason: "meta_probe" }];
    const out: Deflection[] = this.rules.unknownTopics(analysis.topics).map((topic) => ({ topic, reason: "not_in_case" }));
    const releasedSameTopic = (topic: QuestionTopic): boolean =>
      releases.some((r) => {
        const fact = this.rules.fact(r.id);
        return fact !== undefined && topicsOfFact(fact).includes(topic);
      });
    const withheld = new Set<QuestionTopic>(withheldGatedTopics);
    if (state) {
      for (const topic of analysis.topics) {
        const hiddenFact = this.rules.facts.some(
          (f) => topicsOfFact(f).includes(topic) && factStateOf(state, f.id).stage === "hidden",
        );
        if (hiddenFact) withheld.add(topic);
      }
    }
    for (const topic of withheld) if (!releasedSameTopic(topic)) out.push({ topic, reason: "rapport_too_low" });
    return out;
  }

  /**
   * First persona end trigger whose `if` fires (act or topic). `summary` never ends unless a case says so.
   * Shared with the brain guard.
   * @param analysis Turn analysis.
   * @returns `{exitLine}` or undefined.
   */
  endTrigger(analysis: TurnAnalysis): { exitLine: string } | undefined {
    for (const e of this.rules.persona.endTriggers) {
      const parsed = parseTrigger(e.if);
      const fires =
        (parsed.kind === "act" && analysis.acts.includes(parsed.act)) ||
        ((parsed.kind === "specific_question" || parsed.kind === "follow_up") && analysis.topics.includes(parsed.topic));
      if (fires) return { exitLine: e.exitLine };
    }
    return undefined;
  }
}

/**
 * What the patient conveys for a stage: vague, untruth statement (contradiction: first statement, Stage 1) or lay.
 * @param fact Effective fact.
 * @param toStage Target stage.
 * @returns Wording from the case (never from the brain).
 */
export function wordingFor(fact: MvpFact, toStage: FactRelease["toStage"]): string {
  if (toStage === "vague") return fact.vague ?? fact.lay;
  if (toStage === "untruth" && fact.untruth) {
    return fact.untruth.kind === "contradiction" ? fact.untruth.statements[0] : fact.untruth.stated;
  }
  return fact.lay;
}

/**
 * Reaction cue for a correction.
 * @param fact Effective fact.
 * @param toStage Target stage.
 * @returns `{cue}` for a correction (lie.onCaught / honest error / contradiction), else `{}`.
 */
export function cueFor(fact: MvpFact, toStage: FactRelease["toStage"]): { cue?: string } {
  if (toStage !== "corrected" || !fact.untruth) return {};
  if (fact.untruth.kind === "lie") return fact.untruth.onCaught ? { cue: fact.untruth.onCaught } : {};
  return { cue: fact.untruth.kind === "honest_error" ? "corrects themselves" : "clarifies what they meant" };
}

/**
 * Build a FactRelease from case wording.
 * @param fact Effective fact.
 * @param toStage Target stage.
 * @param because Debug reason.
 * @returns The release.
 */
export function releaseOf(fact: MvpFact, toStage: FactRelease["toStage"], because: string): FactRelease {
  return { id: fact.id, toStage, say: wordingFor(fact, toStage), ...cueFor(fact, toStage), because };
}

/**
 * Build an IceRelease from case wording.
 * @param item ICE item.
 * @param because Debug reason.
 * @returns The release.
 */
export function iceReleaseOf(item: MvpIce, because: string): IceRelease {
  return { id: item.id, type: item.type, text: item.text, because };
}

/**
 * Policy factory for EngineDeps (one per session): `deps.policy = createRulePolicy`.
 * @param caseFile Validated case.
 * @param personaId Persona to play.
 * @param profile Persona profile (maxSentences).
 * @returns A RuleDisclosurePolicy.
 */
export const createRulePolicy: EngineDeps["policy"] = (caseFile, personaId, profile) =>
  new RuleDisclosurePolicy(caseFile, personaId, profile);
