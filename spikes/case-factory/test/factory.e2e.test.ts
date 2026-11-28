/**
 * End-to-end test of the case factory with a FAKE LLM transport (free, no network, #128): fixtures are hand-written
 * model outputs (test/fixtures) served through the live-transport seam, which fills the replay cache; the replay runs
 * then must be byte-identical. Also: purity lint, hard constraint, number guard and audit repair stop or repair the pipeline.
 */
import { cpSync, existsSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { validateCase } from "../../../packages/engine/src/cases/validate.js";
import { AuditFailedError } from "../src/audit/audit.js";
import { BindingRejectedError } from "../src/binding/draft.js";
import { findNumber } from "../src/binding/guards.js";
import { createCachedLlm, type Transport } from "../src/llm.js";
import { defaultLints } from "../src/lints.js";
import { explain, generate } from "../src/pipeline.js";
import { PersonaRejectedError, createRealStages } from "../src/stages-real.js";

const fx = (name: string): unknown => JSON.parse(readFileSync(join(import.meta.dirname, "fixtures", name), "utf8"));
const tmp = (): string => mkdtempSync(join(tmpdir(), "cf-e2e-"));
const registry = join(import.meta.dirname, "..", "registry", "diseases");

type Script = Partial<Record<"persona_enrichment" | "binding_draft" | "case_audit", (n: number) => unknown>>;

/** Fake live transport: answers by schema name from a script, counts calls and records models. */
function fakeTransport(script: Script): { transport: Transport; calls: Record<string, number>; models: Record<string, string[]> } {
  const calls: Record<string, number> = {};
  const models: Record<string, string[]> = {};
  const transport: Transport = async (req) => {
    const n = (calls[req.schemaName] = (calls[req.schemaName] ?? 0) + 1);
    (models[req.schemaName] ??= []).push(req.model);
    const fn = script[req.schemaName as keyof Script];
    if (!fn) throw new Error(`no fixture for ${req.schemaName}`);
    return { content: JSON.stringify(fn(n)), inputTokens: 100, cachedTokens: 0, outputTokens: 50 };
  };
  return { transport, calls, models };
}

const goodScript: Script = {
  persona_enrichment: () => fx("enrich.row0.json"),
  binding_draft: () => fx("binding.row0.json"),
  case_audit: () => fx("audit.clean.json"),
};

const run = (cacheDir: string, outDir: string, mode: "live" | "replay", transport?: Transport, extra: { registryDir?: string; auditModel?: string; row?: number } = {}) =>
  generate({
    disease: "angina-stable", row: extra.row ?? 0, seed: 7,
    llm: createCachedLlm({ mode, cacheDir, ...(transport ? { transport } : {}) }),
    stages: createRealStages(extra.registryDir ? { registryDir: extra.registryDir } : {}),
    outDir, lints: defaultLints, ...(extra.auditModel ? { auditModel: extra.auditModel } : {}),
  });

describe("fake-LLM end to end", () => {
  it("generates a valid case file and replays it byte-identically", async () => {
    const cache = tmp();
    const live = await run(cache, tmp(), "live", fakeTransport(goodScript).transport);
    const text = readFileSync(live.casePath, "utf8");
    const checked = validateCase(JSON.parse(text));
    expect(checked.ok, JSON.stringify(checked)).toBe(true);
    const c = JSON.parse(text);
    expect(c.caseId).toBe("gen-angina-stable-r0-s7");
    expect(c.review).toBe("unreviewed");
    expect(c.personas[0].person).toMatchObject({ age: 58, sex: "male", occupation: "Warendisponent" });
    expect(c.personas[0].factOverrides["F-alcohol"].untruth.caughtWhen).toEqual(["follow_up:alcohol", "empathy_statement", "rapport>=0.55"]);

    const r1 = await run(cache, tmp(), "replay");
    const r2 = await run(cache, tmp(), "replay");
    expect(readFileSync(r1.casePath, "utf8")).toBe(text);
    expect(readFileSync(r1.casePath, "utf8")).toBe(readFileSync(r2.casePath, "utf8"));
    expect(readFileSync(r1.lockPath, "utf8")).toBe(readFileSync(r2.lockPath, "utf8"));
    const lock = JSON.parse(readFileSync(r1.lockPath, "utf8"));
    expect(lock.promptVersions).toMatchObject({ "persona-enrich": "persona-enrich@1", binding: "binding-draft@1", audit: "case-audit@1" });
    expect(lock.cacheKeys).toHaveLength(3);
    expect(lock.inputs.map((i: { id: string }) => i.id)).toEqual(expect.arrayContaining(["registry/diseases/angina-stable.module.json", "registry/diseases/angina-stable.assembly.json", "dataset-row:0"]));
    expect(lock.findings.some((f: { source: string }) => f.source === "auditor")).toBe(true);
  });

  it("replay without a cache is a miss, not a paid call", async () => {
    await expect(run(tmp(), tmp(), "replay")).rejects.toThrow(/no cached response/);
  });

  it("the auditor model is configurable and separate from the drafter", async () => {
    const ft = fakeTransport(goodScript);
    const r = await run(tmp(), tmp(), "live", ft.transport, { auditModel: "gpt-4.1-mini" });
    expect(ft.models.case_audit).toEqual(["gpt-4.1-mini"]);
    expect(ft.models.binding_draft).toEqual(["gpt-5.4-mini"]);
    expect(JSON.parse(readFileSync(r.lockPath, "utf8")).models).toMatchObject({ audit: "gpt-4.1-mini", binding: "gpt-5.4-mini" });
  });

  it("the purity lint stops the pipeline with a readable message and writes nothing", async () => {
    const out = tmp();
    const bad = { ...(fx("enrich.row0.json") as object), biography: "Frank has suffered from Brustschmerzen and takes metformin every morning for his diabetes." };
    const ft = fakeTransport({ ...goodScript, persona_enrichment: () => bad });
    const err = await run(tmp(), out, "live", ft.transport).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(PersonaRejectedError);
    expect((err as Error).message).toMatch(/medical vocabulary/);
    expect(ft.calls.persona_enrichment).toBeGreaterThanOrEqual(2); // identical repair prompts hit the cache, so not always 3
    expect(ft.calls.binding_draft).toBeUndefined();
    expect(readdirSync(out)).toEqual([]);
  });

  it("a hard constraint stops the pipeline before any binding call and explains why", async () => {
    const reg = tmp();
    const mod = JSON.parse(readFileSync(join(registry, "angina-stable.module.json"), "utf8"));
    mod.constraints.push({ id: "C-min-age", label: "adults from sixty", ageMin: 60, strength: "hard", weightBasis: "author_judgement", reason: "test", cites: ["E02"] });
    writeFileSync(join(reg, "angina-stable.module.json"), JSON.stringify(mod));
    cpSync(join(registry, "angina-stable.assembly.json"), join(reg, "angina-stable.assembly.json"));
    const ft = fakeTransport(goodScript);
    const out = tmp();
    const err = await run(tmp(), out, "live", ft.transport, { registryDir: reg }).catch((e: unknown) => e);
    expect((err as Error).message).toMatch(/hard constraint failed/);
    expect((err as Error).message).toMatch(/row 0: 58-year-old man, .*person is 58 \(hard\) → rejected/);
    expect(ft.calls.binding_draft).toBeUndefined();
    expect(readdirSync(out)).toEqual([]);

    const cache = tmp();
    const ex = await explain({ disease: "angina-stable", row: 0, seed: 7, llm: createCachedLlm({ mode: "live", cacheDir: cache, transport: ft.transport }), stages: createRealStages({ registryDir: reg }) });
    expect(ex.verdict.ok).toBe(false);
    expect(ex.text).toMatch(/REJECT/);
  });

  it("a number in the drafter output is rejected and repaired, never written", async () => {
    const ft = fakeTransport({
      ...goodScript,
      binding_draft: (n) => (n === 1 ? { ...(fx("binding.row0.json") as object), opener: "Morning. This has been going on for 6 weeks, doc." } : fx("binding.row0.json")),
    });
    const r = await run(tmp(), tmp(), "live", ft.transport);
    expect(ft.calls.binding_draft).toBe(2);
    expect(readFileSync(r.casePath, "utf8")).not.toMatch(/6 weeks, doc/);
  });

  it("a drafter that keeps writing numbers fails after the repair rounds", async () => {
    const out = tmp();
    const ft = fakeTransport({ ...goodScript, binding_draft: () => ({ ...(fx("binding.row0.json") as object), mood: "worried since two weeks ago" }) });
    const err = await run(tmp(), out, "live", ft.transport).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(BindingRejectedError);
    expect(ft.calls.binding_draft).toBeGreaterThanOrEqual(2);
    expect(readdirSync(out)).toEqual([]);
  });

  it("auditor error findings go back to the drafter (repair round) and the second audit passes", async () => {
    const ft = fakeTransport({
      ...goodScript,
      case_audit: (n) => (n === 1 ? { findings: [{ area: "world", severity: "error", path: "ice[0].text", problem: "allotment digging does not fit a depot dispatcher who sits all day", fix: "use a hobby from the profile" }] } : fx("audit.clean.json")),
      binding_draft: (n) => (n === 1 ? fx("binding.row0.json") : { ...(fx("binding.row0.json") as { ice: { text: string }[] }), mood: "calm on the surface, tired of being fussed over" }),
    });
    const r = await run(tmp(), tmp(), "live", ft.transport);
    expect(ft.calls.case_audit).toBe(2);
    expect(ft.calls.binding_draft).toBe(2);
    expect(readFileSync(r.casePath, "utf8")).toMatch(/tired of being fussed over/);
  });

  it("errors that remain after two repair rounds fail the run", async () => {
    const out = tmp();
    const ft = fakeTransport({
      ...goodScript,
      case_audit: () => ({ findings: [{ area: "medical", severity: "error", path: "opener", problem: "claims a symptom the truth does not contain", fix: "remove it" }] }),
      binding_draft: (n) => ({ ...(fx("binding.row0.json") as object), mood: `calm on the surface, variant ${"x".repeat(n)}` }),
    });
    const err = await run(tmp(), out, "live", ft.transport).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(AuditFailedError);
    expect(ft.calls.case_audit).toBe(3);
    expect(readdirSync(out)).toEqual([]);
  });
});

describe("number detection", () => {
  it("finds digits and spelled-out numbers but not ordinary words", () => {
    expect(findNumber("for 6 weeks")).toBe("6");
    expect(findNumber("about twenty a day")).toBe("twenty");
    expect(findNumber("no one noticed, someone helped, a bottle")).toBeUndefined();
  });
});
