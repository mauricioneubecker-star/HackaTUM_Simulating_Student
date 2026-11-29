/** #180: real engine + authored case, fake brain/template speaker, no network or paid model. */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import type { BrainDecision, PatientEngine } from "@vip/shared";
import { collectText, loadRepoCase } from "@vip/shared/testing/contract";
import { createEngineFactory } from "../../src/engine/factory.js";

const CASE = loadRepoCase("angina-stable-001");
const FRANK = JSON.parse(readFileSync(new URL("../../evals/angina-claude-frank.json", import.meta.url), "utf8")) as { turns: string[] };

/** Start the actual engine; only the optional brain is scripted. */
async function opened(decision?: BrainDecision): Promise<PatientEngine> {
  const e = createEngineFactory(decision ? { brain: () => ({ decide: async () => decision }) } : {}).create({
    caseFile: CASE,
    personaId: "P-downplayer",
    llm: { stream: async function* () {} },
    config: { speaker: "template", speakerModel: "none", director: decision ? "llm" : "rules", brainTimeoutMs: 500 },
    sessionId: "asked-negatives",
  });
  const r = await e.open();
  e.commit(r.replyId, { heardText: await collectText(r), interrupted: false });
  return e;
}

/** Hear and commit one turn so later questions use the actual heard history. */
async function ask(e: PatientEngine, question: string) {
  const r = await e.respond(question);
  const heard = await collectText(r);
  const result = await r.done;
  e.commit(r.replyId, { heardText: heard, interrupted: false });
  return { plan: r.plan, heard, result };
}

/** A brain's proposed authored negative fact, with evidence that may be unrelated. */
function negativeProposal(evidence: string, topic: "associated_symptoms" | "cough"): BrainDecision {
  return {
    analysis: { topics: [{ topic, evidence }], acts: ["closed_question"] },
    releases: [{ factId: "F-neg-infection", toStage: "full", addressedBy: "direct", evidence }],
    iceReleases: [],
    deflections: [],
    reason: "offline #180 regression",
  };
}

describe("asked case negatives (#180)", () => {
  it("answers the frozen Frank T5/T6 negatives alongside genuinely asked breathlessness", async () => {
    const e = await opened();
    for (const q of FRANK.turns.slice(0, 4)) await ask(e, q);
    const fifth = await ask(e, FRANK.turns[4]!);
    expect(fifth.plan.releases.map((r) => r.id)).toContain("F-breath");
    expect(fifth.plan.releases.map((r) => r.id)).not.toContain("F-neg-infection");
    expect(fifth.heard).toMatch(/no sweating or nausea/i);
    expect(fifth.heard).toMatch(/no dizziness/i);
    expect(fifth.heard).toMatch(/no palpitations or racing heart/i);
    expect(fifth.heard).not.toMatch(/fever|cough/i);
    const sixth = await ask(e, FRANK.turns[5]!);
    expect(sixth.heard).toMatch(/no sweating or nausea/i);
    expect(sixth.heard).not.toMatch(/rather not say|fever|cough/i);
  });

  it("a case-authored negative needs no rapport unlock and does not release a hidden positive fact", async () => {
    const e = await opened();
    const r = await ask(e, "Any sweating or nausea with the pain?");
    expect(r.heard).toMatch(/no sweating or nausea/i);
    expect(r.heard).not.toMatch(/rather not say|fever|cough/i);
    expect(r.plan.releases.map((f) => f.id)).not.toContain("F-breath");
    expect(e.snapshot().facts["F-breath"]?.stage ?? "hidden").toBe("hidden");
    expect(e.snapshot().facts["F-alcohol"]?.stage ?? "hidden").toBe("hidden");
  });

  it("rejects a genuinely unrelated negative fact proposed by the brain", async () => {
    const e = await opened(negativeProposal("sweating or nausea", "associated_symptoms"));
    const r = await ask(e, "Any sweating or nausea?");
    expect(r.result.director?.source).toBe("llm");
    expect(r.plan.releases.map((f) => f.id)).not.toContain("F-neg-infection");
    expect(r.heard).toMatch(/no sweating or nausea/i);
    expect(r.heard).not.toMatch(/fever|cough/i);
    expect(e.snapshot().facts["F-neg-infection"]?.stage ?? "hidden").toBe("hidden");
  });

  it("preserves the indivisible authored fever/cough fact when cough is actually asked", async () => {
    const e = await opened(negativeProposal("cough", "cough"));
    const r = await ask(e, "Have you had any cough?");
    expect(r.plan.releases.map((f) => f.id)).toContain("F-neg-infection");
    expect(r.heard).toContain("No, no fever or cough.");
    expect(e.snapshot().facts["F-neg-infection"]?.stage).toBe("full");
  });
});
