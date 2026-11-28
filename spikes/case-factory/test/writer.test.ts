/** Tests of the output writer and the pipeline (#128): invalid case refused, valid case + lock written, generated cases not auto-loaded. */
import { cpSync, existsSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { FileCaseRepository } from "../../../packages/engine/src/cases/repository.js";
import { createCachedLlm } from "../src/llm.js";
import { generate, explain } from "../src/pipeline.js";
import { stubStages } from "../src/stages.js";
import { sha256, writeCase, WriteRefusedError } from "../src/writer.js";
import { main, parseCliArgs } from "../src/cli.js";

const root = join(import.meta.dirname, "..", "..", "..");
const angina = JSON.parse(readFileSync(join(root, "cases", "angina-stable-001.case.json"), "utf8")) as Record<string, unknown>;
const lockBase = { schema: "vip-case-lock/0.1" as const, disease: "d", row: 0, seed: 7, model: "m", mode: "replay" as const, promptVersions: {}, models: {}, findings: [], inputs: [], cacheKeys: [] };
const tmp = (): string => mkdtempSync(join(tmpdir(), "cf-out-"));

describe("writeCase", () => {
  it("writes the case and a lock with the output hash", () => {
    const out = tmp();
    const r = writeCase({ ...angina, caseId: "gen-test-001" }, lockBase, out);
    const text = readFileSync(r.casePath, "utf8");
    const lock = JSON.parse(readFileSync(r.lockPath, "utf8"));
    expect(lock).toMatchObject({ caseId: "gen-test-001", seed: 7, output: sha256(text) });
  });
  it("refuses an invalid case and writes nothing", () => {
    const out = tmp();
    const bad = { ...angina, caseId: "gen-bad-001", personas: [] };
    expect(() => writeCase(bad, lockBase, out)).toThrow(WriteRefusedError);
    expect(existsSync(join(out, "gen-bad-001.case.json"))).toBe(false);
  });
  it("refuses when a lint reports an error", () => {
    const out = tmp();
    const lint = () => [{ id: "B7", source: "lint" as const, severity: "error" as const, message: "medical term in persona" }];
    expect(() => writeCase({ ...angina, caseId: "gen-lint-001" }, lockBase, out, [lint])).toThrow(/B7/);
    expect(readdirSync(out)).toEqual([]);
  });
  it("refuses an unsafe case id", () => {
    expect(() => writeCase({ ...angina, caseId: "../evil" }, lockBase, tmp())).toThrow(WriteRefusedError);
  });
});

describe("pipeline and CLI", () => {
  it("stub stages fail with a clear message", async () => {
    const llm = createCachedLlm({ cacheDir: tmp() });
    await expect(generate({ disease: "d", row: 0, seed: 1, llm, stages: stubStages, outDir: tmp() })).rejects.toThrow(/not implemented/);
    await expect(explain({ disease: "d", row: 0, seed: 1, llm, stages: stubStages })).rejects.toThrow(/not implemented/);
  });
  it("a hard constraint failure aborts before fusion", async () => {
    const llm = createCachedLlm({ cacheDir: tmp() });
    const stages = {
      ...stubStages,
      disease: async () => ({}) as never,
      persona: async () => ({}) as never,
      constraints: async () => ({ ok: false, findings: [{ id: "C1", source: "constraint" as const, severity: "error" as const, message: "started smoking at 4", passed: false }] }),
    };
    await expect(generate({ disease: "d", row: 0, seed: 1, llm, stages, outDir: tmp() })).rejects.toThrow(/started smoking at 4/);
  });
  it("assembled case from stages is written with inputs, prompts and cache keys in the lock", async () => {
    const llm = createCachedLlm({ cacheDir: tmp() });
    const out = tmp();
    const stages = {
      ...stubStages,
      disease: async (ctx: { recordInput(i: string, c: string): void; recordPrompt(s: string, v: string): void }) => {
        ctx.recordInput("guideline", "text");
        ctx.recordPrompt("disease", "v1");
        return {} as never;
      },
      persona: async () => ({}) as never,
      constraints: async () => ({ ok: true, findings: [] }),
      fusion: async () => ({}) as never,
      audit: async (_c: unknown, _d: unknown, _p: unknown, binding: never) => ({ binding, findings: [] }),
      assemble: async () => ({ ...angina, caseId: "gen-pipe-001" }) as never,
    };
    const r = await generate({ disease: "d", row: 2, seed: 9, llm, stages, outDir: out });
    expect(JSON.parse(readFileSync(r.lockPath, "utf8"))).toMatchObject({ row: 2, seed: 9, promptVersions: { disease: "v1" }, inputs: [{ id: "guideline", sha256: sha256("text") }] });
  });
  it("parses CLI args and rejects bad ones", () => {
    expect(parseCliArgs(["generate", "--disease", "t2dm", "--row", "3", "--seed", "7", "--live", "--max-usd", "1.5"])).toMatchObject({ command: "generate", row: 3, live: true, maxUsd: 1.5 });
    expect(() => parseCliArgs(["generate", "--row", "1"])).toThrow(/--disease/);
    expect(() => parseCliArgs(["generate", "--disease", "x"])).toThrow(/--row/);
    expect(() => parseCliArgs(["nope", "--disease", "x", "--row", "1"])).toThrow(/usage/);
  });
  it("CLI defaults: per-process cap, committed ledger, optional total cap; help names the per-process semantics", () => {
    const a = parseCliArgs(["generate", "--disease", "x", "--row", "1"]);
    expect(a.budgetLedger).toMatch(/spikes\/case-factory\/cache\/spend\.json$/);
    expect(a.maxUsdTotal).toBeUndefined();
    expect(parseCliArgs(["generate", "--disease", "x", "--row", "1", "--max-usd-total", "3", "--budget-ledger", "/tmp/l.json"])).toMatchObject({ maxUsdTotal: 3, budgetLedger: "/tmp/l.json" });
    expect(() => parseCliArgs(["--help"])).toThrow(/THIS PROCESS only/);
  });
  it("--audit-reasoning defaults to medium, accepts none|low|medium|high only", () => {
    expect(parseCliArgs(["generate", "--disease", "x", "--row", "1"]).auditReasoning).toBe("medium");
    expect(parseCliArgs(["generate", "--disease", "x", "--row", "1", "--audit-reasoning", "high"]).auditReasoning).toBe("high");
    expect(() => parseCliArgs(["generate", "--disease", "x", "--row", "1", "--audit-reasoning", "max"])).toThrow(/--audit-reasoning/);
  });
  it("main returns exit code 2 with stub stages", async () => {
    expect(await main(["explain", "--disease", "x", "--row", "0"])).toBe(2);
  });
});

describe("no auto-loading of cases/generated", () => {
  it("the case repository ignores subfolders such as generated/", async () => {
    const dir = tmp();
    cpSync(join(root, "cases", "angina-stable-001.case.json"), join(dir, "angina-stable-001.case.json"));
    writeCase({ ...angina, caseId: "gen-sub-001" }, lockBase, join(dir, "generated"));
    writeFileSync(join(dir, "generated", "x.case.json"), "{}");
    const { cases, errors } = await new FileCaseRepository(dir).list();
    expect(cases.map((c) => c.caseId)).toEqual(["angina-stable-001"]);
    expect(errors).toEqual([]);
  });
});
