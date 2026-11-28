/** Tests for the persona sampler, purity lint and enrichment (#128 part C). Free: fake LLM only. */
import { describe, expect, it } from "vitest";
import { createRng } from "../src/persona/prng.js";
import { loadRows, sampleOcean, samplePersona } from "../src/persona/sample.js";
import { purityLint } from "../src/persona/purity.js";
import { enrichPersona, buildEnrichPrompt, type JsonLlm } from "../src/persona/enrich.js";

const rows = loadRows();
const GOOD = {
  firstName: "Jörg", biography: "Grew up near Münster, trained as a clerk, loves long evenings in the garden with his wife.",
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
  it("OCEAN does not depend on the chosen row (independence, B2)", () => {
    expect(samplePersona(rows, 9, 0).ocean).toEqual(samplePersona(rows, 9, 3).ocean);
    expect(samplePersona(rows, 9, 0).behaviour).toEqual(samplePersona(rows, 9, 3).behaviour);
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
    const r = await enrichPersona(llm, row, ocean);
    expect(r.ok).toBe(true);
    expect(r.attempts).toBe(1);
  });
  it("repairs after a medical answer and tells the LLM what to remove", async () => {
    const seen: string[] = [];
    let n = 0;
    const llm: JsonLlm = { json: async (q) => { seen.push(q.user); return n++ === 0 ? { ...GOOD, hobbies: ["taking aspirin"] } : GOOD; } };
    const r = await enrichPersona(llm, row, ocean);
    expect(r.ok).toBe(true);
    expect(r.attempts).toBe(2);
    expect(seen[1]).toMatch(/aspirin/);
  });
  it("fails after the repair budget and reports schema errors", async () => {
    const r = await enrichPersona({ json: async () => ({ biography: "x" }) }, row, ocean, 1);
    expect(r.ok).toBe(false);
    expect(r.attempts).toBe(2);
    expect(r.schemaErrors?.length).toBeGreaterThan(0);
  });
  it("prompt carries fixed facts and a version, and no raw medical request", () => {
    const p = buildEnrichPrompt(row, ocean);
    expect(p.system).toMatch(/persona-enrich@1/);
    expect(p.user).toContain("58-year-old man");
    expect(p.user).toContain("Warendisponent");
  });
});
