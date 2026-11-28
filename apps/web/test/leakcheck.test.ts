/** #56: the student-bundle leak check finds planted leaks and passes UI words (positive + negative controls). */
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";
import { casePatterns, checkBundle, checkStudentInjection, FIXED_PATTERNS, loadPatterns, scan } from "../scripts/leakcheck.js";

const CASES_DIR = fileURLToPath(new URL("../../../cases", import.meta.url));
const CASE = {
  medical: { facts: [{ id: "F-alcohol", truth: "Drinks about 30 units a week", lay: "A few beers." }] },
  personas: [{ id: "P-downplayer", ice: [{ id: "I-idea", text: "pulled muscle" }] }],
};
const patterns = [...FIXED_PATTERNS, ...casePatterns([CASE])];

/**
 * @param text Bundle text.
 * @returns Labels of the hits.
 */
function labels(text: string): string[] {
  return scan([["bundle.js", text]], patterns).map((h) => h.label);
}

describe("scan (planted leaks)", () => {
  it.each([
    ['const x="F-alcohol";', "case id F-alcohol"],
    ["{id:`I-idea`}", "case id I-idea"],
    ["drinks about 30 units a week", "clinical truth"],
    ['{"truth":"x"}', "word truth"],
    ["stoic_minimiser", "persona style"],
    [`key="sk-${"a".repeat(24)}"`, "API key"],
  ])("finds %s", (text, label) => {
    expect(labels(text)).toContain(label);
  });

  it.each([
    "Scripted untruth: stated at turn 7",
    "for(let I=0;I-e<n;)F-a",
    "F-alcoholic I-ideas",
    "A few beers.",
  ])("passes %s", (text) => {
    expect(labels(text)).toEqual([]);
  });
});

describe("real case files", () => {
  it("derive id and truth patterns from every case", () => {
    const all = loadPatterns(CASES_DIR).map((p) => p.label);
    expect(all).toContain("case id F-alcohol");
    expect(all).toContain("case id I-idea");
    expect(all.filter((l) => l === "clinical truth").length).toBeGreaterThan(30);
  });
});

describe("checkBundle", () => {
  let dir: string | undefined;
  afterEach(() => {
    if (dir) rmSync(dir, { recursive: true, force: true });
    dir = undefined;
  });

  it("reports a leak in a nested bundle file and nothing for a clean one", () => {
    dir = mkdtempSync(join(tmpdir(), "leakcheck-"));
    writeFileSync(join(dir, "clean.js"), "export const label = 'Scripted untruth';");
    expect(checkBundle(dir, CASES_DIR)).toEqual([]);
    writeFileSync(join(dir, "leak.js"), "const f = 'F-alcohol';");
    expect(checkBundle(dir, CASES_DIR).map((h) => h.label)).toEqual(["case id F-alcohol"]);
  });
});

describe("T-CM38 (#67): case file panel", () => {
  it("tolerates the word truth only in the CaseFilePanel chunk", () => {
    const text = "fact.truth";
    const hits = (file: string) => scan([[file, text]], patterns).map((h) => h.label);
    expect(hits("dist/assets/CaseFilePanel-abc123.js")).toEqual([]);
    expect(hits("dist/assets/index-abc123.js")).toEqual(["word truth"]);
  });

  it("a student-mode injection of case_debug and of turn_debug with the #49 source / events / guard fields is dropped", () => {
    expect(checkStudentInjection()).toBe(false);
  });
});
