/**
 * #83 lever 2: the zero-token connection warm-up. Fake request only (no network, no key, nothing paid).
 */
import { describe, expect, it } from "vitest";
import type { EngineConfig } from "@vip/shared";
import { createLlmWarmupFor } from "../../src/engine/llmClient.js";
import { WARMUP_FAILED_EVENT, createLlmWarmup, warmupEnabledFromEnv } from "../../src/llm/warmup.js";

/** A request whose promise the test settles by hand. */
function deferredRequest(): { request: (m: string) => Promise<unknown>; models: string[]; settle: (err?: Error) => void } {
  const models: string[] = [];
  let done: ((v: unknown) => void) | undefined;
  let fail: ((e: Error) => void) | undefined;
  return {
    models,
    request: (m) => {
      models.push(m);
      return new Promise((res, rej) => {
        done = res;
        fail = rej;
      });
    },
    settle: (err) => (err ? fail?.(err) : done?.(undefined)),
  };
}

/** Lets pending promise callbacks run. */
const tick = (): Promise<void> => new Promise((r) => setTimeout(r, 0));

describe("warmupEnabledFromEnv", () => {
  it("is on by default and off for 0 / false / off / no", () => {
    expect(warmupEnabledFromEnv({})).toBe(true);
    expect(warmupEnabledFromEnv({ LLM_WARMUP: "1" })).toBe(true);
    for (const v of ["0", "false", "OFF", " no "]) expect(warmupEnabledFromEnv({ LLM_WARMUP: v })).toBe(false);
  });
});

describe("createLlmWarmup", () => {
  it("fires once, then at most once per interval and never while one is in flight", async () => {
    let t = 0;
    const d = deferredRequest();
    const w = createLlmWarmup({ model: "gpt-x", request: d.request, now: () => t, minIntervalMs: 1000 });
    expect(w.warm("session_start")).toBe(true);
    expect(d.models).toEqual(["gpt-x"]);
    t = 2000;
    expect(w.warm("user_speaking")).toBe(false); // still in flight
    d.settle();
    await tick();
    expect(w.warm("user_speaking")).toBe(true); // interval passed, slot free
    d.settle();
    await tick();
    t = 2500;
    expect(w.warm("user_speaking")).toBe(false); // within the interval
    expect(d.models).toHaveLength(2);
  });

  it("swallows a failure, reports only the error name, and frees the slot", async () => {
    let t = 0;
    const events: string[] = [];
    const d = deferredRequest();
    const w = createLlmWarmup({ model: "m", request: d.request, now: () => t, minIntervalMs: 10, onEvent: (e) => events.push(e) });
    w.warm("session_start");
    d.settle(Object.assign(new Error("401 sk-...secret"), { name: "AuthenticationError" }));
    await tick();
    expect(events).toEqual([`${WARMUP_FAILED_EVENT}AuthenticationError`]);
    t = 20;
    expect(w.warm("user_speaking")).toBe(true);
  });

  it("a request that throws synchronously and a throwing event sink never escape warm()", async () => {
    const w = createLlmWarmup({
      model: "m",
      request: () => {
        throw new TypeError("boom");
      },
      onEvent: () => {
        throw new Error("sink");
      },
    });
    expect(() => w.warm("session_start")).not.toThrow();
    await tick();
  });

  it("does nothing without an API key", () => {
    const saved = process.env["OPENAI_API_KEY"];
    delete process.env["OPENAI_API_KEY"];
    try {
      expect(createLlmWarmup({ model: "m" }).warm("session_start")).toBe(false);
    } finally {
      if (saved !== undefined) process.env["OPENAI_API_KEY"] = saved;
    }
  });
});

describe("createLlmWarmupFor", () => {
  const live: EngineConfig = { speaker: "llm", speakerModel: "gpt-speaker", brainModel: "gpt-brain", director: "llm", llmMode: "live" };

  it("exists only for a live LLM with the warm-up on", () => {
    expect(createLlmWarmupFor(live, { apiKey: "k", env: {} })).toBeDefined();
    expect(createLlmWarmupFor({ ...live, llmMode: "replay" }, { apiKey: "k", env: {} })).toBeUndefined();
    expect(createLlmWarmupFor({ ...live, llmMode: "fake" }, { apiKey: "k", env: {} })).toBeUndefined();
    expect(createLlmWarmupFor(live, { apiKey: "k", env: { LLM_WARMUP: "0" } })).toBeUndefined();
    const noLlm: EngineConfig = { speaker: "template", speakerModel: "none", director: "rules", llmMode: "live" };
    expect(createLlmWarmupFor(noLlm, { apiKey: "k", env: {} })).toBeUndefined();
    expect(createLlmWarmupFor({ ...live, speaker: "template" }, { apiKey: "k", env: {} })).toBeDefined(); // brain only
  });
});
