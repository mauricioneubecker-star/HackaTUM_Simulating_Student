/**
 * Guard for issue #91: every leaf field of the case schema must be declared in `CASE_FIELD_USAGE` with its
 * consumers (or as an `unused` gap with an issue), so a new case field cannot be added without saying who reads it.
 */
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { CASE_FIELD_USAGE, CASE_SCHEMA_PATHS, LEVEL2_TYPE_ONLY_FIELDS } from "../../src/cases/fieldUsage.js";

const REPO = resolve(import.meta.dirname, "../../../..");

/**
 * Resolve a consumer `at` (`engine/src/x.ts:name`) to a source file and symbol.
 * @param at Consumer location.
 * @returns Absolute file path and the symbol name.
 */
function locate(at: string): { file: string; name: string } {
  const [rel, name = ""] = at.split(":");
  const root = rel!.startsWith("agent/") ? "apps" : "packages";
  return { file: resolve(REPO, root, rel!), name };
}

describe("case field coverage (#91)", () => {
  it("lists a reasonable number of schema leaf paths (introspection works)", () => {
    expect(CASE_SCHEMA_PATHS.length).toBeGreaterThan(60);
    expect(CASE_SCHEMA_PATHS).toContain("medical.facts[].untruth.maintainStance");
    expect(CASE_SCHEMA_PATHS).toContain("medical.facts[].untruth.fillerTell"); // #213
    expect(CASE_SCHEMA_PATHS).toContain("personas[].factOverrides.*.lay");
  });

  it("every schema leaf path is declared in CASE_FIELD_USAGE", () => {
    const missing = CASE_SCHEMA_PATHS.filter((p) => !(p in CASE_FIELD_USAGE));
    expect(missing, `case fields without a declared consumer (add them to src/cases/fieldUsage.ts): ${missing.join(", ")}`).toEqual([]);
  });

  it("every CASE_FIELD_USAGE entry still exists in the schema (no stale entries)", () => {
    const known = new Set(CASE_SCHEMA_PATHS);
    const stale = Object.keys(CASE_FIELD_USAGE).filter((p) => !known.has(p));
    expect(stale, `entries for fields no longer in the schema: ${stale.join(", ")}`).toEqual([]);
  });

  it("unused fields carry an issue reference and no consumers; used fields have at least one", () => {
    for (const [path, u] of Object.entries(CASE_FIELD_USAGE)) {
      if (u.unused) {
        expect(u.issue, path).toMatch(/^#\d+$/);
        expect(u.consumers, path).toHaveLength(0);
        expect(u.note.length, path).toBeGreaterThan(10);
      } else {
        expect(u.consumers.length, path).toBeGreaterThan(0);
      }
    }
  });

  it("every declared consumer points at an existing file that mentions the symbol", () => {
    const bad: string[] = [];
    for (const [path, u] of Object.entries(CASE_FIELD_USAGE)) {
      for (const consumer of u.consumers) {
        const { file, name } = locate(consumer.at);
        if (!existsSync(file) || !readFileSync(file, "utf8").includes(name)) bad.push(`${path} -> ${consumer.at}`);
      }
    }
    expect(bad).toEqual([]);
  });

  it("Level-2 type-only fields are not in the schema (else move them into CASE_FIELD_USAGE)", () => {
    const known = new Set(CASE_SCHEMA_PATHS);
    expect(LEVEL2_TYPE_ONLY_FIELDS.filter((p) => known.has(p))).toEqual([]);
  });

  it("docs/build/case-field-coverage.md is regenerated after fieldUsage.ts changes (#124)", () => {
    // Throws (non-zero exit) when the generated doc is stale; run `npx tsx scripts/case-field-coverage.ts`.
    expect(() =>
      execFileSync("npx", ["tsx", "scripts/case-field-coverage.ts", "--check"], { cwd: REPO, stdio: "pipe" }),
    ).not.toThrow();
  });
});
