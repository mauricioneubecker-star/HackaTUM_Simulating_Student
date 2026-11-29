/**
 * Authored persona as pipeline input (#208, D-CM93): the person stays as written, only the disease part changes. Fake
 * transport only (free, no network); the persona stage makes no LLM call at all.
 */
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import type { MvpCaseFile } from "@vip/shared";
import { validateCase } from "../../../packages/engine/src/cases/validate.js";
import { createCachedLlm, type Transport } from "../src/llm.js";
import { defaultLints, lintsFor, makePurityCaseLint, purityCaseLint } from "../src/lints.js";
import { authoredCaseId, authoredRow, type AuthoredPersonaInput } from "../src/persona/authored.js";
import { loadAuthoredPerson, parseCliArgs } from "../src/cli.js";
import { explain, generate } from "../src/pipeline.js";
import { createRealStages } from "../src/stages-real.js";

const root = join(import.meta.dirname, "..", "..", "..");
const base = JSON.parse(readFileSync(join(root, "cases", "angina-stable-001.case.json"), "utf8")) as MvpCaseFile;
const authored = (id: string): AuthoredPersonaInput => ({ baseCaseId: base.caseId, persona: base.personas.find((p) => p.id === id)! });
const FRANK = authored("P-downplayer");
const LINDA = authored("P-worrier");
const loadBase = (id: string): MvpCaseFile => JSON.parse(readFileSync(join(root, "cases", `${id}.case.json`), "utf8")) as MvpCaseFile;
const fromCase = (caseId: string, personaId: string): AuthoredPersonaInput => {
  const b = loadBase(caseId);
  return { baseCaseId: b.caseId, persona: b.personas.find((p) => p.id === personaId)! };
};
const MARGARET = fromCase("pneumonia-cap-001", "P-chatty");
const TOM = fromCase("t2dm-newonset-001", "P-impatient");
const SABINE = fromCase("t2dm-newonset-001", "P-distrustful");
const tmp = (): string => mkdtempSync(join(tmpdir(), "cf-authored-"));

const BINDING = {
  opener: "Hello doctor, I have had this cough for a while now.",
  mood: "tired and a little breathless",
  innerMonologue: "I hope this is nothing serious.",
  exitLine: "Thank you, doctor.",
  ice: [
    { type: "idea", text: "thinks it is just a cold that will not go away", reveal: "open_question", unlockTopics: [], unlockByEmpathy: false, rapportGate: "none" },
    { type: "concern", text: "is worried it could be something in the lungs", reveal: "rapport", unlockTopics: [], unlockByEmpathy: true, rapportGate: "none" },
    { type: "expectation", text: "wants to know what to do about it", reveal: "specific_question", unlockTopics: ["expectations"], unlockByEmpathy: false, rapportGate: "none" },
  ],
  factOverrides: [],
  lie: { stated: "I only smoke a little, really.", onCaught: "embarrassed admission" },
};

/** Fake transport: answers binding and audit; counts calls per schema (a persona enrichment call must never happen). */
function fake(): { transport: Transport; calls: Record<string, number>; prompts: string[] } {
  const calls: Record<string, number> = {};
  const prompts: string[] = [];
  const transport: Transport = async (req) => {
    calls[req.schemaName] = (calls[req.schemaName] ?? 0) + 1;
    prompts.push(req.messages.map((m) => m.content).join("\n"));
    const out = req.schemaName === "binding_draft" ? BINDING : req.schemaName === "case_audit" ? { findings: [], previous: [] } : undefined;
    if (!out) throw new Error(`unexpected LLM call: ${req.schemaName}`);
    return { content: JSON.stringify(out), inputTokens: 100, cachedTokens: 0, outputTokens: 50 };
  };
  return { transport, calls, prompts };
}

const run = (a: AuthoredPersonaInput, disease: string, cacheDir: string, outDir: string, mode: "live" | "replay", transport?: Transport) =>
  generate({
    disease, row: authoredRow(a), seed: 7, stages: createRealStages({ authored: a }), outDir, lints: lintsFor(a),
    llm: createCachedLlm({ mode, cacheDir, ...(transport ? { transport } : {}) }),
  });

describe("authored persona as pipeline input (#208, D-CM93)", () => {
  it("explain is free and checks the authored age: Frank (58) is not eligible for pneumonia, Linda (61) is not either (below the authored band)", async () => {
    const e = async (a: AuthoredPersonaInput) =>
      explain({ disease: "pneumonia-cap", row: authoredRow(a), seed: 7, stages: createRealStages({ authored: a }), llm: createCachedLlm({ mode: "replay", cacheDir: tmp() }) });
    const frank = await e(FRANK);
    expect(frank.verdict.ok).toBe(false);
    expect(frank.text).toMatch(/58/);
    const linda = await e(LINDA);
    expect(linda.verdict.ok).toBe(false);
    expect(linda.text).toMatch(/authored case is written for people aged 62 to 78/);
  });

  it("eligibility and audit agree: a person outside the authored band is refused up front for every module that has one (Linda/pneumonia, Sabine/migraine), with no LLM call", async () => {
    for (const [a, disease] of [[LINDA, "pneumonia-cap"], [SABINE, "migraine-noaura"]] as const) {
      const f = fake();
      await expect(run(a, disease, tmp(), tmp(), "live", f.transport)).rejects.toThrow(/hard constraint failed[\s\S]*authored-age-band/);
      expect(f.calls).toEqual({});
    }
  });

  it("a dataset row is never subject to the authored band (only authored persons carry the flag)", async () => {
    const f = fake();
    const row = { index: 1, age: 61, sex: "female" as const };
    const m = JSON.parse(readFileSync(join(root, "spikes", "case-factory", "registry", "diseases", "pneumonia-cap.module.json"), "utf8"));
    const { evaluateModule } = await import("../src/constraints/module.js");
    expect(evaluateModule(m, row).some((r) => r.id === "authored-age-band")).toBe(false);
    expect(evaluateModule(m, { ...row, authored: true }).some((r) => r.id === "authored-age-band" && !r.ok)).toBe(true);
    expect(f.calls).toEqual({});
  });

  it("Margaret/angina and Tom/angina-style swaps write: authored persona text with medical words is exempt from B7 (#208)", async () => {
    for (const [a, disease] of [[MARGARET, "angina-stable"], [TOM, "angina-stable"]] as const) {
      const f = fake();
      const r = await run(a, disease, tmp(), tmp(), "live", f.transport);
      const c = JSON.parse(readFileSync(r.casePath, "utf8")) as MvpCaseFile;
      expect(c.personas[0]!.person.biography).toBe(a.persona.person.biography);
      expect(c.personas[0]!.personality.rules).toEqual(a.persona.personality.rules);
    }
  });

  it("the B7 exemption is exact: changed or LLM-written persona text and dataset-row runs are still linted", () => {
    const own = structuredClone(MARGARET.persona);
    const rules = { do: ["Mentions her cough to the doctor"], never: [] };
    const mk = (biography: string, r: typeof rules, id = own.id): unknown => ({ personas: [{ ...own, id, person: { ...own.person, biography }, personality: { ...own.personality, rules: r } }] });
    const authoredOnly = { persona: { ...own, person: { ...own.person, biography: "Her doctor retired." }, personality: { ...own.personality, rules } } };
    // verbatim: exempt
    expect(lintsFor(authoredOnly)).toHaveLength(defaultLints.length);
    expect(lintsFor()).toBe(defaultLints);
    const lint = makePurityCaseLint(authoredOnly);
    expect(lint(mk("Her doctor retired.", rules))).toEqual([]);
    // changed text: linted
    expect(lint(mk("Her doctor retired. She has a cough.", rules)).length).toBeGreaterThan(0);
    expect(lint(mk("Her doctor retired.", { do: ["Talks about her diagnosis"], never: [] })).length).toBeGreaterThan(0);
    // another persona id: linted
    expect(lint(mk("Her doctor retired.", rules, "P-other")).length).toBeGreaterThan(0);
    // dataset-row run (no authored persona): always linted
    expect(makePurityCaseLint()(mk("Her doctor retired.", rules)).length).toBeGreaterThan(0);
    expect(purityCaseLint(mk("Her doctor retired.", rules)).length).toBeGreaterThan(0);
  });

  it("keeps the person, personality and voice verbatim and changes only the disease; replays byte-identically", async () => {
    const cache = tmp();
    const f = fake();
    const out = tmp();
    const live = await run(FRANK, "t2dm-newonset", cache, out, "live", f.transport);
    expect(f.calls).toEqual({ binding_draft: 1, case_audit: 1 }); // no persona enrichment: the person is authored
    const text = readFileSync(live.casePath, "utf8");
    const c = JSON.parse(text) as MvpCaseFile;
    expect(validateCase(c).ok).toBe(true);
    expect(c.caseId).toBe(authoredCaseId(FRANK, "t2dm-newonset", 7));
    expect(c.caseId).not.toMatch(/-r\d+-s\d+$/); // never listed as a dataset-row combination
    const own = base.personas.find((p) => p.id === "P-downplayer")!;
    expect(c.personas[0]!.id).toBe("P-downplayer");
    expect(c.personas[0]!.person).toEqual(own.person);
    expect(c.personas[0]!.personality).toEqual(own.personality);
    expect(c.personas[0]!.opener).toBe(BINDING.opener); // the disease-specific part is new
    expect(c.medical.conditions[0]!.label).toMatch(/diabetes/i);
    expect(f.prompts.join("\n")).toContain("Frank Miller");

    const replay = await run(FRANK, "t2dm-newonset", cache, tmp(), "replay");
    expect(readFileSync(replay.casePath, "utf8")).toBe(text);
  });

  it("refuses an ineligible disease before any LLM call", async () => {
    const f = fake();
    await expect(run(FRANK, "pneumonia-cap", tmp(), tmp(), "live", f.transport)).rejects.toThrow(/hard constraint failed/);
    expect(f.calls).toEqual({});
  });

  it("--person parses without --row and loads the authored persona (replay explain is free)", () => {
    const a = parseCliArgs(["generate", "--disease", "t2dm-newonset", "--person", "angina-stable-001/P-worrier"]);
    expect(a.person).toBe("angina-stable-001/P-worrier");
    expect(loadAuthoredPerson(root, a.person!).persona.person.name).toBe("Linda Hoffmann");
    expect(() => parseCliArgs(["generate", "--disease", "x", "--person", "../etc/passwd"])).toThrow(/--person/);
    expect(() => loadAuthoredPerson(root, "angina-stable-001/P-nope")).toThrow(/no persona/);
    expect(() => parseCliArgs(["generate", "--disease", "x"])).toThrow(/--row/);
  });
});
