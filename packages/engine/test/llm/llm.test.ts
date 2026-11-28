/**
 * Tests of the LLM clients (fake, OpenAI with mocked fetch, replay). No network, no key.
 */
import { join } from "node:path";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import type { BrainInput, EngineConfig, LlmRequest, LlmStreamItem, MvpCaseFile, PersonaId, SpeakerContext } from "@vip/shared";
import { FakeLlmClient, createLlmClientFor, createOpenAiLlmClient, createReplayLlmClient } from "../../src/llm/index.js";
import { createLlmSpeaker } from "../../src/speaker/llmSpeaker.js";
import { downplayerMidTurn } from "../fixtures/contexts.js";

const CASES = join(import.meta.dirname, "../../../../cases");
const base: LlmRequest = { model: "m", messages: [{ role: "user", content: "hi" }] };

/**
 * Collect a stream.
 * @param it Stream.
 * @returns Items.
 */
async function collect(it: AsyncIterable<LlmStreamItem>): Promise<LlmStreamItem[]> {
  const out: LlmStreamItem[] = [];
  for await (const x of it) out.push(x);
  return out;
}

/**
 * Concatenate delta text.
 * @param items Stream items.
 * @returns Text.
 */
const text = (items: LlmStreamItem[]): string => items.map((i) => (i.type === "delta" ? i.text : "")).join("");

describe("FakeLlmClient", () => {
  it("emits chunks then usage", async () => {
    const items = await collect(new FakeLlmClient(["a ", "b"]).stream(base));
    expect(text(items)).toBe("a b");
    expect(items.at(-1)?.type).toBe("usage");
  });

  it("abort stops the stream", async () => {
    const ac = new AbortController();
    const seen: string[] = [];
    for await (const x of new FakeLlmClient(["a", "b", "c"], { deltaMs: 20 }).stream({ ...base, signal: ac.signal })) {
      if (x.type === "delta") seen.push(x.text);
      ac.abort();
    }
    expect(seen).toEqual(["a"]);
  });
});

/**
 * Build an SSE Response from JSON chunks.
 * @param chunks Chunk objects.
 * @returns Response with an event-stream body.
 */
function sse(chunks: object[]): Response {
  const body = chunks.map((c) => `data: ${JSON.stringify(c)}\n\n`).join("") + "data: [DONE]\n\n";
  return new Response(body, { status: 200, headers: { "content-type": "text/event-stream" } });
}

describe("createOpenAiLlmClient (mocked fetch)", () => {
  it("maps params and usage", async () => {
    let sent: Record<string, unknown> = {};
    const fakeFetch = (async (_url: unknown, init?: RequestInit) => {
      sent = JSON.parse(String(init?.body)) as Record<string, unknown>;
      return sse([
        { id: "1", object: "chat.completion.chunk", created: 1, model: "m", choices: [{ index: 0, delta: { content: "Hel" }, finish_reason: null }] },
        { id: "1", object: "chat.completion.chunk", created: 1, model: "m", choices: [{ index: 0, delta: { content: "lo" }, finish_reason: "stop" }] },
        { id: "1", object: "chat.completion.chunk", created: 1, model: "m", choices: [],
          usage: { prompt_tokens: 10, completion_tokens: 2, total_tokens: 12, prompt_tokens_details: { cached_tokens: 7 } } },
      ]);
    }) as typeof fetch;
    const c = createOpenAiLlmClient({ apiKey: "test-key", fetch: fakeFetch });
    const items = await collect(c.stream({ ...base, maxTokens: 50, temperature: 0.5, reasoning: "none", serviceTier: "fast" }));
    expect(text(items)).toBe("Hello");
    expect(items.at(-1)).toEqual({ type: "usage", inputTokens: 10, outputTokens: 2, cachedTokens: 7 });
    expect(sent["stream_options"]).toEqual({ include_usage: true });
    expect(sent["max_completion_tokens"]).toBe(50);
    expect(sent["temperature"]).toBe(0.5);
    expect(sent["reasoning_effort"]).toBe("none");
    expect(sent["service_tier"]).toBe("priority");
    expect(sent["stream"]).toBe(true);
  });

  it("omits optional params when unset", async () => {
    let sent: Record<string, unknown> = {};
    const fakeFetch = (async (_u: unknown, init?: RequestInit) => {
      sent = JSON.parse(String(init?.body)) as Record<string, unknown>;
      return sse([]);
    }) as typeof fetch;
    await collect(createOpenAiLlmClient({ apiKey: "k", fetch: fakeFetch }).stream(base));
    for (const k of ["temperature", "max_completion_tokens", "reasoning_effort", "service_tier"]) expect(k in sent).toBe(false);
  });

  it("review #2: yields a zero usage item last when the stream has no usage chunk", async () => {
    const fakeFetch = (async () => sse([
      { id: "1", object: "chat.completion.chunk", created: 1, model: "m", choices: [{ index: 0, delta: { content: "Hi" }, finish_reason: "stop" }] },
    ])) as typeof fetch;
    const items = await collect(createOpenAiLlmClient({ apiKey: "k", fetch: fakeFetch }).stream(base));
    expect(text(items)).toBe("Hi");
    expect(items.at(-1)).toEqual({ type: "usage", inputTokens: 0, outputTokens: 0 });
    expect(items.filter((i) => i.type === "usage")).toHaveLength(1);
  });

  it("throws without a key (message never contains one)", async () => {
    const prev = process.env["OPENAI_API_KEY"];
    delete process.env["OPENAI_API_KEY"];
    try {
      await expect(collect(createOpenAiLlmClient().stream(base))).rejects.toThrow(/no API key/);
    } finally {
      if (prev !== undefined) process.env["OPENAI_API_KEY"] = prev;
    }
  });
});

/**
 * Minimal actor context for the angina downplayer.
 * @param over Overrides.
 * @returns Context.
 */
function ctx(over: Partial<SpeakerContext> = {}): SpeakerContext {
  return {
    isOpening: false, studentUtterance: "Do you smoke?", factsNow: [{ id: "F-smoking", say: "x" }],
    deflections: [], iceNow: [], history: [], factsSaid: [], iceSaid: [], negatives: [], ...over,
  } as unknown as SpeakerContext;
}
const actorReq = (c: SpeakerContext, stage: "vague" | "full" = "vague"): LlmRequest => ({
  ...base, meta: { kind: "actor", personaId: "P-downplayer", ctx: c, stages: { "F-smoking": stage } },
});

describe("createReplayLlmClient", () => {
  const client = createReplayLlmClient({ casesDir: CASES, seed: 7 });

  it("actor: vague smoking phrase from the bank, with ref markup", async () => {
    const t = text(await collect(client.stream(actorReq(ctx()))));
    expect(t).toBe("Now and then. {F-smoking}");
  });

  it("actor: same seed gives same text, stage selects phrase", async () => {
    const a = text(await collect(createReplayLlmClient({ casesDir: CASES, seed: 3 }).stream(actorReq(ctx(), "full"))));
    const b = text(await collect(createReplayLlmClient({ casesDir: CASES, seed: 3 }).stream(actorReq(ctx(), "full"))));
    expect(a).toBe(b);
    expect(a).toContain("Twenty a day");
  });

  it("actor: opening uses an opener; end appends the exit line", async () => {
    const t = text(await collect(client.stream(actorReq(ctx({ isOpening: true, factsNow: [], end: { exitLine: "Bye." } })))));
    expect(t).toMatch(/nothing/);
    expect(t.endsWith("Bye.")).toBe(true);
  });

  it("actor: identical deflection phrases are said once per reply (#49, RUNBOOK #13 fever + cough)", async () => {
    const two = [{ topic: "fever", reason: "not_in_case" }, { topic: "cough", reason: "not_in_case" }] as SpeakerContext["deflections"];
    const many = [...two, { topic: "travel", reason: "not_in_case" }, { topic: "allergies", reason: "not_in_case" }] as SpeakerContext["deflections"];
    for (const seed of [1, 2, 3, 4, 5, 6, 7, 8]) {
      const c = createReplayLlmClient({ casesDir: CASES, seed });
      for (const deflections of [two, many]) {
        const t = text(await collect(c.stream(actorReq(ctx({ studentUtterance: "Any fever or cough lately?", factsNow: [], deflections })))));
        for (const phrase of ["No, nothing like that.", "Not that I know of."]) expect(t.split(phrase).length - 1).toBeLessThanOrEqual(1);
        expect(t.length).toBeGreaterThan(0);
      }
    }
  });

  it("no meta: lay negative", async () => {
    expect(text(await collect(client.stream(base)))).toBe("Not that I've noticed.");
  });

  it("firstTokenMs is honoured", async () => {
    const slow = createReplayLlmClient({ casesDir: CASES, firstTokenMs: 60 });
    const t0 = Date.now();
    for await (const x of slow.stream(base)) { if (x.type === "delta") break; }
    expect(Date.now() - t0).toBeGreaterThanOrEqual(55);
  });

  it("abort stops the stream", async () => {
    const slow = createReplayLlmClient({ casesDir: CASES, deltaMs: 20 });
    const ac = new AbortController();
    let n = 0;
    for await (const x of slow.stream({ ...base, signal: ac.signal })) {
      if (x.type === "delta") n++;
      ac.abort();
    }
    expect(n).toBe(1);
  });

  const caseFile = JSON.parse(readFileSync(join(CASES, "angina-stable-001.case.json"), "utf8")) as MvpCaseFile;
  const brainReq = (utterance: string): LlmRequest => ({
    ...base,
    meta: { kind: "brain", brain: { caseFile, personaId: "P-downplayer", state: { facts: {} }, history: [], utterance, turn: 1 } as unknown as BrainInput },
  });

  it("brain: matches a labelled student line (normalised)", async () => {
    const d = JSON.parse(text(await collect(client.stream(brainReq("do you SMOKE"))))) as { releases: { factId: string; toStage: string }[]; reason: string };
    expect(d.releases.map((r) => r.factId)).toEqual(["F-smoking"]);
    expect(d.releases[0]!.toStage).toBe("vague");
    expect(d.reason).toMatch(/^replay:ang-/);
  });

  it("brain: miss gives empty decision or the injected fallback", async () => {
    const d = JSON.parse(text(await collect(client.stream(brainReq("zzz unknown line"))))) as { reason: string; releases: unknown[] };
    expect(d.reason).toBe("replay_miss");
    expect(d.releases).toEqual([]);
    const fb = createReplayLlmClient({
      casesDir: CASES,
      ruleFallback: () => ({ analysis: { topics: [], acts: ["unclear"] }, releases: [], iceReleases: [], deflections: [], reason: "rules" }),
    });
    const d2 = JSON.parse(text(await collect(fb.stream(brainReq("zzz unknown line"))))) as { reason: string };
    expect(d2.reason).toBe("rules");
  });

  const alcohol = (stage?: "untruth" | "vague" | "corrected"): SpeakerContext =>
    ctx({ factsNow: [{ id: "F-alcohol", say: "ENGINE WORDING.", ...(stage ? { stage } : {}) }] });
  const req = (c: SpeakerContext, personaId = "P-downplayer", stages?: Record<string, "untruth">): LlmRequest => ({
    ...base, meta: { kind: "actor", personaId: personaId as PersonaId, ctx: c, ...(stages ? { stages } : {}) },
  });

  it("review #2: an uncaught lie (stage untruth) gives the stated phrase, never the truth", async () => {
    const t = text(await collect(client.stream(req(alcohol(), "P-downplayer", { "F-alcohol": "untruth" }))));
    expect(t).toBe("Just a glass at the weekend. {F-alcohol}");
    const viaFact = text(await collect(client.stream(req(alcohol("untruth")))));
    expect(viaFact).toBe("Just a glass at the weekend. {F-alcohol}");
  });

  it("review #2: unknown stage gives the engine's wording with its id, never the full phrase", async () => {
    const t = text(await collect(client.stream(req(alcohol()))));
    expect(t).toBe("ENGINE WORDING. {F-alcohol}");
    expect(t).not.toContain("bottle");
    // Known stage the bank lacks (no `vague` for F-alcohol): also the engine's wording.
    expect(text(await collect(client.stream(req(alcohol("vague")))))).toBe("ENGINE WORDING. {F-alcohol}");
  });

  it("review #2: a released fact without a bank entry is still said, with its id", async () => {
    const c = ctx({ factsNow: [{ id: "F-nobank", say: "Something new.", stage: "full" }] });
    expect(text(await collect(client.stream(req(c))))).toBe("Something new. {F-nobank}");
  });

  it("review #2: the stage reaches replay through LlmSpeaker -> meta.stages", async () => {
    const speaker = createLlmSpeaker(client, { speakerModel: "replay" } as EngineConfig);
    const c: SpeakerContext = {
      ...downplayerMidTurn,
      personaId: "P-downplayer" as PersonaId,
      factsNow: [{ id: "F-alcohol", say: "ENGINE WORDING.", stage: "corrected" }],
    };
    let t = "";
    for await (const x of speaker.stream(c, new AbortController().signal)) if (x.type === "delta") t += x.text;
    expect(t).toContain("More like a bottle of wine most evenings. {F-alcohol}");
    expect(t).not.toContain("ENGINE WORDING");
  });

  it("review #2: P-worrier's own lie (persona factOverrides) through brain and actor", async () => {
    const worrierBrain: LlmRequest = {
      ...base,
      meta: { kind: "brain", brain: { caseFile, personaId: "P-worrier", state: { facts: {} }, history: [], utterance: "How much alcohol do you drink in a typical week?", turn: 1 } as unknown as BrainInput },
    };
    const d = JSON.parse(text(await collect(client.stream(worrierBrain)))) as { releases: { factId: string; toStage: "untruth" }[] };
    expect(d.releases).toMatchObject([{ factId: "F-alcohol", toStage: "untruth" }]);
    const t = text(await collect(client.stream(req(alcohol(), "P-worrier", { "F-alcohol": d.releases[0]!.toStage }))));
    expect(t).toContain("hardly anything, a glass now and then");
    expect(t).not.toContain("bottle");
  });

  it("review #2: replay brain merges factOverrides before choosing the stage", async () => {
    // Variant of the case where only P-worrier lies about alcohol (case-level untruth removed).
    const variant = structuredClone(caseFile);
    delete (variant.medical.facts.find((f) => f.id === "F-alcohol") as { untruth?: unknown }).untruth;
    const stageFor = async (personaId: string): Promise<string> => {
      const r: LlmRequest = {
        ...base,
        meta: { kind: "brain", brain: { caseFile: variant, personaId, state: { facts: {} }, history: [], utterance: "How much alcohol do you drink in a typical week?", turn: 1 } as unknown as BrainInput },
      };
      return (JSON.parse(text(await collect(client.stream(r)))) as { releases: { toStage: string }[] }).releases[0]!.toStage;
    };
    expect(await stageFor("P-worrier")).toBe("untruth");
    expect(await stageFor("P-downplayer")).toBe("full");
  });

  it("createLlmClientFor picks by mode", async () => {
    expect(text(await collect(createLlmClientFor("fake", { fake: { script: ["x"] } }).stream(base)))).toBe("x");
    expect(text(await collect(createLlmClientFor("replay", { replay: { casesDir: CASES } }).stream(base)))).toContain("Not that");
    expect(() => createLlmClientFor("replay")).toThrow();
  });
});
