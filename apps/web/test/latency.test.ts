/** Per-hop latency helpers (S1.8): present hops in order, absent omitted (never 0), nearest-rank percentiles. */
import { describe, expect, it } from "vitest";
import { FIXTURE_VOICE_TURN } from "@vip/shared/testing";
import { latencyRows, latencyStats, percentile } from "../src/debug/latency.js";

describe("latencyRows", () => {
  it("lists all hops in pipeline order", () => {
    const rows = latencyRows({
      analyzeMs: 1, planMs: 1, endpointingMs: 10, sttMs: 20, brainMs: 30, guardMs: 40,
      actorFirstTokenMs: 50, firstSentenceMs: 60, ttsFirstAudioMs: 70, firstAudioMs: 300,
    });
    expect(rows.map((r) => r.key)).toEqual([
      "endpointingMs", "sttMs", "brainMs", "guardMs", "actorFirstTokenMs", "firstSentenceMs", "ttsFirstAudioMs",
    ]);
  });
  it("omits absent hops instead of showing 0 and falls back to llmFirstTokenMs", () => {
    const rows = latencyRows({ analyzeMs: 2, planMs: 1, llmFirstTokenMs: 380, firstAudioMs: 420 });
    expect(rows).toEqual([{ key: "actorFirstTokenMs", label: "Actor first token", ms: 380 }]);
    expect(latencyRows({ analyzeMs: 1, planMs: 1, brainMs: 0 }).map((r) => r.ms)).toEqual([0]);
  });
});

describe("percentile / latencyStats", () => {
  it("nearest rank", () => {
    expect(percentile([], 50)).toBeUndefined();
    expect(percentile([5, 1, 3, 2, 4], 50)).toBe(3);
    expect(percentile([1, 2, 3, 4, 5, 6, 7, 8, 9, 10], 95)).toBe(10);
  });
  it("stats per measured hop, firstAudioMs last", () => {
    const stats = latencyStats([
      { analyzeMs: 1, planMs: 1, brainMs: 100, firstAudioMs: 1000 },
      { analyzeMs: 1, planMs: 1, brainMs: 300, firstAudioMs: 2000 },
    ]);
    expect(stats.map((s) => s.key)).toEqual(["brainMs", "firstAudioMs"]);
    expect(stats[0]).toMatchObject({ n: 2, p50: 100, p95: 300 });
  });
  it("works on the voice fixture", () => {
    const turn = FIXTURE_VOICE_TURN.find((e) => e.type === "turn_debug");
    if (turn?.type !== "turn_debug") throw new Error("fixture");
    expect(latencyStats([turn.latency]).map((s) => s.key)).toContain("sttMs");
  });
});
