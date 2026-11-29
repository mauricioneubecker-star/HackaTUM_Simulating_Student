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
import { AuditFailedError, evidenceProblem } from "../src/audit/audit.js";
import { BindingRejectedError } from "../src/binding/draft.js";
import { findNumber } from "../src/binding/guards.js";
import { createCachedLlm, type Transport } from "../src/llm.js";
import { defaultLints, lieFieldsCaseLint, purityCaseLint } from "../src/lints.js";
import { demographicsLine } from "../../../packages/engine/src/brain/demographics.js";
import { explain, generate } from "../src/pipeline.js";
import { PersonaRejectedError, createRealStages } from "../src/stages-real.js";
import { DEFAULT_BEHAVIOUR_MAP, type BehaviourMapVersion } from "../src/persona/sample.js";
import { DEFAULT_LIE_RULE } from "../src/binding/lie.js";
import { traceObjectives } from "../src/review/trace.js";

const fx = (name: string): unknown => JSON.parse(readFileSync(join(import.meta.dirname, "fixtures", name), "utf8"));
const tmp = (): string => mkdtempSync(join(tmpdir(), "cf-e2e-"));
const registry = join(import.meta.dirname, "..", "registry", "diseases");

type Script = Partial<Record<"persona_enrichment" | "binding_draft" | "case_audit", (n: number) => unknown>>;

/** Fake live transport: answers by schema name from a script, counts calls and records models. */
function fakeTransport(script: Script): { transport: Transport; calls: Record<string, number>; models: Record<string, string[]>; prompts: Record<string, string[]>; params: Record<string, unknown[]> } {
  const calls: Record<string, number> = {};
  const models: Record<string, string[]> = {};
  const prompts: Record<string, string[]> = {};
  const params: Record<string, unknown[]> = {};
  const transport: Transport = async (req) => {
    (params[req.schemaName] ??= []).push(req.params);
    (prompts[req.schemaName] ??= []).push(req.messages.map((m) => m.content).join("\n"));
    const n = (calls[req.schemaName] = (calls[req.schemaName] ?? 0) + 1);
    (models[req.schemaName] ??= []).push(req.model);
    const fn = script[req.schemaName as keyof Script];
    if (!fn) throw new Error(`no fixture for ${req.schemaName}`);
    return { content: JSON.stringify(fn(n)), inputTokens: 100, cachedTokens: 0, outputTokens: 50 };
  };
  return { transport, calls, models, prompts, params };
}

const goodScript: Script = {
  persona_enrichment: () => fx("enrich.row0.json"),
  binding_draft: () => fx("binding.row0.json"),
  case_audit: () => fx("audit.clean.json"),
};

const run = (cacheDir: string, outDir: string, mode: "live" | "replay", transport?: Transport, extra: { registryDir?: string; rowsPath?: string; auditModel?: string; row?: number; seed?: number; behaviourMap?: BehaviourMapVersion } = {}) =>
  generate({
    disease: "angina-stable", row: extra.row ?? 0, seed: extra.seed ?? 7,
    llm: createCachedLlm({ mode, cacheDir, ...(transport ? { transport } : {}) }),
    stages: createRealStages({ ...(extra.registryDir ? { registryDir: extra.registryDir } : {}), ...(extra.rowsPath ? { rowsPath: extra.rowsPath } : {}), ...(extra.behaviourMap ? { behaviourMap: extra.behaviourMap } : {}) }),
    outDir, lints: defaultLints, ...(extra.auditModel ? { auditModel: extra.auditModel } : {}),
  });

describe("ICE gates and versions (#163)", () => {
  it("maps the drafter's coarse ICE gate above rapportStart and records ice-gates@2 and names@2 in the lock (#163)", async () => {
    const r = await run(tmp(), tmp(), "live", fakeTransport(goodScript).transport);
    const p = JSON.parse(readFileSync(r.casePath, "utf8")).personas[0];
    const start = p.personality.behaviour.rapportStart;
    const gates = p.ice.flatMap((i: { unlock?: string[] }) => i.unlock ?? []).filter((t: string) => t.startsWith("rapport>="));
    expect(gates.length).toBeGreaterThan(0); // the fixture's concern has rapportGate "medium"
    for (const g of gates) expect(Number(g.slice("rapport>=".length))).toBeGreaterThan(start);
    expect(gates).toContain(`rapport>=${Math.round((start + 0.2) * 100) / 100}`); // medium = start + 0.2 (was absolute 0.55 < 0.61)
    const lock = JSON.parse(readFileSync(r.lockPath, "utf8"));
    expect(lock.promptVersions).toMatchObject({ "ice-gates": "ice-gates@2", names: "names@2", "behaviour-map": DEFAULT_BEHAVIOUR_MAP });
  });

  it("the behaviour-map option reaches the persona and the lock with its paired lie rule; @1 changes the binding prompt, so a cache made with the default misses (#163)", async () => {
    const cache = tmp();
    await run(cache, tmp(), "live", fakeTransport(goodScript).transport);
    const r = await run(tmp(), tmp(), "live", fakeTransport(goodScript).transport, { behaviourMap: "behaviour-map@1" });
    const lock = JSON.parse(readFileSync(r.lockPath, "utf8"));
    expect(lock.promptVersions).toMatchObject({ "behaviour-map": "behaviour-map@1", "lie-rule": "lie-rule@1" });
    await expect(run(cache, tmp(), "replay", undefined, { behaviourMap: "behaviour-map@1" })).rejects.toThrow(/no cached response/);
  });

  it("the committed generated cases replay with the defaults: their locks name behaviour-map@2 and lie-rule@2 (#163, D-CM74)", () => {
    const dir = join(import.meta.dirname, "..", "..", "..", "cases", "generated");
    const locks = readdirSync(dir).filter((f) => f.endsWith(".lock.json"));
    expect(locks).toEqual(expect.arrayContaining(["gen-angina-stable-r0-s7.lock.json", "gen-angina-stable-r2-s1.lock.json", "gen-angina-stable-r2-s7.lock.json"]));
    for (const f of locks) {
      const lock = JSON.parse(readFileSync(join(dir, f), "utf8"));
      // keep-person cases (#208) reuse the authored persona, so their locks name "authored" for the behaviour map
      const keep = f.startsWith("gen-keep-");
      expect(lock.promptVersions["behaviour-map"], f).toBe(keep ? "authored" : DEFAULT_BEHAVIOUR_MAP);
      expect(lock.promptVersions["lie-rule"], f).toBe(DEFAULT_LIE_RULE);
    }
  });
});

describe("structured objectives in the assembly (#161)", () => {
  it("pass into the case, validate (R13) and trace objective -> fact -> checklist (#161)", async () => {
    const reg = tmp();
    cpSync(join(registry, "angina-stable.module.json"), join(reg, "angina-stable.module.json"));
    cpSync(join(registry, "angina-stable.assembly-v2.json"), join(reg, "angina-stable.assembly-v2.json"));
    const asm = JSON.parse(readFileSync(join(registry, "angina-stable.assembly.json"), "utf8"));
    asm.scenario.learningObjectives = [
      { id: "obj-socrates", text: "explore chest pain (SOCRATES)", kind: "history", evidence: { facts: ["F-exertional-pressure", "F-relief-on-rest", "F-onset"] } },
      "cardiovascular risk factors",
    ];
    writeFileSync(join(reg, "angina-stable.assembly.json"), JSON.stringify(asm));
    const r = await run(tmp(), tmp(), "live", fakeTransport(goodScript).transport, { registryDir: reg });
    const c = JSON.parse(readFileSync(r.casePath, "utf8"));
    expect(validateCase(c).ok).toBe(true);
    const t = traceObjectives(c, c.personas[0]);
    expect(t.objectives[0]).toMatchObject({ id: "obj-socrates", structured: true, checklist: ["F-exertional-pressure", "F-relief-on-rest", "F-onset"], issues: [] });
    expect(t.objectives[1]!.structured).toBe(false);
    expect(t.uncoveredKeyFacts).toContain("F-severity");
  });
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
    expect(c.personas[0].person).toMatchObject({ age: 58, sex: "male", occupation: expect.stringMatching(/dispatcher/) }); // persona-enrich@3 default (#149)
    // #148: row 0 seed 7 is a high-A, open persona; the lie rule gives it no lie (the fixture's lie wording is not asked for)
    expect(Object.values(c.personas[0].factOverrides ?? {}).some((o) => (o as { untruth?: unknown }).untruth)).toBe(false);

    const r1 = await run(cache, tmp(), "replay");
    const r2 = await run(cache, tmp(), "replay");
    expect(readFileSync(r1.casePath, "utf8")).toBe(text);
    expect(readFileSync(r1.casePath, "utf8")).toBe(readFileSync(r2.casePath, "utf8"));
    expect(readFileSync(r1.lockPath, "utf8")).toBe(readFileSync(r2.lockPath, "utf8"));
    // the live-mode lock and the replay lock are identical (no mode field, same keys and hashes)
    expect(readFileSync(live.lockPath, "utf8")).toBe(readFileSync(r1.lockPath, "utf8"));
    expect(JSON.parse(readFileSync(r1.lockPath, "utf8"))).not.toHaveProperty("mode");
    const lock = JSON.parse(readFileSync(r1.lockPath, "utf8"));
    expect(lock.promptVersions).toMatchObject({ "persona-enrich": "persona-enrich@3", assembly: "assembly@2", "behaviour-map": "behaviour-map@2", binding: "binding-draft@2", audit: "case-audit@4", "lie-rule": "lie-rule@2" });
    expect(lock.cacheKeys).toHaveLength(3);
    expect(lock.inputs.map((i: { id: string }) => i.id)).toEqual(expect.arrayContaining(["registry/diseases/angina-stable.module.json", "registry/diseases/angina-stable.assembly.json", "dataset-row:0", "guidelines/degam-brustschmerz.excerpts.md"]));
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
    cpSync(join(registry, "angina-stable.assembly-v2.json"), join(reg, "angina-stable.assembly-v2.json")); // assembly@2 default (#150)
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
      case_audit: (n) => (n === 1 ? { findings: [{ area: "world", severity: "error", path: "ice[0].text", problem: "allotment digging does not fit a depot dispatcher who sits all day", fix: "use a hobby from the profile", evidence: { ref: "ice[0].text", quote: "pulled muscle" } }], previous: [] } : fx("audit.clean.json")),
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
      case_audit: () => ({ findings: [{ area: "medical", severity: "error", path: "opener", problem: "claims a symptom the truth does not contain", fix: "remove it", evidence: { ref: "opener", quote: "my wife made me come" } }], previous: [] }),
      binding_draft: (n) => ({ ...(fx("binding.row0.json") as object), mood: `calm on the surface, variant ${"x".repeat(n)}` }),
    });
    const err = await run(tmp(), out, "live", ft.transport).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(AuditFailedError);
    expect(ft.calls.case_audit).toBe(3);
    expect(readdirSync(out)).toEqual([]);
  });
});

/** Rows file with one modified copy of dataset row 0. */
function rowsFile(patch: Record<string, unknown>): string {
  const rows = JSON.parse(readFileSync(join(import.meta.dirname, "..", "..", "..", "cases", "sources", "nemotron-personas-germany.rows.json"), "utf8")) as { rows: object[] };
  const path = join(tmp(), "rows.json");
  writeFileSync(path, JSON.stringify({ rows: [{ ...rows.rows[0], ...patch }] }));
  return path;
}

describe("audit sees the guideline; stable history; age-relative facts", () => {
  it("the auditor prompt carries the cited excerpt texts and the shipped history is stable", async () => {
    const ft = fakeTransport(goodScript);
    const r = await run(tmp(), tmp(), "live", ft.transport);
    const prompt = ft.prompts.case_audit?.[0] ?? "";
    expect(prompt).toMatch(/Guideline excerpts cited by the module/);
    expect(prompt).toMatch(/## E10 ACS \/ instability criteria/);
    expect(prompt).toMatch(/Quote: /);
    const c = JSON.parse(readFileSync(r.casePath, "utf8"));
    const onset = c.medical.facts.find((f: { id: string }) => f.id === "F-onset");
    expect(onset.truth).toMatch(/several months, always the same pattern/);
    expect(JSON.stringify(c)).not.toMatch(/6 weeks|last couple of weeks/);
  });

  it("a synthetic 25-year-old goes through the real pipeline with age-relative smoking and hypertension numbers", async () => {
    const rowsPath = rowsFile({ age: 25 });
    const enrich = { ...(fx("enrich.row0.json") as object), yearsInCurrentJob: 3, children: [] };
    const ft = fakeTransport({ ...goodScript, persona_enrichment: () => enrich });
    const r = await run(tmp(), tmp(), "live", ft.transport, { rowsPath });
    const c = JSON.parse(readFileSync(r.casePath, "utf8"));
    const smoking = c.medical.facts.find((f: { id: string }) => f.id === "F-smoking");
    expect(smoking.truth).toBe("20 cigarettes/day for 9 years (9 pack-years)");
    expect(c.medical.facts.find((f: { id: string }) => f.id === "F-bp-history").truth).toBe("hypertension diagnosed 5 years ago");
    const ex = await explain({ disease: "angina-stable", row: 0, seed: 7, llm: createCachedLlm({ mode: "live", cacheDir: tmp(), transport: ft.transport }), stages: createRealStages({ rowsPath }) });
    expect(ex.text).toMatch(/started smoking at 16, person is 25/);
    expect(ex.verdict.ok).toBe(true);
  });

  it("a 17-year-old is rejected by the module's adult minimum before any LLM call", async () => {
    const ft = fakeTransport(goodScript);
    const err = await run(tmp(), tmp(), "live", ft.transport, { rowsPath: rowsFile({ age: 17 }) }).catch((e: unknown) => e);
    expect((err as Error).message).toMatch(/hard constraint failed/);
    expect((err as Error).message).toMatch(/17-year-old man/);
    expect(ft.calls.persona_enrichment).toBeUndefined();
  });
});

describe("explain without paid calls", () => {
  it("prints the dataset-row checks and says the post-enrichment checks need enrichment (cache empty, no transport call)", async () => {
    const ft = fakeTransport(goodScript);
    const ex = await explain({ disease: "angina-stable", row: 0, seed: 7, llm: createCachedLlm({ mode: "replay", cacheDir: tmp(), transport: ft.transport }), stages: createRealStages() });
    expect(ex.enriched).toBe(false);
    expect(ex.verdict.ok).toBe(true);
    expect(ex.text).toMatch(/Checks on the dataset row \(free, no LLM\)/);
    expect(ex.text).toMatch(/row 0: 58-year-old man/);
    expect(ex.text).toMatch(/needs persona enrichment \(cached\? no\)/);
    expect(Object.keys(ft.calls)).toEqual([]);
  });

  it("a rejection by the row alone is reported without enrichment", async () => {
    const ft = fakeTransport(goodScript);
    const ex = await explain({ disease: "angina-stable", row: 0, seed: 7, llm: createCachedLlm({ mode: "replay", cacheDir: tmp(), transport: ft.transport }), stages: createRealStages({ rowsPath: rowsFile({ age: 16 }) }) });
    expect(ex.verdict.ok).toBe(false);
    expect(ex.text).toMatch(/REJECT/);
    expect(ex.text).not.toMatch(/needs persona enrichment/);
  });

  it("with a cached enrichment the post-enrichment checks are printed too", async () => {
    const cache = tmp();
    await run(cache, tmp(), "live", fakeTransport(goodScript).transport);
    const ex = await explain({ disease: "angina-stable", row: 0, seed: 7, llm: createCachedLlm({ mode: "replay", cacheDir: cache }), stages: createRealStages() });
    expect(ex.enriched).toBe(true);
    expect(ex.text).toMatch(/Checks after persona enrichment/);
  });
});

describe("case-level persona lint", () => {
  const base = (): { personas: { person: Record<string, unknown>; personality: { rules: { do: string[]; never: string[] } } }[] } => ({ personas: [{ person: { biography: "Plans deliveries at a depot." }, personality: { rules: { do: ["Short, dry sentences."], never: ["use medical terms"] } } }] });
  it("passes a clean persona", () => {
    expect(purityCaseLint(base())).toEqual([]);
  });
  it.each([
    ["biography", (c: ReturnType<typeof base>) => { c.personas[0]!.person.biography = "Visits the doctor often."; }],
    ["rules.do", (c: ReturnType<typeof base>) => { c.personas[0]!.personality.rules.do = ["Talks about his Herz."]; }],
    ["family", (c: ReturnType<typeof base>) => { (c.personas[0]!.person as Record<string, unknown>).family = "Her father was in hospital."; }],
    ["hobbies", (c: ReturnType<typeof base>) => { (c.personas[0] as unknown as Record<string, unknown>).hobbies = ["Blut spenden"]; }],
    ["speechStyle", (c: ReturnType<typeof base>) => { (c.personas[0] as unknown as Record<string, unknown>).speechStyle = "Quiet, goes to the Arzt."; }],
  ])("flags medical text in %s", (_n, mutate) => {
    const c = base();
    mutate(c);
    expect(purityCaseLint(c).some((f) => f.severity === "error")).toBe(true);
  });
});

describe("auditor rubric, evidence and repair rounds (case-audit@4)", () => {
  const spurious = { findings: [{ area: "world", severity: "error", path: "opener", problem: "opener says getting it checked but biography does not establish he is seeking care", fix: "rephrase", evidence: { ref: "persona.biography", quote: "is seeking care" } }], previous: [] };

  it("an error whose quote is not in the named source is demoted to warn and the case passes; the lock records the demotion", async () => {
    const ft = fakeTransport({ ...goodScript, case_audit: () => spurious });
    const r = await run(tmp(), tmp(), "live", ft.transport);
    expect(ft.calls.case_audit).toBe(1);
    const lock = JSON.parse(readFileSync(r.lockPath, "utf8"));
    expect(lock.auditRounds).toHaveLength(1);
    expect(lock.auditRounds[0].findings[0]).toMatchObject({ originalSeverity: "error", severity: "warn" });
    expect(lock.auditRounds[0].findings[0].demoted).toMatch(/quoted text not found/);
    expect(lock.findings.some((f: { severity: string; demoted?: string }) => f.severity === "warn" && f.demoted)).toBe(true);
  });

  it("an error naming an unknown source is demoted too", async () => {
    const ft = fakeTransport({ ...goodScript, case_audit: () => ({ ...spurious, findings: [{ ...spurious.findings[0], evidence: { ref: "F-nonexistent", quote: "x" } }] }) });
    const r = await run(tmp(), tmp(), "live", ft.transport);
    expect(JSON.parse(readFileSync(r.lockPath, "utf8")).auditRounds[0].findings[0].demoted).toMatch(/unknown source/);
  });

  it("a real contradiction with valid evidence still fails after the maximum rounds", async () => {
    const real = { findings: [{ area: "medical", severity: "error", path: "factOverrides.F-onset.lay", problem: "history says it started recently, the fact says several months", fix: "match the fact", evidence: { ref: "F-onset", quote: "several months" } }], previous: [] };
    const out = tmp();
    const ft = fakeTransport({ ...goodScript, case_audit: () => real, binding_draft: (n) => ({ ...(fx("binding.row0.json") as object), mood: `calm, variant ${"x".repeat(n)}` }) });
    const err = await run(tmp(), out, "live", ft.transport).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(AuditFailedError);
    expect(ft.calls.case_audit).toBe(3);
    expect(readdirSync(out)).toEqual([]);
  });

  it("repair rounds hand the previous findings to the auditor and record its fixed / not_fixed verdicts", async () => {
    const first = { findings: [{ area: "medical", severity: "error", path: "ice[0].text", problem: "idea does not fit", fix: "change it", evidence: { ref: "ice[0].text", quote: "pulled muscle" } }], previous: [] };
    const ft = fakeTransport({
      ...goodScript,
      case_audit: (n) => (n === 1 ? first : { findings: [], previous: [{ id: "P1", status: "fixed", note: "idea changed" }] }),
      binding_draft: (n) => (n === 1 ? fx("binding.row0.json") : { ...(fx("binding.row0.json") as object), mood: "calm, a little tired" }),
    });
    const r = await run(tmp(), tmp(), "live", ft.transport);
    expect(ft.prompts.case_audit?.[0]).not.toMatch(/Previous round's findings/);
    expect(ft.prompts.case_audit?.[1]).toMatch(/Previous round's findings[^\n]*\n- P1 \[error\] ice\[0\]\.text: idea does not fit/);
    const lock = JSON.parse(readFileSync(r.lockPath, "utf8"));
    expect(lock.auditRounds.map((x: { round: number }) => x.round)).toEqual([0, 1]);
    expect(lock.auditRounds[1].previous).toEqual([{ id: "P1", status: "fixed", note: "idea changed" }]);
  });

  it("the auditor runs with reasoning medium by default and a configurable level; the drafter keeps reasoning none", async () => {
    const ft = fakeTransport(goodScript);
    await run(tmp(), tmp(), "live", ft.transport);
    expect((ft.params.case_audit?.[0] as { reasoning?: string }).reasoning).toBe("medium");
    expect((ft.params.binding_draft?.[0] as { reasoning?: string }).reasoning).toBe("none");
    expect((ft.params.persona_enrichment?.[0] as { reasoning?: string }).reasoning).toBe("none");
    const ft2 = fakeTransport(goodScript);
    await generate({ disease: "angina-stable", row: 0, seed: 7, llm: createCachedLlm({ mode: "live", cacheDir: tmp(), transport: ft2.transport }), stages: createRealStages(), outDir: tmp(), lints: defaultLints, auditReasoning: "high" });
    expect((ft2.params.case_audit?.[0] as { reasoning?: string }).reasoning).toBe("high");
  });

  it("evidence check unit: known source with exact quote holds, unknown source / missing quote / absent text do not", () => {
    const src = new Map([["f-onset", "present for several months, always the same"], ["opener", "Morning, doc."]]);
    expect(evidenceProblem({ evidence: { ref: "F-onset", quote: "Several  months" } }, src)).toBeUndefined();
    expect(evidenceProblem({ evidence: { ref: "F-x", quote: "months" } }, src)).toMatch(/unknown source/);
    expect(evidenceProblem({ evidence: { ref: "opener", quote: "" } }, src)).toMatch(/no quoted text/);
    expect(evidenceProblem({ evidence: { ref: "opener", quote: "goodbye" } }, src)).toMatch(/not found/);
  });
});

describe("number detection", () => {
  it("finds digits and spelled-out numbers but not ordinary words", () => {
    expect(findNumber("for 6 weeks")).toBe("6");
    expect(findNumber("about twenty a day")).toBe("twenty");
    expect(findNumber("no one noticed, someone helped, a bottle")).toBeUndefined();
  });
});

describe("lie decided by code, lie fields well-formed (#148, D-CM55)", () => {
  /** Row 0's demographics with seed 3: the default lie rule gives this persona (withdrawn, guarded under behaviour-map@2) a lie about F-alcohol. */
  const LYING_SEED = 3;

  it("a lying persona gets the code-built lie: stance from style, content doNotAdd, gate above rapportStart (#148)", async () => {
    const ft = fakeTransport(goodScript);
    const r = await run(tmp(), tmp(), "live", ft.transport, { rowsPath: rowsFile({}), seed: LYING_SEED });
    const c = JSON.parse(readFileSync(r.casePath, "utf8"));
    const p = c.personas[0];
    const lie = p.factOverrides["F-alcohol"].untruth;
    expect(lie).toMatchObject({ kind: "lie", stated: "Just a glass at the weekend, nothing more.", onCaught: "embarrassed admission" });
    expect(lie.maintainStance).toBe("Goes quiet and answers in as few words as possible");
    expect(lie.doNotAdd).toEqual(["what they drink", "how much", "how often", "since when"]);
    const gate = Number(lie.caughtWhen.find((t: string) => t.startsWith("rapport>="))?.slice("rapport>=".length));
    expect(lie.caughtWhen.slice(0, 2)).toEqual(["follow_up:alcohol", "empathy_statement"]);
    expect(gate).toBeGreaterThan(p.personality.behaviour.rapportStart);
  });

  it("the drafter is told the lie (or that there is none) and sees the world facts but not the migration background; the auditor sees every lie field (#148)", async () => {
    const ft = fakeTransport(goodScript);
    const r = await run(tmp(), tmp(), "live", ft.transport, { rowsPath: rowsFile({ migration_background: "Mit Einwanderungsgeschichte" }), seed: LYING_SEED });
    const person = JSON.parse(readFileSync(r.casePath, "utf8")).personas[0].person;
    const demo = demographicsLine(person);
    expect(demo).toContain("migration background");
    const noMigration = demographicsLine({ ...person, migrationBackground: undefined }) as string;
    expect(noMigration).toContain("married");
    const drafter = ft.prompts.binding_draft?.[0] ?? "";
    expect(drafter).toMatch(/Lie \(decided by the case rules, not by you\): the patient lies about F-alcohol/);
    expect(drafter).not.toMatch(/lie allowed/);
    expect(drafter).toContain(noMigration);
    expect(drafter).not.toMatch(/migration background/);
    expect(drafter).toContain("The opener, ICE items and exitLine must not reveal the truth of the lied-about fact; innerMonologue may.");
    const audit = ft.prompts.case_audit?.[0] ?? "";
    expect(audit).toContain(demo);
    expect(audit).toMatch(/onCaught: "embarrassed admission"/);
    expect(audit).toMatch(/maintainStance: "Goes quiet and answers in as few words as possible"/);
    expect(audit).toMatch(/doNotAdd: "what they drink", "how much"/);
    expect(audit).toMatch(/caughtWhen: follow_up:alcohol, empathy_statement, rapport>=/);

    const none = fakeTransport(goodScript);
    await run(tmp(), tmp(), "live", none.transport);
    expect(none.prompts.binding_draft?.[0]).toMatch(/Lie: none/);
    expect(none.prompts.case_audit?.[0]).toMatch(/Lie \(intended; check its fields\):\nnone/);
  });

  it("the lock records the lie decision (p to two decimals, fact or none) next to the lie rule (#148, #163)", async () => {
    const lying = await run(tmp(), tmp(), "live", fakeTransport(goodScript).transport, { rowsPath: rowsFile({}), seed: LYING_SEED });
    const lock = JSON.parse(readFileSync(lying.lockPath, "utf8"));
    expect(lock.promptVersions["lie-rule"]).toBe("lie-rule@2");
    expect(lock.lieDecision).toMatchObject({ rule: "lie-rule@2", factId: "F-alcohol" });
    expect(lock.lieDecision.p).toBe(Math.round(lock.lieDecision.p * 100) / 100);
    const none = JSON.parse(readFileSync((await run(tmp(), tmp(), "live", fakeTransport(goodScript).transport)).lockPath, "utf8"));
    expect(none.lieDecision.factId).toBeUndefined();
    expect(none.lieDecision.p).toBeGreaterThan(0);
  });

  it("an auditor error quoting a code-built lie field is demoted whatever the ref or path (#148)", async () => {
    const lyingQuote = [
      { ref: "F-alcohol", quote: "Goes quiet and answers in as few words as possible", path: "ice[0].text" },
      { ref: "F-alcohol", quote: "what they drink", path: "factOverrides.F-alcohol.doNotAdd" },
      { ref: "factOverrides.F-alcohol.untruth", quote: "Goes quiet", path: "lie.maintainStance" },
    ];
    for (const q of lyingQuote) {
      const err = { findings: [{ area: "world", severity: "error", path: q.path, problem: "stance is odd", fix: "change it", evidence: { ref: q.ref, quote: q.quote } }], previous: [] };
      const ft = fakeTransport({ ...goodScript, case_audit: () => err });
      const r = await run(tmp(), tmp(), "live", ft.transport, { rowsPath: rowsFile({}), seed: LYING_SEED });
      expect(ft.calls.case_audit, q.path).toBe(1); // demoted, so no repair round
      expect(JSON.parse(readFileSync(r.lockPath, "utf8")).findings.some((f: { demoted?: string }) => f.demoted)).toBe(true);
    }
  });

  it("swapping sex, age and migration background (same seed and row) gives the same lie decision and behaviour (#148, R25 rule 4)", async () => {
    const a = await run(tmp(), tmp(), "live", fakeTransport(goodScript).transport, { rowsPath: rowsFile({}), seed: LYING_SEED });
    const b = await run(tmp(), tmp(), "live", fakeTransport(goodScript).transport, { rowsPath: rowsFile({ sex: "Weiblich", age: 62, migration_background: "Mit Einwanderungsgeschichte" }), seed: LYING_SEED });
    const ca = JSON.parse(readFileSync(a.casePath, "utf8")).personas[0];
    const cb = JSON.parse(readFileSync(b.casePath, "utf8")).personas[0];
    expect(cb.person).toMatchObject({ sex: "female", age: 62 });
    expect(cb.personality.behaviour).toEqual(ca.personality.behaviour); // the voice may follow sex; behaviour and OCEAN may not
    expect(cb.personality.ocean).toEqual(ca.personality.ocean);
    expect(cb.factOverrides["F-alcohol"].untruth).toEqual(ca.factOverrides["F-alcohol"].untruth);
    expect(JSON.parse(readFileSync(b.lockPath, "utf8")).lieDecision).toEqual(JSON.parse(readFileSync(a.lockPath, "utf8")).lieDecision);
  });

  it("the writer's lint rejects meta doNotAdd, a spoken maintainStance and a gate at or below rapportStart (#148)", () => {
    const withLie = (lie: Record<string, unknown>, rapportStart = 0.96) => ({
      personas: [{ personality: { behaviour: { rapportStart } }, factOverrides: { "F-alcohol": { untruth: { kind: "lie", stated: "Hardly anything.", caughtWhen: ["follow_up:alcohol"], ...lie } } } }],
    });
    const ids = (c: unknown) => lieFieldsCaseLint(c).map((f) => f.id);
    expect(ids(withLie({ doNotAdd: ["digits", "medical terms"] }))).toEqual(["L-lie-doNotAdd", "L-lie-doNotAdd"]);
    expect(ids(withLie({ maintainStance: "It is not something I am proud of." }))).toEqual(["L-lie-stance"]);
    expect(ids(withLie({ caughtWhen: ["follow_up:alcohol", "rapport>=0.35"] }))).toEqual(["L-lie-gate"]);
    expect(ids(withLie({ caughtWhen: ["follow_up:alcohol", "rapport>=0.96"] }))).toEqual(["L-lie-gate"]);
    expect(ids(withLie({ caughtWhen: ["follow_up:alcohol", "rapport>=0.7"], maintainStance: "Plays it down lightly and carries on", doNotAdd: ["what she drinks", "how much"] }, 0.5))).toEqual([]);
    expect(defaultLints).toContain(lieFieldsCaseLint);
  });

  it("the hand-written cases pass the lie lint (#148)", () => {
    const dir = join(import.meta.dirname, "..", "..", "..", "cases");
    const files = readdirSync(dir).filter((f) => f.endsWith(".case.json"));
    expect(files.length).toBeGreaterThan(0);
    for (const f of files) expect(lieFieldsCaseLint(JSON.parse(readFileSync(join(dir, f), "utf8"))), f).toEqual([]);
  });
});
