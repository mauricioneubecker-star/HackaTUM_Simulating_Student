/**
 * #120 (T-CM54): prompt_cache_key, block history window, brain_early reaching the turn log, raw brain text in the
 * eval turn log. Fakes only, no network.
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import type { BrainDecision, DialogueTurn, EngineConfig, LlmClient, LlmRequest, LlmStreamItem } from "@vip/shared";
import { fakeEngineFactory } from "@vip/shared/testing";
import { loadRepoCase } from "@vip/shared/testing/contract";
import { BRAIN_RAW_MAX_CHARS, createBrain } from "../../src/brain/createBrain.js";
import { BRAIN_EARLY_EVENT } from "../../src/brain/early.js";
import { OUTPUT_KEYS } from "../../src/brain/prompt.js";
import { buildBrainLog } from "../../src/director/brainLog.js";
import { buildTurnLogLine } from "../../src/encounter/buildTurnLogLine.js";
import { recentHistory } from "../../src/engine/context.js";
import { parseEventsOf } from "../../src/engine/director.js";
import { buildOpenAiParams } from "../../src/llm/openai.js";
import { createLlmSpeaker } from "../../src/speaker/llmSpeaker.js";
import { worrierMidTurn } from "../fixtures/contexts.js";
import { brainInput, fullDecision } from "./fixtures.js";

const ANGINA = loadRepoCase("angina-stable-001");
const CONFIG: EngineConfig = { speakerModel: "fake-model", brainModel: "fake-model", director: "llm", llmMode: "fake" };

/**
 * @param text Answer, streamed in 9-char chunks.
 * @returns A client that records its requests.
 */
function client(text: string): LlmClient & { requests: LlmRequest[] } {
  const requests: LlmRequest[] = [];
  return {
    requests,
    async *stream(req: LlmRequest): AsyncIterable<LlmStreamItem> {
      requests.push(req);
      for (let i = 0; i < text.length; i += 9) yield { type: "delta", text: text.slice(i, i + 9) };
      yield { type: "usage", inputTokens: 1, outputTokens: 1 };
    },
  };
}

/**
 * @param d Decision.
 * @returns Compact JSON in the prompt's key order, `reason` last.
 */
function ordered(d: BrainDecision): string {
  const rec = d as unknown as Record<string, unknown>;
  const out: Record<string, unknown> = {};
  for (const k of OUTPUT_KEYS) if (rec[k] !== undefined) out[k] = rec[k];
  return JSON.stringify(out);
}

/**
 * @param n Number of turns.
 * @returns Turns numbered 0..n-1 (even = student, odd = patient).
 */
function turns(n: number): DialogueTurn[] {
  return Array.from({ length: n }, (_, i) => ({ turn: i, role: i % 2 ? "patient" : "student", text: `t${i}` }) as DialogueTurn);
}

describe("#120 prompt_cache_key", () => {
  it("buildOpenAiParams sends prompt_cache_key only when cacheKey is set", () => {
    const base: LlmRequest = { model: "m", messages: [{ role: "user", content: "x" }] };
    expect(buildOpenAiParams(base)).not.toHaveProperty("prompt_cache_key");
    expect(buildOpenAiParams({ ...base, cacheKey: "vip:a:b:brain" }).prompt_cache_key).toBe("vip:a:b:brain");
  });

  it("the brain request carries vip:<caseId>:<personaId>:brain", async () => {
    const llm = client(ordered(fullDecision()));
    await createBrain(ANGINA, CONFIG, llm, { earlyResolve: false }).decide(
      brainInput(ANGINA, "P-downplayer", { utterance: "Do you smoke?" }),
      new AbortController().signal,
    );
    expect(llm.requests[0]!.cacheKey).toBe(`vip:${ANGINA.caseId}:P-downplayer:brain`);
  });

  it("the llm speaker request carries vip:<personaId>:actor", async () => {
    const llm = client("hello");
    const ctx = { ...worrierMidTurn, personaId: "P-worrier" as const };
    for await (const item of createLlmSpeaker(llm, CONFIG).stream(ctx, new AbortController().signal)) void item;
    expect(llm.requests[0]!.cacheKey).toBe("vip:P-worrier:actor");
  });
});

describe("#120 recentHistory block window", () => {
  it("never exceeds max, starts at a multiple of floor(max/2), ends at the newest turn", () => {
    expect(recentHistory(turns(7), 99, 40)).toHaveLength(7);
    for (const max of [40, 10, 7, 1]) {
      const step = Math.max(1, Math.floor(max / 2));
      for (let n = 1; n <= 120; n += 1) {
        const h = recentHistory(turns(n), 999, max);
        expect(h.length, `max ${max} n ${n}`).toBeLessThanOrEqual(max);
        expect(h[0]!.turn % step, `max ${max} n ${n}`).toBe(0);
        expect(h[h.length - 1]!.turn).toBe(n - 1);
      }
    }
  });

  it("keeps the same first turn for 20 consecutive histories (max 40), then moves one block", () => {
    const firsts = new Set<number>();
    for (let n = 41; n <= 60; n += 1) firsts.add(recentHistory(turns(n), 999, 40)[0]!.turn);
    expect([...firsts]).toEqual([20]);
    expect(recentHistory(turns(61), 999, 40)[0]!.turn).toBe(40);
  });

  it("max 0 gives nothing; the current student line is excluded", () => {
    expect(recentHistory(turns(5), 4, 0)).toEqual([]);
    expect(recentHistory(turns(5), 4, 40)).toHaveLength(4);
  });
});

describe("#120 brain_early reaches the turn log", () => {
  it("parseEventsOf keeps brain_early (regression: it was filtered out) but no free text", () => {
    const d = { events: ["brain_early", "brain_lenient:mood", "brain_early; x"] } as unknown as BrainDecision;
    expect(parseEventsOf(d)).toEqual(["brain_early", "brain_lenient:mood"]);
  });

  it("a realistic streamed answer resolves early and its event passes parseEventsOf", async () => {
    const llm = client(ordered(fullDecision()));
    const d = await createBrain(ANGINA, CONFIG, llm, { earlyResolve: true }).decide(
      brainInput(ANGINA, "P-downplayer", { utterance: "Do you smoke?" }),
      new AbortController().signal,
    );
    expect(d.events).toContain(BRAIN_EARLY_EVENT);
    expect(parseEventsOf(d)).toContain(BRAIN_EARLY_EVENT);
  });
});

describe("#120 raw brain text", () => {
  it("createBrain sets raw (cut) and buildBrainLog copies it", async () => {
    const text = ordered(fullDecision());
    const d = await createBrain(ANGINA, CONFIG, client(text), { earlyResolve: false }).decide(
      brainInput(ANGINA, "P-downplayer", { utterance: "Do you smoke?" }),
      new AbortController().signal,
    );
    expect(d.raw).toBe(text.slice(0, BRAIN_RAW_MAX_CHARS));
    expect(buildBrainLog(d, { directionKept: true, endHonoured: false }).raw).toBe(d.raw);
    expect(buildBrainLog({ ...d, raw: undefined }, { directionKept: true, endHonoured: false })).not.toHaveProperty("raw");
  });

  it("buildTurnLogLine keeps director.brain.raw in eval mode and strips it elsewhere", async () => {
    const engine = fakeEngineFactory.create({
      caseFile: ANGINA,
      personaId: "P-worrier",
      llm: {} as LlmClient,
      config: { speakerModel: "none" },
      sessionId: "s1",
    });
    const reply = await engine.open();
    for await (const item of reply.text) void item;
    const result = await reply.done;
    const commit = engine.commit(reply.replyId, { heardText: result.clean, interrupted: false });
    const director = { source: "llm" as const, brain: { parts: [], raw: "{\"analysis\":1}" } };
    const build = (mode: "eval" | "text") =>
      buildTurnLogLine({
        mode,
        engine: "engine@abc",
        models: { speaker: "gpt-x" },
        snapshot: engine.snapshot(),
        student: "",
        reply,
        result: { ...result, usage: { inputTokens: 1, outputTokens: 1 } },
        spoken: { heardText: result.clean, interrupted: false },
        commit,
        latency: { analyzeMs: 0, planMs: 0, firstAudioMs: 1 },
        director,
      } as never);
    expect(build("eval").director?.brain?.raw).toBe("{\"analysis\":1}");
    expect(build("text").director?.brain).toEqual({ parts: [] });
    expect(build("text").director?.brain).not.toHaveProperty("raw");
  });
});

describe("CONTRACTS.md changelog placement (#120 review)", () => {
  /**
   * The §3 (turn log) 0.2.19 changelog entry must sit in the §3 changelog, not in the §1 case schema changelog.
   */
  it("keeps the 0.2.19 turn-log entry out of the §1 changelog and in §3", () => {
    const text = readFileSync(new URL("../../../../coordination/CONTRACTS.md", import.meta.url), "utf8");
    const changelogs = text.split("\n").filter((l) => l.startsWith("**Changelog:**"));
    const entry = "0.2.19 (additive, #120)";
    const holders = changelogs.filter((l) => l.includes(entry));
    expect(holders).toHaveLength(1);
    expect(holders[0]).toContain("0.2.18");
    expect(holders[0]).not.toContain("0.3.1 (additive, #101");
  });
});
