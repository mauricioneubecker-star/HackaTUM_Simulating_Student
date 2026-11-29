/**
 * #204 / #186: the three disease modules derived from the authored cases (pneumonia-cap, t2dm-newonset, migraine-noaura).
 * Free: schema/cite/number checks, explain on the committed dataset rows, and a fake-LLM generate that must pass the writer.
 */
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { validateCase } from "../../../packages/engine/src/cases/validate.js";
import { loadAssembly, loadAssemblyV2, applyAssemblyV2 } from "../src/assembly.js";
import { checkDiseaseModule, parseExcerptIds } from "../src/disease/validate.js";
import { createCachedLlm, type Transport } from "../src/llm.js";
import { defaultLints } from "../src/lints.js";
import { explain, generate } from "../src/pipeline.js";
import { createRealStages } from "../src/stages-real.js";

const dir = join(import.meta.dirname, "..");
const registry = join(dir, "registry", "diseases");
const fx = (name: string): Record<string, unknown> => JSON.parse(readFileSync(join(dir, "test", "fixtures", name), "utf8")) as Record<string, unknown>;
const tmp = (): string => mkdtempSync(join(tmpdir(), "cf-mod-"));

/** slug -> dataset rows that pass the constraints, rows that are rejected, authored case. */
const CASES = [
  { slug: "pneumonia-cap", ok: [2, 3, 1], rejected: [0, 4, 5], caseFile: "pneumonia-cap-001" },
  { slug: "t2dm-newonset", ok: [0, 1, 2, 3, 4, 5], rejected: [] as number[], caseFile: "t2dm-newonset-001" },
  { slug: "migraine-noaura", ok: [5], rejected: [0, 1, 2, 3, 4], caseFile: "migraine-noaura-001" },
];

const quiet = (): Transport => async (req) => {
  const out: Record<string, () => unknown> = {
    persona_enrichment: () => ({ ...fx("enrich.row0.json"), yearsInCurrentJob: 0, children: [] }),
    binding_draft: () => ({ ...fx("binding.row0.json"), factOverrides: [], lie: undefined }),
    case_audit: () => fx("audit.clean.json"),
  };
  return { content: JSON.stringify(out[req.schemaName]!()), inputTokens: 1, cachedTokens: 0, outputTokens: 1 };
};

describe.each(CASES)("disease module $slug", ({ slug, ok, rejected, caseFile }) => {
  const raw = JSON.parse(readFileSync(join(registry, `${slug}.module.json`), "utf8"));
  const excerpts = readFileSync(join(dir, raw.source.excerptFile), "utf8");

  it("is a valid, unreviewed, hand-written module: cites exist, numbers only in numeric fields", () => {
    const r = checkDiseaseModule(raw, parseExcerptIds(excerpts));
    expect(r.problems).toEqual([]);
    expect(raw.review).toBe("unreviewed");
    expect(raw.llmDrafted).toBe(false);
    expect(excerpts).toMatch(new RegExp(`cases/${caseFile}\\.case\\.json`));
  });

  it("assembly@1 and the @2 overlay load; the assembly carries the authored exam and labs", () => {
    const base = loadAssembly(join(registry, `${slug}.assembly.json`)).assembly;
    const overlay = loadAssemblyV2(join(registry, `${slug}.assembly-v2.json`)).overlay;
    const v2 = applyAssemblyV2(base, overlay, raw.redFlags.map((x: { id: string }) => x.id));
    const authored = JSON.parse(readFileSync(join(dir, "..", "..", "cases", `${caseFile}.case.json`), "utf8"));
    expect(v2.exam).toEqual(authored.medical.exam);
    expect(v2.diagnostics).toEqual(authored.medical.diagnostics);
    const authoredIds = new Set<string>(authored.medical.facts.map((f: { id: string }) => f.id));
    for (const f of v2.extraFacts) expect(authoredIds.has(f.id), f.id).toBe(true);
  });

  it.each(ok)("explain accepts dataset row %i (free, no LLM call)", async (row) => {
    const ex = await explain({ disease: slug, row, seed: 7, llm: createCachedLlm({ mode: "replay", cacheDir: tmp() }), stages: createRealStages() });
    expect(ex.verdict.ok).toBe(true);
    expect(ex.text).toMatch(/Checks on the dataset row/);
  });

  it.each(rejected)("explain rejects dataset row %i with a reason", async (row) => {
    const ex = await explain({ disease: slug, row, seed: 7, llm: createCachedLlm({ mode: "replay", cacheDir: tmp() }), stages: createRealStages() });
    expect(ex.verdict.ok).toBe(false);
    expect(ex.text).toMatch(/REJECT|rejected/);
  });

  it("a fake-LLM generate on the first accepted row writes a case that passes validateCase and the lints", async () => {
    const r = await generate({
      disease: slug, row: ok[0]!, seed: 7, llm: createCachedLlm({ mode: "live", cacheDir: tmp(), transport: quiet() }),
      stages: createRealStages(), outDir: tmp(), lints: defaultLints,
    });
    const c = JSON.parse(readFileSync(r.casePath, "utf8"));
    const checked = validateCase(c);
    expect(checked.ok, JSON.stringify(checked)).toBe(true);
    expect(c.caseId).toBe(`gen-${slug}-r${ok[0]}-s7`);
    expect(c.medical.facts.length).toBeGreaterThan(10);
  });
});
