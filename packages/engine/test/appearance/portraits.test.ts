/** #219 polish: the portrait path of every look is neutral (no persona or style name) and the served file exists. */
import { existsSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { LOOK_CATALOGUE, findRepoRoot } from "../../src/index.js";

describe("look portraits", () => {
  const root = findRepoRoot(import.meta.dirname);
  it.each(LOOK_CATALOGUE.map((e) => [e.id, e.portrait] as const))("%s is served from looks/<lookId>.webp and the file exists", (id, portrait) => {
    expect(portrait).toBe(`looks/${id}.webp`);
    expect(existsSync(join(root, "apps", "web", "public", portrait))).toBe(true);
  });
  it("no path carries a persona or style name", () => {
    for (const e of LOOK_CATALOGUE) expect(e.portrait).not.toMatch(/P-|downplayer|worrier|chatty|withdrawn|impatient|distrustful|overthinker|pragmatic|stoic/i);
  });
});
