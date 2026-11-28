/** `npm run env:reset` (#144): keeps keys, resets defaults, appends unknown kept vars, backs up, dry run is silent. */
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

const SCRIPT = join(import.meta.dirname, "env-reset.mjs");
const EXAMPLE = "# header\nOPENAI_API_KEY=\n\n# models\nSPEAKER_MODEL=gpt-new\nNEW_VAR=1\nLIVEKIT_URL=ws://localhost:7880\nPORT=8787\n";
const OLD = "OPENAI_API_KEY=sk-test-fake\nSPEAKER_MODEL=gpt-old\nLIVEKIT_URL=wss://my.example\nPORT=9999\nMY_TOKEN=tok-test-fake\nCUSTOM=keepme-fake\nOLD_ONLY=drop\n";

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "env-reset-"));
  writeFileSync(join(dir, ".env.example"), EXAMPLE);
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

/** Runs the script against the temp dir; returns stdout. */
const run = (...args: string[]) => execFileSync("node", [SCRIPT, "--root", dir, ...args], { encoding: "utf8" });
const env = () => readFileSync(join(dir, ".env"), "utf8");

describe("env:reset", () => {
  it("keeps keys and machine values, resets defaults, keeps order and new variables", () => {
    writeFileSync(join(dir, ".env"), OLD);
    run();
    const out = env();
    expect(out).toContain("OPENAI_API_KEY=sk-test-fake");
    expect(out).toContain("LIVEKIT_URL=wss://my.example");
    expect(out).toContain("SPEAKER_MODEL=gpt-new");
    expect(out).toContain("PORT=8787");
    expect(out).toContain("NEW_VAR=1");
    expect(out).not.toContain("OLD_ONLY");
    expect(out.indexOf("# models")).toBeLessThan(out.indexOf("SPEAKER_MODEL"));
  });

  it("appends kept variables unknown to .env.example, and --keep keeps named ones", () => {
    writeFileSync(join(dir, ".env"), OLD);
    run("--keep", "CUSTOM");
    const out = env();
    const tail = out.slice(out.indexOf("# --- kept from previous .env ---"));
    expect(tail).toContain("MY_TOKEN=tok-test-fake");
    expect(tail).toContain("CUSTOM=keepme-fake");
    expect(tail).not.toContain("OLD_ONLY");
  });

  it("writes .env.bak with the old content (overwriting an older backup)", () => {
    writeFileSync(join(dir, ".env.bak"), "stale");
    writeFileSync(join(dir, ".env"), OLD);
    run();
    expect(readFileSync(join(dir, ".env.bak"), "utf8")).toBe(OLD);
  });

  it("without a .env it is a plain copy and writes no backup", () => {
    run();
    expect(env()).toBe(EXAMPLE);
    expect(existsSync(join(dir, ".env.bak"))).toBe(false);
  });

  it("an empty old key does not override the default", () => {
    writeFileSync(join(dir, ".env"), "OPENAI_API_KEY=\n");
    run();
    expect(env()).toBe(EXAMPLE);
  });

  it("--dry-run writes nothing and prints names but never values", () => {
    writeFileSync(join(dir, ".env"), OLD);
    const out = run("--dry-run");
    expect(readFileSync(join(dir, ".env"), "utf8")).toBe(OLD);
    expect(existsSync(join(dir, ".env.bak"))).toBe(false);
    expect(out).toMatch(/OPENAI_API_KEY: default → kept/);
    expect(out).toMatch(/PORT: changed/);
    for (const v of ["sk-test-fake", "tok-test-fake", "keepme-fake", "gpt-old", "gpt-new", "my.example", "9999", "8787"]) expect(out).not.toContain(v);
  });

  it("errors never print values", () => {
    writeFileSync(join(dir, ".env"), OLD);
    let msg = "";
    try {
      run("--bogus=sk-test-fake");
    } catch (e) {
      msg = String((e as { stderr?: string }).stderr);
    }
    expect(msg).toMatch(/unknown argument/);
    expect(msg).not.toContain("sk-test-fake");
  });
});
