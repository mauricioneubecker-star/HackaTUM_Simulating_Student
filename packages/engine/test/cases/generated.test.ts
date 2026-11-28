/**
 * #168: generated Case lab cases are found by every process that wraps its repository (server and voice agent).
 */
import { copyFileSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { FileCaseRepository, caseRepositoryFor, generatedCasesDir, withGeneratedCases } from "../../src/index.js";

const ROOT = resolve(import.meta.dirname, "../../../..");
const GEN_ID = "gen-angina-stable-r0-s7";

/**
 * A temp folder holding one generated case.
 * @returns The folder.
 */
function genDir(): string {
  const dir = mkdtempSync(join(tmpdir(), "vip-gen-"));
  copyFileSync(join(ROOT, "cases", "generated", `${GEN_ID}.case.json`), join(dir, `${GEN_ID}.case.json`));
  return dir;
}

describe("withGeneratedCases", () => {
  it("finds a generated case by id but keeps list() the base list", async () => {
    const base = new FileCaseRepository(join(ROOT, "cases"));
    const repo = withGeneratedCases(base, genDir());
    expect((await repo.get(GEN_ID))?.caseId).toBe(GEN_ID);
    expect((await repo.get("angina-stable-001"))?.caseId).toBe("angina-stable-001");
    expect((await repo.list()).cases.map((c) => c.caseId)).not.toContain(GEN_ID);
  });

  it("rejects unsafe ids and unknown cases", async () => {
    const repo = withGeneratedCases(new FileCaseRepository(join(ROOT, "cases")), genDir());
    expect(await repo.get("../cases/angina-stable-001")).toBeUndefined();
    expect(await repo.get("gen-missing")).toBeUndefined();
  });
});

describe("caseRepositoryFor (voice agent gate)", () => {
  const base = new FileCaseRepository(join(ROOT, "cases"));

  it("is the plain repository unless CASE_FACTORY=1 and ALLOW_DEBUG are both on", () => {
    expect(caseRepositoryFor(base, {}, true, ROOT)).toBe(base);
    expect(caseRepositoryFor(base, { CASE_FACTORY: "1" }, false, ROOT)).toBe(base);
    expect(caseRepositoryFor(base, { CASE_FACTORY: "0" }, true, ROOT)).toBe(base);
  });

  it("loads the committed generated case when the Case lab is on", async () => {
    const repo = caseRepositoryFor(base, { CASE_FACTORY: "1" }, true, ROOT);
    expect(repo).not.toBe(base);
    expect((await repo.get(GEN_ID))?.caseId).toBe(GEN_ID);
    expect(generatedCasesDir(ROOT)).toBe(join(ROOT, "cases", "generated"));
  });
});
