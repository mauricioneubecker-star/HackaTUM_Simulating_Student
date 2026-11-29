/** Household claims follow from the dataset row in code (#206). Free: fake LLM and the committed replay cache only. */
import { describe, expect, it } from "vitest";
import { evaluateFacts, householdClaims, isRejected } from "../src/constraints/constraints.js";
import { createCachedLlm } from "../src/llm.js";
import { buildEnrichPrompt, ENRICH_PROMPT_VERSION_V4, EnrichmentSchemaV4, enrichmentSchemaOf } from "../src/persona/enrich.js";
import { loadRows } from "../src/persona/sample.js";
import { explain } from "../src/pipeline.js";
import { createRealStages } from "../src/stages-real.js";
import type { StageContext } from "../src/types.js";

const rows = loadRows();
const COUPLE = "Paare ohne Kind(er)";
const GOOD = {
  biography: "Grew up near Münster, trained as a clerk, loves long evenings in the garden with her husband.",
  yearsInCurrentJob: 12, children: [{ firstName: "Lena", age: 27, livesWithPerson: false }], partnerLivesWithPerson: false,
  family: "Married, one grown daughter who lives in Hamburg.", hobbies: ["gardening"], speechStyle: "Calm, short sentences, a dry sense of humour.",
};

/** Stage context with a fake LLM that always answers `out`. */
const ctxWith = (row: number, out: unknown): StageContext => ({
  disease: "migraine-noaura", row, seed: 7,
  llm: { model: "fake", call: async () => ({ output: out }) } as unknown as StageContext["llm"],
  recordInput: () => {}, recordPrompt: () => {}, recordModel: () => {}, recordFindings: () => {},
});

describe("householdClaims (#206)", () => {
  it("derives partner and child claims from the household type", () => {
    expect(householdClaims({ householdType: COUPLE })).toEqual(["lives-with-partner"]);
    expect(householdClaims({ householdType: "Paare mit Kind(ern)" })).toEqual(["lives-with-partner", "child-at-home"]);
    expect(householdClaims({ householdType: "Alleinerziehende Elternteile" })).toEqual(["no-partner-at-home", "child-at-home"]);
    expect(householdClaims({ householdType: "Einpersonenhaushalte (Singlehaushalte)" })).toEqual(["no-partner-at-home"]);
    expect(householdClaims({ householdType: "Something else" })).toEqual([]);
    expect(householdClaims({})).toEqual([]);
  });
  it("never produces a hard household failure for any dataset row", () => {
    for (const [i, r] of rows.entries()) {
      const row = { index: i, age: r.age, sex: "male" as const, householdType: r.household_type, maritalStatus: r.marital_status };
      expect(isRejected(evaluateFacts(row, { claims: householdClaims(row) }))).toBe(false);
    }
  });
});

describe("#206 regression: LLM says 'no partner at home' for a couple household", () => {
  it("is still accepted and the persona states the partner from the row", async () => {
    const stages = createRealStages();
    const persona = await stages.persona(ctxWith(5, GOOD));
    expect(persona.person.householdType).toBe(COUPLE);
    expect(persona.facts.claims).toEqual(["lives-with-partner"]);
    const disease = await stages.disease(ctxWith(5, GOOD));
    expect((await stages.constraints(ctxWith(5, GOOD), disease, persona)).ok).toBe(true);
  });
  it("migraine row 5 (committed enrichment answered 'no partner') passes prescreen and constraints in replay", async () => {
    for (const seed of [7, 1]) {
      const llm = createCachedLlm({ mode: "replay" });
      const r = await explain({ disease: "migraine-noaura", row: 5, seed, llm, stages: createRealStages() });
      expect(r.enriched).toBe(true);
      expect(r.verdict.ok).toBe(true);
      expect(r.text).toContain("household.lives-with-partner");
    }
  });
});

describe("persona-enrich@4 (#206)", () => {
  it("has no household booleans in its schema and states the household as a fact in the prompt", () => {
    expect(Object.keys(EnrichmentSchemaV4.shape)).not.toContain("partnerLivesWithPerson");
    expect(enrichmentSchemaOf(ENRICH_PROMPT_VERSION_V4)).toBe(EnrichmentSchemaV4);
    const p = buildEnrichPrompt(rows[5]!, { O: 50, C: 50, E: 50, A: 50, N: 50 } as never, "A B", [], { version: ENRICH_PROMPT_VERSION_V4 });
    expect(p.user).toContain("a partner lives with the person in the household");
    expect(p.user).toContain("no child lives in the household");
    expect(p.system).toContain("persona-enrich@4");
  });
  it("persona stage works with an @4 answer and keeps the row-derived claims", async () => {
    const { partnerLivesWithPerson: _p, children, ...rest } = GOOD;
    const out = { ...rest, children: children.map(({ firstName, age }) => ({ firstName, age })) };
    const persona = await createRealStages({ enrichVersion: ENRICH_PROMPT_VERSION_V4 }).persona(ctxWith(5, out));
    expect(persona.facts.claims).toEqual(["lives-with-partner"]);
  });
});
