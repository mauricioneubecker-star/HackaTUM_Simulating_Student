/** #56: the student-bundle leak check finds planted leaks and passes UI words (positive + negative controls). */
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";
import {
  casePatterns,
  checkBundle,
  checkImageFiles,
  checkStudentInjection,
  checkUnorderedResult,
  FIXED_PATTERNS,
  loadPatterns,
  MIN_TRUTH_CHARS,
  scan,
} from "../scripts/leakcheck.js";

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

describe("#78: diagnostic results", () => {
  const RESULT_CASE = {
    medical: {
      diagnostics: {
        labs: [{ name: "Sodium", value: 139, unit: "mmol/L", ref: "135-145" }],
        ecg: { record: "PTB-XL:x", report: "Planted tracing: sinus rhythm 61/min" },
        imaging: [{ modality: "xray", report: "Planted film: clear lung fields", impression: "Planted: no consolidation" }],
      },
    },
    other: { report: "short" },
  };
  const resultPatterns = casePatterns([RESULT_CASE]).filter((p) => p.label === "diagnostic result");

  it("casePatterns makes patterns for strings under report and impression of at least MIN_TRUTH_CHARS", () => {
    expect(resultPatterns).toHaveLength(3);
    expect("short".length).toBeLessThan(MIN_TRUTH_CHARS);
    expect(loadPatterns(CASES_DIR).filter((p) => p.label === "diagnostic result").length).toBeGreaterThanOrEqual(2);
  });

  it.each([
    "const r='Planted tracing: sinus rhythm 61/min'",
    "x={findings:`planted film: clear lung fields`}",
    "Planted: no consolidation",
  ])("finds planted result text %s", (text) => {
    expect(scan([["bundle.js", text]], resultPatterns).map((h) => h.label)).toEqual(["diagnostic result"]);
  });

  it.each(["Order X-ray", "Image not available in this case.", "Not available in this case.", "Findings", "Impression"])(
    "passes the UI words %s",
    (text) => {
      expect(scan([["bundle.js", text]], [...FIXED_PATTERNS, ...resultPatterns])).toEqual([]);
    },
  );

  it("checkUnorderedResult() returns false with the fixed reducer", () => {
    expect(checkUnorderedResult()).toBe(false);
  });
});

describe("#133: image-bank files", () => {
  const made: string[] = [];
  afterEach(() => {
    for (const d of made.splice(0)) rmSync(d, { recursive: true, force: true });
  });

  it("finds an image-bank file copied into the bundle (any name) and a bundle file that names one", () => {
    const dist = mkdtempSync(join(tmpdir(), "vip-leak-img-"));
    made.push(dist);
    writeFileSync(join(dist, "index.js"), "const src = '/api/diagnostic-images/' + id;");
    expect(checkImageFiles(dist, CASES_DIR)).toEqual([]);
    expect(checkBundle(dist, CASES_DIR)).toEqual([]);
    mkdirSync(join(dist, "assets"));
    copyFileSync(join(CASES_DIR, "images", "ib-7c2e.jpg"), join(dist, "assets", "chest-abc123.jpg"));
    writeFileSync(join(dist, "other.js"), "import u from './cases/images/ib-b90c.jpg';");
    const hits = checkImageFiles(dist, CASES_DIR).map((h) => `${h.label}: ${h.match}`);
    expect(hits.sort()).toEqual(["image-bank file name: ib-b90c.jpg", "image-bank file: ib-7c2e.jpg"]);
  });

  it("a cases directory without images/ gives no hits", () => {
    const dist = mkdtempSync(join(tmpdir(), "vip-leak-img-"));
    const cases = mkdtempSync(join(tmpdir(), "vip-leak-cases-"));
    made.push(dist, cases);
    writeFileSync(join(dist, "index.js"), "x");
    expect(checkImageFiles(dist, cases)).toEqual([]);
  });
});
