/**
 * Tests for the guideline-to-disease-module drafter pieces (spike #128 part B). Free: fake LLM only.
 */
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { DiseaseModule } from "../schema.js";
import { draftDiseaseModule } from "../draft.js";
import { buildDiseaseDraftRequest, DISEASE_PROMPT_VERSION } from "../prompt.js";
import { checkDiseaseModule, collectCites, findBadCites, findNumberViolations, parseExcerptIds } from "../validate.js";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "../../..");
const excerptsMd = readFileSync(resolve(root, "guidelines/degam-brustschmerz.excerpts.md"), "utf8");
const refJson = readFileSync(resolve(root, "registry/diseases/angina-stable.module.json"), "utf8");
const ref = () => JSON.parse(refJson);
const ids = parseExcerptIds(excerptsMd);

describe("excerpts file", () => {
  it("has unique excerpt ids with source and German quote and English gloss", () => {
    expect(ids.length).toBeGreaterThanOrEqual(15);
    expect(new Set(ids).size).toBe(ids.length);
    const blocks = excerptsMd.split(/^## /m).slice(1);
    for (const b of blocks) {
      expect(b).toMatch(/- Source: /);
      expect(b).toMatch(/- Quote: /);
      expect(b).toMatch(/- Gloss: /);
    }
    expect(excerptsMd).toMatch(/053-023/);
    expect(excerptsMd).toMatch(/Accessed 2026-11-28/);
  });
});

describe("reference module angina-stable", () => {
  it("is accepted by the schema and marked unreviewed, not llm-drafted", () => {
    const m = DiseaseModule.parse(ref());
    expect(m.llmDrafted).toBe(false);
    expect(m.review).toBe("unreviewed");
  });

  it("cites only existing excerpt ids, and every item cites at least one", () => {
    const m = DiseaseModule.parse(ref());
    expect(findBadCites(m, ids)).toEqual([]);
    const itemCount = [m.symptoms, m.pertinentNegatives, m.riskFactors, m.constraints, m.redFlags, m.differential, m.scoreItems, m.scoreBands]
      .reduce((n, a) => n + a.length, 0);
    expect(collectCites(m).length).toBeGreaterThanOrEqual(itemCount);
  });

  it("has numbers only in the allowed numeric fields and digit-free text", () => {
    expect(findNumberViolations(ref())).toEqual([]);
  });

  it("covers the required topics", () => {
    const m = DiseaseModule.parse(ref());
    expect(m.scoreItems).toHaveLength(5);
    expect(m.redFlags.length).toBeGreaterThan(0);
    expect(m.pertinentNegatives.length).toBeGreaterThan(0);
    const dd = m.differential.map((d) => d.id);
    expect(dd).toEqual(expect.arrayContaining(["DD-chest-wall", "DD-reflux"]));
    expect(m.constraints.some((c) => c.sex === "male" && c.ageMin === 55)).toBe(true);
    expect(m.constraints.some((c) => c.sex === "female" && c.ageMin === 65)).toBe(true);
  });
});

describe("validators reject bad drafts", () => {
  it("unknown excerpt id", () => {
    const bad = ref();
    bad.symptoms[0].cites = ["E99"];
    const r = checkDiseaseModule(bad, ids);
    expect(r.problems.join()).toMatch(/E99/);
  });

  it("number in free text (invented duration)", () => {
    const bad = ref();
    bad.symptoms[1].truth = "fades within 5 minutes of rest";
    expect(findNumberViolations(bad).join()).toMatch(/symptoms\[1\]\.truth/);
  });

  it("number in a non-numeric field slot", () => {
    const bad = ref();
    bad.riskFactors[0].strength = 3;
    expect(checkDiseaseModule(bad, ids).module).toBeNull();
    expect(findNumberViolations(bad).join()).toMatch(/riskFactors\[0\]\.strength/);
  });

  it("missing cites and unknown keys fail the schema", () => {
    const bad = ref();
    bad.redFlags[0].cites = [];
    bad.extra = 1;
    expect(DiseaseModule.safeParse(bad).success).toBe(false);
  });
});

describe("draft with fake LLM", () => {
  it("forces provenance fields in code and validates", async () => {
    const seen: string[] = [];
    const cheating = { ...ref(), llmDrafted: false, review: "reviewed", drafter: null };
    const r = await draftDiseaseModule({
      llm: async (req) => {
        seen.push(req.promptVersion);
        expect(req.user).toContain("E01");
        expect(req.system).toMatch(/no digits/i);
        return JSON.stringify(cheating);
      },
      model: "fake-model",
      diseaseId: "disease:angina-stable",
      diseaseLabel: "stable angina",
      excerptsMarkdown: excerptsMd,
    });
    expect(r.problems).toEqual([]);
    expect(r.module?.llmDrafted).toBe(true);
    expect(r.module?.review).toBe("unreviewed");
    expect(r.module?.drafter).toEqual({ model: "fake-model", promptVersion: DISEASE_PROMPT_VERSION });
    expect(seen).toEqual([DISEASE_PROMPT_VERSION]);
  });

  it("reports invalid JSON and rule violations", async () => {
    const base = { model: "m", diseaseId: "disease:x", diseaseLabel: "x", excerptsMarkdown: excerptsMd };
    expect((await draftDiseaseModule({ ...base, llm: async () => "not json" })).problems[0]).toMatch(/not valid JSON/);
    const bad = ref();
    bad.differential[0].cites = ["E77"];
    const r = await draftDiseaseModule({ ...base, llm: async () => JSON.stringify(bad) });
    expect(r.module).toBeNull();
  });

  it("prompt request exposes a JSON schema and a version", () => {
    const req = buildDiseaseDraftRequest({ diseaseId: "disease:a", diseaseLabel: "a", excerptsMarkdown: "## E01 x" });
    expect(req.promptVersion).toBe(DISEASE_PROMPT_VERSION);
    expect(JSON.stringify(req.jsonSchema)).toContain("symptoms");
  });
});
