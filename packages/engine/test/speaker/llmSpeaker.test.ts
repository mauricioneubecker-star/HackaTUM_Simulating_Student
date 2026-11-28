import { describe, expect, it } from "vitest";
import type { EngineConfig, LlmClient, LlmRequest, LlmStreamItem, SpeakerContext } from "@vip/shared";
import { modelParams } from "../../src/llm/util.js";
import { createLlmSpeaker } from "../../src/speaker/llmSpeaker.js";
import { effectiveMaxSentences } from "../../src/speaker/prompt.js";
import { createMarkupParser } from "../../src/speaker/markupParser.js";
import { worrierMidTurn } from "../fixtures/contexts.js";

const config = { speakerModel: "fake-model" } as EngineConfig;

/** In-test fake LlmClient: yields the given deltas, then usage; records the request. */
function fakeLlm(deltas: string[], seen: LlmRequest[] = []): LlmClient {
  return {
    async *stream(req: LlmRequest): AsyncIterable<LlmStreamItem> {
      seen.push(req);
      for (const text of deltas) {
        if (req.signal?.aborted) return;
        yield { type: "delta", text };
        await Promise.resolve();
      }
      yield { type: "usage", inputTokens: 100, outputTokens: 10, cachedTokens: 50 };
    },
  };
}

describe("createLlmSpeaker", () => {
  it("sends model, token cap, model params and meta", async () => {
    const seen: LlmRequest[] = [];
    const speaker = createLlmSpeaker(fakeLlm(["Hi."], seen), config);
    for await (const _ of speaker.stream(worrierMidTurn, new AbortController().signal)) void _;
    const req = seen[0]!;
    expect(req.model).toBe("fake-model");
    expect(req.maxTokens).toBe(60 * worrierMidTurn.maxSentences + 20);
    expect(req.reasoning).toBeUndefined();
    expect(req.temperature).toBe(0.7);
    expect(req.meta?.kind).toBe("actor");
    expect(req.meta?.ctx).toBe(worrierMidTurn);
    expect(req.meta?.stages).toBeUndefined();
    expect(req.messages[0]!.role).toBe("system");
  });

  it("review #2: gpt-6 speaker model gets reasoning none and no temperature", async () => {
    const seen: LlmRequest[] = [];
    const speaker = createLlmSpeaker(fakeLlm(["Hi."], seen), { speakerModel: "gpt-6-luna" } as EngineConfig);
    for await (const _ of speaker.stream(worrierMidTurn, new AbortController().signal)) void _;
    expect(seen[0]!.reasoning).toBe("none");
    expect("temperature" in seen[0]!).toBe(false);
  });

  it("review #2: fills meta.stages from ctx.factsNow[].stage", async () => {
    const seen: LlmRequest[] = [];
    const ctx: SpeakerContext = {
      ...worrierMidTurn,
      factsNow: [
        { id: "F-alcohol", say: "Oh, hardly anything, a glass now and then.", stage: "untruth" },
        { id: "F-breath", say: "I get a bit out of puff with it, yes." },
      ],
    };
    const speaker = createLlmSpeaker(fakeLlm(["Hi."], seen), config);
    for await (const _ of speaker.stream(ctx, new AbortController().signal)) void _;
    expect(seen[0]!.meta?.stages).toEqual({ "F-alcohol": "untruth" });
  });

  it("review #2: token cap follows the effective sentence limit when facts outnumber maxSentences", async () => {
    const seen: LlmRequest[] = [];
    const facts = ["a", "b", "c", "d", "e"].map((x) => ({ id: `F-${x}` as const, say: `Fact ${x}.` }));
    const ctx: SpeakerContext = { ...worrierMidTurn, maxSentences: 2, factsNow: facts, iceNow: [{ id: "I-idea", text: "idea" }] };
    expect(effectiveMaxSentences(ctx)).toBe(6);
    expect(effectiveMaxSentences({ ...ctx, isOpening: true })).toBe(7);
    expect(effectiveMaxSentences(worrierMidTurn)).toBe(worrierMidTurn.maxSentences);
    const speaker = createLlmSpeaker(fakeLlm(["Hi."], seen), config);
    for await (const _ of speaker.stream(ctx, new AbortController().signal)) void _;
    expect(seen[0]!.maxTokens).toBeGreaterThanOrEqual(40 * 6 + 20);
  });

  it("passes deltas and usage through; markup split across chunks parses cleanly", async () => {
    const speaker = createLlmSpeaker(fakeLlm(["[sig", "hs] Yes, a bit out of pu", "ff.{F-bre", "ath}"]), config);
    const parser = createMarkupParser(worrierMidTurn.allowedTags);
    let clean = "";
    const items: LlmStreamItem[] = [];
    for await (const item of speaker.stream(worrierMidTurn, new AbortController().signal)) {
      items.push(item);
      if (item.type === "delta") clean += parser.push(item.text);
    }
    clean += parser.end();
    expect(clean).toBe("Yes, a bit out of puff.");
    expect(parser.sentences()[0]).toMatchObject({ tags: ["sighs"], refs: ["F-breath"] });
    expect(items.at(-1)).toMatchObject({ type: "usage", inputTokens: 100, cachedTokens: 50 });
  });

  it("stops when aborted", async () => {
    const ac = new AbortController();
    const speaker = createLlmSpeaker(fakeLlm(["a", "b", "c", "d"]), config);
    const got: string[] = [];
    for await (const item of speaker.stream(worrierMidTurn, ac.signal)) {
      if (item.type === "delta") got.push(item.text);
      ac.abort();
    }
    expect(got).toEqual(["a"]);
  });

  it("review #2: modelParams maps model families to reasoning / temperature", () => {
    expect(modelParams("gpt-6-luna")).toEqual({ reasoning: "none" });
    expect(modelParams("o4-mini")).toEqual({ reasoning: "none" });
    expect(modelParams("o3")).toEqual({ reasoning: "none" });
    expect(modelParams("gpt-5-mini")).toEqual({ reasoning: "minimal" });
    // #59: gpt-5.x point releases reject "minimal" (OpenAI 400); the default SPEAKER_MODEL is one of them.
    expect(modelParams("gpt-5.4-mini")).toEqual({ reasoning: "none" });
    expect(modelParams("GPT-5.1")).toEqual({ reasoning: "none" });
    expect(modelParams("gpt-4.1-mini")).toEqual({ temperature: 0.7 });
    expect(modelParams("gpt-4o")).toEqual({ temperature: 0.7 });
    expect(modelParams("some-other-model")).toEqual({ temperature: 0.7 });
  });

  it("yields nothing when already aborted", async () => {
    const ac = new AbortController();
    ac.abort();
    const speaker = createLlmSpeaker(fakeLlm(["a"]), config);
    const got: LlmStreamItem[] = [];
    for await (const item of speaker.stream(worrierMidTurn, ac.signal)) got.push(item);
    expect(got).toEqual([]);
  });
});
