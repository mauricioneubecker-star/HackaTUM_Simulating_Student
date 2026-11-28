/**
 * #30 (T-CM21): a scripted lie holds under a challenge that does not catch it, with a stance line for the actor;
 * the truth never reaches the SpeakerContext or the prompt. Rule Director, TemplateSpeaker, no network.
 */
import { describe, expect, it } from "vitest";
import type { MvpFact, PatientEngine, SessionState, Speaker, SpeakerContext, TurnPlan } from "@vip/shared";
import { collectText, loadRepoCase } from "@vip/shared/testing/contract";
import { caseSchema } from "../../src/cases/schema.js";
import { createRuleAnalyzer } from "../../src/director/analyzer.js";
import { effectiveFactMap } from "../../src/director/caseView.js";
import { createRulePolicy } from "../../src/director/policy.js";
import { defaultDeps } from "../../src/engine/deps.js";
import { createEngineFactory } from "../../src/engine/factory.js";
import { DEFAULT_LIE_STANCE, lieStanceFor } from "../../src/engine/lieStance.js";
import { TemplateSpeaker } from "../../src/engine/stubs.js";
import { buildSpeakerMessages } from "../../src/speaker/prompt.js";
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
    });
    const prompt = JSON.stringify(buildSpeakerMessages(ctx));
    expect(prompt).toContain("Just a glass at the weekend.");
    expect(prompt).toContain("Do not admit any mistake");
    expect(JSON.stringify(ctx)).not.toContain(ALCOHOL_TRUTH);
    expect(prompt).not.toContain(ALCOHOL_TRUTH);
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

describe("lieStanceFor", () => {
  const facts = effectiveFactMap(ANGINA, "P-downplayer");
  const base = (turn: number, facts: SessionState["facts"]): SessionState => ({
    sessionId: "s", caseId: ANGINA.caseId, personaId: "P-downplayer", turn, rapport: 0.4,
    affect: { anxiety: 0, irritation: 0, sadness: 0, pain: 0, embarrassment: 0, label: "calm", intensity: 0 },
    facts, ice: {}, history: [], ended: false,
  });
  const plan = (turn: number, topics: TurnPlan["analysis"]["topics"], acts: TurnPlan["analysis"]["acts"] = []): TurnPlan => ({
    turn, analysis: { topics, acts, source: "rules", ms: 0 }, releases: [], iceReleases: [], deflections: [], rapport: 0.4,
    affect: { anxiety: 0, irritation: 0, sadness: 0, pain: 0, embarrassment: 0, label: "calm", intensity: 0 },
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

  it("falls back to the default stance when the case has none", () => {
    const bare = new Map(facts);
    const alcohol = structuredClone(facts.get("F-alcohol")) as MvpFact;
    if (alcohol.untruth?.kind === "lie") {
      delete alcohol.untruth.maintainStance;
      delete alcohol.untruth.doNotAdd;
    }
    bare.set("F-alcohol", alcohol);
    const state = base(7, { "F-alcohol": { stage: "untruth", spokenAtTurn: 5, addressedTurns: [5] } });
    expect(lieStanceFor(bare, state, plan(7, ["alcohol"]))).toEqual({ stated: "Just a glass at the weekend.", stance: DEFAULT_LIE_STANCE });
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
