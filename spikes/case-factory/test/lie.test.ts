/** Unit tests of the lie rule (#148, D-CM55): code decides the lie from OCEAN and behaviour, never from demographics. Free, no LLM. */
import { describe, expect, it } from "vitest";
import {
  BASE_LOGIT, DEFAULT_LIE_RULE, LIE_RULE_FOR_MAP, buildLie, decideLie, parseLieRule, doNotAddFor, lieGateProblems, lieProbability, lieRapportGate, maintainStanceFor, metaDoNotAdd, spokenStance,
  type LieCandidate,
} from "../src/binding/lie.js";
import { lieDecisionFor } from "../src/binding/draft.js";
import { codeBuiltLieField } from "../src/audit/audit.js";
import { loadRows, samplePersona, type SampledBehaviour } from "../src/persona/sample.js";
import { behaviourStats } from "../src/review/calibrate.js";
import { parseCliArgs } from "../src/cli.js";

const rows = loadRows();
const CANDIDATES: LieCandidate[] = [{ factId: "F-smoking", topic: "smoking" }, { factId: "F-alcohol", topic: "alcohol" }];
const STYLES: SampledBehaviour["style"][] = ["neutral", "anxious", "distrustful", "impatient", "stoic_minimiser", "verbose", "withdrawn"];

/**
 * Lie rate of a fixed persona over many seeds and rows.
 * @param A Agreeableness T-score.
 * @param behaviour Style and disclosure policy.
 * @returns Share of (seed, row) draws that lie.
 */
function lieRate(A: number, behaviour: Pick<SampledBehaviour, "style" | "disclosurePolicy">): number {
  let lies = 0;
  const n = 2000;
  for (let s = 1; s <= n; s++) if (decideLie({ ocean: { A }, behaviour, seed: s, row: s % 6, candidates: CANDIDATES }).factId) lies++;
  return lies / n;
}

describe("lie rule (#148, D-CM55)", () => {
  it("is invariant under demographic swaps: same seed and row index, other demographic values, same decision (#148, R25 rule 4)", () => {
    const base = rows[0]!;
    const swapped = {
      ...base, sex: base.sex === "Weiblich" ? "Männlich" : "Weiblich", age: base.age + 17, migration_background: "Mit Migrationshintergrund",
      bundesland: "Sachsen", kreis: "Leipzig", occupation: "Lehrer", education_level: "Ohne beruflichen Bildungsabschluss", marital_status: "Geschieden",
    };
    for (let seed = 1; seed <= 200; seed++) {
      const a = samplePersona([base], seed, 0);
      const b = samplePersona([swapped], seed, 0);
      const da = decideLie({ ocean: a.ocean, behaviour: a.behaviour, seed, row: 0, candidates: CANDIDATES });
      const db = decideLie({ ocean: b.ocean, behaviour: b.behaviour, seed, row: 0, candidates: CANDIDATES });
      expect(db).toEqual(da);
    }
  });

  it("the pipeline's decision reads only personality and row index, not the person (#148)", () => {
    const p = samplePersona(rows, 3, 0);
    const personality = { ocean: p.ocean, behaviour: p.behaviour, rules: { do: [], never: [] } } as never;
    const one = lieDecisionFor({ personality, rowIndex: 0, person: { name: "A B", age: 40, sex: "male", migrationBackground: "Ohne Migrationshintergrund", region: "Bayern" } } as never, CANDIDATES, 3);
    const two = lieDecisionFor({ personality, rowIndex: 0, person: { name: "C D", age: 71, sex: "female", migrationBackground: "Mit Migrationshintergrund", region: "Berlin" } } as never, CANDIDATES, 3);
    expect(two).toEqual(one);
  });

  it("is deterministic per (seed, row) and independent of the candidates' order (#148)", () => {
    const behaviour = { style: "distrustful", disclosurePolicy: "guarded" } as const;
    for (let seed = 1; seed <= 50; seed++) {
      const a = decideLie({ ocean: { A: 45 }, behaviour, seed, row: 2, candidates: CANDIDATES });
      expect(decideLie({ ocean: { A: 45 }, behaviour, seed, row: 2, candidates: [...CANDIDATES].reverse() })).toEqual(a);
      expect(a.rule).toBe(DEFAULT_LIE_RULE);
    }
    const byRow = new Set(Array.from({ length: 6 }, (_, row) => JSON.stringify(decideLie({ ocean: { A: 45 }, behaviour, seed: 7, row, candidates: CANDIDATES }))));
    expect(byRow.size).toBeGreaterThan(1);
  });

  it("a high-A open persona rarely lies; a low-A concealing one often does (#148, research 16 rec 7)", () => {
    expect(lieRate(68, { style: "neutral", disclosurePolicy: "open" })).toBeLessThan(0.05);
    expect(lieRate(65, { style: "verbose", disclosurePolicy: "open" })).toBeLessThan(0.05);
    expect(lieRate(30, { style: "distrustful", disclosurePolicy: "concealing" })).toBeGreaterThan(0.85);
    expect(lieRate(35, { style: "stoic_minimiser", disclosurePolicy: "minimising" })).toBeGreaterThan(0.6);
  });

  it("probability falls with agreeableness and rises with closed disclosure (#148)", () => {
    const b = { style: "neutral", disclosurePolicy: "guarded" } as const;
    expect(lieProbability({ A: 30 }, b)).toBeGreaterThan(lieProbability({ A: 50 }, b));
    expect(lieProbability({ A: 50 }, b)).toBeGreaterThan(lieProbability({ A: 70 }, b));
    const order = (["open", "guarded", "minimising", "concealing"] as const).map((d) => lieProbability({ A: 50 }, { style: "neutral", disclosurePolicy: d }));
    expect([...order].sort((x, y) => x - y)).toEqual(order);
  });

  it("no candidates means no lie (#148)", () => {
    expect(decideLie({ ocean: { A: 20 }, behaviour: { style: "distrustful", disclosurePolicy: "concealing" }, seed: 1, row: 0, candidates: [] }).factId).toBeUndefined();
  });

  it("the rapport gate is above rapportStart, or absent where it cannot be (#148, D-CM55)", () => {
    for (let r = 0; r < 0.9; r += 0.01) {
      const rs = Math.round(r * 100) / 100;
      const g = lieRapportGate(rs);
      expect(g, `rapportStart ${rs}`).toBeGreaterThan(rs);
      expect(g).toBeLessThanOrEqual(0.9);
    }
    expect(lieRapportGate(0.9)).toBeUndefined();
    expect(lieRapportGate(0.96)).toBeUndefined();
    const lie = buildLie({ rule: DEFAULT_LIE_RULE, p: 0.9, factId: "F-alcohol", topic: "alcohol" }, { stated: "Hardly anything.", onCaught: "grudging admission" }, { style: "impatient", rapportStart: 0.32 });
    expect(lie.caughtWhen).toEqual(["follow_up:alcohol", "empathy_statement", "rapport>=0.47"]);
    expect(lieGateProblems(lie.caughtWhen, 0.32)).toEqual([]);
    expect(lieGateProblems(["follow_up:alcohol", "rapport>=0.35"], 0.96)).toEqual([0.35]);
  });

  it("maintainStance is a behaviour description and doNotAdd holds content items for every style and topic (#148)", () => {
    for (const s of STYLES) expect(spokenStance(maintainStanceFor(s)), s).toBeUndefined();
    for (const t of ["alcohol", "smoking", "diet", "drugs", "medication", "exercise", "unknown-topic"]) {
      const items = doNotAddFor(t);
      expect(items.length).toBeGreaterThan(0);
      for (const x of items) expect(metaDoNotAdd(x), x).toBeUndefined();
    }
  });

  it("the meta check catches rules but not content items (#148)", () => {
    for (const x of ["digits", "medical terms", "numbers", "jargon", "Medical words", "anything else", "details"]) expect(metaDoNotAdd(x), x).toBeDefined();
    for (const x of ["what she drinks", "how much", "since when", "exact foods", "portion sizes", "sweets or soft drinks"]) expect(metaDoNotAdd(x), x).toBeUndefined();
    expect(spokenStance("It is not something I am proud of.")).toBeDefined();
    expect(spokenStance("\"Leave it.\"")).toBeDefined();
    expect(spokenStance("Distrustful: asks why that matters and gives nothing more")).toBeUndefined();
  });
});

describe("auditor and code-built lie fields (#148)", () => {
  it("an auditor error on a code-built lie field is demoted (the drafter cannot fix it); stated/onCaught are not", () => {
    expect(codeBuiltLieField("factOverrides.F-alcohol.untruth.maintainStance")).toMatch(/lie rule/);
    expect(codeBuiltLieField("factOverrides.F-alcohol.untruth.doNotAdd[0]")).toMatch(/lie rule/);
    expect(codeBuiltLieField("factOverrides.F-alcohol.untruth.caughtWhen")).toMatch(/lie rule/);
    expect(codeBuiltLieField("factOverrides.F-alcohol.untruth.onCaught")).toBeUndefined();
    expect(codeBuiltLieField("factOverrides.F-alcohol.untruth.stated")).toBeUndefined();
  });

  it("the demotion matches the field name anywhere in the path: lie.*, factOverrides.<id>.* and untruth itself with a field (#148)", () => {
    for (const path of ["lie.maintainStance", "lie.doNotAdd[1]", "lie.caughtWhen", "factOverrides.F-smoking.maintainStance", "factOverrides.F-smoking.doNotAdd", "factOverrides.F-smoking.untruth.maintainStance", "personas[0].factOverrides.F-smoking.untruth.caughtWhen[2]"]) {
      expect(codeBuiltLieField(path), path).toMatch(/lie rule/);
    }
    for (const path of ["factOverrides.F-smoking.untruth", "factOverrides.F-smoking.lay", "lie.stated", "lie.onCaught", "opener"]) expect(codeBuiltLieField(path), path).toBeUndefined();
  });
});

describe("lie topic tables (#148)", () => {
  it("every doNotAdd key is a real question topic (no dead key such as medication_adherence)", async () => {
    const { QUESTION_TOPICS } = await import("../../../packages/engine/src/cases/schema.js");
    const src = (await import("node:fs")).readFileSync(new URL("../src/binding/lie.ts", import.meta.url), "utf8");
    const block = /DO_NOT_ADD_BY_TOPIC[^{]*\{([\s\S]*?)\n\};/.exec(src)?.[1] ?? "";
    const keys = [...block.matchAll(/^\s+(\w+):/gm)].map((m) => m[1]);
    expect(keys.length).toBeGreaterThan(3);
    for (const k of keys) expect(QUESTION_TOPICS as readonly string[], k).toContain(k);
  });
});

describe("population lie rate (#163)", () => {
  it("is pinned at about 0.35 under behaviour-map@1 with lie-rule@1 (20k draws) (#163)", () => {
    const s = behaviourStats("behaviour-map@1", 20000, 1);
    expect(s.lieRule).toBe("lie-rule@1"); // the paired rule
    expect(s.lieRate).toBeGreaterThan(0.33);
    expect(s.lieRate).toBeLessThan(0.37);
  });
  it("is pinned at about 0.28 under behaviour-map@2 with lie-rule@1: more open patients lie less (#163)", () => {
    const r = behaviourStats("behaviour-map@2", 20000, 1, "lie-rule@1").lieRate;
    expect(r).toBeGreaterThan(0.26);
    expect(r).toBeLessThan(0.30);
  });
  it("is pinned at about 0.35 under the defaults behaviour-map@2 + lie-rule@2 (20k draws) (#163, D-CM74)", () => {
    const s = behaviourStats("behaviour-map@2", 20000, 1);
    expect(s.lieRule).toBe("lie-rule@2");
    expect(s.lieRate).toBeGreaterThan(0.33);
    expect(s.lieRate).toBeLessThan(0.37);
  });
});

describe("lie-rule versions (#163, D-CM74)", () => {
  it("defaults to lie-rule@2, paired with behaviour-map@2; behaviour-map@1 pairs with lie-rule@1", () => {
    expect(DEFAULT_LIE_RULE).toBe("lie-rule@2");
    expect(LIE_RULE_FOR_MAP).toEqual({ "behaviour-map@1": "lie-rule@1", "behaviour-map@2": "lie-rule@2" });
  });
  it("lie-rule@1 is unchanged: intercept -1.5 and the committed pre-#163 decision (r2 seed 7 under behaviour-map@1: p 0.42, lies about F-smoking)", () => {
    expect(BASE_LOGIT["lie-rule@1"]).toBe(-1.5);
    expect(BASE_LOGIT["lie-rule@2"]).toBe(-0.95);
    const p = samplePersona(rows, 7, 2, "behaviour-map@1");
    const d = decideLie({ ocean: p.ocean, behaviour: p.behaviour, seed: 7, row: 2, candidates: CANDIDATES, rule: "lie-rule@1" });
    expect(d).toMatchObject({ rule: "lie-rule@1", factId: "F-smoking" });
    expect(d.p).toBeCloseTo(0.416, 3);
  });
  it("only the intercept differs: same draws, so @2 lies whenever @1 does (higher p, same uniform draw)", () => {
    for (let seed = 1; seed <= 300; seed++) {
      const p = samplePersona(rows, seed, seed % 6);
      const one = decideLie({ ocean: p.ocean, behaviour: p.behaviour, seed, row: seed % 6, candidates: CANDIDATES, rule: "lie-rule@1" });
      const two = decideLie({ ocean: p.ocean, behaviour: p.behaviour, seed, row: seed % 6, candidates: CANDIDATES, rule: "lie-rule@2" });
      expect(two.p).toBeGreaterThanOrEqual(one.p);
      if (one.factId) expect(two.factId).toBe(one.factId);
    }
  });
  it("the generate CLI defaults to the rule paired with --behaviour-map and accepts --lie-rule", () => {
    const base = ["generate", "--disease", "angina-stable", "--row", "0"];
    expect(parseCliArgs(base)).toMatchObject({ behaviourMap: "behaviour-map@2", lieRule: "lie-rule@2" });
    expect(parseCliArgs([...base, "--behaviour-map", "1"])).toMatchObject({ behaviourMap: "behaviour-map@1", lieRule: "lie-rule@1" });
    expect(parseCliArgs([...base, "--behaviour-map", "1", "--lie-rule", "2"])).toMatchObject({ behaviourMap: "behaviour-map@1", lieRule: "lie-rule@2" });
    expect(() => parseCliArgs([...base, "--lie-rule", "9"])).toThrow(/unknown lie rule/);
  });
  it("parses rule versions", () => {
    expect(parseLieRule("1")).toBe("lie-rule@1");
    expect(parseLieRule("lie-rule@2")).toBe("lie-rule@2");
    expect(() => parseLieRule("3")).toThrow(/unknown lie rule/);
  });
});
