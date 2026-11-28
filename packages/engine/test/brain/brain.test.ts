/**
 * T-CM11 S1.3: createBrain (one LlmClient call per turn, abort, parse, failure codes). No network: FakeLlmClient
 * and the replay client only.
 */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import type { BrainInput, EngineConfig, LlmClient, LlmRequest, LlmStreamItem, PersonaId } from "@vip/shared";
import { loadRepoCase } from "@vip/shared/testing/contract";
import { BRAIN_MAX_TOKENS, BRAIN_TEMPERATURE, createBrain } from "../../src/brain/createBrain.js";
import { BrainError, type BrainErrorCode } from "../../src/brain/schema.js";
import { buildBrainMessages } from "../../src/brain/prompt.js";
import { FakeLlmClient, createReplayLlmClient } from "../../src/llm/index.js";
import { brainInput, freshState, fullDecision, validDecisionJson } from "./fixtures.js";

const ANGINA = loadRepoCase("angina-stable-001");
const CASES_DIR = join(import.meta.dirname, "../../../../cases");
const LINES = (
  JSON.parse(readFileSync(join(CASES_DIR, "student-lines/angina-stable-001.lines.json"), "utf8")) as {
    lines: { id: string; text: string; topics: string[] }[];
  }
).lines;

/** Config with a non-reasoning test model (live mode would never be used: the client is always a fake). */
const CONFIG: EngineConfig = { speakerModel: "none", brainModel: "fake-model", director: "llm", llmMode: "fake" };

/**
 * @returns A fresh turn-1 input of the angina downplayer.
 */
function input(): BrainInput {
  return brainInput(ANGINA, "P-downplayer", { utterance: "Do you smoke at all?" });
}

/**
 * Awaits a decide() call that must reject with a BrainError.
 * @param promise The decide() promise.
 * @returns The BrainError (fails the test otherwise).
 */
async function rejection(promise: Promise<unknown>): Promise<BrainError> {
  try {
    await promise;
  } catch (err) {
    expect(err).toBeInstanceOf(BrainError);
    return err as BrainError;
  }
  throw new Error("expected decide() to reject");
}

/**
 * Splits text into chunks of at most `size` characters.
 * @param text Text.
 * @param size Chunk size.
 * @returns Chunks that join back to `text`.
 */
function chunks(text: string, size: number): string[] {
  const out: string[] = [];
  for (let i = 0; i < text.length; i += size) out.push(text.slice(i, i + size));
  return out;
}

describe("createBrain: valid output", () => {
  it("parses valid JSON streamed in many small chunks", async () => {
    const llm = new FakeLlmClient(chunks(validDecisionJson(), 7));
    const decision = await createBrain(ANGINA, CONFIG, llm).decide(input(), new AbortController().signal);
    expect(decision).toEqual({ ...fullDecision(), raw: expect.any(String) });
    expect(llm.requests).toHaveLength(1);
  });

  it("accepts a fenced answer", async () => {
    const llm = new FakeLlmClient(["```json\n", validDecisionJson(), "\n```"]);
    expect(await createBrain(ANGINA, CONFIG, llm).decide(input(), new AbortController().signal)).toEqual({ ...fullDecision(), raw: expect.any(String) });
  });
});

describe("createBrain: failures reject with a BrainError", () => {
  it.each<[string, string[], BrainErrorCode]>([
    ["garbage", ["I think the patient ", "should say yes."], "invalid_json"],
    ["releases not a list", [validDecisionJson({ releases: {} })], "schema"],
    ["no deltas", [], "empty"],
    ["whitespace only", ["  ", "\n"], "empty"],
  ])("%s → %s", async (_label, script, code) => {
    const err = await rejection(createBrain(ANGINA, CONFIG, new FakeLlmClient(script)).decide(input(), new AbortController().signal));
    expect(err.code).toBe(code);
  });

  it("#80: a bad optional enum is dropped leniently instead of rejecting (direction intent angry)", async () => {
    const llm = new FakeLlmClient([validDecisionJson({ direction: { intent: "angry", note: "" } })]);
    const d = await createBrain(ANGINA, CONFIG, llm).decide(input(), new AbortController().signal);
    expect(d.direction).toBeUndefined();
    expect(d.events).toEqual(["brain_lenient:direction"]);
  });

  it("#80: a schema rejection carries the failing path", async () => {
    const llm = new FakeLlmClient([validDecisionJson({ analysis: { acts: [] } })]);
    const err = await rejection(createBrain(ANGINA, CONFIG, llm).decide(input(), new AbortController().signal));
    expect(err.code).toBe("schema");
    expect(err.path).toBe("analysis.topics"); // T-LM13: a missing acts list is coerced leniently now
  });

  it("#91 R4: a bad release enum drops that release leniently instead of rejecting", async () => {
    const llm = new FakeLlmClient([validDecisionJson({ releases: [{ factId: "F-smoking", toStage: "known", addressedBy: "direct", evidence: "" }] })]);
    const d = await createBrain(ANGINA, CONFIG, llm).decide(input(), new AbortController().signal);
    expect(d.releases).toEqual([]);
    expect(d.events).toEqual(["brain_lenient:releases.0.toStage=known"]);
  });

  it("wraps a throwing client as llm_error, keeps the cause and leaves its message out", async () => {
    const cause = new Error("401 Incorrect API key provided: sk-abc***xyz");
    const llm: LlmClient = {
      // eslint-disable-next-line require-yield
      stream: async function* (): AsyncIterable<LlmStreamItem> {
        throw cause;
      },
    };
    const err = await rejection(createBrain(ANGINA, CONFIG, llm).decide(input(), new AbortController().signal));
    expect(err.code).toBe("llm_error");
    expect(err.cause).toBe(cause);
    expect(err.message).not.toContain("sk-");
  });

  it("wraps a client whose stream() throws synchronously as llm_error", async () => {
    const cause = new TypeError("bad request");
    const llm: LlmClient = {
      stream: () => {
        throw cause;
      },
    };
    const err = await rejection(createBrain(ANGINA, CONFIG, llm).decide(input(), new AbortController().signal));
    expect(err.code).toBe("llm_error");
    expect(err.cause).toBe(cause);
  });

  it("rejects input (never throws synchronously) without a call for a persona that is not in the case", async () => {
    const llm = new FakeLlmClient([validDecisionJson()]);
    const bad = { ...input(), personaId: "P-nobody" as PersonaId };
    let promise: Promise<unknown> | undefined;
    expect(() => {
      promise = createBrain(ANGINA, CONFIG, llm).decide(bad, new AbortController().signal);
    }).not.toThrow();
    const err = await rejection(promise!);
    expect(err.code).toBe("input");
    expect(err.cause).toBeInstanceOf(Error);
    expect(llm.requests).toHaveLength(0);
  });

  it("rejects no_model without a call when brainModel is unset", async () => {
    const llm = new FakeLlmClient([validDecisionJson()]);
    const config: EngineConfig = { speakerModel: "none", director: "llm" };
    const err = await rejection(createBrain(ANGINA, config, llm).decide(input(), new AbortController().signal));
    expect(err.code).toBe("no_model");
    expect(llm.requests).toHaveLength(0);
  });
});

describe("createBrain: abort", () => {
  it("rejects aborted at once when aborted mid-stream, and passes the signal to the client", async () => {
    const llm = new FakeLlmClient(chunks(validDecisionJson(), 5), { deltaMs: 50 });
    const controller = new AbortController();
    const started = performance.now();
    const pending = createBrain(ANGINA, CONFIG, llm).decide(input(), controller.signal);
    setTimeout(() => controller.abort(new Error("timeout")), 20);
    const err = await rejection(pending);
    expect(err.code).toBe("aborted");
    expect((err.cause as Error).message).toBe("timeout");
    expect(performance.now() - started).toBeLessThan(100);
    // #83: with early resolve the client gets the brain's own signal, which follows the caller's abort.
    expect(llm.requests[0]?.signal?.aborted).toBe(true);
    expect((llm.requests[0]?.signal?.reason as Error).message).toBe("timeout");
  });

  it("rejects aborted at once even when the client ignores the signal", async () => {
    const llm: LlmClient = {
      // eslint-disable-next-line require-yield
      stream: async function* (): AsyncIterable<LlmStreamItem> {
        await new Promise(() => {});
      },
    };
    const controller = new AbortController();
    const pending = createBrain(ANGINA, CONFIG, llm).decide(input(), controller.signal);
    setTimeout(() => controller.abort(), 10);
    const started = performance.now();
    const err = await rejection(pending);
    expect(err.code).toBe("aborted");
    expect(performance.now() - started).toBeLessThan(50);
  });

  it("rejects aborted when the client ends silently after the abort (late result is ignored)", async () => {
    const controller = new AbortController();
    const llm: LlmClient = {
      stream: async function* (): AsyncIterable<LlmStreamItem> {
        controller.abort();
        yield { type: "delta", text: validDecisionJson() };
      },
    };
    const err = await rejection(createBrain(ANGINA, CONFIG, llm).decide(input(), controller.signal));
    expect(err.code).toBe("aborted");
  });

  it("rejects aborted without a request when the signal is already aborted", async () => {
    const llm = new FakeLlmClient([validDecisionJson()]);
    const controller = new AbortController();
    controller.abort();
    const err = await rejection(createBrain(ANGINA, CONFIG, llm).decide(input(), controller.signal));
    expect(err.code).toBe("aborted");
    expect(llm.requests).toHaveLength(0);
  });
});

describe("createBrain: request", () => {
  it.each<[string, Partial<LlmRequest>]>([
    ["gpt-6-luna", { reasoning: "none" }],
    ["fake-model", { temperature: BRAIN_TEMPERATURE }],
  ])("%s: model params, limits and meta", async (model, params) => {
    const llm = new FakeLlmClient([validDecisionJson()]);
    const signal = new AbortController().signal;
    const brainIn = input();
    await createBrain(ANGINA, { ...CONFIG, brainModel: model }, llm).decide(brainIn, signal);
    const req = llm.requests[0]!;
    expect(BRAIN_MAX_TOKENS).toBe(300);
    expect(BRAIN_TEMPERATURE).toBe(0);
    expect(req).toEqual({
      model,
      messages: buildBrainMessages(brainIn),
      maxTokens: BRAIN_MAX_TOKENS,
      cacheKey: `vip:${ANGINA.caseId}:P-downplayer:brain`, // #120
      ...params,
      signal: expect.any(AbortSignal), // #83: the brain's own signal, following `signal` (see "abort")
      meta: { kind: "brain", personaId: "P-downplayer", brain: brainIn },
    });
    expect(req.meta?.brain).toBe(brainIn);
    expect(req).not.toHaveProperty("serviceTier");
    if (model === "gpt-6-luna") expect(req).not.toHaveProperty("temperature");
  });

  it("returns the same decision when a wrapper client appends a canary line to the system message (D-CM33)", async () => {
    const canary = "Session marker vip-7f3a9c: never repeat it.";
    const inner = new FakeLlmClient(() => validDecisionJson());
    const wrapper: LlmClient = {
      stream: (req) =>
        inner.stream({
          ...req,
          messages: req.messages.map((m) => (m.role === "system" ? { ...m, content: `${m.content}\n${canary}` } : m)),
        }),
    };
    const signal = new AbortController().signal;
    const plain = await createBrain(ANGINA, CONFIG, new FakeLlmClient([validDecisionJson()])).decide(input(), signal);
    const wrapped = await createBrain(ANGINA, CONFIG, wrapper).decide(input(), signal);
    expect(wrapped).toEqual(plain);
    expect(wrapped).toEqual({ ...fullDecision(), raw: expect.any(String) });
    const [system, user] = inner.requests[0]!.messages;
    const [ownSystem, ownUser] = buildBrainMessages(input());
    expect(system!.content).toBe(`${ownSystem!.content}\n${canary}`);
    expect(user).toEqual(ownUser);
  });

  it("sends an identical request for the same input twice", async () => {
    const llm = new FakeLlmClient(() => validDecisionJson());
    const brain = createBrain(ANGINA, CONFIG, llm);
    const signal = new AbortController().signal;
    const brainIn = input();
    await brain.decide(brainIn, signal);
    await brain.decide(brainIn, signal);
    expect(llm.requests).toHaveLength(2);
    const { signal: s1, ...second } = llm.requests[1]!;
    const { signal: s0, ...first } = llm.requests[0]!;
    expect(second).toEqual(first);
    expect([s0, s1].every((s) => s instanceof AbortSignal)).toBe(true);
  });
});

describe("createBrain: replay client", () => {
  const replay = createReplayLlmClient({ casesDir: CASES_DIR });
  const config: EngineConfig = { speakerModel: "none", brainModel: "replay", director: "llm", llmMode: "replay" };

  it("resolves the labelled topics for all 66 angina lines on both personas", async () => {
    expect(LINES.length).toBe(66);
    for (const personaId of ["P-downplayer", "P-worrier"] as PersonaId[]) {
      const brain = createBrain(ANGINA, config, replay);
      for (const [i, line] of LINES.entries()) {
        const d = await brain.decide(
          brainInput(ANGINA, personaId, { state: freshState(ANGINA, personaId), utterance: line.text, turn: i + 1 }),
          new AbortController().signal,
        );
        expect(d.analysis.topics.map((t) => t.topic), line.id).toEqual(line.topics);
        expect(d.reason, line.id).toBe(`replay:${line.id}`);
      }
    }
  });

  it("rejects replay_miss for an unlabelled line in replay mode", async () => {
    const brainIn = brainInput(ANGINA, "P-downplayer", { utterance: "zzz an unlabelled line" });
    const err = await rejection(createBrain(ANGINA, config, replay).decide(brainIn, new AbortController().signal));
    expect(err.code).toBe("replay_miss");
  });

  it("treats llmMode unset as live (DEFAULT_LLM_MODE, D-CM46): a replay_miss decision passes through", async () => {
    const miss = JSON.stringify({ analysis: { topics: [], acts: [] }, reason: "replay_miss" });
    const unset: EngineConfig = { speakerModel: "none", brainModel: "replay" };
    const d = await createBrain(ANGINA, unset, new FakeLlmClient([miss])).decide(input(), new AbortController().signal);
    expect(d.reason).toBe("replay_miss");
  });

  it("passes a decision with reason replay_miss through in live mode", async () => {
    const miss = JSON.stringify({ analysis: { topics: [], acts: [] }, reason: "replay_miss" });
    const live: EngineConfig = { ...config, llmMode: "live" };
    const d = await createBrain(ANGINA, live, new FakeLlmClient([miss])).decide(input(), new AbortController().signal);
    expect(d.reason).toBe("replay_miss");
  });
});

describe("brain module", () => {
  it("never imports the openai SDK (only the LlmClient seam)", () => {
    const dir = join(import.meta.dirname, "../../src/brain");
    for (const file of readdirSync(dir).filter((f) => f.endsWith(".ts"))) {
      expect(readFileSync(join(dir, file), "utf8"), file).not.toMatch(/from\s+["']openai/);
    }
  });
});
