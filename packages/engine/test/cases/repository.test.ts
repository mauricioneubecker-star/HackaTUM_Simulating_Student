/**
 * T-CM2 S1.0b: FileCaseRepository (plain JSON; Zod validation follows in S1.1a) and toCaseSummary.
 */
import { copyFileSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { FileCaseRepository, resolveAppearance, toCaseSummary } from "../../src/index.js";

const CASES_DIR = resolve(import.meta.dirname, "../../../../cases");
const CASE_IDS = ["angina-stable-001", "pneumonia-cap-001", "t2dm-newonset-001"];

describe("FileCaseRepository", () => {
  it("lists the three repo cases without errors", async () => {
    const { cases, errors } = await new FileCaseRepository(CASES_DIR).list();
    expect(errors).toEqual([]);
    expect(cases.map((c) => c.caseId)).toEqual(expect.arrayContaining(CASE_IDS));
  });

  it("gets a case by id and returns undefined for an unknown id", async () => {
    const repo = new FileCaseRepository(CASES_DIR);
    expect((await repo.get("angina-stable-001"))?.caseId).toBe("angina-stable-001");
    expect(await repo.get("no-such-case")).toBeUndefined();
  });

  it("reports broken files instead of throwing and ignores non-case files", async () => {
    const dir = mkdtempSync(join(tmpdir(), "vip-cases-"));
    copyFileSync(join(CASES_DIR, "angina-stable-001.case.json"), join(dir, "angina-stable-001.case.json"));
    writeFileSync(join(dir, "broken.case.json"), "{ not json");
    writeFileSync(join(dir, "no-id.case.json"), JSON.stringify({ personas: [] }));
    writeFileSync(join(dir, "notes.json"), "{}");
    const { cases, errors } = await new FileCaseRepository(dir).list();
    expect(cases.map((c) => c.caseId)).toEqual(["angina-stable-001"]);
    expect(errors.map((e) => e.file).sort()).toEqual(["broken.case.json", "no-id.case.json"]);
    for (const e of errors) expect(e.issues.length).toBeGreaterThan(0);
  });

  it("reports duplicate caseIds (first file by name wins), bad personas and strips a UTF-8 BOM", async () => {
    const dir = mkdtempSync(join(tmpdir(), "vip-cases-"));
    const angina = readFileSync(join(CASES_DIR, "angina-stable-001.case.json"), "utf8");
    writeFileSync(join(dir, "a.case.json"), `\uFEFF${angina}`);
    writeFileSync(join(dir, "b.case.json"), angina);
    const badPersona = { ...(JSON.parse(angina) as object), caseId: "bad-persona", personas: [{}] };
    writeFileSync(join(dir, "c.case.json"), JSON.stringify(badPersona));
    const { cases, errors } = await new FileCaseRepository(dir).list();
    expect(cases.map((c) => c.caseId)).toEqual(["angina-stable-001"]);
    expect(errors.find((e) => e.file === "b.case.json")?.issues.join()).toMatch(/duplicate/);
    expect(errors.find((e) => e.file === "c.case.json")?.issues.join()).toMatch(/personas\[0\]/);
  });

  it("hands out deep-frozen cases and fresh arrays per call", async () => {
    const repo = new FileCaseRepository(CASES_DIR);
    const first = await repo.list();
    first.cases.length = 0;
    const second = await repo.list();
    expect(second.cases.length).toBeGreaterThanOrEqual(CASE_IDS.length);
    const c = await repo.get("angina-stable-001");
    expect(Object.isFrozen(c)).toBe(true);
    expect(Object.isFrozen(c?.medical.facts[0])).toBe(true);
  });

  it("reports a missing folder as an error, not an exception", async () => {
    const { cases, errors } = await new FileCaseRepository(join(tmpdir(), "vip-does-not-exist-xyz")).list();
    expect(cases).toEqual([]);
    expect(errors).toHaveLength(1);
  });
});

describe("toCaseSummary", () => {
  it("maps the public fields and the personas", async () => {
    const c = await new FileCaseRepository(CASES_DIR).get("angina-stable-001");
    if (!c) throw new Error("case missing");
    const summary = toCaseSummary(c);
    expect(summary).toMatchObject({
      caseId: c.caseId,
      setting: c.medical.scenario.setting,
      doorNote: c.medical.scenario.doorNote,
      review: c.review,
    });
    expect(summary.personas).toEqual(
      c.personas.map((p) => ({
        personaId: p.id,
        name: p.person.name,
        age: p.person.age,
        sex: p.person.sex,
        style: p.personality.behaviour.style,
        appearance: resolveAppearance(c, p.id).look, // #220
      })),
    );
  });

  it("leaks no hidden case data", async () => {
    const { cases } = await new FileCaseRepository(CASES_DIR).list();
    for (const c of cases) {
      const json = JSON.stringify(toCaseSummary(c));
      for (const hidden of ['"truth"', '"facts"', '"conditions"', '"rules"', '"biography"', '"lay"', '"diagnostics"', '"labs"', '"imaging"']) {
        expect(json, `${c.caseId} ${hidden}`).not.toContain(hidden);
      }
      for (const fact of c.medical.facts) expect(json).not.toContain(fact.truth);
      // OD-10 (#79): diagnostic results are looked up on order only, never part of the summary.
      const dx = c.medical.diagnostics;
      for (const lab of dx.labs) expect(json).not.toContain(lab.name);
      if (dx.ecg) expect(json).not.toContain(dx.ecg.report);
      for (const img of dx.imaging ?? []) {
        expect(json).not.toContain(img.report);
        if (img.impression) expect(json).not.toContain(img.impression);
      }
    }
  });
});
