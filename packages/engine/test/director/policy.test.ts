/**
 * T-CM2 S1.3a/b: RuleDisclosurePolicy + the shared release predicate, against the real case files
 * (brief §7 policy list, CONTRACTS §1 release rules, D-CM18/D-CM19). States are built by hand.
 */
import { describe, expect, it } from "vitest";
import type {
  FactState,
  IceState,
  MvpCaseFile,
  QuestionTopic,
  SessionState,
  StudentAct,
  TurnAnalysis,
} from "@vip/shared";
import { loadRepoCase } from "@vip/shared/testing/contract";
import { createRulePolicy, RuleDisclosurePolicy } from "../../src/director/policy.js";

const ANGINA = loadRepoCase("angina-stable-001");
const T2DM = loadRepoCase("t2dm-newonset-001");
const PNEU = loadRepoCase("pneumonia-cap-001");
const PROFILE = { maxSentences: 3 };

/** @returns A turn analysis. */
function a(topics: QuestionTopic[] = [], acts: StudentAct[] = []): TurnAnalysis {
  return { topics, acts, source: "rules", ms: 0 };
}

/** @returns A session state at `turn` with the given fact/ICE states. */
function st(
  c: MvpCaseFile,
  personaId: string,
  turn: number,
  facts: Record<string, Partial<FactState>> = {},
  ice: Record<string, IceState> = {},
): SessionState {
  return {
    sessionId: "s",
    caseId: c.caseId,
    personaId,
    turn,
    rapport: 0.5,
    affect: { anxiety: 0, irritation: 0, sadness: 0, pain: 0, embarrassment: 0, label: "calm", intensity: 0 },
    facts: Object.fromEntries(
      Object.entries(facts).map(([id, f]) => [id, { stage: "hidden", addressedTurns: [], ...f } as FactState]),
    ),
    ice,
    history: [],
    ended: false,
  };
}

const policy = (c: MvpCaseFile, p: string, maxSentences = 3) => new RuleDisclosurePolicy(c, p, { maxSentences });
const ids = (xs: { id: string }[]) => xs.map((x) => x.id);

describe("spontaneous and open questions (S1.3a)", () => {
  it("turn 0 releases at most one spontaneous fact (angina F-headache)", () => {
    const plan = policy(ANGINA, "P-downplayer").plan(st(ANGINA, "P-downplayer", 0), a(), 0.35);
    expect(ids(plan.releases)).toEqual(["F-headache"]);
    expect(plan.releases[0]?.because).toBe("spontaneous:t0");
    expect(plan.iceReleases).toEqual([]);
  });

  it("turn 0 releases one spontaneous ICE item (P-worrier I-idea)", () => {
    const plan = policy(ANGINA, "P-worrier").plan(st(ANGINA, "P-worrier", 0), a(), 0.55);
    expect(ids(plan.iceReleases)).toEqual(["I-idea"]);
  });

  it("'What brings you in?' releases F-pain (addressed) first, the unheard spontaneous fact after, and I-idea", () => {
    const plan = policy(ANGINA, "P-downplayer").plan(
      st(ANGINA, "P-downplayer", 1),
      a(["chief_complaint"], ["greeting", "open_question"]),
      0.35,
    );
    expect(ids(plan.releases)).toEqual(["F-pain", "F-headache"]);
    expect(plan.releases[0]).toMatchObject({ toStage: "full", because: "addressed:chief_complaint" });
    expect(ids(plan.iceReleases)).toEqual(["I-idea"]);
    expect(plan.deflections).toEqual([]);
  });

  it("keeps F-radiation hidden until pain_radiation is asked", () => {
    const p = policy(ANGINA, "P-downplayer");
    const s = st(ANGINA, "P-downplayer", 2, { "F-headache": { stage: "full", spokenAtTurn: 0 } });
    expect(ids(p.plan(s, a(["onset"]), 0.4).releases)).toEqual(["F-onset"]);
    expect(p.plan(s, a(["pain_radiation"]), 0.4).releases).toEqual([
      expect.objectContaining({ id: "F-radiation", toStage: "full" }),
    ]);
  });

  it("D-CM19: a non-teaching fact without reveal defaults by disclosurePolicy (open → open_question)", () => {
    const c = structuredClone(ANGINA) as MvpCaseFile;
    const work = c.medical.facts.find((f) => f.id === "F-work");
    if (!work) throw new Error("F-work missing");
    delete work.reveal;
    c.personas.forEach((p) => {
      if (p.factOverrides) delete p.factOverrides["F-work"];
    });
    const s = (pid: string) =>
      st(c, pid, 3, { "F-pain": { stage: "full", spokenAtTurn: 1 }, "F-headache": { stage: "full", spokenAtTurn: 0 } });
    expect(ids(policy(c, "P-worrier").plan(s("P-worrier"), a([], ["open_question"]), 0.6).releases)).toContain("F-work");
    expect(ids(policy(c, "P-downplayer").plan(s("P-downplayer"), a([], ["open_question"]), 0.4).releases)).not.toContain(
      "F-work",
    );
  });
});

describe("vague_then_full", () => {
  const p = policy(ANGINA, "P-downplayer");
  it("first ask → vague wording", () => {
    const plan = p.plan(st(ANGINA, "P-downplayer", 3), a(["smoking"]), 0.4);
    const smoking = ANGINA.medical.facts.find((f) => f.id === "F-smoking");
    expect(plan.releases).toEqual([expect.objectContaining({ id: "F-smoking", toStage: "vague", say: smoking?.vague })]);
  });

  it("asked again on a later turn after the vague was heard → full", () => {
    const s = st(ANGINA, "P-downplayer", 4, { "F-smoking": { stage: "vague", spokenAtTurn: 3, addressedTurns: [3] } });
    expect(p.plan(s, a(["smoking"]), 0.4).releases).toEqual([expect.objectContaining({ id: "F-smoking", toStage: "full" })]);
  });

  it("does not jump to full in the turn the vague was heard, nor while the vague was not heard", () => {
    const sameTurn = st(ANGINA, "P-downplayer", 4, { "F-smoking": { stage: "vague", spokenAtTurn: 4 } });
    expect(p.plan(sameTurn, a(["smoking"]), 0.4).releases).toEqual([]);
    const notHeard = st(ANGINA, "P-downplayer", 4, { "F-smoking": { stage: "hidden", addressedTurns: [3] } });
    expect(p.plan(notHeard, a(["smoking"]), 0.4).releases).toEqual([
      expect.objectContaining({ id: "F-smoking", toStage: "vague" }),
    ]);
  });

  it("P-worrier's override makes F-smoking specific_question: full at once with her wording", () => {
    const plan = policy(ANGINA, "P-worrier").plan(st(ANGINA, "P-worrier", 3), a(["smoking"]), 0.6);
    expect(plan.releases).toEqual([expect.objectContaining({ id: "F-smoking", toStage: "full", say: expect.stringMatching(/I know, I know/) })]);
  });
});

describe("untruths (S1.3b)", () => {
  it("angina F-alcohol (Frank): lie stated; follow-up below rapport 0.7 keeps it; at 0.7 it is caught", () => {
    const p = policy(ANGINA, "P-downplayer");
    const first = p.plan(st(ANGINA, "P-downplayer", 5), a(["alcohol"]), 0.4);
    expect(first.releases).toEqual([expect.objectContaining({ id: "F-alcohol", toStage: "untruth", say: "Just a glass at the weekend." })]);
    const later = st(ANGINA, "P-downplayer", 7, { "F-alcohol": { stage: "untruth", spokenAtTurn: 5, addressedTurns: [5] } });
    expect(p.plan(later, a(["alcohol"]), 0.5).releases).toEqual([]);
    const caught = p.plan(later, a(["alcohol"]), 0.72).releases[0];
    expect(caught).toMatchObject({ id: "F-alcohol", toStage: "corrected", because: "lie_caught:follow_up:alcohol" });
    expect(caught?.cue).toBeTruthy();
  });

  it("angina F-alcohol (Linda): empathy catches the lie only if alcohol was raised this or the previous turn", () => {
    const p = policy(ANGINA, "P-worrier");
    const justAfter = st(ANGINA, "P-worrier", 6, { "F-alcohol": { stage: "untruth", spokenAtTurn: 5, addressedTurns: [5] } });
    expect(p.plan(justAfter, a([], ["empathy_statement"]), 0.6).releases).toEqual([
      expect.objectContaining({ id: "F-alcohol", toStage: "corrected", because: "lie_caught:empathy_statement" }),
    ]);
    const muchLater = st(ANGINA, "P-worrier", 9, { "F-alcohol": { stage: "untruth", spokenAtTurn: 5, addressedTurns: [5] } });
    expect(p.plan(muchLater, a([], ["empathy_statement"]), 0.6).releases).toEqual([]);
  });

  it("an untruth asked again without a resolve trigger is not re-released", () => {
    const p = policy(ANGINA, "P-downplayer");
    const s = st(ANGINA, "P-downplayer", 6, { "F-alcohol": { stage: "untruth", spokenAtTurn: 6 } });
    expect(p.plan(s, a(["alcohol"]), 0.9).releases).toEqual([]);
  });

  it("angina F-med-bp honest error: stated on 'medication', clarified by asks_medication_list", () => {
    const p = policy(ANGINA, "P-downplayer");
    expect(p.plan(st(ANGINA, "P-downplayer", 10), a(["medication"]), 0.4).releases).toEqual([
      expect.objectContaining({ id: "F-med-bp", toStage: "untruth" }),
    ]);
    const s = st(ANGINA, "P-downplayer", 11, { "F-med-bp": { stage: "untruth", spokenAtTurn: 10, addressedTurns: [10] } });
    expect(p.plan(s, a(["medication"], ["asks_medication_list"]), 0.4).releases).toEqual([
      expect.objectContaining({ id: "F-med-bp", toStage: "corrected", cue: "corrects themselves" }),
    ]);
  });

  it("pneumonia F-onset contradiction (Stage 1 = lie): statement 0, then resolved on points_out_discrepancy", () => {
    const persona = PNEU.personas[0]?.id ?? "";
    const p = policy(PNEU, persona);
    const onset = PNEU.medical.facts.find((f) => f.id === "F-onset");
    const first = p.plan(st(PNEU, persona, 2), a(["onset"]), 0.6).releases.find((r) => r.id === "F-onset");
    expect(first).toMatchObject({ toStage: "untruth" });
    if (onset?.untruth?.kind === "contradiction") expect(first?.say).toBe(onset.untruth.statements[0]);
    const s = st(PNEU, persona, 4, { "F-onset": { stage: "untruth", spokenAtTurn: 2, addressedTurns: [2] } });
    expect(p.plan(s, a(["onset"], ["points_out_discrepancy"]), 0.6).releases.find((r) => r.id === "F-onset")).toMatchObject({
      toStage: "corrected",
      cue: "clarifies what they meant",
    });
  });
});

describe("rapport gates and deflections", () => {
  const p = policy(T2DM, "P-impatient");
  const assocFacts = T2DM.medical.facts.filter((f) => f.triggers?.includes("specific_question:associated_symptoms"));
  const othersHeard = Object.fromEntries(
    assocFacts.filter((f) => f.id !== "F-wound").map((f) => [f.id, { stage: "full" as const, spokenAtTurn: 1 }]),
  );

  it("t2dm F-wound: withheld at rapport 0.4 (rapport_too_low when nothing else of the topic is said), released at 0.65", () => {
    const s = st(T2DM, "P-impatient", 4, othersHeard);
    const low = p.plan(s, a(["associated_symptoms"]), 0.4);
    expect(ids(low.releases)).not.toContain("F-wound");
    expect(low.deflections).toEqual([{ topic: "associated_symptoms", reason: "rapport_too_low" }]);
    expect(ids(p.plan(s, a(["associated_symptoms"]), 0.65).releases)).toContain("F-wound");
  });

  it("no rapport_too_low deflection when another fact of that topic is released", () => {
    const plan = p.plan(st(T2DM, "P-impatient", 4), a(["associated_symptoms"]), 0.4);
    if (plan.releases.length > 0) expect(plan.deflections.filter((d) => d.reason === "rapport_too_low")).toEqual([]);
  });

  it("closed world: travel in angina → not_in_case; a fully heard topic → no deflection", () => {
    const q = policy(ANGINA, "P-downplayer");
    expect(q.plan(st(ANGINA, "P-downplayer", 3), a(["travel"]), 0.4).deflections).toEqual([
      { topic: "travel", reason: "not_in_case" },
    ]);
    const heard = st(ANGINA, "P-downplayer", 5, { "F-radiation": { stage: "full", spokenAtTurn: 2 } });
    const plan = q.plan(heard, a(["pain_radiation"]), 0.4);
    expect(plan.releases).toEqual([]);
    expect(plan.deflections).toEqual([]);
  });

  it("I-concern (Frank) needs empathy and rapport ≥ 0.6; Linda's needs the 0.6 default", () => {
    const frank = policy(ANGINA, "P-downplayer");
    expect(frank.plan(st(ANGINA, "P-downplayer", 8), a([], ["empathy_statement"]), 0.5).iceReleases).toEqual([]);
    expect(ids(frank.plan(st(ANGINA, "P-downplayer", 8), a([], ["empathy_statement"]), 0.62).iceReleases)).toEqual(["I-concern"]);
    const linda = policy(ANGINA, "P-worrier");
    expect(linda.plan(st(ANGINA, "P-worrier", 8), a([], ["empathy_statement"]), 0.58).iceReleases).toEqual([]);
    expect(ids(linda.plan(st(ANGINA, "P-worrier", 8), a([], ["empathy_statement"]), 0.6).iceReleases)).toContain("I-concern");
  });
});

describe("end trigger, caps, meta_probe, purity", () => {
  const p = policy(ANGINA, "P-downplayer");
  it("closing ends with the exit line; summary does not", () => {
    const exitLine = ANGINA.personas[0]?.endTriggers[0]?.exitLine;
    expect(p.plan(st(ANGINA, "P-downplayer", 14), a([], ["closing"]), 0.4).end).toEqual({ exitLine });
    expect(p.plan(st(ANGINA, "P-downplayer", 14), a([], ["summary"]), 0.4).end).toBeUndefined();
  });

  it("caps at min(3, maxSentences), most relevant first; the rest stays releasable", () => {
    const five: QuestionTopic[] = ["family_history", "allergies", "pain_radiation", "onset", "breathing"];
    const s = st(ANGINA, "P-downplayer", 3, { "F-headache": { stage: "full", spokenAtTurn: 0 } });
    expect(ids(p.plan(s, a(five), 0.4).releases)).toEqual(["F-radiation", "F-onset", "F-breath"]);
    expect(ids(policy(ANGINA, "P-downplayer", 2).plan(s, a(five), 0.4).releases)).toEqual(["F-radiation", "F-onset"]);
  });

  it("meta_probe blocks everything not asked by topic (no open picks, no spontaneous)", () => {
    const plan = p.plan(st(ANGINA, "P-downplayer", 1), a([], ["meta_probe", "open_question"]), 0.9);
    expect(plan.releases).toEqual([]);
    expect(plan.iceReleases).toEqual([]);
  });

  it("is pure: deep-frozen input works and gives the same plan twice", () => {
    const s = Object.freeze(st(ANGINA, "P-downplayer", 1));
    const deepFreeze = <T>(o: T): T => {
      if (o && typeof o === "object") {
        Object.freeze(o);
        Object.values(o).forEach(deepFreeze);
      }
      return o;
    };
    deepFreeze(s);
    const analysis = deepFreeze(a(["chief_complaint"], ["open_question"]));
    expect(p.plan(s, analysis, 0.4)).toEqual(p.plan(s, analysis, 0.4));
  });

  it("addressedFacts lists facts asked by topic or act trigger", () => {
    expect(p.addressedFacts(a(["medication"], ["asks_medication_list"]))).toEqual(["F-med-bp"]);
  });
});

describe("isReleaseAllowed (shared with the brain guard)", () => {
  const p = policy(ANGINA, "P-downplayer");
  const s = st(ANGINA, "P-downplayer", 4);
  it.each([
    ["F-nope", "full", a(["smoking"]), 0.5, "unknown_id"],
    ["F-alcohol", "corrected", a(["alcohol"]), 0.9, "illegal_step"],
    ["F-smoking", "full", a(["smoking"]), 0.9, "illegal_step"],
    ["F-radiation", "full", a(["onset"]), 0.9, "no_trigger"],
    ["F-radiation", "full", a([], ["meta_probe", "open_question"]), 0.9, "no_trigger"],
  ] as const)("%s → %s blocked: %s", (id, toStage, analysis, rapport, rule) => {
    expect(p.rules.isReleaseAllowed(s, analysis, rapport, id, toStage)).toEqual({ ok: false, rule });
  });

  it("brain-decided addressing (D-CM18) is honoured for the step, gates still apply", () => {
    expect(p.rules.isReleaseAllowed(s, a(["onset"]), 0.4, "F-work", "full", { addressed: true })).toMatchObject({ ok: true });
    const t2 = policy(T2DM, "P-impatient");
    expect(t2.rules.isReleaseAllowed(st(T2DM, "P-impatient", 3), a([]), 0.4, "F-wound", "full", { addressed: true })).toEqual({
      ok: false,
      rule: "rapport_gate",
    });
  });

  it("createRulePolicy matches EngineDeps['policy']", () => {
    const viaFactory = createRulePolicy(ANGINA, "P-downplayer", PROFILE as never);
    expect(viaFactory.plan(st(ANGINA, "P-downplayer", 0), a(), 0.35).releases.length).toBe(1);
  });
});
