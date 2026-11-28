/**
 * Tests for scripts/slowbrain-metrics.ts on scripts/fixtures/slowbrain/ (arm A: flat mood, no slow brain; arm C1:
 * varied mood, 3 slow-brain turn entries + 1 slow_brain line, one fast-brain fallback at turn 9). Both hold the
 * 17-turn detail-recall script for P-worrier plus a session_end line.
 */
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { computeMetrics, dimStats, parseArmArgs, parseRunText, percentile, renderMarkdown, scriptIdOf, slowBrainOf } from "./slowbrain-metrics.js";

const FIX = join(import.meta.dirname, "fixtures", "slowbrain");
const specs = [
  { arm: "A", dirs: [join(FIX, "armA")] },
  { arm: "C1", dirs: [join(FIX, "armC1")] },
];

describe("helpers", () => {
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
