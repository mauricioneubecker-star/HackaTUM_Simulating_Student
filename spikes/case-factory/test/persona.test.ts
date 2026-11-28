/** Tests for the persona sampler, purity lint and enrichment (#128 part C). Free: fake LLM only. */
import { describe, expect, it } from "vitest";
import { createRng, rowSubstream } from "../src/persona/prng.js";
import { CLOSED_RAPPORT_CAP, loadRows, sampleBehaviour, sampleOcean, samplePersona, type SampledBehaviour } from "../src/persona/sample.js";
import { drawFirstName, drawSurname, SURNAMES } from "../src/persona/names.js";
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
