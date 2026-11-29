/**
 * #135 (T-LM9), step A2, review: a brain-fallback turn right after the patient's ask-back. The rule Director knows
 * no orders; a bare body part ("The chest.") is the answer to "An X-ray of what, doctor?", so its keyword must not
 * release a fact. Real engine (real guard, real rule Director), scripted brain, template speaker; no network.
 */
import { describe, expect, it } from "vitest";
import type { BrainDecision, EngineConfig, PatientEngine } from "@vip/shared";
import { collectText, loadRepoCase } from "@vip/shared/testing/contract";
import { ASK_BACK_ANSWER_UNPLACED } from "../../src/engine/director.js";
import { createEngineFactory } from "../../src/engine/factory.js";

const CASE = loadRepoCase("angina-stable-001");
const CONFIG: EngineConfig = { speaker: "template", speakerModel: "none", director: "llm", brainTimeoutMs: 200 };

/** A brain decision that only orders an X-ray without a body part. */
const XRAY_NO_REGION: BrainDecision = {
  analysis: { topics: [], acts: [] },
  releases: [],
  iceReleases: [],
  deflections: [],
  orders: [{ method: "xray", evidence: "get an X-ray" }],
  reason: "test",
};
/** A brain decision that hears nothing. */
const NOTHING: BrainDecision = { analysis: { topics: [], acts: [] }, releases: [], iceReleases: [], deflections: [], reason: "test" };

/**
 * An engine whose brain answers from a script; a missing entry fails the brain call (rule fallback).
 * @param script One decision per student turn, `undefined` = the brain fails.
 * @param config Engine config.
 * @returns The engine with its opener heard.
 */
async function opened(script: (BrainDecision | undefined)[], config: EngineConfig = CONFIG): Promise<PatientEngine> {
  let n = 0;
  const e = createEngineFactory({
    brain: () => ({
      decide: async () => {
        const d = script[n++];
        if (!d) throw Object.assign(new Error("scripted brain failure"), { code: "llm_error" });
        return d;
      },
    }),
  }).create({ caseFile: CASE, personaId: "P-downplayer", llm: { stream: async function* () {} }, config, sessionId: "ask-back" });
  const r = await e.open();
  e.commit(r.replyId, { heardText: await collectText(r), interrupted: false });
  return e;
}

/**
 * One student turn, heard in full.
 * @param e Engine.
 * @param text Student utterance.
 * @returns Reply, heard text and result.
 */
async function turn(e: PatientEngine, text: string) {
  const reply = await e.respond(text);
  const heard = await collectText(reply);
  const result = await reply.done;
  e.commit(reply.replyId, { heardText: heard, interrupted: false });
  return { reply, heard, result };
}

describe("brain fallback right after an ask-back (#135 A2)", () => {
  it("control: 'The chest.' on a fallback turn with no ask-back pending is read by the rule Director (the leak this guards)", async () => {
    const e = await opened([NOTHING, undefined]);
    await turn(e, "Hello.");
    const { reply, result } = await turn(e, "The chest.");
    expect(result.events).toContain("brain_fallback");
    expect(result.events).not.toContain(ASK_BACK_ANSWER_UNPLACED);
    expect(reply.plan.analysis.topics).not.toEqual([]);
    expect(reply.plan.releases.map((r) => r.id)).toContain("F-pain");
  });

  it("'The chest.' after 'An X-ray of what, doctor?' releases nothing when the brain fails; T-LM13: the order is completed", async () => {
    const e = await opened([XRAY_NO_REGION, undefined]);
    expect((await turn(e, "Let's get an X-ray.")).heard).toBe("An X-ray of what, doctor?");
    const { reply, result } = await turn(e, "The chest.");
    expect(result.director?.source).toBe("fallback");
    expect(result.events).toEqual(expect.arrayContaining(["brain_fallback", "brain_error:llm_error", "order_fallback:xray:chest"]));
    expect(result.events).not.toContain(ASK_BACK_ANSWER_UNPLACED);
    expect(reply.plan.analysis.topics).toEqual([]);
    expect([...reply.plan.releases, ...reply.plan.iceReleases]).toEqual([]);
    expect(reply.plan.orders).toEqual([{ method: "xray", region: "chest" }]);
    expect(e.snapshot().facts["F-pain"]?.stage).toBe("hidden");
  });

  it("only a bare body part is held back: a real question after the ask-back is answered by the rule Director", async () => {
    const e = await opened([XRAY_NO_REGION, undefined]);
    await turn(e, "Let's get an X-ray.");
    const { reply, result } = await turn(e, "Where exactly is the pain in your chest?");
    expect(result.events).not.toContain(ASK_BACK_ANSWER_UNPLACED);
    expect(reply.plan.releases.map((r) => r.id)).toContain("F-pain");
  });

  it("the ask-back is pending for one turn only", async () => {
    const e = await opened([XRAY_NO_REGION, NOTHING, undefined]);
    await turn(e, "Let's get an X-ray.");
    await turn(e, "Hello.");
    const { result } = await turn(e, "The chest.");
    expect(result.events).not.toContain(ASK_BACK_ANSWER_UNPLACED);
  });

  it("kill switch (orderSpeech false): the plan carries no orders, the patient does not ask back, nothing is pending", async () => {
    const e = await opened([XRAY_NO_REGION, undefined], { ...CONFIG, orderSpeech: false });
    const first = await turn(e, "Let's get an X-ray.");
    expect("orders" in first.reply.plan).toBe(false);
    expect(first.heard).not.toContain("of what, doctor?");
    const { result } = await turn(e, "The chest.");
    expect(result.events).not.toContain(ASK_BACK_ANSWER_UNPLACED);
  });
});
