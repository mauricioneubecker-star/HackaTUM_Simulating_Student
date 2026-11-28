/**
 * #135 (T-LM9) step A2: the patient's reaction to a spoken order (`SpeakerContext.orders`): the speaker instruction
 * (chat prompt, realtime prompt, plain stand-in), the fixed wording of the free speakers (template speaker, replay
 * actor) and the engine's deterministic `needsRegion`. No network.
 */
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import type { LlmRequest, LlmStreamItem, PersonaId, SpeakerContext, TurnPlan } from "@vip/shared";
import { findRepoRoot } from "../../src/engine/config.js";
import { plainSpeakerPrompt, speakerOrders } from "../../src/engine/context.js";
import { TemplateSpeaker } from "../../src/engine/stubs.js";
import { createReplayLlmClient } from "../../src/llm/replay.js";
import { askBackLine, askBackMethods, ORDER_ACK_LINE, orderLines, orderReplyLines } from "../../src/speaker/orderLines.js";
import { buildSpeakerMessages, turnLines } from "../../src/speaker/prompt.js";
import { renderSpeakerPrompt } from "../../src/speaker/renderSpeakerPrompt.js";
import { downplayerMidTurn, worrierEnding, worrierMidTurn } from "../fixtures/contexts.js";

const XRAY_OPEN: SpeakerContext["orders"] = [{ method: "xray", needsRegion: true }];
const MRI_OPEN: SpeakerContext["orders"] = [{ method: "mri", needsRegion: true }];
const XRAY_CHEST: SpeakerContext["orders"] = [{ method: "xray", region: "chest" }];
const ECG: SpeakerContext["orders"] = [{ method: "ecg" }];

/** A mid-interview turn with nothing to say (no fact, ICE item or deflection). */
const QUIET: SpeakerContext = { ...downplayerMidTurn, factsNow: [], iceNow: [], deflections: [] };

describe("speakerOrders (engine: needsRegion is set deterministically from the guarded plan)", () => {
  /** @param orders The plan's orders. */
  const of = (orders?: TurnPlan["orders"]) => speakerOrders(orders ? { orders } : {});

  it("no orders on the plan: the field stays absent", () => {
    expect(of()).toBeUndefined();
    expect(of([])).toBeUndefined();
  });

  it("an X-ray / MRI without a region needs one; with a region it is complete", () => {
    expect(of([{ method: "xray" }, { method: "mri" }])).toEqual([
      { method: "xray", needsRegion: true },
      { method: "mri", needsRegion: true },
    ]);
    expect(of([{ method: "mri", region: "knee" }])).toEqual([{ method: "mri", region: "knee" }]);
  });

  it("review of A2: a named body part that is no region (regionUnknown) is not asked back for; it is acknowledged", () => {
    const orders = of([{ method: "xray", regionUnknown: true }, { method: "mri" }]);
    expect(orders).toEqual([{ method: "xray" }, { method: "mri", needsRegion: true }]);
    expect(orderReplyLines({ orders: of([{ method: "xray", regionUnknown: true }]) }, true)).toEqual(["Okay, doctor."]);
  });

  it("labs and ECG never need a region and never carry one", () => {
    expect(of([{ method: "labs" }, { method: "ecg", region: "chest" }])).toEqual([{ method: "labs" }, { method: "ecg" }]);
  });
});

describe("orderLines (speaker instruction)", () => {
  it("no orders: no line", () => {
    expect(orderLines({})).toEqual([]);
    expect(orderLines({ orders: [] })).toEqual([]);
  });

  it("an imaging order without a body part: ask back in one short lay question, name no body part", () => {
    const [line, ...rest] = orderLines({ orders: XRAY_OPEN });
    expect(rest).toEqual([]);
    expect(line).toContain("The doctor wants an X-ray but did not say which part of your body.");
    expect(line).toContain('"An X-ray of what, doctor?"');
    expect(line).toContain("Do not name or guess a body part.");
    expect(line).toContain("Answer anything else the doctor asked first");
    expect(orderLines({ orders: MRI_OPEN })[0]).toContain('"An MRI of what, doctor?"');
    // The instruction itself names no body part.
    expect(line).not.toMatch(/\b(chest|head|hand|knee|spine|lung|heart)\b/i);
  });

  it("a complete order: a brief acknowledgement, nothing about a result", () => {
    for (const orders of [XRAY_CHEST, ECG]) {
      const lines = orderLines({ orders });
      expect(lines).toHaveLength(1);
      expect(lines[0]).toContain("The doctor is arranging a test.");
      expect(lines[0]).toContain('"Okay, doctor."');
      expect(lines[0]).toContain("Never guess, describe or ask about a result.");
      // Neither the method nor the region is repeated to the patient.
      expect(lines[0]).not.toMatch(/chest|x-ray|ecg/i);
    }
  });

  it("both kinds in one turn give both lines; a method is asked back once", () => {
    const lines = orderLines({ orders: [...ECG!, ...XRAY_OPEN!, ...XRAY_OPEN!, ...MRI_OPEN!] });
    expect(lines).toHaveLength(3);
    expect(lines[0]).toContain("an X-ray");
    expect(lines[1]).toContain("an MRI");
    expect(lines[2]).toContain("arranging a test");
  });
});

describe("speaker prompts carry the order lines only on a turn with orders", () => {
  const contexts = [downplayerMidTurn, worrierMidTurn, worrierEnding, QUIET];

  it("without orders no renderer has an order line; an empty list renders like no list", () => {
    for (const ctx of contexts) {
      const empty: SpeakerContext = { ...ctx, orders: [] };
      expect(buildSpeakerMessages(empty)).toEqual(buildSpeakerMessages(ctx));
      expect(renderSpeakerPrompt(empty)).toBe(renderSpeakerPrompt(ctx));
      expect(plainSpeakerPrompt(empty)).toBe(plainSpeakerPrompt(ctx));
      for (const text of [buildSpeakerMessages(ctx).map((m) => m.content).join("\n"), renderSpeakerPrompt(ctx), plainSpeakerPrompt(ctx)]) {
        expect(text).not.toContain("The doctor wants");
        expect(text).not.toContain("arranging a test");
      }
    }
  });

  it("with orders the turn text is the old text plus exactly the order lines (chat and realtime)", () => {
    for (const ctx of contexts) {
      for (const orders of [XRAY_OPEN, XRAY_CHEST]) {
        const extra = orderLines({ orders });
        for (const withIds of [true, false]) {
          const before = turnLines(ctx, withIds);
          const after = turnLines({ ...ctx, orders }, withIds);
          expect(after.filter((l) => !extra.includes(l))).toEqual(before);
          expect(after.filter((l) => extra.includes(l))).toEqual(extra);
          // Before the doctor's words, which stay the last line.
          expect(after.at(-1)).toBe(before.at(-1));
        }
      }
    }
  });

  it("the chat prompt has the line in the turn message only; the system prefix stays byte-stable", () => {
    const plain = buildSpeakerMessages(downplayerMidTurn);
    const withOrder = buildSpeakerMessages({ ...downplayerMidTurn, orders: XRAY_OPEN });
    expect(withOrder[0]).toEqual(plain[0]);
    expect(withOrder.slice(0, -1)).toEqual(plain.slice(0, -1));
    expect(withOrder.at(-1)!.content).toContain(orderLines({ orders: XRAY_OPEN })[0]);
  });

  it("the realtime prompt (external speaker) and the plain stand-in get the same instruction", () => {
    for (const orders of [XRAY_OPEN, MRI_OPEN, ECG]) {
      const [line] = orderLines({ orders });
      expect(renderSpeakerPrompt({ ...downplayerMidTurn, orders })).toContain(line);
      expect(plainSpeakerPrompt({ ...downplayerMidTurn, orders })).toContain(line);
    }
  });
});

describe("free speakers: fixed wording", () => {
  it("orderReplyLines: the ask-back per method, else the acknowledgement only when nothing else is said", () => {
    expect(orderReplyLines({}, true)).toEqual([]);
    expect(orderReplyLines({ orders: XRAY_OPEN }, true)).toEqual(["An X-ray of what, doctor?"]);
    expect(orderReplyLines({ orders: MRI_OPEN }, false)).toEqual(["An MRI of what, doctor?"]);
    expect(orderReplyLines({ orders: [...XRAY_OPEN!, ...MRI_OPEN!, ...ECG!] }, true)).toEqual(["An X-ray of what, doctor?", "An MRI of what, doctor?"]);
    expect(orderReplyLines({ orders: ECG }, true)).toEqual([ORDER_ACK_LINE]);
    expect(orderReplyLines({ orders: XRAY_CHEST }, false)).toEqual([]);
    expect(ORDER_ACK_LINE).toBe("Okay, doctor.");
    expect(askBackLine("xray")).toBe("An X-ray of what, doctor?");
    expect(askBackLine("mri")).toBe("An MRI of what, doctor?");
  });

  it("askBackMethods reads the fixed question again, and nothing else", () => {
    expect(askBackMethods("An X-ray of what, doctor?")).toEqual(["xray"]);
    expect(askBackMethods("Now and then. An MRI of what, doctor?")).toEqual(["mri"]);
    expect(askBackMethods("An X-ray of what, doctor? An MRI of what, doctor?")).toEqual(["xray", "mri"]);
    expect(askBackMethods("Okay, doctor.")).toEqual([]);
    expect(askBackMethods("An X-ray of what")).toEqual([]);
  });

  it("template speaker: exactly the ask-back for an order without a body part", () => {
    expect(TemplateSpeaker.compose({ ...QUIET, orders: XRAY_OPEN })).toBe("An X-ray of what, doctor?");
    expect(TemplateSpeaker.compose({ ...QUIET, orders: MRI_OPEN })).toBe("An MRI of what, doctor?");
  });

  it("template speaker: 'Okay, doctor.' for a turn that is only a complete order, 'Mm.' without orders", () => {
    expect(TemplateSpeaker.compose({ ...QUIET, orders: XRAY_CHEST })).toBe("Okay, doctor.");
    expect(TemplateSpeaker.compose({ ...QUIET, orders: ECG })).toBe("Okay, doctor.");
    expect(TemplateSpeaker.compose(QUIET)).toBe("Mm.");
  });

  it("template speaker: a mixed turn answers first and asks back last; a complete order adds nothing to an answer", () => {
    const answer: SpeakerContext = { ...QUIET, factsNow: [{ id: "F-smoking", say: "Now and then.", stage: "vague" }] };
    expect(TemplateSpeaker.compose({ ...answer, orders: XRAY_OPEN })).toBe("Now and then. {F-smoking} An X-ray of what, doctor?");
    expect(TemplateSpeaker.compose({ ...answer, orders: ECG })).toBe("Now and then. {F-smoking}");
    expect(TemplateSpeaker.compose({ ...QUIET, deflections: [{ topic: "travel", reason: "not_in_case" }], orders: MRI_OPEN })).toBe(
      "Not that I've noticed. An MRI of what, doctor?",
    );
  });

  describe("replay actor", () => {
    const client = createReplayLlmClient({ casesDir: join(findRepoRoot(import.meta.dirname), "cases") });
    /**
     * The replay actor's reply for a context.
     * @param ctx Speaker context.
     * @returns The raw reply text.
     */
    async function say(ctx: SpeakerContext): Promise<string> {
      const req: LlmRequest = {
        model: "replay",
        messages: [{ role: "user", content: "x" }],
        meta: { kind: "actor", personaId: "P-downplayer" as PersonaId, ctx },
      };
      let text = "";
      for await (const item of client.stream(req) as AsyncIterable<LlmStreamItem>) if (item.type === "delta") text += item.text;
      return text;
    }

    it("says exactly the ask-back / the acknowledgement on an order-only turn", async () => {
      expect(await say({ ...QUIET, orders: XRAY_OPEN })).toBe("An X-ray of what, doctor?");
      expect(await say({ ...QUIET, orders: MRI_OPEN })).toBe("An MRI of what, doctor?");
      expect(await say({ ...QUIET, orders: XRAY_CHEST })).toBe("Okay, doctor.");
    });

    it("a mixed turn keeps its answer and ends with the ask-back; without orders the reply is unchanged", async () => {
      const answer: SpeakerContext = { ...QUIET, studentUtterance: "Do you smoke?", factsNow: [{ id: "F-nobank", say: "Something new.", stage: "full" }] };
      expect(await say(answer)).toBe("Something new. {F-nobank}");
      expect(await say({ ...answer, orders: XRAY_OPEN })).toBe("Something new. {F-nobank} An X-ray of what, doctor?");
      expect(await say({ ...answer, orders: ECG })).toBe("Something new. {F-nobank}");
      const quiet = await say(QUIET);
      expect(quiet).not.toContain("doctor?");
      expect(await say({ ...QUIET, orders: [] })).toBe(quiet);
    });
  });
});
