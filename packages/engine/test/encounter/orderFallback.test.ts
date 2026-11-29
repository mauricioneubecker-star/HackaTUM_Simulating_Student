/**
 * T-LM13 (#135 follow-up): the live order failures of 2026-11-28 (logs d4dfaddb…, ba009e39…), replayed through the
 * Encounter on the real engine (real parser, real guard, real rule Director, template speaker) with a scripted brain.
 * No network, no paid call.
 *
 *  (a) "Hi, let's do a x-ray." -> the brain's acts were not a list: the whole decision was rejected, no order;
 *  (b) "lets do a chest xray" -> brain timeout: fallback, no order (and the chest-pain fact was released);
 *  (c) "Let's do MRI" -> the brain heard no order: no ask-back;
 *  (d) "lets do an x-ray" -> the brain invented the region chest: no ask-back;
 *  (e) "Let's do an X-ray of your leg." -> no order (leg is no ImagingRegion).
 */
import { describe, expect, it } from "vitest";
import type {
  BrainDecision,
  DiagnosticResult,
  EncounterOptions,
  EngineConfig,
  OrderLogLine,
  TurnLogLine,
} from "@vip/shared";
import { loadRepoCase } from "@vip/shared/testing/contract";
import { parseBrainDecision } from "../../src/brain/schema.js";
import { createEncounter } from "../../src/encounter/index.js";
import { createEngineFactory } from "../../src/engine/factory.js";
import { NO_ORDER_PROBES } from "../fixtures/orderProbes.js";

const CASE = loadRepoCase("angina-stable-001");
/** Encounter mode (text / voice). */
type EncounterMode = EncounterOptions["mode"];
const CONFIG: EngineConfig = { speaker: "template", speakerModel: "none", director: "llm", brainTimeoutMs: 100 };

/** A brain decision that hears nothing. */
const NOTHING: BrainDecision = { analysis: { topics: [], acts: [] }, releases: [], iceReleases: [], deflections: [], reason: "test" };

/**
 * What the scripted brain does for one turn: a decision, raw model text (parsed by the real parser), `timeout` (never
 * answers; the engine's timer fires) or `fail` (rejects).
 */
type Step = BrainDecision | { modelText: string } | "timeout" | "fail";

/**
 * A text or voice Encounter on the real engine whose brain follows `script`, one step per student turn.
 * @param script Brain steps.
 * @param mode Encounter mode.
 * @returns A function for one heard turn, the diagnostic results, the turn lines and the order lines.
 */
async function encounter(script: Step[], mode: EncounterMode = "text", config: EngineConfig = CONFIG) {
  let n = 0;
  const engine = createEngineFactory({
    brain: () => ({
      decide: async (_input, signal) => {
        const step = script[n++] ?? NOTHING;
        if (step === "timeout") {
          return new Promise<BrainDecision>((_, reject) => signal.addEventListener("abort", () => reject(signal.reason), { once: true }));
        }
        if (step === "fail") throw Object.assign(new Error("scripted brain failure"), { code: "llm_error" });
        return "modelText" in step ? parseBrainDecision(step.modelText) : step;
      },
    }),
  }).create({ caseFile: CASE, personaId: "P-downplayer", llm: { stream: async function* () {} }, config, sessionId: "order-fallback" });
  const lines: TurnLogLine[] = [];
  const orders: OrderLogLine[] = [];
  const enc = createEncounter({
    engine,
    caseFile: CASE,
    logger: { write: (l) => void lines.push(l), writeOrder: (l) => void orders.push(l), close: async () => undefined },
    mode,
    debug: false,
    allowDebug: false,
    models: { speaker: "template" },
  });
  const results: DiagnosticResult[] = [];
  enc.on((ev) => {
    if (ev.kind === "state" && ev.event.type === "diagnostic_result") results.push(ev.event.result);
  });
  const say = async (text?: string): Promise<string> => {
    const r = text === undefined ? await enc.open() : await enc.turn(text);
    let heard = "";
    for await (const d of r.text) heard += d;
    await enc.commit(r.replyId, { heardText: heard, interrupted: false });
    return heard;
  };
  await say();
  const last = (): TurnLogLine => lines.at(-1)!;
  return { say, results, lines, orders, last, engine };
}

/**
 * @param line A turn line.
 * @returns Its order-related events.
 */
const orderEvents = (line: TurnLogLine): string[] => line.events.filter((e) => e.startsWith("order"));

describe("live order failures, replayed through the Encounter (T-LM13)", () => {
  it("(a) acts as a string no longer reject the decision; the matcher's X-ray asks back; 'The chest.' places it", async () => {
    const raw = JSON.stringify({ analysis: { topics: [], acts: "greeting" }, releases: [], iceReleases: [], deflections: [], reason: "x" });
    const { say, results, orders, last } = await encounter([{ modelText: raw }, NOTHING]);
    expect(await say("Hi, let's do a x-ray.")).toContain("An X-ray of what, doctor?");
    expect(last().director?.source).toBe("llm");
    expect(last().events).toEqual(expect.arrayContaining(["brain_lenient:analysis.acts", "order_fallback:xray", "order_incomplete:xray"]));
    expect(last().events).not.toContain("brain_fallback");
    expect(last().acts).toContain("greeting");
    expect(results).toEqual([]);
    await say("The chest.");
    expect(results.map((r) => [r.method, r.region, r.available])).toEqual([["xray", "chest", true]]);
    expect(orders).toEqual([expect.objectContaining({ kind: "order", method: "xray", region: "chest", source: "speech" })]);
    expect(orderEvents(last())).toEqual(expect.arrayContaining(["order_fallback:xray:chest", "order:xray:chest"]));
    expect(last().released).toEqual([]);
  });

  it("(a') a decision that still fails the schema: rule fallback, the matcher's X-ray still asks back", async () => {
    const { say, results, last } = await encounter([{ modelText: JSON.stringify({ analysis: { acts: [] } }) }]);
    expect(await say("Hi, let's do a x-ray.")).toContain("An X-ray of what, doctor?");
    expect(last().events).toEqual(expect.arrayContaining(["brain_fallback", "brain_error:schema:analysis.topics", "order_fallback:xray", "order_incomplete:xray"]));
    expect(results).toEqual([]);
  });

  it("(b) brain timeout: the matcher places the chest X-ray, and the order words release nothing", async () => {
    const { say, results, orders, last, engine } = await encounter(["timeout"]);
    await say("lets do a chest xray");
    expect(last().events).toEqual(expect.arrayContaining(["brain_fallback", "brain_error:timeout", "order_fallback:xray:chest", "order:xray:chest"]));
    expect(results.map((r) => [r.method, r.region, r.available])).toEqual([["xray", "chest", true]]);
    expect(orders).toEqual([expect.objectContaining({ method: "xray", region: "chest", source: "speech" })]);
    expect(last().topics).toEqual([]);
    expect(last().released).toEqual([]);
    expect(engine.snapshot().facts["F-pain"]?.stage).toBe("hidden");
  });

  it("(b') brain timeout on a mixed turn: the question is still answered, the order placed", async () => {
    const { say, results, last } = await encounter(["timeout"]);
    await say("Do you smoke? Let's do a chest x-ray.");
    expect(last().topics).toContain("smoking");
    expect(last().released.map((r) => r.id)).toContain("F-smoking");
    expect(last().released.map((r) => r.id)).not.toContain("F-pain");
    expect(results.map((r) => [r.method, r.region])).toEqual([["xray", "chest"]]);
  });

  it.each<EncounterMode>(["text", "voice"])(
    "(c) %s: the brain hears no order in 'Let's do MRI': the matcher's MRI asks back; 'my knee' places the knee MRI",
    async (mode) => {
      const { say, results, orders, last } = await encounter([NOTHING, NOTHING], mode);
      expect(await say("Let's do MRI")).toBe("An MRI of what, doctor?");
      expect(orderEvents(last())).toEqual(expect.arrayContaining(["order_fallback:mri", "order_incomplete:mri"]));
      expect(results).toEqual([]);
      expect(await say("my knee")).toBe("Okay, doctor.");
      expect(results.map((r) => [r.method, r.region, r.available])).toEqual([["mri", "knee", true]]);
      expect(orders).toEqual([expect.objectContaining({ method: "mri", region: "knee", source: "speech", mode })]);
      expect(orderEvents(last())).toEqual(expect.arrayContaining(["order_fallback:mri:knee", "order:mri:knee"]));
      // Answered once: the same words a turn later order nothing.
      await say("my knee");
      expect(results).toHaveLength(1);
    },
  );

  it("(c') the ask-back answer on a brain-fallback turn places the order too (voice)", async () => {
    const { say, results, last } = await encounter([NOTHING, "fail"], "voice");
    expect(await say("Let's do an X-ray.")).toBe("An X-ray of what, doctor?");
    await say("The chest.");
    expect(last().events).toEqual(expect.arrayContaining(["brain_fallback", "order_fallback:xray:chest", "order:xray:chest"]));
    expect(last().released).toEqual([]);
    expect(results.map((r) => [r.method, r.region])).toEqual([["xray", "chest"]]);
  });

  it("(d) the brain invents region chest for 'lets do an x-ray': the region is dropped and the patient asks back", async () => {
    const invented: BrainDecision = { ...NOTHING, orders: [{ method: "xray", region: "chest", evidence: "x-ray" }] };
    const answered: BrainDecision = { ...NOTHING, orders: [{ method: "xray", region: "chest", evidence: "chest" }] };
    const { say, results, orders, last } = await encounter([invented, answered]);
    expect(await say("lets do an x-ray")).toBe("An X-ray of what, doctor?");
    expect(orderEvents(last())).toEqual(expect.arrayContaining(["order_region_dropped:xray:chest", "order_incomplete:xray"]));
    expect(results).toEqual([]);
    expect(orders).toEqual([]);
    // The answer to the ask-back keeps the brain's region.
    expect(await say("Of your chest.")).toBe("Okay, doctor.");
    expect(results.map((r) => [r.method, r.region])).toEqual([["xray", "chest"]]);
    expect(orderEvents(last())).toContain("order:xray:chest");
    expect(orderEvents(last()).filter((e) => e.startsWith("order_region"))).toEqual([]);
  });

  it("(d') a named region stays: 'Let's do an X-ray of your chest.' with the brain's chest order", async () => {
    const named: BrainDecision = { ...NOTHING, orders: [{ method: "xray", region: "chest", evidence: "X-ray of your chest" }] };
    const { say, results, last } = await encounter([named]);
    expect(await say("Let's do an X-ray of your chest.")).toBe("Okay, doctor.");
    expect(results.map((r) => [r.method, r.region])).toEqual([["xray", "chest"]]);
    expect(orderEvents(last()).filter((e) => e.startsWith("order_region") || e.startsWith("order_fallback"))).toEqual([]);
  });

  it("(e) 'Let's do an X-ray of your leg.': a region-unknown order, placed without a region, no ask-back", async () => {
    const { say, results, orders, last } = await encounter([NOTHING]);
    expect(await say("Let's do an X-ray of your leg.")).toBe("Okay, doctor.");
    expect(orderEvents(last())).toEqual(expect.arrayContaining(["order_fallback:xray:other", "order:xray", "order_region_unknown:xray"]));
    // Angina: the only X-ray entry is the chest film, so a leg X-ray is not available.
    expect(results).toEqual([{ method: "xray", available: false }]);
    expect(orders).toEqual([expect.objectContaining({ method: "xray", available: false, source: "speech" })]);
    expect(last().released).toEqual([]);
  });

  it("negatives: a past-test question or a negated order places nothing, also on a fallback turn", async () => {
    const { say, results, orders, lines } = await encounter(["fail", NOTHING, "fail"]);
    for (const text of ["Have you ever had an X-ray?", "When was your last blood test?", "Let's not do an MRI."]) {
      await say(text);
      expect(orderEvents(lines.at(-1)!), text).toEqual([]);
    }
    expect(results).toEqual([]);
    expect(orders).toEqual([]);
  });

  it("the brain's own order wins: no matcher event when the brain kept an order", async () => {
    const ecg: BrainDecision = { ...NOTHING, orders: [{ method: "ecg", evidence: "ECG" }] };
    const { say, results, last } = await encounter([ecg]);
    await say("Let's get an ECG and some bloods.");
    expect(results.map((r) => r.method)).toEqual(["ecg"]);
    expect(orderEvents(last()).filter((e) => e.startsWith("order_fallback"))).toEqual([]);
  });

  it.each<["brain no-order", Step] | ["brain failed", Step]>([
    ["brain no-order", NOTHING],
    ["brain failed", "fail"],
  ])("review probes (%s): questions and history talk place no order", async (_label, step) => {
    const { say, results, orders, lines } = await encounter(NO_ORDER_PROBES.map(() => step));
    for (const text of NO_ORDER_PROBES) {
      await say(text);
      expect(orderEvents(lines.at(-1)!), text).toEqual([]);
    }
    expect(results).toEqual([]);
    expect(orders).toEqual([]);
  });

  it("brain path: the brain's no-order wins over a non-explicit phrasing; an explicit proposal still orders", async () => {
    const { say, results, last } = await encounter([NOTHING, NOTHING, NOTHING]);
    await say("Get a chest X-ray, please.");
    expect(orderEvents(last())).toEqual([]);
    await say("You need an X-ray of your lower back.");
    expect(orderEvents(last())).toEqual([]);
    expect(results).toEqual([]);
    await say("Can we get an ECG?");
    expect(orderEvents(last())).toEqual(expect.arrayContaining(["order_fallback:ecg", "order:ecg"]));
    expect(results.map((r) => r.method)).toEqual(["ecg"]);
  });

  it("fallback path: the full phrase list ('Get a chest X-ray, please.' on a brain failure)", async () => {
    const { say, results, last } = await encounter(["fail"]);
    await say("Get a chest X-ray, please.");
    expect(orderEvents(last())).toEqual(expect.arrayContaining(["order_fallback:xray:chest", "order:xray:chest"]));
    expect(results.map((r) => [r.method, r.region])).toEqual([["xray", "chest"]]);
  });

  it("fallback path: a history question before the trigger in the same sentence is still answered", async () => {
    const { say, results, last } = await encounter(["timeout"]);
    await say("Tell me about your smoking, then let's do a chest x-ray.");
    expect(last().topics).toContain("smoking");
    expect(last().released.map((r) => r.id)).toContain("F-smoking");
    expect(results.map((r) => [r.method, r.region])).toEqual([["xray", "chest"]]);
  });

  it("region guard: a body part after a spoken filler keeps the brain's region", async () => {
    const chest: BrainDecision = { ...NOTHING, orders: [{ method: "xray", region: "chest", evidence: "X-ray" }] };
    const { say, results, last } = await encounter([chest]);
    expect(await say("Let's do an X-ray, um, of your chest.")).toBe("Okay, doctor.");
    expect(results.map((r) => [r.method, r.region])).toEqual([["xray", "chest"]]);
    expect(orderEvents(last()).filter((e) => e.startsWith("order_region"))).toEqual([]);
  });

  it("pending ask-back: a brain region that differs from the body-part answer is replaced by the answer", async () => {
    const wrong: BrainDecision = { ...NOTHING, orders: [{ method: "xray", region: "chest", evidence: "knee" }] };
    const { say, results, last } = await encounter([NOTHING, wrong]);
    expect(await say("Let's do an X-ray.")).toBe("An X-ray of what, doctor?");
    await say("My knee.");
    expect(orderEvents(last())).toEqual(expect.arrayContaining(["order_region_set:xray:knee", "order:xray:knee"]));
    expect(results.map((r) => [r.method, r.region])).toEqual([["xray", "knee"]]);
  });

  it("review round 2: a choice of tests on the brain path is no order (no ask-back, no fallback event)", async () => {
    const { say, results, orders, last } = await encounter([NOTHING, NOTHING]);
    for (const text of ["Let's do an X-ray or an MRI.", "Shall we do an X-ray or an MRI?"]) {
      expect(await say(text), text).not.toContain("of what");
      expect(orderEvents(last()), text).toEqual([]);
    }
    expect(results).toEqual([]);
    expect(orders).toEqual([]);
  });

  it("review round 2: a retraction cancels the order before it; an order after it stands (brain path)", async () => {
    const { say, results, last } = await encounter([NOTHING, NOTHING]);
    await say("Let's do an x-ray. Actually, never mind.");
    expect(orderEvents(last())).toEqual([]);
    expect(await say("Let's do an X-ray. Actually no, let's do an MRI.")).toBe("An MRI of what, doctor?");
    expect(orderEvents(last())).toEqual(expect.arrayContaining(["order_fallback:mri", "order_incomplete:mri"]));
    expect(orderEvents(last()).filter((e) => e.includes("xray"))).toEqual([]);
    expect(results).toEqual([]);
  });

  it("review round 2: 'back of your hand' keeps the brain's hand (no lumbar_spine)", async () => {
    const hand: BrainDecision = { ...NOTHING, orders: [{ method: "xray", region: "hand", evidence: "x-ray" }] };
    const { say, results, last } = await encounter([hand]);
    await say("Let's do an x-ray of the back of your hand.");
    expect(results.map((r) => [r.method, r.region])).toEqual([["xray", "hand"]]);
    expect(orderEvents(last())).toContain("order:xray:hand");
    expect(orderEvents(last()).filter((e) => e.startsWith("order_region"))).toEqual([]);
  });

  it("review round 2: a spoken self-correction of the body part keeps the brain's corrected region", async () => {
    const knee: BrainDecision = { ...NOTHING, orders: [{ method: "xray", region: "knee", evidence: "x-ray" }] };
    const { say, results, last } = await encounter([knee]);
    await say("Let's do an x-ray of your chest, uh, I mean knee.");
    expect(results.map((r) => [r.method, r.region])).toEqual([["xray", "knee"]]);
    expect(orderEvents(last()).filter((e) => e.startsWith("order_region"))).toEqual([]);
  });

  it("review round 2: 'let me do an ECG' / 'let's take some blood' add the order the brain missed", async () => {
    const { say, results, last } = await encounter([NOTHING, NOTHING]);
    await say("Let me do an ECG.");
    expect(orderEvents(last())).toEqual(expect.arrayContaining(["order_fallback:ecg", "order:ecg"]));
    await say("Let's take some blood.");
    expect(orderEvents(last())).toEqual(expect.arrayContaining(["order_fallback:labs", "order:labs"]));
    expect(results.map((r) => r.method)).toEqual(["ecg", "labs"]);
  });

  it("review round 2, fallback path: 'I've ordered an x-ray.' asks back; 'the x-ray from your GP' orders nothing", async () => {
    const { say, results, last } = await encounter(["fail", "fail"]);
    expect(await say("I want the x-ray from your GP.")).not.toContain("of what");
    expect(orderEvents(last())).toEqual([]);
    expect(await say("I've ordered an x-ray.")).toContain("An X-ray of what, doctor?");
    expect(orderEvents(last())).toEqual(expect.arrayContaining(["order_fallback:xray", "order_incomplete:xray"]));
    expect(results).toEqual([]);
  });

  it("review round 3: a definite determiner is the brain's call on the brain path; with the brain failed it orders", async () => {
    const { say, results, last } = await encounter([NOTHING, "fail"]);
    expect(await say("Let's do the x-ray.")).not.toContain("of what");
    expect(orderEvents(last())).toEqual([]);
    expect(await say("Let's do the x-ray.")).toContain("An X-ray of what, doctor?");
    expect(orderEvents(last())).toEqual(expect.arrayContaining(["order_fallback:xray", "order_incomplete:xray"]));
    expect(results).toEqual([]);
  });

  it("review round 3: an order with a question after the comma orders and the question is still answered", async () => {
    const fallback = await encounter(["fail"]);
    await fallback.say("We'll do an ECG, when did the pain start?");
    expect(orderEvents(fallback.last())).toEqual(expect.arrayContaining(["order_fallback:ecg", "order:ecg"]));
    expect(fallback.last().topics).toContain("onset");
    expect(fallback.results.map((r) => r.method)).toEqual(["ecg"]);
    const brain = await encounter([NOTHING, NOTHING]);
    await brain.say("Let's do an x-ray, is that okay?");
    expect(orderEvents(brain.last())).toEqual(expect.arrayContaining(["order_fallback:xray", "order_incomplete:xray"]));
    await brain.say("I'll order an ECG, is that alright with you?");
    expect(orderEvents(brain.last())).toEqual(expect.arrayContaining(["order_fallback:ecg", "order:ecg"]));
  });

  it("review round 3: a retraction two sentences later does not take the order back (brain path)", async () => {
    const { say, results, last } = await encounter([NOTHING]);
    await say("Let's do bloods. Any family history? Never mind, you told me.");
    expect(orderEvents(last())).toEqual(expect.arrayContaining(["order_fallback:labs", "order:labs"]));
    expect(results.map((r) => r.method)).toEqual(["labs"]);
  });

  it("review round 3: 'a CXR' keeps the brain's chest; without a brain order the matcher places the chest X-ray", async () => {
    const chest: BrainDecision = { ...NOTHING, orders: [{ method: "xray", region: "chest", evidence: "CXR" }] };
    const kept = await encounter([chest]);
    expect(await kept.say("I'll order a CXR.")).toBe("Okay, doctor.");
    expect(kept.results.map((r) => [r.method, r.region])).toEqual([["xray", "chest"]]);
    expect(orderEvents(kept.last()).filter((e) => e.startsWith("order_region") || e.startsWith("order_fallback"))).toEqual([]);
    const matched = await encounter([NOTHING]);
    await matched.say("I'll order a CXR.");
    expect(orderEvents(matched.last())).toEqual(expect.arrayContaining(["order_fallback:xray:chest", "order:xray:chest"]));
    expect(matched.results.map((r) => [r.method, r.region])).toEqual([["xray", "chest"]]);
  });

  it("ORDER_SPEECH=off: no matcher, no region guard, no topic stripping (the pre-T-LM13 behaviour)", async () => {
    const off: EngineConfig = { ...CONFIG, orderSpeech: false };
    const on = await encounter(["timeout"]);
    await on.say("lets do a chest xray");
    const { say, results, orders, lines } = await encounter(["timeout", { ...NOTHING, orders: [{ method: "xray", region: "chest", evidence: "x-ray" }] }], "text", off);
    await say("lets do a chest xray");
    const first = lines.at(-1)!;
    expect(orderEvents(first)).toEqual([]);
    expect(first.events).toContain("brain_fallback");
    // The topics come from the whole utterance again (the matcher would have read them without the order words).
    expect(on.last().topics).toEqual([]);
    expect(first.topics).not.toEqual([]);
    await say("lets do an x-ray");
    expect(orderEvents(lines.at(-1)!)).toEqual([]);
    expect(results).toEqual([]);
    expect(orders).toEqual([]);
  });
});
