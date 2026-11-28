/**
 * RuleDisclosurePolicy (T-CM2 S1.3a/b): decides per turn which facts and ICE items may be said, from the session
 * state, the turn analysis and the rapport — CONTRACTS §1 release rules, D-CM18/D-CM19, brief §4.3. Every release
 * goes through ReleaseRules.isReleaseAllowed (shared with the brain guard). `plan()` is pure and deterministic.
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
import { factStateOf, ReleaseRules, unknownTopics } from "./releaseAllowed.js";

/** Max releases per turn regardless of the persona (CONTRACTS §1). */
export const MAX_RELEASES_PER_TURN = 3;
/** Max open-question picks per turn (facts with reveal open_question on an open question). */
export const MAX_OPEN_QUESTION_PICKS = 2;
const RELEVANCE_ORDER: Record<MvpFact["relevance"], number> = { key: 0, risk_factor: 1, background: 2, red_herring: 3 };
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
  private readonly maxReleases: number;

  /**
   * @param caseFile Validated case.
   * @param personaId Persona to play.
   * @param profile Persona profile (maxSentences caps releases).
   */
  constructor(caseFile: MvpCaseFile, personaId: PersonaId, profile: Pick<PersonaProfile, "maxSentences">) {
    this.rules = new ReleaseRules(caseFile, personaId);
    this.maxReleases = Math.max(1, Math.min(MAX_RELEASES_PER_TURN, profile.maxSentences));
  }

  /**
   * Facts the student addressed this turn (topic or act trigger). The engine records the turn in
   * `FactState.addressedTurns` for these (brief §4.4 step 3).
   * @param analysis Turn analysis.
   * @returns Fact ids.
   */
  addressedFacts(analysis: TurnAnalysis): FactId[] {
    return this.rules.facts.filter((f) => this.rules.addressedBy(f, analysis) !== undefined).map((f) => f.id);
  }

  /**
   * Plan this turn's releases, ICE, deflections and end trigger.
   * @param state Current state (read-only; `turn` = this turn).
   * @param analysis Topics and acts of the student turn.
   * @param rapport Rapport after AffectModel.onStudentTurn.
   * @returns The plan without affect/rapport (the engine fills them in).
   */
  plan(state: Readonly<SessionState>, analysis: TurnAnalysis, rapport: Unit): Omit<TurnPlan, "affect" | "rapport"> {
    const turn = state.turn;
    const candidates: Candidate[] = [];
    const withheldGatedTopics = new Set<QuestionTopic>();

    this.rules.facts.forEach((fact, index) => {
      const fs = factStateOf(state, fact.id);
      const toStage = this.rules.nextStage(fact, fs.stage);
      if (!toStage) return;
      const verdict = this.rules.isReleaseAllowed(state, analysis, rapport, fact.id, toStage);
      if (!verdict.ok) {
        if (verdict.rule === "rapport_gate" && this.rules.addressedBy(fact, analysis)) {
          for (const t of topicsOfFact(fact)) if (analysis.topics.includes(t)) withheldGatedTopics.add(t);
        }
        return;
      }
      const addressed = this.rules.addressedBy(fact, analysis) !== undefined || toStage === "corrected";
      candidates.push({
        release: { id: fact.id, toStage, say: wordingFor(fact, toStage), ...cueFor(fact, toStage), because: verdict.because },
        route: addressed ? "addressed" : (this.rules.unprompted(fact, turn, analysis) ?? "addressed"),
        relevance: RELEVANCE_ORDER[fact.relevance],
        index,
      });
    });

    const releases = this.applyCaps(candidates, turn);
    const iceReleases = this.planIce(state, analysis, rapport);
    const deflections = this.deflections(analysis, releases, withheldGatedTopics);
    const end = this.endTrigger(analysis);
    return { turn, analysis, releases, iceReleases, deflections, ...(end ? { end } : {}) };
  }

  /**
   * Order (addressed by relevance, then open-question picks ≤ 2, then spontaneous; file order within) and cap
   * (min(3, maxSentences); turn 0: ≤ 1 spontaneous fact). The rest stays releasable.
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

  /** ICE: addressed items (unlock topics/acts, type topic) + ≤ 1 open-question pick; turn 0 / 1: ≤ 1 spontaneous. */
  private planIce(state: Readonly<SessionState>, analysis: TurnAnalysis, rapport: Unit): IceRelease[] {
    const out: IceRelease[] = [];
    const allowed = this.rules.ice
      .map((item) => ({ item, verdict: this.rules.isIceReleaseAllowed(state, analysis, rapport, item.id) }))
      .filter((x): x is { item: MvpIce; verdict: { ok: true; because: string } } => x.verdict.ok);
    const addressed = allowed.filter((x) => this.rules.iceAddressedBy(x.item, analysis) !== undefined);
    const open = allowed
      .filter((x) => !addressed.includes(x) && x.verdict.because === "open_question")
      .sort((a, b) => ICE_OPEN_ORDER[a.item.type] - ICE_OPEN_ORDER[b.item.type])
      .slice(0, 1);
    const spontaneous = allowed.filter((x) => x.verdict.because.startsWith("spontaneous")).slice(0, 1);
    for (const { item, verdict } of [...addressed, ...open, ...spontaneous]) {
      if (!out.some((r) => r.id === item.id)) out.push({ id: item.id, type: item.type, text: item.text, because: verdict.because });
    }
    return out;
  }

  /**
   * not_in_case for asked topics no fact/ICE has; rapport_too_low for a topic whose gated fact was withheld and
   * no other fact of that topic is released this turn. No deflection for topics whose facts are all heard.
   */
  private deflections(
    analysis: TurnAnalysis,
    releases: readonly FactRelease[],
    withheldGatedTopics: ReadonlySet<QuestionTopic>,
  ): Deflection[] {
    const out: Deflection[] = unknownTopics(this.rules, analysis.topics).map((topic) => ({ topic, reason: "not_in_case" }));
    for (const topic of withheldGatedTopics) {
      const releasedSameTopic = releases.some((r) => {
        const fact = this.rules.fact(r.id);
        return fact !== undefined && topicsOfFact(fact).includes(topic);
      });
      if (!releasedSameTopic) out.push({ topic, reason: "rapport_too_low" });
    }
    return out;
  }

  /** First persona end trigger whose `if` fires (act or topic). `summary` never ends unless a case says so. */
  private endTrigger(analysis: TurnAnalysis): { exitLine: string } | undefined {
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
 * @param fact Effective fact.
 * @param toStage Target stage.
 * @returns What the patient conveys: vague, untruth statement (contradiction: first statement, Stage 1) or lay.
 */
function wordingFor(fact: MvpFact, toStage: FactRelease["toStage"]): string {
  if (toStage === "vague") return fact.vague ?? fact.lay;
  if (toStage === "untruth" && fact.untruth) {
    return fact.untruth.kind === "contradiction" ? fact.untruth.statements[0] : fact.untruth.stated;
  }
  return fact.lay;
}

/**
 * @param fact Effective fact.
 * @param toStage Target stage.
 * @returns `{cue}` for a correction (lie.onCaught / honest error / contradiction), else `{}`.
 */
function cueFor(fact: MvpFact, toStage: FactRelease["toStage"]): { cue?: string } {
  if (toStage !== "corrected" || !fact.untruth) return {};
  if (fact.untruth.kind === "lie") return fact.untruth.onCaught ? { cue: fact.untruth.onCaught } : {};
  return { cue: fact.untruth.kind === "honest_error" ? "corrects themselves" : "clarifies what they meant" };
}

/** Policy factory for EngineDeps (one per session). */
export const createRulePolicy: EngineDeps["policy"] = (caseFile, personaId, profile) =>
  new RuleDisclosurePolicy(caseFile, personaId, profile);
