/** #149: occupation in English, former occupation of retired rows, no-dialect rule (persona-enrich@3), German-leak lint. Free: fakes only. */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { buildEnrichPrompt, ENRICH_PROMPT_VERSION, ENRICH_PROMPT_VERSION_V3, NO_DIALECT_RULE } from "../src/persona/enrich.js";
import { FORMER_OCCUPATIONS, formerOccupation, isRetired, occupationEnglish, stripInvisible } from "../src/persona/occupation.js";
import { loadRows, sampleOcean } from "../src/persona/sample.js";
import { germanLeakCaseLint, defaultLints } from "../src/lints.js";
import { createRealStages } from "../src/stages-real.js";
import type { StageContext } from "../src/types.js";

const rows = loadRows();
const ocean = sampleOcean(7, 0);
const GEN = join(import.meta.dirname, "..", "..", "..", "cases", "generated");
const gen = (n: string): unknown => JSON.parse(readFileSync(join(GEN, n), "utf8"));
const enrichFx = JSON.parse(readFileSync(join(import.meta.dirname, "fixtures", "enrich.row0.json"), "utf8")) as object;

describe("buildEnrichPrompt versions", () => {
  it("@2 (default) is unchanged: German occupation, no new rules", () => {
    const p = buildEnrichPrompt(rows[0]!, ocean, "Jörg Hartmann");
    expect(p).toEqual(buildEnrichPrompt(rows[0]!, ocean, "Jörg Hartmann", [], { version: ENRICH_PROMPT_VERSION }));
    expect(p.system).toContain("(prompt persona-enrich@2)");
    expect(p.system).not.toContain("dialect");
    expect(p.user).toContain('occupation (German) "Warendisponent"');
    expect(p.system.split("\n")).toHaveLength(6);
  });
  it("@3 names an English occupation and carries the no-dialect rule", () => {
    const p = buildEnrichPrompt(rows[0]!, ocean, "Jörg Hartmann", [], { version: ENRICH_PROMPT_VERSION_V3 });
    expect(p.system).toContain("persona-enrich@3");
    expect(p.system).toContain(NO_DIALECT_RULE);
    expect(p.user).toContain("goods dispatcher");
    expect(p.user).not.toContain("Warendisponent");
  });
  it("@3 gives a retired row its former occupation, not 'Nicht zutreffend'", () => {
    const fo = formerOccupation(7, 2);
    const p = buildEnrichPrompt(rows[2]!, ocean, "Klara Weber", [], { version: ENRICH_PROMPT_VERSION_V3, formerOccupation: fo });
    expect(p.user).toContain(`retired, formerly ${fo}`);
    expect(p.user).not.toContain("Nicht zutreffend");
  });
  it("@3 quotes an unmapped German term and asks for English", () => {
    const p = buildEnrichPrompt({ ...rows[0]!, occupation: "Fräser­" }, ocean, "X Y", [], { version: ENRICH_PROMPT_VERSION_V3 });
    expect(p.user).toContain('German term "Fräser" (write it in English)');
  });
});

describe("occupation helpers", () => {
  it("maps the excerpt's occupations, ignores soft hyphens, deterministic former occupation", () => {
    expect(occupationEnglish("Waren­disponent")).toMatch(/dispatcher/);
    expect(occupationEnglish("Unbekannt")).toBeUndefined();
    expect(stripInvisible("a­b​c")).toBe("abc");
    expect(rows.map(isRetired)).toEqual([false, false, true, true, false, false]);
    expect(formerOccupation(7, 2)).toBe(formerOccupation(7, 2));
    expect(FORMER_OCCUPATIONS).toContain(formerOccupation(7, 3));
  });
});

describe("persona stage with enrichVersion 3", () => {
  const ctxFor = (row: number, prompts: string[], inputs: string[]): StageContext => ({
    disease: "angina-stable", row, seed: 7,
    llm: { model: "fake", call: async (req: { promptVersion: string }) => { prompts.push(req.promptVersion); return { output: enrichFx }; } } as unknown as StageContext["llm"],
    recordInput: (id) => { inputs.push(id); }, recordPrompt: () => {}, recordModel: () => {}, recordFindings: () => {},
  });
  it("retired row: former-occupation field, English occupation, German term kept as lock input", async () => {
    const prompts: string[] = []; const inputs: string[] = [];
    const p = await createRealStages({ enrichVersion: ENRICH_PROMPT_VERSION_V3 }).persona(ctxFor(2, prompts, inputs));
    expect(prompts).toEqual([ENRICH_PROMPT_VERSION_V3]);
    expect(p.formerOccupation).toBe(formerOccupation(7, 2));
    expect(p.person.occupation).toBe("retired");
    expect(p.occupationDe).toBe("Nicht zutreffend");
    expect(inputs).toContain("dataset-occupation-de:Nicht zutreffend");
  });
  it("working row: English occupation by default (@3 since the paid regenerate); @2 keeps the German value", async () => {
    const prompts3: string[] = [];
    const p3 = await createRealStages().persona(ctxFor(0, prompts3, []));
    expect(prompts3).toEqual([ENRICH_PROMPT_VERSION_V3]);
    expect(p3.person.occupation).toMatch(/dispatcher/);
    expect(p3.occupationDe).toBe("Warendisponent");
    const prompts: string[] = [];
    const p2 = await createRealStages({ enrichVersion: ENRICH_PROMPT_VERSION }).persona(ctxFor(0, prompts, []));
    expect(prompts).toEqual([ENRICH_PROMPT_VERSION]);
    expect(p2.person.occupation).toBe("Warendisponent");
    expect(p2.occupationDe).toBeUndefined();
  });
});

describe("germanLeakCaseLint", () => {
  const base = (): { personas: { person: Record<string, unknown>; [k: string]: unknown }[] } => ({
    personas: [{ person: { biography: "He worked as a Waren­disponent for years.", occupation: "Waren­disponent", jobPosition: "Nicht zutreffend", industry: "Transport" }, opener: "Hello" }],
  });
  it("catches the German term, the soft hyphen and 'Nicht zutreffend' (warnings)", () => {
    const f = germanLeakCaseLint(base());
    expect(f.map((x) => x.id)).toEqual(expect.arrayContaining(["G-invisible", "G-german"]));
    expect(f.every((x) => x.severity === "warn")).toBe(true);
    expect(f.some((x) => x.path === "personas[0].person.occupation")).toBe(true);
    // jobPosition / industry are raw dataset metadata (like maritalStatus): a placeholder there is no leak.
    expect(f.some((x) => x.path === "personas[0].person.jobPosition")).toBe(false);
    const c = base(); c.personas[0]!.person.biography = "Retired. Nicht zutreffend, he said.";
    expect(germanLeakCaseLint(c).some((x) => x.path === "personas[0].person.biography" && /Nicht zutreffend/.test(x.message))).toBe(true);
  });
  it("is quiet on clean English text and is a default lint", () => {
    expect(germanLeakCaseLint({ personas: [{ person: { biography: "He dispatched goods.", occupation: "goods dispatcher", industry: "Logistics" } }] })).toEqual([]);
    expect(defaultLints).toContain(germanLeakCaseLint);
  });
  it("the committed cases (regenerated with @3) are clean; \"retired\" and the English labels are no German terms", () => {
    for (const n of ["gen-angina-stable-r0-s7.case.json", "gen-angina-stable-r2-s7.case.json", "gen-angina-stable-r2-s1.case.json"]) {
      expect(germanLeakCaseLint(gen(n)), n).toEqual([]);
    }
    const retired = { personas: [{ person: { biography: "She is retired now.", occupation: "retired", jobPosition: "Nicht zutreffend" } }] };
    expect(germanLeakCaseLint(retired)).toEqual([]);
  });
});
