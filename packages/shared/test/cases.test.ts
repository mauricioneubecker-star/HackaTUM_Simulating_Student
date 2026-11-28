/**
 * Baseline checks of the hand-written test cases in cases/ against the
 * CONTRACTS.md §1 validation rules. T-CM2 replaces the hand checks with the
 * Zod case schema (FileCaseRepository) and keeps this file as a regression test.
 */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { BODY_FELT_MAX_CHARS, BODY_REGIONS, type MvpCaseFile } from "../src/case.js";

const CASES_DIR = join(import.meta.dirname, "../../../cases");
const files = readdirSync(CASES_DIR).filter((f) => f.endsWith(".case.json"));

/**
 * Load one case file.
 * @param file File name in cases/.
 * @returns Parsed case.
 */
function load(file: string): MvpCaseFile {
  return JSON.parse(readFileSync(join(CASES_DIR, file), "utf8")) as MvpCaseFile;
}

/**
 * Normalise a wording for containment checks: lower case, punctuation removed, runs of whitespace collapsed.
 * @param text Wording.
 * @returns The normalised wording.
 */
function normaliseWording(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, "")
    .replace(/\s+/g, " ")
    .trim();
}

describe("test cases in cases/", () => {
  it("has at least three cases with two personas each", () => {
    expect(files.length).toBeGreaterThanOrEqual(3);
    for (const f of files) expect(load(f).personas.length).toBeGreaterThanOrEqual(2);
  });

  describe.each(files)("%s", (file) => {
    const c = load(file);
    const m = c.medical;

    it("is schema 0.2 and caseId matches the file name", () => {
      expect(c.schemaVersion).toBe("0.2");
      // D-CM67 / #170: AI-reviewed once all fixes are applied (pneumonia); the others wait for "Bony thorax" (#165).
      expect(c.review).toBe(c.caseId === "pneumonia-cap-001" ? "reviewed" : "unreviewed");
      expect(file).toBe(`${c.caseId}.case.json`);
    });

    it("rule 1: ids are unique and prefixed", () => {
      const ids = [...m.conditions.map((x) => x.id), ...m.facts.map((x) => x.id), ...m.exam.map((x) => x.id)];
      expect(new Set(ids).size).toBe(ids.length);
      for (const x of m.conditions) expect(x.id).toMatch(/^D-/);
      for (const x of m.facts) expect(x.id).toMatch(/^F-/);
      for (const x of m.exam) expect(x.id).toMatch(/^X-/);
      for (const p of c.personas) {
        expect(p.id).toMatch(/^P-/);
        for (const i of p.ice) expect(i.id).toMatch(/^I-/);
      }
    });

    it("rule 1 (D-CM19): ICE ids are unique per persona", () => {
      for (const p of c.personas) {
        const ids = p.ice.map((i) => i.id);
        expect(new Set(ids).size, p.id).toBe(ids.length);
      }
    });

    it("rule 2: factOverrides point to existing facts", () => {
      const factIds = new Set(m.facts.map((f) => f.id));
      for (const p of c.personas) for (const k of Object.keys(p.factOverrides ?? {})) expect(factIds).toContain(k);
    });

    it("rule 3: exactly one presenting or symptom_only condition", () => {
      expect(m.conditions.filter((x) => x.role === "presenting" || x.role === "symptom_only")).toHaveLength(1);
    });

    it("rule 4: vague_then_full facts have a vague answer", () => {
      for (const f of m.facts) if (f.reveal === "vague_then_full") expect(f.vague, f.id).toBeTruthy();
    });

    it("rule 5: personas satisfy the constraints", () => {
      for (const p of c.personas) {
        if (m.constraints?.sex) expect(m.constraints.sex).toContain(p.person.sex);
        if (m.constraints?.ageRange) {
          const [lo, hi] = m.constraints.ageRange;
          expect(p.person.age).toBeGreaterThanOrEqual(lo);
          expect(p.person.age).toBeLessThanOrEqual(hi);
        }
      }
    });

    it("end triggers use `closing`, never `summary` (a mid-interview recap must not end the demo)", () => {
      for (const p of c.personas) {
        expect(p.endTriggers.length, p.id).toBeGreaterThan(0);
        for (const t of p.endTriggers) expect(t.if, p.id).toBe("closing");
      }
    });

    // D-CM18 regression: rule 8 applies to teaching points only (key, untruth, rapport>= gate).
    // D-CM19: checked after persona factOverrides; `reveal` is required for teaching points only.
    for (const p of c.personas) {
      it(`rule 8 (${p.id}): every teaching-point fact (after overrides) has a reveal and, if it needs a question, a topic trigger`, () => {
        for (const base of m.facts) {
          const f = { ...base, ...(p.factOverrides?.[base.id] ?? {}) };
          const gated = (f.triggers ?? []).some((t) => t.startsWith("rapport>="));
          const teaching = f.relevance === "key" || !!f.untruth || gated;
          if (!teaching) continue;
          expect(f.reveal, `${f.id} reveal`).toBeTruthy();
          if (f.reveal === "spontaneous" || f.reveal === "open_question") continue;
          const topical = (f.triggers ?? []).filter((t) => /^(specific_question|follow_up):/.test(t));
          expect(topical.length, f.id).toBeGreaterThan(0);
        }
      });
    }

    it("body (T-LM1): region in BODY_REGIONS, felt non-blank, at most 80 characters, on facts only", () => {
      for (const f of m.facts) {
        if (!f.body) continue;
        expect(BODY_REGIONS, f.id).toContain(f.body.region);
        expect(f.body.felt.trim().length, f.id).toBeGreaterThan(0);
        expect([...f.body.felt].length, f.id).toBeLessThanOrEqual(BODY_FELT_MAX_CHARS);
      }
    });

    // `body` cannot be overridden per persona, so a persona rewording `lay` would put base wording on the figure
    // that this persona never said.
    it("body (T-LM1): no persona overrides `lay` of a fact that has a body point", () => {
      for (const p of c.personas) {
        for (const f of m.facts) {
          if (!f.body) continue;
          expect(p.factOverrides?.[f.id]?.lay, `${p.id} ${f.id}`).toBeUndefined();
        }
      }
    });

    // `felt` says nothing `lay` does not say (§1 0.2.7): compared after lower-casing and dropping punctuation and
    // extra spaces, so "head's" / "heads" and a dropped comma do not matter.
    it("body (T-LM1): the normalised felt is contained in the normalised lay of its fact", () => {
      for (const f of m.facts) {
        if (!f.body) continue;
        expect(normaliseWording(f.lay), f.id).toContain(normaliseWording(f.body.felt));
      }
    });

    // OD-10 (#79): every demo case defines all four orderable results, normal ones included. Texts are agent-drafted
    // and unreviewed, so the test checks structure only, never wording.
    it("OD-10: defines all four diagnostic results, labs without an abnormal marker, ecg rate equal to the pulse", () => {
      const d = m.diagnostics;
      expect(d.labs.length).toBeGreaterThan(0);
      expect(d.labsPanel?.trim().length ?? 0).toBeGreaterThan(0);
      for (const l of d.labs) expect(Object.keys(l).sort(), l.name).toEqual(["name", "ref", "unit", "value"]);
      // Since #132 a modality may have several entries (one per region), so compare the distinct modalities.
      const modalities = [...new Set((d.imaging ?? []).map((i) => i.modality))].sort();
      expect(modalities).toEqual(["mri", "xray"]);
      for (const i of d.imaging ?? []) {
        expect(i.report.trim().length, i.modality).toBeGreaterThan(0);
        expect(i.impression?.trim().length ?? 0, i.modality).toBeGreaterThan(0);
      }
      expect(d.ecg?.report.trim().length ?? 0).toBeGreaterThan(0);
      const pulse = m.exam.find((x) => x.id === "X-pulse")?.finding.match(/(\d+)\/min/)?.[1];
      expect(pulse, "X-pulse rate").toBeDefined();
      expect(d.ecg?.report.match(/(\d+)\/min/)?.[1], "ecg rate").toBe(pulse);
    });

    it("D-CM19: persona.never is deprecated; cases keep case-specific items in rules.never", () => {
      for (const p of c.personas) expect(p.never ?? [], p.id).toEqual([]);
    });
  });
});
