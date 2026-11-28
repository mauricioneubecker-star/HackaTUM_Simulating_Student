/**
 * T-CM3 S1.6 integration: personaDeps in defaultDeps, createLlmClient by mode, LlmSpeaker + replay end to end,
 * and the engine contract with the LLM speaker (runs once T-CM2's S1.4a `create()` exists).
 */
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import type { EngineConfig, LlmMode, LlmStreamItem, SpeakerContext } from "@vip/shared";
import { runEngineContract } from "@vip/shared/testing/contract";
import * as engine from "../../src/index.js";
import { createEngineFactory, createLlmClient, defaultDeps, FakeLlmClient, personaDeps } from "../../src/index.js";
import { downplayerMidTurn, downplayerOpening } from "../fixtures/contexts.js";

const CASES = resolve(import.meta.dirname, "../../../../cases");
const SIGNAL = new AbortController().signal;

/**
 * Collect the text deltas of a stream.
 * @param items Stream items.
 * @returns Joined delta text.
 */
async function text(items: AsyncIterable<LlmStreamItem>): Promise<string> {
  let out = "";
  for await (const i of items) if (i.type === "delta") out += i.text;
  return out;
}

/**
 * Run the real LlmSpeaker over replay and parse the markup like the engine does.
 * @param ctx Speaker context.
 * @returns Clean text.
 */
async function replayReply(ctx: SpeakerContext): Promise<string> {
  const config = { speaker: "llm", speakerModel: "test", llmMode: "replay", casesDir: CASES } as EngineConfig;
  const deps = defaultDeps();
  const speaker = deps.speakers.llm(createLlmClient(config), config);
  const parser = deps.markupParser(ctx.allowedTags);
  let clean = "";
  for await (const i of speaker.stream(ctx, SIGNAL)) if (i.type === "delta") clean += parser.push(i.text);
  return clean + parser.end();
}

describe("personaDeps wiring", () => {
  it("exports the T-CM3 names as values", () => {
    for (const n of ["personaDeps", "personaFactory", "createAffectModel", "voiceStyler", "createMarkupParser",
      "createLlmSpeaker", "renderSpeakerPrompt", "createOpenAiLlmClient", "FakeLlmClient", "createReplayLlmClient",
      "createLlmClientFor", "modelParams"]) {
      expect((engine as Record<string, unknown>)[n], n).toBeDefined();
    }
  });

  it("defaultDeps carries the real persona parts", () => {
    const deps = defaultDeps();
    expect(deps.personaFactory).toBe(personaDeps().personaFactory);
    expect(deps.renderSpeakerPrompt).toBe(personaDeps().renderSpeakerPrompt);
    expect(deps.markupParser(["sighs"]).push("Hi. {F-x}")).not.toContain("{");
  });
});

describe("createLlmClient by mode", () => {
  const base = { speaker: "llm", speakerModel: "test" } as const;

  it("is a no-op for the template speaker without brain/analyzer model", async () => {
    const client = createLlmClient({ speaker: "template", speakerModel: "none", llmMode: "live" });
    expect(await text(client.stream({ model: "x", messages: [], signal: SIGNAL }))).toBe("");
  });

  it("replay mode answers from the phrase bank", async () => {
    const client = createLlmClient({ ...base, llmMode: "replay", casesDir: CASES } as EngineConfig);
    const out = await text(client.stream({
      model: "x", messages: [], signal: SIGNAL, meta: { kind: "actor", ctx: { ...downplayerOpening, personaId: "P-downplayer" } },
    } as never));
    expect(out.length).toBeGreaterThan(0);
  });

  it("replay falls back to the repo cases dir without casesDir", () => {
    expect(typeof createLlmClient({ ...base, llmMode: "replay" }).stream).toBe("function");
  });

  it("fake mode never touches the network; live only constructs", () => {
    for (const llmMode of ["fake", "live"] as LlmMode[]) {
      expect(typeof createLlmClient({ ...base, llmMode }, { apiKey: "sk-dummy" }).stream).toBe("function");
    }
  });
});

describe("LlmSpeaker over replay (angina, P-downplayer)", () => {
  it("opener is non-empty and markup-free", async () => {
    const out = await replayReply({ ...downplayerOpening, personaId: "P-downplayer" });
    expect(out.trim().length).toBeGreaterThan(0);
    expect(out).not.toMatch(/[{[]/);
  });

  it("smoking question gets a markup-free answer", async () => {
    const ctx: SpeakerContext = {
      ...downplayerMidTurn,
      personaId: "P-downplayer",
      studentUtterance: "Do you smoke?",
      history: downplayerMidTurn.history.slice(0, 1),
      factsNow: [{ id: "F-smoking", say: "Now and then.", stage: "vague" }],
      factsSaid: [],
    };
    const out = await replayReply(ctx);
    expect(out.trim().length).toBeGreaterThan(0);
    expect(out).not.toMatch(/[{[]/);
  });
});

/** Whether T-CM2's S1.4a `create()` exists yet. */
const engineCreates = ((): boolean => {
  try {
    createEngineFactory().create({} as never);
  } catch (e) {
    return !/not implemented/.test(String(e));
  }
  return true;
})();

describe.skipIf(!engineCreates)("engine contract with the LLM speaker", () => {
  runEngineContract("real engine (llm speaker, fake LLM)", createEngineFactory(), {
    llm: new FakeLlmClient(() => "Not that I've noticed."),
    config: { speaker: "llm", speakerModel: "test" },
    lieCaughtOnFollowUp: false, // real case rules: Frank's caughtWhen also needs rapport>=0.7
  });
});
