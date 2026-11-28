/**
 * Tests for scripts/slowbrain-judge-pack.ts: sanitising, pairing, seeded order, key kept apart. Synthetic run folders.
 */
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { baselineIsX, buildPack, sanitiseSession } from "./slowbrain-judge-pack.js";

const root = mkdtempSync(join(tmpdir(), "judgepack-"));
afterAll(() => rmSync(root, { recursive: true, force: true }));

/**
 * Write a run folder with one session.
 * @param name Folder name.
 * @param script Script id.
 * @param persona Persona id.
 * @param tag Text marker put into the patient lines.
 * @returns Folder path.
 */
function run(name: string, script: string, persona: string, tag: string): string {
  const dir = join(root, name);
  mkdirSync(dir, { recursive: true });
  const lines = [0, 1, 2].map((turn) => ({
    v: "0.2",
    sessionId: `eval-${script}-${persona}`,
    personaId: persona,
    turn,
    student: turn ? `question ${turn}` : "q",
    patientHeard: `${tag} answer ${turn}`,
    patientRaw: `${tag} answer ${turn} {F-secret}`,
    models: { speaker: "gpt-5.4-mini" },
    tokens: { speakerIn: 1 },
    affect: { anxiety: 0.5, label: "concerned", intensity: 0.4 },
    latency: { brainMs: 1234 },
    director: { source: "llm", slowBrain: { model: "gpt-5.4", latencyMs: 777 } },
    events: ["slow_brain_plan:777ms"],
  }));
  writeFileSync(join(dir, `${script}.${persona}.jsonl`), lines.map((l) => JSON.stringify(l)).join("\n") + "\n");
  return dir;
}

describe("sanitiseSession", () => {
  it("keeps only turn, student, patient text and affect label", () => {
    const d = run("san", "s1", "P-worrier", "T");
    const lines = [{ turn: 1, student: "hi", patientHeard: "ok {F-1}", affect: { label: "neutral", anxiety: 0.9 }, events: ["x"], director: {}, latency: {}, models: {} }];
    expect(sanitiseSession(lines)).toEqual([{ turn: 1, student: "hi", patient: "ok", affect: "neutral" }]);
    expect(d).toBeTruthy();
  });
});

describe("buildPack", () => {
  const A1 = run("folderAlpha1", "angina-long-session", "P-worrier", "AAA1");
  const A2 = run("folderAlpha2", "angina-long-session", "P-worrier", "AAA2");
  const C1 = run("folderGamma1", "angina-long-session", "P-worrier", "CCC1");
  const specs = [
    { arm: "A", dirs: [A1, A2] },
    { arm: "C1", dirs: [C1] },
  ];

  it("pairs A rN with C1 rN only; r2 of A has no partner", () => {
    const { pairs, key } = buildPack(specs, { seed: 7 });
    expect(pairs).toHaveLength(1);
    expect(Object.values(key)[0]!.X.endsWith("r1") && Object.values(key)[0]!.Y.endsWith("r1")).toBe(true);
    expect(new Set(Object.values(key)[0]!.X.split(" ").concat(Object.values(key)[0]!.Y.split(" ")))).toEqual(new Set(["A", "C1", "r1"]));
  });

  it("the judge file has no arm names, run folders, events, models, latency, tokens or markup", () => {
    const { pairs } = buildPack(specs, { seed: 7 });
    const text = JSON.stringify(pairs);
    for (const bad of ["slow_brain", "gpt-5", "brainMs", "latency", "events", "director", "models", "tokens", "F-secret", "folder", "AAA2", "arm"]) expect(text).not.toContain(bad);
    expect(text).toContain("AAA1");
    expect(text).toContain("CCC1");
    expect(Object.keys(pairs[0]!).sort()).toEqual(["X", "Y", "pairId", "persona", "script"]);
    expect(pairs[0]!.pairId).toMatch(/^pair-\d\d$/);
  });

  it("is reproducible for a seed, and the key says which side is which", () => {
    const a = buildPack(specs, { seed: 7 });
    const b = buildPack(specs, { seed: 7 });
    expect(b).toEqual(a);
    const k = a.key["pair-01"]!;
    const xText = JSON.stringify(a.pairs[0]!.X);
    expect(xText.includes("AAA1")).toBe(k.X.startsWith("A "));
  });

  it("the coin is roughly fair over many ids and changes with the seed", () => {
    const flips = Array.from({ length: 200 }, (_, i) => baselineIsX(105, `id-${i}`));
    const x = flips.filter(Boolean).length;
    expect(x).toBeGreaterThan(70);
    expect(x).toBeLessThan(130);
    expect(Array.from({ length: 50 }, (_, i) => baselineIsX(1, `id-${i}`))).not.toEqual(Array.from({ length: 50 }, (_, i) => baselineIsX(2, `id-${i}`)));
  });

  it("throws for an unknown baseline", () => {
    expect(() => buildPack(specs, { baseline: "Z" })).toThrow(/baseline/);
  });
});
