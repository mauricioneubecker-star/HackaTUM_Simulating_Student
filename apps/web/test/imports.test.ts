/**
 * The web app imports only @vip/shared types (brief §2): no engine, no test fixtures, no case
 * files under src/. Fixtures are allowed in test/ only.
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const SRC = fileURLToPath(new URL("../src", import.meta.url));
const FORBIDDEN = [/["']@vip\/engine/, /["']@vip\/shared\/testing/, /["'][^"']*\bcases\//];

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

describe("src imports", () => {
  it("has source files to check", () => {
    expect(sourceFiles(SRC).length).toBeGreaterThan(0);
  });

  it("never imports @vip/engine, @vip/shared/testing or case files", () => {
    const offenders = sourceFiles(SRC).flatMap((file) => {
      const text = readFileSync(file, "utf8");
      return FORBIDDEN.filter((re) => re.test(text)).map((re) => `${file}: ${re}`);
    });
    expect(offenders).toEqual([]);
  });
});
