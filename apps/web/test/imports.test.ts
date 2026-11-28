/**
 * The web app imports only @vip/shared types (brief §2): no engine, no case files under src/.
 * Test fixtures (`@vip/shared/testing`) are allowed in test/ and in the dev-only code under src/dev/;
 * outside src/dev/, src/ reaches src/dev/ only through `import()` inside an `import.meta.env.DEV`
 * block, so the production build drops it (test files may import it directly).
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const SRC = fileURLToPath(new URL("../src", import.meta.url));
const FORBIDDEN = [/["']@vip\/engine/, /["'][^"']*\bcases\//];
const TESTING = /["']@vip\/shared\/testing/;
const STATIC_DEV_IMPORT = /(?:\bfrom\s+|\bimport\s+)["'](?:\.\.?\/)+(?:[^"']*\/)?dev\/[^"']*["']/g;
const DYNAMIC_DEV_IMPORT = /\bimport\(\s*["'](?:\.\.?\/)+(?:[^"']*\/)?dev\/[^"']*["']\s*\)/g;
const DEV_BLOCK = /if\s*\(\s*import\.meta\.env\.DEV\s*\)\s*\{/g;

/**
 * List every source file below a folder.
 * @param dir Folder to walk.
 * @returns Absolute paths of .ts/.tsx files.
 */
function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return sourceFiles(path);
    return /\.tsx?$/.test(name) ? [path] : [];
  });
}

/**
 * Character ranges of the bodies of `if (import.meta.env.DEV) { … }` blocks (brace counting).
 * @param text Source text.
 * @returns [start, end) offsets of each block body.
 */
function devBlocks(text: string): [number, number][] {
  return [...text.matchAll(DEV_BLOCK)].map((m) => {
    const start = m.index + m[0].length;
    let depth = 1;
    let i = start;
    for (; i < text.length && depth > 0; i++) {
      if (text[i] === "{") depth++;
      else if (text[i] === "}") depth--;
    }
    return [start, i];
  });
}

/**
 * Find the ways a file outside src/dev/ reaches src/dev/ that the production build would keep.
 * @param text Source text.
 * @returns Offending import snippets.
 */
function devImportViolations(text: string): string[] {
  const blocks = devBlocks(text);
  const statics = [...text.matchAll(STATIC_DEV_IMPORT)].map((m) => m[0]);
  const dynamics = [...text.matchAll(DYNAMIC_DEV_IMPORT)]
    .filter((m) => !blocks.some(([start, end]) => m.index >= start && m.index < end))
    .map((m) => m[0]);
  return [...statics, ...dynamics];
}

describe("src imports", () => {
  it("has source files to check", () => {
    expect(sourceFiles(SRC).length).toBeGreaterThan(0);
  });

  it("never imports @vip/engine or case files", () => {
    const offenders = sourceFiles(SRC).flatMap((file) => {
      const text = readFileSync(file, "utf8");
      return FORBIDDEN.filter((re) => re.test(text)).map((re) => `${file}: ${re}`);
    });
    expect(offenders).toEqual([]);
  });

  it("imports @vip/shared/testing only under src/dev/", () => {
    const offenders = sourceFiles(SRC)
      .filter((file) => !relative(SRC, file).startsWith(`dev${sep}`))
      .filter((file) => TESTING.test(readFileSync(file, "utf8")));
    expect(offenders).toEqual([]);
  });

  it("reaches src/dev/ only through import() inside an import.meta.env.DEV block", () => {
    const offenders = sourceFiles(SRC)
      .filter((file) => !relative(SRC, file).startsWith(`dev${sep}`))
      .flatMap((file) => devImportViolations(readFileSync(file, "utf8")).map((v) => `${file}: ${v}`));
    expect(offenders).toEqual([]);
  });
});

describe("devImportViolations", () => {
  it("accepts a dynamic import inside a DEV block and flags every other way in", () => {
    const ok = `if (import.meta.env.DEV) {\n  if (x) { y(); }\n  const m = await import("./dev/voiceReplay.js");\n}`;
    expect(devImportViolations(ok)).toEqual([]);
    expect(devImportViolations(`import { a } from "./dev/fakeRoom.js";`)).toHaveLength(1);
    expect(devImportViolations(`import type { A } from "../dev/fakeRoom.js";`)).toHaveLength(1);
    expect(devImportViolations(`const m = await import("./dev/voiceReplay.js");`)).toHaveLength(1);
    expect(devImportViolations(`if (import.meta.env.DEV) { a(); }\nawait import("./dev/x.js");`)).toHaveLength(1);
    expect(devImportViolations(`import { b } from "./devices/b.js";`)).toEqual([]);
  });
});
