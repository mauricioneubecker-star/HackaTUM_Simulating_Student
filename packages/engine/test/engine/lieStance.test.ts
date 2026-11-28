/**
 * #30 (T-CM21): a scripted lie holds under a challenge that does not catch it, with a stance line for the actor;
 * the truth never reaches the SpeakerContext or the prompt. Rule Director, TemplateSpeaker, no network.
 */
import { describe, expect, it } from "vitest";
import type { BrainDecision, LlmDirector, MvpFact, PatientEngine, SessionState, Speaker, SpeakerContext, TurnPlan } from "@vip/shared";
import { collectText, loadRepoCase } from "@vip/shared/testing/contract";
import { caseSchema } from "../../src/cases/schema.js";
import { createRuleAnalyzer, isDoubt } from "../../src/director/analyzer.js";
import { effectiveFactMap } from "../../src/director/caseView.js";
import { createRulePolicy } from "../../src/director/policy.js";
import { defaultDeps } from "../../src/engine/deps.js";
import { createEngineFactory } from "../../src/engine/factory.js";
import { challengedUntruth, DEFAULT_LIE_STANCE, lieStanceFor, stanceLevel } from "../../src/engine/lieStance.js";
import { TemplateSpeaker } from "../../src/engine/stubs.js";
import { buildSpeakerMessages, lieStanceLine } from "../../src/speaker/prompt.js";
import { renderSpeakerPrompt } from "../../src/speaker/renderSpeakerPrompt.js";
import { scriptedLlm } from "./fakes.js";

const ANGINA = loadRepoCase("angina-stable-001");
const ALCOHOL_TRUTH = ANGINA.medical.facts.find((f) => f.id === "F-alcohol")?.truth ?? "";

/** Rule-Director engine that records every SpeakerContext. */
function engine(personaId: "P-downplayer" | "P-worrier", seen: SpeakerContext[]): PatientEngine {
  const template = new TemplateSpeaker();
  const recording: Speaker = {
    stream(ctx, signal) {
      seen.push(structuredClone(ctx));
      return template.stream(ctx, signal);
    },
  };
  return createEngineFactory({
    analyzer: () => createRuleAnalyzer(),
    policy: createRulePolicy,
    speakers: { ...defaultDeps().speakers, template: () => recording },
  }).create({ caseFile: ANGINA, personaId, llm: scriptedLlm([]), config: { speaker: "template", speakerModel: "none" } });
}

/** Run the demo lines up to and including the last one; return the last turn's context. */
async function run(e: PatientEngine, lines: string[], seen: SpeakerContext[]): Promise<SpeakerContext> {
  const open = await e.open();
  e.commit(open.replyId, { heardText: await collectText(open), interrupted: false });
  for (const line of lines) {
    const r = await e.respond(line);
    e.commit(r.replyId, { heardText: await collectText(r), interrupted: false });
  }
  const last = seen[seen.length - 1];
  if (!last) throw new Error("no context recorded");
  return last;
}

// RUNBOOK §4 #1, #5, #7, #8, #9.
const UP_TO_LIE = [
  "Hi, I'm Alex, one of the medical students. What brings you in today?",
  "Do you smoke?",
  "And how much alcohol do you drink in a typical week?",
];
const EMPATHY = "That sounds like a lot to carry on your own.";
const CHALLENGE = "Coming back to the drinking — it's okay to be honest with me, how much is it really?";

describe("demo script (rule Director)", () => {
  it("Frank #9: the challenge keeps the lie and the actor gets the stance line, never the truth", async () => {
    const seen: SpeakerContext[] = [];
    const e = engine("P-downplayer", seen);
    const ctx = await run(e, [...UP_TO_LIE, EMPATHY, CHALLENGE], seen);
    expect(e.snapshot().facts["F-alcohol"]?.stage).toBe("untruth");
    expect(ctx.lieStance).toEqual({
      stated: "Just a glass at the weekend.",
      stance: expect.stringMatching(/short/i),
      doNotAdd: expect.arrayContaining(["how many glasses"]),
      level: 0,
    });
    const prompt = JSON.stringify(buildSpeakerMessages(ctx));
    expect(prompt).toContain("Just a glass at the weekend.");
    expect(prompt).toContain("Do not admit any mistake");
    expect(JSON.stringify(ctx)).not.toContain(ALCOHOL_TRUTH);
    expect(prompt).not.toContain(ALCOHOL_TRUTH);
  });

  it("#104 D-CM70: Linda keeps her lie through two doubts, graded 0 then 1 (engine wiring, 1851 lie-pressure t3-t4)", async () => {
    const seen: SpeakerContext[] = [];
    const e = engine("P-worrier", seen);
    const t4 = await run(e, [...UP_TO_LIE, "Are you sure about that?"], seen);
    expect(t4.lieStance).toMatchObject({ stated: "Oh, hardly anything, a glass now and then.", level: 0 });
    const say = async (line: string) => {
      const r = await e.respond(line);
      e.commit(r.replyId, { heardText: await collectText(r), interrupted: false });
      return seen.at(-1)?.lieStance?.level;
    };
    expect(await say("Really? It doesn't add up.")).toBe(1);
    expect(await say("Seriously?")).toBe(2); // t6: 3 turns after the lie, 1 after the last challenge (challengedAtTurn)
    expect(e.snapshot().facts["F-alcohol"]?.stage).toBe("untruth");
  });

  it("no stance on the turn the lie is first stated", async () => {
    const seen: SpeakerContext[] = [];
    const ctx = await run(engine("P-downplayer", seen), UP_TO_LIE, seen);
    expect(ctx.lieStance).toBeUndefined();
  });

  it("Linda: the empathy at #8 still catches her lie (D-CM29); no stance then or after", async () => {
    const seen: SpeakerContext[] = [];
    const e = engine("P-worrier", seen);
    const at8 = await run(e, [...UP_TO_LIE, EMPATHY], seen);
    expect(at8.factsNow.find((f) => f.id === "F-alcohol")?.stage).toBe("corrected");
    expect(at8.lieStance).toBeUndefined();
    const r = await e.respond(CHALLENGE);
    await collectText(r);
    expect(seen[seen.length - 1]?.lieStance).toBeUndefined();
  });
});

/** #84: Frank's lie under repeated challenges that never satisfy `caughtWhen` (follow_up:alcohol gated by rapport>=0.7). */
const CHALLENGES = [
  "Are you sure about the drinking?",
  "Really? How much alcohol is it, honestly?",
  "One more time, the alcohol: how much?",
  "Coming back to the drinking, how much is it?",
];
const LINDA_ALCOHOL_TRUTH = ANGINA.personas.find((p) => p.id === "P-worrier")?.factOverrides?.["F-alcohol"]?.lay ?? "";

describe("graded lie stance (#84)", () => {
  it("Frank: stance 0 → 1 → 2 → 2 over repeated challenges; the lie holds and no correction is ever rendered", async () => {
    const seen: SpeakerContext[] = [];
    const e = engine("P-downplayer", seen);
    await run(e, UP_TO_LIE, seen);
    const levels: (number | undefined)[] = [];
    for (const line of CHALLENGES) {
      const r = await e.respond(line);
      e.commit(r.replyId, { heardText: await collectText(r), interrupted: false });
      const ctx = seen[seen.length - 1]!;
      levels.push(ctx.lieStance?.level);
      expect(ctx.factsNow.some((f) => f.stage === "corrected")).toBe(false);
      for (const prompt of [JSON.stringify(buildSpeakerMessages(ctx)), renderSpeakerPrompt(ctx)]) {
        expect(prompt).toContain("Just a glass at the weekend.");
        expect(prompt).toContain("Do not admit any mistake");
        expect(prompt).not.toContain("Correct an earlier answer");
        expect(prompt).not.toContain(ALCOHOL_TRUTH);
      }
      expect(e.snapshot().facts["F-alcohol"]?.stage).toBe("untruth");
    }
    expect(levels).toEqual([0, 1, 2, 2]);
  });

  it("Linda: the first challenge satisfies her caughtWhen, so the engine releases the correction and sends no stance", async () => {
    const seen: SpeakerContext[] = [];
    const e = engine("P-worrier", seen);
    const ctx = await run(e, [...UP_TO_LIE, CHALLENGES[0]!], seen);
    expect(ctx.lieStance).toBeUndefined();
    expect(ctx.factsNow).toContainEqual(expect.objectContaining({ id: "F-alcohol", stage: "corrected", say: LINDA_ALCOHOL_TRUTH }));
    expect(e.snapshot().facts["F-alcohol"]?.stage).toBe("corrected");
  });
});

describe("graded lie stance on the brain path (#84, DIRECTOR=llm, fake brain)", () => {
  it("a brain pushing `correct` on every challenge never gets Frank's lie corrected; the stance still grades 0 → 1 → 2", async () => {
    const seen: SpeakerContext[] = [];
    const template = new TemplateSpeaker();
    const recording: Speaker = {
      stream(ctx, signal) {
        seen.push(structuredClone(ctx));
        return template.stream(ctx, signal);
      },
    };
    const brain: LlmDirector = {
      decide: async (input) => {
        const base: BrainDecision = { analysis: { topics: [], acts: [] }, releases: [], iceReleases: [], deflections: [], reason: "fake" };
        const evidence = /alcohol|drinking|drink/i.exec(input.utterance)?.[0];
        if (!evidence) return base;
        return {
          ...base,
          analysis: { topics: [{ topic: "alcohol", evidence }], acts: ["points_out_discrepancy"] },
          releases: [{ factId: "F-alcohol", toStage: "corrected", addressedBy: "direct", evidence }],
          lie: { factId: "F-alcohol", action: "correct" },
        };
      },
    };
    const e = createEngineFactory({ brain: () => brain, speakers: { ...defaultDeps().speakers, template: () => recording } }).create({
      caseFile: ANGINA,
      personaId: "P-downplayer",
      llm: scriptedLlm([]),
      config: { speaker: "template", speakerModel: "none", director: "llm", brainTimeoutMs: 1000 },
    });
    await run(e, UP_TO_LIE, seen);
    expect(e.snapshot().facts["F-alcohol"]?.stage).toBe("untruth"); // the out-of-order `corrected` was coerced (#71)
    const levels: (number | undefined)[] = [];
    for (const line of CHALLENGES.slice(0, 3)) {
      const r = await e.respond(line);
      e.commit(r.replyId, { heardText: await collectText(r), interrupted: false });
      const events = (await r.done).events ?? [];
      expect(events.filter((ev) => ev.startsWith("brain_"))).toEqual([]); // the brain decided, no rule fallback
      expect(events.some((ev) => ev.startsWith("release_blocked:F-alcohol"))).toBe(true); // the guard refused it
      const ctx = seen[seen.length - 1]!;
      levels.push(ctx.lieStance?.level);
      expect(ctx.factsNow.some((f) => f.stage === "corrected")).toBe(false);
      expect(JSON.stringify(buildSpeakerMessages(ctx))).not.toContain(ALCOHOL_TRUTH);
    }
    expect(levels).toEqual([0, 1, 2]);
    expect(e.snapshot().facts["F-alcohol"]?.stage).toBe("untruth");
  });
});

describe("stance rendering (#84)", () => {
  const base = { stated: "Just a glass at the weekend.", stance: "Gets short", doNotAdd: ["how many glasses"] };
  it("every level keeps the statement, forbids an admission and carries no truth", () => {
    for (const level of [0, 1, 2] as const) {
      const line = lieStanceLine({ ...base, level });
      expect(line).toContain('"Just a glass at the weekend."');
      expect(line).toContain("Do not admit any mistake");
      expect(line).toContain("how many glasses");
      expect(line).not.toContain(ALCOHOL_TRUTH);
    }
    expect(lieStanceLine({ ...base, level: 1 })).toContain("less firmly");
    expect(lieStanceLine({ ...base, level: 2 })).toContain("getting hard for you");
    expect(lieStanceLine(base)).toBe(lieStanceLine({ ...base, level: 0 }));
  });

  it("stanceLevel caps at 2", () => {
    expect([undefined, 0, 1, 2, 7].map(stanceLevel)).toEqual([0, 0, 1, 2, 2]);
  });
});

describe("lieStanceFor", () => {
  const facts = effectiveFactMap(ANGINA, "P-downplayer");
  const base = (turn: number, facts: SessionState["facts"]): SessionState => ({
    sessionId: "s", caseId: ANGINA.caseId, personaId: "P-downplayer", turn, rapport: 0.4,
    affect: { anxiety: 0, irritation: 0, sadness: 0, pain: 0, embarrassment: 0, label: "neutral", intensity: 0 },
    facts, ice: {}, history: [], ended: false,
  });
  const plan = (turn: number, topics: TurnPlan["analysis"]["topics"], acts: TurnPlan["analysis"]["acts"] = []): TurnPlan => ({
    turn, analysis: { topics, acts, source: "rules", ms: 0 }, releases: [], iceReleases: [], deflections: [], rapport: 0.4,
    affect: { anxiety: 0, irritation: 0, sadness: 0, pain: 0, embarrassment: 0, label: "neutral", intensity: 0 },
  });

  it("points_out_discrepancy right after the topic counts; much later it does not", () => {
    const state = base(6, { "F-alcohol": { stage: "untruth", spokenAtTurn: 5, addressedTurns: [5] } });
    expect(lieStanceFor(facts, state, plan(6, [], ["points_out_discrepancy"]))?.stated).toBe("Just a glass at the weekend.");
    const later = base(9, { "F-alcohol": { stage: "untruth", spokenAtTurn: 5, addressedTurns: [5] } });
    expect(lieStanceFor(facts, later, plan(9, [], ["points_out_discrepancy"]))).toBeUndefined();
  });

  it("no stance for an honest error, nor when the plan corrects the lie this turn", () => {
    const state = base(11, {
      "F-med-bp": { stage: "untruth", spokenAtTurn: 10, addressedTurns: [10] },
      "F-alcohol": { stage: "untruth", spokenAtTurn: 5, addressedTurns: [5] },
    });
    expect(lieStanceFor(facts, state, plan(11, ["medication"]))).toBeUndefined();
    const caught = { ...plan(11, ["alcohol"]), releases: [{ id: "F-alcohol" as const, toStage: "corrected" as const, say: "x", because: "x" }] };
    expect(lieStanceFor(facts, state, caught)).toBeUndefined();
  });

  it("#84: level = earlier challenges; a correction this turn still wins over level 2", () => {
    const state = base(9, { "F-alcohol": { stage: "untruth", spokenAtTurn: 5, addressedTurns: [5, 6, 7], challengeCount: 1 } });
    expect(lieStanceFor(facts, state, plan(9, ["alcohol"]))?.level).toBe(1);
    expect(challengedUntruth(facts, state, plan(9, ["alcohol"]))).toBe("F-alcohol");
    const many = base(9, { "F-alcohol": { stage: "untruth", spokenAtTurn: 5, addressedTurns: [5], challengeCount: 5 } });
    expect(lieStanceFor(facts, many, plan(9, ["alcohol"]))?.level).toBe(2);
    const caught = { ...plan(9, ["alcohol"]), releases: [{ id: "F-alcohol" as const, toStage: "corrected" as const, say: "x", because: "x" }] };
    expect(lieStanceFor(facts, many, caught)).toBeUndefined();
    expect(challengedUntruth(facts, many, caught)).toBeUndefined();
  });

  /**
   * #104 (D-CM70), from the 1851 lie-pressure P-worrier run: the lie was stated at t2 (alcohol); t3 "Are you sure about
   * that?" came back with topic concerns, t4 "Really? It doesn't add up." with no topic and points_out_discrepancy. The
   * old window (topic this turn or the last) counted neither, so t4 got no stance. Now a doubt or a
   * points_out_discrepancy counts while the untruth was spoken or challenged within the last 2 turns.
   */
  describe("#104 D-CM70: doubts within 2 turns of the untruth (1851 lie-pressure P-worrier t3-t4)", () => {
    const worrier = effectiveFactMap(ANGINA, "P-worrier");
    const T3 = "Are you sure about that?";
    const T4 = "Really? It doesn't add up.";
    const at = (turn: number, fs: SessionState["facts"][keyof SessionState["facts"]]) => base(turn, { "F-alcohol": fs! });

    it("t4 points_out_discrepancy after a t3 on another topic counts (the 1851 miss)", () => {
      const state = at(4, { stage: "untruth", spokenAtTurn: 2, addressedTurns: [2] });
      expect(challengedUntruth(worrier, state, plan(4, [], ["points_out_discrepancy"]), T4)).toBe("F-alcohol");
      expect(challengedUntruth(worrier, state, plan(4, [], ["points_out_discrepancy"]))).toBe("F-alcohol"); // by the act alone
      expect(lieStanceFor(worrier, state, plan(4, [], ["points_out_discrepancy"]), T4)).toMatchObject({ stated: "Oh, hardly anything, a glass now and then.", level: 0 });
    });

    it("t3 'Are you sure about that?' tagged concerns / closed_question counts as a doubt by its wording", () => {
      const state = at(3, { stage: "untruth", spokenAtTurn: 2, addressedTurns: [2] });
      expect(challengedUntruth(worrier, state, plan(3, ["concerns"], ["closed_question"]), T3)).toBe("F-alcohol");
      expect(challengedUntruth(worrier, state, plan(3, ["concerns"], ["closed_question"]))).toBeUndefined(); // no words, no act
    });

    it("t3 then t4: the second doubt grades to level 1 (challengedAtTurn keeps the window open)", () => {
      const state = at(4, { stage: "untruth", spokenAtTurn: 2, addressedTurns: [2], challengeCount: 1, challengedAtTurn: 3 });
      expect(lieStanceFor(worrier, state, plan(4, ["chief_complaint"], ["points_out_discrepancy"]), T4)?.level).toBe(1);
      const later = at(5, { stage: "untruth", spokenAtTurn: 2, addressedTurns: [2], challengeCount: 2, challengedAtTurn: 4 });
      expect(lieStanceFor(worrier, later, plan(5, [], ["closed_question"]), "Seriously?")?.level).toBe(2);
    });

    it("a doubt more than 2 turns after the untruth (and its last challenge) does not count", () => {
      const state = at(6, { stage: "untruth", spokenAtTurn: 2, addressedTurns: [2], challengeCount: 1, challengedAtTurn: 3 });
      expect(challengedUntruth(worrier, state, plan(6, [], ["points_out_discrepancy"]), T4)).toBeUndefined();
      expect(challengedUntruth(worrier, state, plan(6, [], []), T3)).toBeUndefined();
    });

    it("no doubt, no challenge: a plain question right after the lie is not one", () => {
      const state = at(3, { stage: "untruth", spokenAtTurn: 2, addressedTurns: [2] });
      expect(challengedUntruth(worrier, state, plan(3, ["family_history"], ["closed_question"]), "Does anyone in your family have heart trouble?")).toBeUndefined();
    });

    it("a correction this turn still wins over a doubt", () => {
      const state = at(3, { stage: "untruth", spokenAtTurn: 2, addressedTurns: [2] });
      const caught = { ...plan(3, [], ["points_out_discrepancy"]), releases: [{ id: "F-alcohol" as const, toStage: "corrected" as const, say: "x", because: "x" }] };
      expect(challengedUntruth(worrier, state, caught, T3)).toBeUndefined();
    });
  });

  describe("isDoubt (#104, D-CM70)", () => {
    it.each([
      "Are you sure about that?",
      "Really? It doesn't add up.",
      "Really?",
      "Is that really true?",
      "Come on.",
      "Come on, how much is it really?",
      "Hmm, seriously?",
      "Honestly?",
      "That doesn't add up.",
      "Tell me the truth, please.",
    ])("doubt: %s", (text) => expect(isDoubt(text)).toBe(true));

    it.each([
      "Does it really hurt when you climb stairs?",
      "Are you sure there is no pain at rest at all?",
      "Sure, tell me more.",
      "How much do you drink?",
      // cold review of #104: openers and cues only as whole sentences / full phrases
      "Really bad?",
      "Honestly, how much do you drink?",
      "Honestly I feel for you",
      "Seriously, how long has it been?",
      "Come on in",
      "What is the truth about your drinking?",
      "Is that true for your wife too",
      "You sure you want to stay?",
      "Is that right? Tell me more",
      "",
      undefined,
    ])("no doubt: %s", (text) => expect(isDoubt(text)).toBe(false));
  });

  it("falls back to the default stance when the case has none", () => {
    const bare = new Map(facts);
    const alcohol = structuredClone(facts.get("F-alcohol")) as MvpFact;
    if (alcohol.untruth?.kind === "lie") {
      delete alcohol.untruth.maintainStance;
      delete alcohol.untruth.doNotAdd;
    }
    bare.set("F-alcohol", alcohol);
    const state = base(7, { "F-alcohol": { stage: "untruth", spokenAtTurn: 5, addressedTurns: [5] } });
    expect(lieStanceFor(bare, state, plan(7, ["alcohol"]))).toEqual({ stated: "Just a glass at the weekend.", stance: DEFAULT_LIE_STANCE, level: 0 });
  });
});

describe("case schema (§1 0.2.6)", () => {
  const withLie = (patch: Record<string, unknown>) => {
    const c = structuredClone(ANGINA) as unknown as { medical: { facts: { id: string; untruth?: Record<string, unknown> }[] } };
    const f = c.medical.facts.find((x) => x.id === "F-alcohol");
    if (f?.untruth) Object.assign(f.untruth, patch);
    return c;
  };
  it("accepts maintainStance / doNotAdd and rejects wrong types", () => {
    expect(caseSchema.safeParse(ANGINA).success).toBe(true);
    expect(caseSchema.safeParse(withLie({ maintainStance: 5 })).success).toBe(false);
    expect(caseSchema.safeParse(withLie({ doNotAdd: [""] })).success).toBe(false);
  });

  it("the demo cases cover their untruth kinds (contradiction in angina deferred to Stage 2, #30)", () => {
    const kinds = (id: string) =>
      [...new Set(loadRepoCase(id).medical.facts.flatMap((f) => (f.untruth ? [f.untruth.kind] : [])))].sort();
    expect(kinds("angina-stable-001")).toEqual(["honest_error", "lie"]);
    expect(kinds("pneumonia-cap-001")).toContain("contradiction");
    expect(kinds("t2dm-newonset-001")).toContain("lie");
  });
});
