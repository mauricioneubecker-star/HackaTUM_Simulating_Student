/** Tests of the cached LLM client (#128): cache hit/miss, key stability, guard abort, replay miss error. All free (fake transport). */
import { mkdtempSync, readdirSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { z } from "zod";
import type { UsageEntry } from "@vip/shared";
import {
  BudgetExceededError, CacheMissError, ResponseParseError, assertStrictSchema, cacheKey, canonicalJson, createCachedLlm, estimateUsd, paramsFor, readLedger,
  type Transport,
} from "../src/llm.js";

const schema = z.object({ name: z.string(), n: z.number() });
const call = { stage: "t", promptVersion: "v1", messages: [{ role: "user" as const, content: "hi" }], schema, schemaName: "t_out", seed: 7 };
const fake = (): Transport =>
  vi.fn(async () => ({ content: JSON.stringify({ name: "x", n: 1 }), inputTokens: 1000, cachedTokens: 0, outputTokens: 200 }));
const tmp = (): string => mkdtempSync(join(tmpdir(), "cf-cache-"));

describe("cache key", () => {
  it("is stable under key order and changes with each input", () => {
    expect(canonicalJson({ b: 1, a: [{ d: 1, c: 2 }] })).toBe(canonicalJson({ a: [{ c: 2, d: 1 }], b: 1 }));
    const js = z.toJSONSchema(schema);
    const base = cacheKey("v1", "m", call.messages, js, { seed: 7 });
    expect(cacheKey("v1", "m", call.messages, js, { seed: 7 })).toBe(base);
    expect(cacheKey("v2", "m", call.messages, js, { seed: 7 })).not.toBe(base);
    expect(cacheKey("v1", "m2", call.messages, js, { seed: 7 })).not.toBe(base);
    expect(cacheKey("v1", "m", [{ role: "user", content: "ho" }], js, { seed: 7 })).not.toBe(base);
    expect(cacheKey("v1", "m", call.messages, js, { seed: 8 })).not.toBe(base);
    expect(cacheKey("v1", "m", call.messages, z.toJSONSchema(z.object({ name: z.string() })), { seed: 7 })).not.toBe(base);
  });
  it("reasoning override changes the key params for reasoning models only", () => {
    expect(paramsFor("gpt-5.4-mini", 1, undefined, "medium")).toEqual({ reasoning: "medium", seed: 1 });
    expect(paramsFor("gpt-4.1-mini", 1, undefined, "medium")).toEqual({ temperature: 0, seed: 1 });
    const js = z.toJSONSchema(schema);
    expect(cacheKey("v1", "m", call.messages, js, { reasoning: "medium" })).not.toBe(cacheKey("v1", "m", call.messages, js, { reasoning: "none" }));
  });
  it("uses temperature 0 for chat models and reasoning none for gpt-5.x", () => {
    expect(paramsFor("gpt-4.1-mini", 1)).toEqual({ temperature: 0, seed: 1 });
    expect(paramsFor("gpt-5.4-mini", 1)).toEqual({ reasoning: "none", seed: 1 });
  });
});

describe("cached client", () => {
  it("live miss calls the transport once, writes the cache, then hits for free and byte-identical", async () => {
    const dir = tmp();
    const transport = fake();
    const recorded: UsageEntry[] = [];
    const live = createCachedLlm({ mode: "live", cacheDir: dir, transport, recorder: { record: (e) => void recorded.push(e), flush: async () => {} } });
    const a = await live.call(call);
    expect(a.cached).toBe(false);
    expect(a.usd).toBeGreaterThan(0);
    expect(recorded).toHaveLength(1);
    const files = readdirSync(dir);
    expect(files).toEqual([`${a.key}.json`]);
    const bytes = readFileSync(join(dir, files[0]!), "utf8");
    const b = await live.call(call);
    expect(b).toMatchObject({ cached: true, usd: 0, key: a.key, output: a.output });
    expect(transport).toHaveBeenCalledTimes(1);
    const replay = createCachedLlm({ mode: "replay", cacheDir: dir });
    expect((await replay.call(call)).output).toEqual({ name: "x", n: 1 });
    expect(readFileSync(join(dir, files[0]!), "utf8")).toBe(bytes);
    expect(replay.keys()).toEqual([a.key]);
  });
  it("replay miss is an error naming the stage", async () => {
    const replay = createCachedLlm({ mode: "replay", cacheDir: tmp(), transport: fake() });
    await expect(replay.call(call)).rejects.toThrow(CacheMissError);
  });
  it("replay is the default mode and never calls the transport", async () => {
    const transport = fake();
    await expect(createCachedLlm({ cacheDir: tmp(), transport }).call(call)).rejects.toThrow(/replay mode/);
    expect(transport).not.toHaveBeenCalled();
  });
  it("--max-usd guard aborts before the call that would exceed the cap", async () => {
    const transport = fake();
    const llm = createCachedLlm({ mode: "live", cacheDir: tmp(), transport, maxUsd: 0.0005 });
    await expect(llm.call({ ...call, maxTokens: 4096 })).rejects.toThrow(BudgetExceededError);
    expect(transport).not.toHaveBeenCalled();
  });
  it("guard counts accumulated spend across calls", async () => {
    const transport = fake();
    // one call costs 1000*0.75e-6 + 200*4.5e-6 = $0.00165; the estimate for a 100-token cap is ~ $0.0005
    const llm = createCachedLlm({ mode: "live", cacheDir: tmp(), transport, maxUsd: 0.002 });
    await llm.call({ ...call, maxTokens: 100 });
    await expect(llm.call({ ...call, promptVersion: "v2", maxTokens: 100 })).rejects.toThrow(BudgetExceededError);
    expect(transport).toHaveBeenCalledTimes(1);
  });
  it("estimate uses chars/3 for the input (conservative)", () => {
    const msgs = [{ role: "user" as const, content: "x".repeat(3000) }];
    expect(estimateUsd("gpt-5.4-mini", msgs, 0)).toBeCloseTo(1000 * 0.75e-6, 9);
  });
  it("a paid answer that does not parse is stored raw, not paid twice, and replay re-raises the parse error", async () => {
    const dir = tmp();
    const transport: Transport = vi.fn(async () => ({ content: JSON.stringify({ name: "x" }), inputTokens: 1000, cachedTokens: 0, outputTokens: 200 }));
    const live = createCachedLlm({ mode: "live", cacheDir: dir, transport });
    await expect(live.call(call)).rejects.toThrow(ResponseParseError);
    expect(live.spentUsd()).toBeGreaterThan(0);
    const files = readdirSync(join(dir, "failures"));
    expect(files).toHaveLength(1);
    expect(JSON.parse(readFileSync(join(dir, "failures", files[0]!), "utf8")).raw).toBe(JSON.stringify({ name: "x" }));
    await expect(live.call(call)).rejects.toThrow(ResponseParseError);
    await expect(createCachedLlm({ mode: "replay", cacheDir: dir }).call(call)).rejects.toThrow(/does not match the schema/);
    expect(transport).toHaveBeenCalledTimes(1);
  });
  it("invalid JSON is also stored and not paid twice", async () => {
    const dir = tmp();
    const transport: Transport = vi.fn(async () => ({ content: "not json", inputTokens: 10, cachedTokens: 0, outputTokens: 5 }));
    const live = createCachedLlm({ mode: "live", cacheDir: dir, transport });
    await expect(live.call(call)).rejects.toThrow(ResponseParseError);
    await expect(live.call(call)).rejects.toThrow(ResponseParseError);
    expect(transport).toHaveBeenCalledTimes(1);
  });
  it("the ledger accumulates spend across processes and --max-usd-total stops a second process", async () => {
    const ledgerPath = join(tmp(), "spend.json");
    const t1 = fake();
    await createCachedLlm({ mode: "live", cacheDir: tmp(), transport: t1, ledgerPath }).call(call); // $0.00165
    expect(readLedger(ledgerPath).totalUsd).toBeCloseTo(0.00165, 8);
    const t2 = fake();
    const second = createCachedLlm({ mode: "live", cacheDir: tmp(), transport: t2, ledgerPath, maxUsd: 1, maxUsdTotal: 0.002 });
    await expect(second.call({ ...call, maxTokens: 100 })).rejects.toThrow(/--max-usd-total guard/);
    expect(t2).not.toHaveBeenCalled();
    const third = createCachedLlm({ mode: "live", cacheDir: tmp(), transport: t2, ledgerPath, maxUsdTotal: 1 });
    await third.call(call);
    expect(readLedger(ledgerPath).totalUsd).toBeCloseTo(0.0033, 8);
    expect(readLedger(ledgerPath).calls).toHaveLength(2);
  });
  it("rejects schemas that are not strict-compatible (optional fields)", () => {
    expect(() => assertStrictSchema(z.toJSONSchema(z.object({ a: z.string().optional() })))).toThrow(/nullable/);
    expect(() => assertStrictSchema(z.toJSONSchema(z.object({ a: z.string().nullable() })))).not.toThrow();
  });
});
