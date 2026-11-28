/** Tests for the persona sampler, purity lint and enrichment (#128 part C). Free: fake LLM only. */
import { describe, expect, it } from "vitest";
import { createRng, rowSubstream } from "../src/persona/prng.js";
import {
  CLOSED_RAPPORT_CAP, DEFAULT_BEHAVIOUR_MAP, DEFAULT_GAIN, EXTREME_OVERRIDE_P, STYLE_INTERCEPTS_V2, extremeStyle, loadRows, parseBehaviourMap,
  sampleBehaviour, sampleOcean, samplePersona, type SampledBehaviour, type SampledOcean,
} from "../src/persona/sample.js";
import { NAMES_VERSION, drawFirstName, drawSurname, SURNAMES } from "../src/persona/names.js";
import { behaviourStats, fitStyleIntercepts, PRESETS } from "../src/review/calibrate.js";
import { purityLint } from "../src/persona/purity.js";
import { enrichPersona, buildEnrichPrompt, type JsonLlm } from "../src/persona/enrich.js";

const rows = loadRows();
const GOOD = {
  biography: "Grew up near Münster, trained as a clerk, loves long evenings in the garden with his wife.",
  yearsInCurrentJob: 12, children: [{ firstName: "Lena", age: 27, livesWithPerson: false }], partnerLivesWithPerson: true,
  family: "Married, one grown daughter who lives in Hamburg.", hobbies: ["gardening", "cycling"], speechStyle: "Calm, short sentences, a dry sense of humour.",
};

describe("sampler", () => {
  it("is deterministic: same seed gives same row and OCEAN", () => {
    expect(samplePersona(rows, 7)).toEqual(samplePersona(rows, 7));
    expect(createRng(1).next()).toBe(createRng(1).next());
  });
  it("different seeds give different OCEAN", () => {
    expect(sampleOcean(1)).not.toEqual(sampleOcean(2));
  });
  it("OCEAN and behaviour do not depend on the row's demographic VALUES (independence, B2; #146)", () => {
    const base = rows[0]!;
    const changed = { ...base, sex: base.sex === "Weiblich" ? "Männlich" : "Weiblich", age: base.age + 9, occupation: "Lehrer", bundesland: "Bayern" };
    const a = samplePersona([base], 9, 0);
    const b = samplePersona([changed], 9, 0);
    expect(b.ocean).toEqual(a.ocean);
    expect(b.behaviour).toEqual(a.behaviour);
  });
  it("two rows with the same seed differ in OCEAN, behaviour and surname (#146)", () => {
    const a = samplePersona(rows, 7, 0);
    const b = samplePersona(rows, 7, 2);
    expect(a.ocean).not.toEqual(b.ocean);
    expect(a.behaviour).not.toEqual(b.behaviour);
    const names = new Set<string>();
    for (let r = 0; r < 6; r++) names.add(drawSurname(rowSubstream(7, r, "surname")));
    expect(names.size).toBeGreaterThan(3);
  });
  it("the same (seed, row) is deterministic (#146)", () => {
    expect(samplePersona(rows, 7, 2)).toEqual(samplePersona(rows, 7, 2));
    expect(drawFirstName(rowSubstream(7, 2, "firstname"), "female", 71)).toBe(drawFirstName(rowSubstream(7, 2, "firstname"), "female", 71));
  });
  it("OCEAN stays in T-score bounds", () => {
    for (let s = 0; s < 200; s++) for (const v of Object.values(sampleOcean(s))) expect(v >= 20 && v <= 80).toBe(true);
  });
  it("rejects a forced row out of range", () => {
    expect(() => samplePersona(rows, 1, 99)).toThrow(/out of range/);
  });
});

describe("purity lint", () => {
  it.each(["Brustschmerzen am Morgen", "He takes metformin daily", "her HbA1c was high", "chest pain", "Sie nimmt Blutdrucktabletten"])("flags %s", (t) => {
    expect(purityLint(t).length).toBeGreaterThan(0);
  });
  it.each(["the doctor said", "Arzt", "in hospital", "im Krankenhaus", "her heart", "Herz", "his blood", "Blut", "Hausärztin"])("flags the new basic words: %s", (t) => {
    expect(purityLint(t).length).toBeGreaterThan(0);
  });
  it("does not flag obvious look-alikes (Herzog, Blutorange, Tierarzt, sweetheart, heartfelt)", () => {
    expect(purityLint("Herzog Ulrich, Blutorange, Tierarzt, sweetheart, heartfelt thanks, herzlich")).toEqual([]);
  });
  it("passes ordinary biography text (incl. painting, operations manager)", () => {
    expect(purityLint("A retired operations manager who enjoys painting, football and her grandchildren.")).toEqual([]);
    expect(purityLint(GOOD)).toEqual([]);
  });
  it("gives readable reasons with field paths", () => {
    const f = purityLint({ hobbies: ["walks", "metformin"] });
    expect(f[0]?.field).toBe("persona.hobbies[1]");
    expect(f[0]?.reason).toMatch(/medical vocabulary/);
  });
});

describe("enrichment", () => {
  const row = rows[0]!;
  const ocean = sampleOcean(1);
  it("accepts a pure answer", async () => {
    const llm: JsonLlm = { json: async () => GOOD };
    const r = await enrichPersona(llm, row, ocean, "Jörg Hartmann");
    expect(r.ok).toBe(true);
    expect(r.attempts).toBe(1);
  });
  it("repairs after a medical answer and tells the LLM what to remove", async () => {
    const seen: string[] = [];
    let n = 0;
    const llm: JsonLlm = { json: async (q) => { seen.push(q.user); return n++ === 0 ? { ...GOOD, hobbies: ["taking aspirin"] } : GOOD; } };
    const r = await enrichPersona(llm, row, ocean, "Jörg Hartmann");
    expect(r.ok).toBe(true);
    expect(r.attempts).toBe(2);
    expect(seen[1]).toMatch(/aspirin/);
  });
  it("fails after the repair budget and reports schema errors", async () => {
    const r = await enrichPersona({ json: async () => ({ biography: "x" }) }, row, ocean, "Jörg Hartmann", 1);
    expect(r.ok).toBe(false);
    expect(r.attempts).toBe(2);
    expect(r.schemaErrors?.length).toBeGreaterThan(0);
  });
  it("prompt carries fixed facts and a version, and no raw medical request", () => {
    const p = buildEnrichPrompt(row, ocean, "Jörg Hartmann");
    expect(p.system).toMatch(/persona-enrich@2/);
    expect(p.user).toContain("58-year-old man");
    expect(p.user).toContain("Jörg Hartmann");
    expect(p.user).toContain("Warendisponent");
  });
});

describe("behaviour derived from OCEAN (#147)", () => {
  const draws = (n: number): Array<{ o: ReturnType<typeof sampleOcean>; b: SampledBehaviour }> =>
    Array.from({ length: n }, (_, i) => { const o = sampleOcean(i, i % 6); return { o, b: sampleBehaviour(o, i, i % 6) }; });

  it("is deterministic per (OCEAN, seed, row) (#147)", () => {
    const o = sampleOcean(3, 1);
    expect(sampleBehaviour(o, 3, 1)).toEqual(sampleBehaviour(o, 3, 1));
  });
  it("a withdrawn, distrustful, minimising or concealing draw never gets a high rapportStart (#147)", () => {
    let closed = 0;
    for (const { b } of draws(3000)) {
      if (b.style === "withdrawn" || b.style === "distrustful" || b.disclosurePolicy === "minimising" || b.disclosurePolicy === "concealing") {
        closed++;
        expect(b.rapportStart).toBeLessThanOrEqual(CLOSED_RAPPORT_CAP);
      }
    }
    expect(closed).toBeGreaterThan(100);
  });
  it("every style, verbosity and disclosure policy is reachable over many seeds (#147)", () => {
    const d = draws(3000);
    expect(new Set(d.map((x) => x.b.style))).toEqual(new Set(["neutral", "anxious", "distrustful", "impatient", "stoic_minimiser", "verbose", "withdrawn"]));
    expect(new Set(d.map((x) => x.b.verbosity)).size).toBe(3);
    expect(new Set(d.map((x) => x.b.disclosurePolicy)).size).toBe(4);
  });
  it("follows the research 10 presets in the majority of draws (#147)", () => {
    const share = (o: ReturnType<typeof sampleOcean>, pick: (b: SampledBehaviour) => boolean): number => {
      let k = 0; for (let s = 0; s < 400; s++) if (pick(sampleBehaviour(o, s, 0))) k++;
      return k / 400;
    };
    expect(share({ O: 50, C: 50, E: 55, A: 55, N: 75 }, (b) => b.style === "anxious")).toBeGreaterThan(0.5);
    expect(share({ O: 65, C: 40, E: 75, A: 60, N: 50 }, (b) => b.style === "verbose" && b.verbosity === "chatty")).toBeGreaterThan(0.5);
    expect(share({ O: 40, C: 55, E: 35, A: 50, N: 25 }, (b) => b.style === "stoic_minimiser")).toBeGreaterThan(0.4);
    expect(share({ O: 50, C: 50, E: 50, A: 50, N: 50 }, (b) => b.style === "neutral")).toBeGreaterThan(0.5);
  });
  it("rapportStart stays in 0.1..0.9 (#147)", () => {
    for (const { b } of draws(500)) expect(b.rapportStart >= 0.1 && b.rapportStart <= 0.9).toBe(true);
  });
});

describe("names drawn in code (#146)", () => {
  it("surname list is widened and has no duplicates", () => {
    expect(SURNAMES.length).toBeGreaterThanOrEqual(50);
    expect(new Set(SURNAMES).size).toBe(SURNAMES.length);
  });
  it("first names depend on sex and cohort only and cover several names", () => {
    const f = new Set<string>(); const m = new Set<string>();
    for (let s = 0; s < 200; s++) { f.add(drawFirstName(createRng(s), "female", 61)); m.add(drawFirstName(createRng(s), "male", 73)); }
    expect(f.size).toBeGreaterThan(5);
    expect([...f].some((n) => m.has(n))).toBe(false);
  });
  it("the enrichment schema no longer asks the LLM for the person's first name", async () => {
    const { EnrichmentSchema } = await import("../src/persona/enrich.js");
    expect(Object.keys(EnrichmentSchema.shape)).not.toContain("firstName");
  });
});

describe("behaviour-map@2 calibration (#163, research 10 section 4)", () => {
  const v2 = behaviourStats("behaviour-map@2", 20000, 1000);
  /**
   * Share of draws of a fixed OCEAN under @2 that satisfy a predicate.
   * @param o OCEAN.
   * @param pick Predicate.
   * @param n Seeds.
   * @returns Share.
   */
  const share = (o: SampledOcean, pick: (b: SampledBehaviour) => boolean, n = 1000): number => {
    let k = 0; for (let s = 0; s < n; s++) if (pick(sampleBehaviour(o, s, s % 6, DEFAULT_GAIN, "behaviour-map@2"))) k++;
    return k / n;
  };

  it("the default is behaviour-map@2 since D-CM74; @1 stays selectable and unchanged (pre-#163 r0/r2 seed 7) (#163)", () => {
    expect(DEFAULT_BEHAVIOUR_MAP).toBe("behaviour-map@2");
    expect(samplePersona(rows, 7, 0).behaviour).toEqual({ style: "neutral", verbosity: "terse", disclosurePolicy: "open", rapportStart: 0.55 });
    expect(samplePersona(rows, 7, 2).behaviour).toEqual({ style: "verbose", verbosity: "chatty", disclosurePolicy: "open", rapportStart: 0.63 });
    expect(samplePersona(rows, 1, 2).behaviour).toEqual({ style: "stoic_minimiser", verbosity: "average", disclosurePolicy: "minimising", rapportStart: 0.49 });
    expect(samplePersona(rows, 7, 0, "behaviour-map@1").behaviour).toEqual({ style: "neutral", verbosity: "average", disclosurePolicy: "open", rapportStart: 0.61 });
    expect(samplePersona(rows, 7, 2, "behaviour-map@1").behaviour).toEqual({ style: "verbose", verbosity: "average", disclosurePolicy: "minimising", rapportStart: 0.5 });
  });
  it("parses map versions (#163)", () => {
    expect(parseBehaviourMap("2")).toBe("behaviour-map@2");
    expect(parseBehaviourMap("behaviour-map@1")).toBe("behaviour-map@1");
    expect(() => parseBehaviourMap("3")).toThrow(/unknown behaviour map/);
  });
  it("style base rates: neutral is the largest label (25-35 %), every other style 8-15 % (#163; @1: neutral 5 %, stoic 22 %)", () => {
    expect(v2.style.neutral).toBeGreaterThan(0.25);
    expect(v2.style.neutral).toBeLessThan(0.35);
    for (const s of ["anxious", "distrustful", "impatient", "stoic_minimiser", "verbose", "withdrawn"]) {
      expect(v2.style[s], s).toBeGreaterThan(0.08);
      expect(v2.style[s], s).toBeLessThan(0.15);
    }
  });
  it("the fit lands near the committed intercepts (rerun fitStyleIntercepts after changing @2 weights) (#163)", () => {
    const fit = fitStyleIntercepts(5000, 25);
    for (const [k, v] of Object.entries(STYLE_INTERCEPTS_V2)) expect(Math.abs(fit[k as SampledBehaviour["style"]] - v), k).toBeLessThan(0.15);
  });
  it.each([
    [{ O: 50, C: 50, E: 50, A: 50, N: 72 }, "anxious"],
    [{ O: 50, C: 50, E: 50, A: 50, N: 28 }, "stoic_minimiser"],
    [{ O: 50, C: 50, E: 72, A: 50, N: 50 }, "verbose"],
    [{ O: 50, C: 50, E: 28, A: 50, N: 50 }, "withdrawn"],
    [{ O: 50, C: 50, E: 45, A: 28, N: 55 }, "distrustful"],
    [{ O: 50, C: 40, E: 62, A: 28, N: 45 }, "impatient"],
  ] as [SampledOcean, SampledBehaviour["style"]][])("extreme-score override: %o gives %s with p >= 0.85 (#163)", (o, label) => {
    expect(extremeStyle(o)).toBe(label);
    expect(share(o, (b) => b.style === label)).toBeGreaterThanOrEqual(EXTREME_OVERRIDE_P);
  });
  it("no override without an extreme strong driver (#163)", () => {
    expect(extremeStyle({ O: 80, C: 80, E: 60, A: 75, N: 40 })).toBeUndefined();
  });
  it("research 10 presets: distrustful mostly guarded, overanxious mostly open, stoic minimising, neutral and verbose open (#163)", () => {
    expect(v2.presets.distrustful!.disclosure.guarded).toBeGreaterThan(0.6);
    expect(v2.presets.distrustful!.disclosure.concealing ?? 0).toBeLessThan(0.3);
    expect(v2.presets.overanxious!.disclosure.open).toBeGreaterThan(0.7);
    expect(v2.presets.stoic!.disclosure.minimising).toBeGreaterThan(0.8);
    expect(v2.presets.neutral!.disclosure.open).toBeGreaterThan(0.6);
    expect(v2.presets.verbose!.disclosure.open).toBeGreaterThan(0.9);
    for (const [name, label] of [["overanxious", "anxious"], ["distrustful", "distrustful"], ["stoic", "stoic_minimiser"], ["verbose", "verbose"], ["impatient", "impatient"], ["withdrawn", "withdrawn"], ["neutral", "neutral"]] as const) {
      expect(v2.presets[name]!.style[label], name).toBeGreaterThan(0.85);
    }
    expect(Object.keys(PRESETS)).toHaveLength(7);
  });
  it("stoic is under the 0.5 rapport cap (#163; @1: 12 % of stoic draws started above 0.7)", () => {
    expect(v2.stoicRapportAbove05).toBe(0);
    expect(behaviourStats("behaviour-map@1", 20000, 1).stoicRapportAbove07).toBeGreaterThan(0.1); // the old skew, kept for the cached cases
  });
  it("@2 keeps every value reachable and the coherence cap for closed draws (#163)", () => {
    expect(Object.keys(v2.style)).toHaveLength(7);
    expect(Object.keys(v2.disclosure)).toHaveLength(4);
    expect(Object.keys(v2.verbosity)).toHaveLength(3);
    for (let s = 0; s < 3000; s++) {
      const b = sampleBehaviour(sampleOcean(s, s % 6), s, s % 6, DEFAULT_GAIN, "behaviour-map@2");
      if (["withdrawn", "distrustful", "stoic_minimiser"].includes(b.style) || b.disclosurePolicy === "minimising" || b.disclosurePolicy === "concealing") {
        expect(b.rapportStart).toBeLessThanOrEqual(CLOSED_RAPPORT_CAP);
      }
      expect(b.rapportStart >= 0.1 && b.rapportStart <= 0.9).toBe(true);
    }
  });
  it("@2 ignores demographics too: same OCEAN, seed and row give the same behaviour for any row values (#163, H3)", () => {
    const base = rows[0]!;
    const changed = { ...base, sex: base.sex === "Weiblich" ? "Männlich" : "Weiblich", age: base.age - 20 };
    expect(samplePersona([changed], 9, 0, "behaviour-map@2").behaviour).toEqual(samplePersona([base], 9, 0, "behaviour-map@2").behaviour);
  });
});

describe("name cohorts after 1970 (#163)", () => {
  it("someone born in the 1980s, 1990s or 2000s gets a name of their own cohort, not a 1970s one (#163)", () => {
    const seventies = new Set<string>(); const later: Record<string, Set<string>> = { 1985: new Set(), 1995: new Set(), 2004: new Set() };
    for (let s = 0; s < 300; s++) {
      seventies.add(drawFirstName(createRng(s), "male", 2025 - 1975));
      for (const y of Object.keys(later)) later[y]!.add(drawFirstName(createRng(s), "male", 2025 - Number(y)));
    }
    for (const [y, names] of Object.entries(later)) expect([...names].some((n) => !seventies.has(n)), y).toBe(true);
    expect(later[2004]).toContain("Leon");
    expect(drawFirstName(createRng(1), "female", 2025 - 2003)).toMatch(/^(Lea|Hannah|Anna|Leonie|Lena|Sophie|Marie|Lara|Laura|Emily)$/);
  });
  it("draws for people born before 1980 are unchanged, so the committed cases keep their names (#163)", () => {
    expect(NAMES_VERSION).toBe("names@2");
    expect(drawFirstName(rowSubstream(7, 0, "firstname"), "male", 58)).toBe("Detlef");
    expect(drawFirstName(rowSubstream(7, 2, "firstname"), "female", 71)).toBe("Angelika");
  });
  it("female and male tables stay disjoint in every cohort (#163)", () => {
    for (const age of [20, 30, 40, 50, 60, 70, 80]) {
      const f = new Set<string>(); const m = new Set<string>();
      for (let s = 0; s < 300; s++) { f.add(drawFirstName(createRng(s), "female", age)); m.add(drawFirstName(createRng(s), "male", age)); }
      expect([...f].some((n) => m.has(n)), String(age)).toBe(false);
    }
  });
});
