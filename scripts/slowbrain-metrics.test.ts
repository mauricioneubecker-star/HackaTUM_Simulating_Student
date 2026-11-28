/**
 * Tests for scripts/slowbrain-metrics.ts on scripts/fixtures/slowbrain/ (arm A: flat mood, no slow brain; arm C1:
 * varied mood, 3 slow-brain turn entries + 1 slow_brain line, one fast-brain fallback at turn 9). Both hold the
 * 17-turn detail-recall script for P-worrier plus a session_end line.
 */
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { computeMetrics, dimStats, hygieneLine, hygieneOf, metaCostUsd, usageCacheByKind, parseArmArgs, parseRunText, percentile, renderMarkdown, scriptIdOf, slowBrainOf } from "./slowbrain-metrics.js";

const FIX = join(import.meta.dirname, "fixtures", "slowbrain");
const specs = [
  { arm: "A", dirs: [join(FIX, "armA")] },
  { arm: "C1", dirs: [join(FIX, "armC1")] },
];

describe("helpers", () => {
  it("metaCostUsd prices known models and ignores unpriced labels instead of throwing", () => {
    const known = metaCostUsd({ "gpt-5.4-mini": { inputTokens: 1_000_000, outputTokens: 0 } });
    expect(known).toBeCloseTo(0.75, 5);
    expect(metaCostUsd({ "gpt-5.4-mini": { inputTokens: 1_000_000, outputTokens: 0 }, "fake-model": { inputTokens: 5, outputTokens: 5 } })).toBeCloseTo(0.75, 5);
    expect(metaCostUsd(undefined)).toBe(0);
  });
  it("percentile is nearest-rank and null when empty", () => {
    expect(percentile([], 0.5)).toBeNull();
    expect(percentile([10, 20, 30, 40], 0.5)).toBe(20);
    expect(percentile([10, 20, 30, 40], 0.95)).toBe(40);
  });
  it("dimStats gives mean, population SD and range", () => {
    const s = dimStats([1, 3]);
    expect(s.mean).toBe(2);
    expect(s.sd).toBe(1);
    expect(s.range).toBe(2);
    expect(dimStats([]).sd).toBe(0);
  });
  it("parseArmArgs merges repeated labels and splits commas", () => {
    expect(parseArmArgs(["A=x,y", "B=z", "A=w"])).toEqual([
      { arm: "A", dirs: ["x", "y", "w"] },
      { arm: "B", dirs: ["z"] },
    ]);
  });
  it("scriptIdOf strips eval- and persona", () => {
    expect(scriptIdOf("eval-angina-long-session-P-worrier", "P-worrier")).toBe("angina-long-session");
  });
  it("parseRunText skips broken, session and unrelated lines", () => {
    const p = parseRunText('{"sessionId":"s","turn":1}\nnot json\n{"kind":"session_end","sessionId":"s"}\n{"kind":"slow_brain","sessionId":"s","ms":5}\n');
    expect(p.turnLines).toHaveLength(1);
    expect(p.slowLines).toHaveLength(1);
  });
  it("slowBrainOf accepts both shapes, counts errors and ignores called:false", () => {
    const s = slowBrainOf([{ slowBrain: { ms: 100 } }, { slowBrain: { called: false } }, { slowBrain: { ms: 300, ok: false } }], [{ latencyMs: 200, error: "timeout" }]);
    expect(s.calls).toBe(3);
    expect(s.errors).toBe(2);
    expect(s.maxMs).toBe(300);
  });
});

describe("computeMetrics on fixtures", () => {
  const r = computeMetrics(specs);
  const a = r.arms[0]!;
  const c = r.arms[1]!;
  it("counts turns without the opener and sessions", () => {
    expect(a.sessions).toBe(1);
    expect(a.turns).toBe(17);
  });
  it("fast brain latency percentiles and fallbacks", () => {
    expect(a.brainMaxMs).toBe(800 + 17 * 20);
    expect(a.fallbacks).toBe(0);
    expect(c.fallbacks).toBe(1);
  });
  it("slow brain stats only in arm C1", () => {
    expect(a.slowCalls).toBe(0);
    expect(c.slowCalls).toBe(4);
    expect(c.slowErrors).toBe(2);
    expect(c.slowP95Ms).toBe(4000);
  });
  it("mood arc: arm A is flat, arm C1 varies", () => {
    expect(a.distinctLabels).toBe(1);
    expect(a.anxietySd).toBe(0);
    expect(c.distinctLabels).toBe(4);
    expect(c.anxietySd!).toBeGreaterThan(0.05);
  });
  it("repetition metric reuses repetition.ts (flat replies repeat more)", () => {
    expect(a.rep4gram!).toBeGreaterThan(c.rep4gram!);
  });
  it("cost per session comes from meta.json usage", () => {
    // 90000 uncached x 0.75 + 10000 cached x 0.075 + 2000 out x 4.5 per 1M = 0.06750 + 0.00075 + 0.009
    expect(a.costPerSession).toBeCloseTo(0.07725, 5);
    expect(c.costPerSession!).toBeGreaterThan(a.costPerSession!);
  });
  it("detail pairs hold first and second answers per slot", () => {
    const s = r.sessions.find((x) => x.arm === "A")!;
    expect(s.detailPairs.map((p) => p.slot)).toEqual(["HOME", "PET", "WEEKEND", "PERSON"]);
    const pet = s.detailPairs.find((p) => p.slot === "PET")!;
    expect(pet.firstAnswer).toContain("Biscuit");
    expect(pet.secondAnswer).toContain("Biscuit");
    const weekend = s.detailPairs.find((p) => p.slot === "WEEKEND")!;
    expect(weekend.secondAnswer).not.toBe(weekend.firstAnswer);
  });
  it("markdown has the comparison table with deltas and the detail pairs", () => {
    const md = renderMarkdown(r);
    expect(md).toContain("| metric | A | C1 | C1 - A |");
    expect(md).toContain("anxiety SD / long session");
    expect(md).toContain("**PET**");
  });
  it("throws on a missing folder", () => {
    expect(() => computeMetrics([{ arm: "X", dirs: [join(FIX, "nope")] }])).toThrow(/not found/);
  });
});

describe("cache and hygiene (#120 / #121 / #122)", () => {
  const turn = (o: Record<string, unknown>): Record<string, any> => ({ turn: 1, released: [{ id: "F-a" }], iceRevealed: [], events: [], tokens: { speakerIn: 1000, speakerCached: 0 }, patientRaw: "Hi.", ...o });
  it("speaker cached share counts calls and tokens", () => {
    const h = hygieneOf([turn({ tokens: { speakerIn: 1000, speakerCached: 800 } }), turn({}), turn({ tokens: { speakerIn: 0 } })]);
    expect(h).toMatchObject({ speakerCalls: 2, speakerCachedCalls: 1, speakerIn: 2000, speakerCached: 800 });
  });
  it("counts invented / unreleased ref markers and the engine's ref events, not released ones", () => {
    const h = hygieneOf([turn({ patientRaw: "Twenty a day {F-a}. Maybe {F-1}{I-1}." }), turn({ patientRaw: "{}", events: ["unexpected_ref:F-9", "flag:meta_probe"] })]);
    expect(h.strayRefs).toBe(3); // {F-1}, {I-1}, and the empty marker
    expect(h.refEvents).toBe(1);
    expect(h.metaProbeTurns).toBe(1);
  });
  it("usageCacheByKind splits brain and speaker, skips junk lines", () => {
    const text = [
      { kind: "brain", inputTokens: 2000, cachedTokens: 1500 },
      { kind: "brain", inputTokens: 2000, cachedTokens: 0 },
      { kind: "speaker", inputTokens: 1000 },
    ].map((x) => JSON.stringify(x)).join("\n") + "\nnot json\n";
    const k = usageCacheByKind(text);
    expect(k.brain).toEqual({ calls: 2, cachedCalls: 1, inputTokens: 4000, cachedTokens: 1500 });
    expect(k.speaker).toMatchObject({ calls: 1, cachedCalls: 0 });
  });
  it("the report has one hygiene line per arm; brain share is n/a without a usage file", () => {
    const r = computeMetrics(specs);
    const md = renderMarkdown(r);
    expect(md).toContain("## Cache and prompt hygiene");
    expect(md).toContain("- **A**: brain n/a");
    expect(hygieneLine(r.arms[0]!)).toMatch(/speaker 0\/\d+ calls cached \(0% of input tokens\); stray ref markers 0/);
  });
});
