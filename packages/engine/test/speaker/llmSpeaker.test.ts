import { describe, expect, it } from "vitest";
import type { EngineConfig, LlmClient, LlmRequest, LlmStreamItem } from "@vip/shared";
import { createLlmSpeaker } from "../../src/speaker/llmSpeaker.js";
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
  it("sends model, token cap, reasoning none and meta", async () => {
    const seen: LlmRequest[] = [];
    const speaker = createLlmSpeaker(fakeLlm(["Hi."], seen), config);
    for await (const _ of speaker.stream(worrierMidTurn, new AbortController().signal)) void _;
    const req = seen[0] as LlmRequest & { meta?: { kind: string; ctx: unknown } };
    expect(req.model).toBe("fake-model");
    expect(req.maxTokens).toBe(60 * worrierMidTurn.maxSentences);
    expect(req.reasoning).toBe("none");
    expect(req.meta?.kind).toBe("actor");
    expect(req.meta?.ctx).toBe(worrierMidTurn);
    expect(req.messages[0]!.role).toBe("system");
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

  it("yields nothing when already aborted", async () => {
    const ac = new AbortController();
    ac.abort();
    const speaker = createLlmSpeaker(fakeLlm(["a"]), config);
    const got: LlmStreamItem[] = [];
    for await (const item of speaker.stream(worrierMidTurn, ac.signal)) got.push(item);
    expect(got).toEqual([]);
  });
});
