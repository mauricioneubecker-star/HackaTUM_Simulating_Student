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

/**
 * Speaker cue of a carried release (#181): the fact answers a question of the turn before that the per-turn cap left
 * open. Never set over a case cue (corrections keep theirs).
 */
export const CARRY_CUE = "comes back to the earlier question you had not got to yet";

/** Turn-log event of a carried release (#181): `carry_over:<id>`, a fact capped last turn released first now. */
export const CARRY_OVER_EVENT = "carry_over:";

/** A release candidate with the route that allowed it (ordering + caps). */
interface Candidate {
  release: FactRelease;
  /** `carried` (#181): capped on the turn before and not asked again now. */
  route: "addressed" | "carried" | "open_question" | "spontaneous";
  relevance: number;
  index: number;
}

/**
 * Whether facts capped on the turn before may be carried into this turn (#181): not on a meta_probe turn (nothing
 * is released) and not on a closing turn (the patient is saying goodbye).
 * @param analysis This turn's analysis (flags applied).
 * @returns True when carried facts may be released this turn.
 */
export function carryAllowed(analysis: Pick<TurnAnalysis, "acts">): boolean {
  return !analysis.acts.includes("meta_probe") && !analysis.acts.includes("closing");
}

/**
 * Is this fact carried into this turn (#181)? Capped on the turn before (`FactState.cappedAtTurn === turn - 1`).
 * @param state Session state (`turn` = this turn).
 * @param id Fact id.
 * @returns True for a fact the cap dropped on the previous turn.
 */
export function isCarried(state: Readonly<SessionState>, id: FactId): boolean {
  return factStateOf(state, id).cappedAtTurn === state.turn - 1;
}

/**
 * A carried release (#181): `because` names the carry, and the Speaker gets {@link CARRY_CUE} unless the case gave a cue.
 * @param release Release built from the case wording.
 * @param because The predicate's reason (checked with `addressed: true`).
 * @param fromTurn The turn whose cap dropped it.
 * @returns The release with cue and `because` set.
 */
export function carriedRelease(release: FactRelease, because: string, fromTurn: number): FactRelease {
  return {
    ...release,
    cue: release.cue ?? CARRY_CUE,
    because: `carry_over:t${fromTurn}|${because.replace("addressed:brain", "asked_before")}`,
  };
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
   * @param opts `carry: false` plans without the carry-over (#181; the brain guard's rule floor, which carries itself).
   * @returns The plan without affect/rapport (the engine fills them in).
   */
  plan(
    state: Readonly<SessionState>,
    analysis: TurnAnalysis,
    rapport: Unit,
    opts: { carry?: boolean } = {},
  ): Omit<TurnPlan, "affect" | "rapport"> {
    const turn = state.turn;
    const gate = gateRapportOf(state, rapport);
    const candidates: Candidate[] = [];
    const withheldGatedTopics = new Set<QuestionTopic>();
    const carryOn = opts.carry !== false && carryAllowed(analysis);

    this.rules.facts.forEach((fact, index) => {
      const toStage = this.rules.nextStage(fact, factStateOf(state, fact.id).stage);
      if (!toStage) return;
      const addressed = this.rules.addressedBy(fact, analysis) !== undefined || toStage === "corrected";
      // #181: a fact the cap dropped last turn was asked then; it counts as asked now (rapport gates still apply).
      const carried = carryOn && !addressed && isCarried(state, fact.id);
      const verdict = this.rules.isReleaseAllowed(state, analysis, gate, fact.id, toStage, carried ? { addressed: true } : {});
      if (!verdict.ok) {
        if (verdict.rule === "rapport_gate") {
          for (const t of topicsOfFact(fact)) if (analysis.topics.includes(t)) withheldGatedTopics.add(t);
        }
        return;
      }
      const release = releaseOf(fact, toStage, verdict.because);
      candidates.push({
        release: carried ? carriedRelease(release, verdict.because, turn - 1) : release,
        route: addressed ? "addressed" : carried ? "carried" : (this.rules.unprompted(fact, turn, analysis) ?? "addressed"),
        relevance: RELEVANCE_ORDER[fact.relevance],
        index,
      });
    });

    const { releases, capped } = this.applyCaps(candidates, turn);
    const iceReleases = this.planIce(state, analysis, gate);
    const deflections = this.deflections(analysis, releases, withheldGatedTopics, state, capped);
    const end = this.endTrigger(analysis);
    return {
      turn,
      analysis,
      releases,
      iceReleases,
      deflections,
      ...(end ? { end } : {}),
      ...(capped.length ? { capped } : {}),
    };
  }

  /**
   * Order and cap (min(3, maxSentences); turn 0: ≤ 1 spontaneous fact). Order: facts carried from the turn before
   * (#181, by relevance, at most `maxReleases - 1` so the new question still gets an answer), addressed facts by
   * relevance, open-question picks ≤ 2, spontaneous (file order), then carried facts that did not fit first. The rest
   * stays releasable.
   * @param candidates Allowed releases with their route.
   * @param turn Current turn.
   * @returns Capped releases in order, and `capped`: addressed or carried facts the cap dropped (asked, so carried on).
   */
  private applyCaps(candidates: Candidate[], turn: number): { releases: FactRelease[]; capped: FactId[] } {
    const byRelevance = (a: Candidate, b: Candidate): number => a.relevance - b.relevance || a.index - b.index;
    const carried = candidates.filter((c) => c.route === "carried").sort(byRelevance);
    const carriedFirst = carried.slice(0, this.maxReleases - 1);
    const addressed = candidates.filter((c) => c.route === "addressed").sort(byRelevance);
    const open = candidates.filter((c) => c.route === "open_question").sort(byRelevance).slice(0, MAX_OPEN_QUESTION_PICKS);
    const spontaneous = candidates
      .filter((c) => c.route === "spontaneous")
      .sort((a, b) => a.index - b.index)
      .slice(0, turn === 0 ? 1 : undefined);
    const ordered = [...carriedFirst, ...addressed, ...open, ...spontaneous, ...carried.slice(carriedFirst.length)];
    const kept = ordered.slice(0, this.maxReleases);
    const capped = ordered
      .slice(this.maxReleases)
      .filter((c) => c.route === "addressed" || c.route === "carried")
      .sort((a, b) => a.index - b.index)
      .map((c) => c.release.id);
    return { releases: kept.map((c) => c.release), capped };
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
   * #181: an asked topic with a fact the per-turn cap dropped (`capped`) and no fact of that topic released gets `cap`
   * instead ("one thing at a time", the fact is carried to the next turn): never a refusal, never a denial. A topic
   * not in the case is never capped (no fact has it), so it keeps `not_in_case`.
   * Shared with the brain guard.
   * @param analysis Turn analysis.
   * @param releases This turn's fact releases.
   * @param withheldGatedTopics Topics of addressed facts blocked by their rapport gate.
   * @param state Session state before this turn's commit; enables the hidden-fact rule above (omit: gated topics only).
   * @param capped Facts the per-turn cap dropped this turn (`TurnPlan.capped`).
   * @returns Deflections.
   */
  deflections(
    analysis: TurnAnalysis,
    releases: readonly FactRelease[],
    withheldGatedTopics: ReadonlySet<QuestionTopic>,
    state?: Readonly<SessionState>,
    capped: readonly FactId[] = [],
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
    const cappedTopics = new Set<QuestionTopic>();
    for (const id of capped) {
      const fact = this.rules.fact(id);
      for (const t of fact ? topicsOfFact(fact) : []) if (analysis.topics.includes(t)) cappedTopics.add(t);
    }
    for (const topic of cappedTopics) if (!releasedSameTopic(topic)) out.push({ topic, reason: "cap" });
    for (const topic of withheld) {
      if (!cappedTopics.has(topic) && !releasedSameTopic(topic)) out.push({ topic, reason: "rapport_too_low" });
    }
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
