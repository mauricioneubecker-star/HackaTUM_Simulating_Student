/** `case verify`: replay a case from its lock and compare hashes (#221 task 2). Free: replay cache only. */
import { copyFileSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { main } from "../src/cli.js";
import { verifyLock } from "../src/verify.js";

const GEN = join(import.meta.dirname, "..", "..", "..", "cases", "generated");
const locks = readdirSync(GEN).filter((f) => f.endsWith(".lock.json")).sort();

/** Copy one committed case + lock into a fresh temp folder. */
function copyCase(lockFile: string): string {
  const dir = mkdtempSync(join(tmpdir(), "verify-"));
  for (const f of [lockFile, lockFile.replace(".lock.json", ".case.json")]) copyFileSync(join(GEN, f), join(dir, f));
  return join(dir, lockFile);
}

describe("verifyLock over the committed cases", () => {
  it("finds committed locks", () => expect(locks.length).toBeGreaterThanOrEqual(14));
  it.each(locks)("%s replays byte-identically", async (f) => {
    const r = await verifyLock(join(GEN, f));
    expect(r.diffs).toEqual([]);
    expect(r.ok).toBe(true);
  });
});

describe("verifyLock detects tampering", () => {
  const f = "gen-angina-stable-r0-s7.lock.json";
  it("a tampered case file fails", async () => {
    const lock = copyCase(f);
    const casePath = lock.replace(".lock.json", ".case.json");
    writeFileSync(casePath, readFileSync(casePath, "utf8").replace("angina", "angina!"));
    const r = await verifyLock(lock);
    expect(r.ok).toBe(false);
    expect(r.diffs.join("\n")).toMatch(/case file/);
  });
  it("a changed input hash fails", async () => {
    const lock = copyCase(f);
    const l = JSON.parse(readFileSync(lock, "utf8"));
    l.inputs[0].sha256 = "0".repeat(64);
    writeFileSync(lock, JSON.stringify(l));
    const r = await verifyLock(lock);
    expect(r.ok).toBe(false);
    expect(r.diffs.join("\n")).toContain(l.inputs[0].id);
  });
  it("a missing cache entry is reported, not thrown", async () => {
    const lock = copyCase(f);
    const l = JSON.parse(readFileSync(lock, "utf8"));
    l.seed = 99;
    writeFileSync(lock, JSON.stringify(l));
    const r = await verifyLock(lock);
    expect(r.ok).toBe(false);
    expect(r.diffs.join("\n")).toMatch(/replay failed/);
  });
});

describe("case verify CLI", () => {
  it("exits 0 for a good lock and 1 for a tampered one", async () => {
    expect(await main(["verify", join(GEN, "gen-angina-stable-r0-s7.lock.json")])).toBe(0);
    const lock = copyCase("gen-angina-stable-r0-s7.lock.json");
    const l = JSON.parse(readFileSync(lock, "utf8"));
    l.output = "0".repeat(64);
    writeFileSync(lock, JSON.stringify(l));
    expect(await main(["verify", lock])).toBe(1);
  });
});
