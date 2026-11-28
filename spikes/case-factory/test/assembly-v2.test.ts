/**
 * #150: `assembly@2` (seeded smoking timeline with quit years, medication fact, GI-alarm pertinent negative, symmetric
 * under-threshold constraints) and the provenance marker. `assembly@1` stays the default and unchanged (replay cache).
 * Free: fake LLM transport only.
 */
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { validateCase } from "../../../packages/engine/src/cases/validate.js";
import { applyAssemblyV2, DEFAULT_ASSEMBLY_VERSION, deriveExposures, loadAssembly, loadAssemblyV2, resolveAssembly } from "../src/assembly.js";
import { parseCliArgs } from "../src/cli.js";
import { moduleConstraintResults } from "../src/constraints/module.js";
import { DiseaseModule as DiseaseModuleSchema } from "../src/disease/schema.js";
import { createCachedLlm, type Transport } from "../src/llm.js";
import { defaultLints } from "../src/lints.js";
import { generate } from "../src/pipeline.js";
import { createRealStages } from "../src/stages-real.js";
import type { StageContext } from "../src/types.js";

const registry = join(import.meta.dirname, "..", "registry", "diseases");
const fx = (name: string): unknown => JSON.parse(readFileSync(join(import.meta.dirname, "fixtures", name), "utf8"));
const tmp = (): string => mkdtempSync(join(tmpdir(), "cf-v2-"));
const module = DiseaseModuleSchema.parse(JSON.parse(readFileSync(join(registry, "angina-stable.module.json"), "utf8")));
const base = loadAssembly(join(registry, "angina-stable.assembly.json")).assembly;
const overlay = loadAssemblyV2(join(registry, "angina-stable.assembly-v2.json")).overlay;
const v2 = applyAssemblyV2(base, overlay, module.redFlags.map((r) => r.id));

const script: Record<string, () => unknown> = {
  persona_enrichment: () => fx("enrich.row0.json"),
  binding_draft: () => fx("binding.row0.json"),
  case_audit: () => fx("audit.clean.json"),
};
const transport: Transport = async (req) => ({ content: JSON.stringify(script[req.schemaName]!()), inputTokens: 1, cachedTokens: 0, outputTokens: 1 });
const run = (assemblyVersion?: "assembly@1" | "assembly@2") => generate({
  disease: "angina-stable", row: 0, seed: 7, llm: createCachedLlm({ mode: "live", cacheDir: tmp(), transport }),
  stages: createRealStages({ ...(assemblyVersion ? { assemblyVersion } : {}) }), outDir: tmp(), lints: defaultLints,
});

describe("assembly@1 (selectable, the pre-#150 behaviour) is unchanged", () => {
  it("the default version is assembly@2 since the paid regenerate (#150); the CLI defaults to it and still accepts @1", () => {
    expect(DEFAULT_ASSEMBLY_VERSION).toBe("assembly@2");
    expect(parseCliArgs(["generate", "--disease", "angina-stable", "--row", "0"]).assembly).toBe("assembly@2");
    expect(parseCliArgs(["generate", "--disease", "angina-stable", "--row", "0", "--assembly", "assembly@1"]).assembly).toBe("assembly@1");
    expect(parseCliArgs(["generate", "--disease", "angina-stable", "--row", "0", "--assembly", "assembly@2"]).assembly).toBe("assembly@2");
    expect(() => parseCliArgs(["generate", "--disease", "angina-stable", "--row", "0", "--assembly", "assembly@9"])).toThrow(/--assembly/);
  });

  it("smoking still starts at age - 30 and the facts have no medication fact", () => {
    expect(deriveExposures(base, 58).smoking).toMatchObject({ startAge: 28, years: 30 });
    expect(base.extraFacts.some((f) => f.id === "F-med-bp")).toBe(false);
    expect(resolveAssembly(base, 58).extraFacts.find((f) => f.id === "F-smoking")?.lay).toBe("Twenty a day, for 30 years.");
  });

  it("an assembly@1 case has the module's pertinent negatives only, the old below-threshold results and no assembly lock entry", async () => {
    const r = await run("assembly@1");
    const c = JSON.parse(readFileSync(r.casePath, "utf8"));
    expect(c.medical.pertinentNegatives).toEqual(module.pertinentNegatives.map((n) => n.text));
    const lock = JSON.parse(readFileSync(r.lockPath, "utf8"));
    expect(lock.promptVersions).not.toHaveProperty("assembly");
    expect(c.provenance.assembly).toBe("assembly@1");
    const male = moduleConstraintResults(module, { index: 0, age: 40, sex: "male" }).find((x) => x.id === "C-male-below-threshold");
    expect(male).toMatchObject({ level: "warn", ok: false });
  });
});

describe("assembly@2 smoking timeline (#150 point 1)", () => {
  it("starts smoking at 16-18, seeded and deterministic per (seed, row), never before the age", () => {
    const starts = new Set<number>();
    for (let row = 0; row < 60; row++) {
      const a = deriveExposures(v2, 50, { seed: 7, row }).smoking!;
      expect(a.startAge).toBeGreaterThanOrEqual(16);
      expect(a.startAge).toBeLessThanOrEqual(18);
      starts.add(a.startAge);
      expect(deriveExposures(v2, 50, { seed: 7, row }).smoking).toEqual(a);
      expect(a.packYears).toBeLessThanOrEqual((50 - a.startAge) * a.packsPerDay);
    }
    expect([...starts].sort()).toEqual([16, 17, 18]);
    expect(deriveExposures(v2, 17, { seed: 7, row: 0 }).smoking!.startAge).toBeLessThanOrEqual(17);
  });

  it("personas of 60 and over have quit 2-10 years ago, younger ones have not; years exclude the quit years", () => {
    for (let row = 0; row < 40; row++) {
      const old = deriveExposures(v2, 68, { seed: 3, row }).smoking!;
      expect(old.quitYearsAgo).toBeGreaterThanOrEqual(2);
      expect(old.quitYearsAgo).toBeLessThanOrEqual(10);
      expect(old.years).toBe(68 - old.startAge - old.quitYearsAgo!);
      expect(deriveExposures(v2, 58, { seed: 3, row }).smoking!.quitYearsAgo).toBeUndefined();
    }
  });

  it("the fact texts say whether the persona quit, and a draw is required", () => {
    const quitter = resolveAssembly(v2, 68, { seed: 3, row: 0 }).extraFacts.find((f) => f.id === "F-smoking")!;
    expect(quitter.lay).toMatch(/gave it up \d+ years ago/);
    expect(quitter.truth).toMatch(/stopped \d+ years ago/);
    expect(quitter.vague).toBe("I used to.");
    const current = resolveAssembly(v2, 50, { seed: 3, row: 0 }).extraFacts.find((f) => f.id === "F-smoking")!;
    expect(current.lay).not.toMatch(/gave it up/);
    expect(current.vague).toBe("Now and then.");
    expect(() => deriveExposures(v2, 50)).toThrow(/draw/);
  });
});

describe("assembly@2 medication fact, GI-alarm negative, symmetric constraints (#150 points 2-4)", () => {
  it("adds F-med-bp in lay wording and keeps the other facts", () => {
    const med = v2.extraFacts.find((f) => f.id === "F-med-bp")!;
    expect(med).toMatchObject({ category: "medication", reveal: "specific_question" });
    expect(med.lay).not.toMatch(/ramipril|ACE/i);
    expect(v2.extraFacts.map((f) => f.id)).toEqual(expect.arrayContaining(base.extraFacts.map((f) => f.id)));
  });

  it("rejects an overlay pertinent negative that names an unknown red flag", () => {
    expect(() => applyAssemblyV2(base, { ...overlay, pertinentNegatives: [{ redFlag: "RF-nope", text: "x" }] }, ["RF-gi-alarm"])).toThrow(/unknown red flag/);
  });

  it("the generated @2 case validates, carries the medication fact, the GI-alarm negative and a provenance marker; the lock names assembly@2", async () => {
    const r = await run("assembly@2");
    const c = JSON.parse(readFileSync(r.casePath, "utf8"));
    const checked = validateCase(c);
    expect(checked.ok, JSON.stringify(checked)).toBe(true);
    expect(c.medical.facts.some((f: { id: string }) => f.id === "F-med-bp")).toBe(true);
    expect(c.medical.pertinentNegatives).toContain("no difficulty swallowing, no unexplained weight loss, no bleeding and no signs of anaemia");
    expect(c.provenance).toEqual({ source: "case-factory", llmDrafted: true, generator: "case-factory", assembly: "assembly@2" });
    const lock = JSON.parse(readFileSync(r.lockPath, "utf8"));
    expect(lock.promptVersions.assembly).toBe("assembly@2");
    expect(lock.inputs.map((i: { id: string }) => i.id)).toContain("registry/diseases/angina-stable.assembly-v2.json");
    expect(c.medical.facts.find((f: { id: string }) => f.id === "F-smoking").truth).toMatch(/for \d+ years/);
  });

  it("under-threshold constraints: both sexes use the same mechanism (sampling weight) and the same weight", async () => {
    const stages = createRealStages({ assemblyVersion: "assembly@2" });
    const lock = { recordInput() {}, recordPrompt() {}, disease: "angina-stable" } as unknown as StageContext;
    const m2 = await stages.disease(lock);
    const m1 = await createRealStages({ assemblyVersion: "assembly@1" }).disease(lock);
    const find = (m: typeof module, row: { index: number; age: number; sex: "male" | "female" }, id: string) => moduleConstraintResults(m, row).find((x) => x.id === id);
    const f2 = find(m2, { index: 0, age: 40, sex: "female" }, "C-female-below-threshold");
    const m2m = find(m2, { index: 0, age: 40, sex: "male" }, "C-male-below-threshold");
    expect(f2).toMatchObject({ level: "weight", ok: true });
    expect(m2m).toMatchObject({ level: "weight", ok: true });
    expect(m2m!.weight).toBe(f2!.weight);
    // @1 stays asymmetric (warn vs weight)
    expect(find(m1, { index: 0, age: 40, sex: "male" }, "C-male-below-threshold")?.level).toBe("warn");
    expect(find(m1, { index: 0, age: 40, sex: "female" }, "C-female-below-threshold")?.level).toBe("weight");
  });
});
