/** loadEnv (#210, D-CM96): .env.shared < .env < process env; override warning names keys, never values. */
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { loadEnv } from "../src/loadEnv.js";

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "vip-loadenv-"));
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

const write = (name: string, text: string): void => writeFileSync(join(dir, name), text);

describe("loadEnv", () => {
  it("applies precedence: process env > .env > .env.shared", () => {
    write(".env.shared", "A=shared\nB=shared\nC=shared\nD=shared\n");
    write(".env", "B=local\nC=local\n");
    const env: Record<string, string | undefined> = { C: "process" };
    loadEnv(dir, { env, warn: () => {} });
    expect(env).toEqual({ A: "shared", B: "local", C: "process", D: "shared" });
  });

  it("warns with the key but never the value when .env overrides .env.shared", () => {
    write(".env.shared", "MODEL=gpt-shared-value\nSAME=1\n");
    write(".env", "MODEL=local-secret-value-123\nSAME=1\nONLY_LOCAL=x\n");
    const warnings: string[] = [];
    const r = loadEnv(dir, { env: {}, warn: (m) => warnings.push(m) });
    expect(r.overridden).toEqual(["MODEL"]);
    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toContain("MODEL");
    expect(warnings.join("")).not.toMatch(/gpt-shared-value|local-secret-value-123/);
  });

  it("does not warn when the process env already decides the key", () => {
    write(".env.shared", "MODEL=a\n");
    write(".env", "MODEL=b\n");
    const warnings: string[] = [];
    loadEnv(dir, { env: { MODEL: "p" }, warn: (m) => warnings.push(m) });
    expect(warnings).toEqual([]);
  });

  it("works without .env.shared, without .env, and without both", () => {
    const env: Record<string, string | undefined> = {};
    expect(loadEnv(dir, { env, warn: () => {} })).toEqual({ overridden: [], sharedFound: false, localFound: false });
    write(".env", "K=v\n");
    const r = loadEnv(dir, { env, warn: () => {} });
    expect(env.K).toBe("v");
    expect(r).toMatchObject({ sharedFound: false, localFound: true });
    write(".env.shared", "S=1\n");
    rmSync(join(dir, ".env"));
    expect(loadEnv(dir, { env, warn: () => {} })).toMatchObject({ sharedFound: true, localFound: false });
    expect(env.S).toBe("1");
  });
});
