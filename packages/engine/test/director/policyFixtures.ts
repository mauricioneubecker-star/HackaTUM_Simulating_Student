/**
 * Shared fixtures for the director tests (policy, predicate, guard): the real case files via FileCaseRepository,
 * hand-built analyses and session states, and a tiny session simulator (engine stand-in: analysis → affect → plan →
 * commit everything as heard).
 */
import { join } from "node:path";
import type {
  AffectSnapshot,
  FactState,
  IceState,
  MvpCaseFile,
  PersonaId,
  QuestionTopic,
  SessionState,
  StudentAct,
  TurnAnalysis,
  TurnPlan,
} from "@vip/shared";
import { createAffectModel } from "../../src/affect/index.js";
import { FileCaseRepository } from "../../src/cases/repository.js";
import { RuleDisclosurePolicy } from "../../src/director/policy.js";
import { nextGateRapport } from "../../src/director/releaseAllowed.js";
import { findRepoRoot } from "../../src/engine/config.js";
import { personaFactory } from "../../src/persona/index.js";

const repo = new FileCaseRepository(join(findRepoRoot(), "cases"));

/**
 * Load a case from the repo's `cases/` folder.
 * @param caseId Case id.
 * @returns The (deep-frozen) case.
 * @throws If the case is missing.
 */
export async function loadCase(caseId: string): Promise<MvpCaseFile> {
  const c = await repo.get(caseId);
  if (!c) throw new Error(`case ${caseId} missing`);
  return c;
}

/**
 * Hand-built turn analysis.
 * @param topics Topics.
 * @param acts Acts.
 * @returns TurnAnalysis with `source: "rules"`.
 */
export function a(topics: QuestionTopic[] = [], acts: StudentAct[] = []): TurnAnalysis {
  return { topics, acts, source: "rules", ms: 0 };
}

/**
 * Hand-built session state.
 * @param c Case.
 * @param personaId Persona id.
 * @param turn Current turn.
 * @param facts Fact states (unlisted facts are absent = hidden).
 * @param ice ICE states.
 * @param extra Other SessionState fields (e.g. gateRapport).
 * @returns SessionState.
 */
export function st(
  c: MvpCaseFile,
  personaId: string,
  turn: number,
  facts: Record<string, Partial<FactState>> = {},
  ice: Record<string, IceState> = {},
  extra: Partial<SessionState> = {},
): SessionState {
  return {
    sessionId: "s",
    caseId: c.caseId,
    personaId: personaId as PersonaId,
    turn,
    rapport: 0.5,
    affect: { anxiety: 0, irritation: 0, sadness: 0, pain: 0, embarrassment: 0, label: "neutral", intensity: 0 },
    facts: Object.fromEntries(
      Object.entries(facts).map(([id, f]) => [id, { stage: "hidden", addressedTurns: [], ...f } as FactState]),
    ),
    ice,
    history: [],
    ended: false,
    ...extra,
  };
}

/** One simulated turn: the plan and the rapport it was planned with. */
export interface SimTurn {
  plan: Omit<TurnPlan, "affect" | "rapport">;
  rapport: number;
}

/**
 * Minimal engine stand-in for the rule Director: real PersonaProfile + AffectModel (T-CM3) + RuleDisclosurePolicy,
 * every release committed as heard, `addressedTurns` recorded from `policy.addressedFacts`.
 */
export class RuleSession {
  readonly policy: RuleDisclosurePolicy;
  readonly state: SessionState;
  private readonly affectModel;
  private snap: AffectSnapshot;

  /**
   * Start a session at turn 0 with the persona's baseline rapport and affect.
   * @param c Case.
   * @param personaId Persona id.
   * @param withGateRapport Also track `gateRapport` (#31 rule: start at rapportStart, +0.1 on rule empathy/reassurance).
   */
  constructor(c: MvpCaseFile, personaId: string, withGateRapport = false) {
    const profile = personaFactory.build(c, personaId as PersonaId);
    this.policy = new RuleDisclosurePolicy(c, personaId as PersonaId, profile);
    this.affectModel = createAffectModel(profile);
    this.snap = { rapport: profile.baselineRapport, affect: profile.baselineAffect };
    this.state = st(c, personaId, 0, {}, {}, {
      rapport: this.snap.rapport,
      affect: this.snap.affect,
      ...(withGateRapport ? { gateRapport: profile.baselineRapport } : {}),
    });
  }

  /**
   * Opener (turn 0).
   * @returns The turn-0 plan.
   */
  open(): SimTurn {
    const plan = this.policy.plan(this.state, a(), this.snap.rapport);
    this.commit(plan);
    return { plan, rapport: this.snap.rapport };
  }

  /**
   * One student turn.
   * @param analysis Hand-built analysis of the utterance.
   * @returns Plan and the rapport used.
   */
  turn(analysis: TurnAnalysis): SimTurn {
    this.state.turn += 1;
    if (this.state.gateRapport !== undefined) this.state.gateRapport = nextGateRapport(this.state.gateRapport, analysis);
    this.snap = this.affectModel.onStudentTurn(this.snap, analysis, { turn: this.state.turn, studentInterrupted: false });
    const plan = this.policy.plan(this.state, analysis, this.snap.rapport);
    for (const id of this.policy.addressedFacts(analysis)) {
      const fs = (this.state.facts[id] ??= { stage: "hidden", addressedTurns: [] });
      fs.addressedTurns.push(this.state.turn);
    }
    const rapport = this.snap.rapport;
    this.snap = this.affectModel.onReleases(this.snap, plan.releases, plan.iceReleases);
    this.commit(plan);
    return { plan, rapport };
  }

  /**
   * Commit a plan as fully heard.
   * @param plan Plan.
   */
  private commit(plan: Omit<TurnPlan, "affect" | "rapport">): void {
    for (const r of plan.releases) {
      const fs = (this.state.facts[r.id] ??= { stage: "hidden", addressedTurns: [] });
      fs.stage = r.toStage;
      fs.spokenAtTurn = this.state.turn;
    }
    for (const r of plan.iceReleases) this.state.ice[r.id] = { released: true, spokenAtTurn: this.state.turn };
    this.state.rapport = this.snap.rapport;
    this.state.affect = this.snap.affect;
  }
}
