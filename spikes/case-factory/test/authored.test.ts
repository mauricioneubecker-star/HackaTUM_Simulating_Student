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
import { defaultLints } from "../src/lints.js";
import { authoredCaseId, authoredRow, type AuthoredPersonaInput } from "../src/persona/authored.js";
import { loadAuthoredPerson, parseCliArgs } from "../src/cli.js";
import { explain, generate } from "../src/pipeline.js";
import { createRealStages } from "../src/stages-real.js";

const root = join(import.meta.dirname, "..", "..", "..");
const base = JSON.parse(readFileSync(join(root, "cases", "angina-stable-001.case.json"), "utf8")) as MvpCaseFile;
const authored = (id: string): AuthoredPersonaInput => ({ baseCaseId: base.caseId, persona: base.personas.find((p) => p.id === id)! });
const FRANK = authored("P-downplayer");
const LINDA = authored("P-worrier");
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
    disease, row: authoredRow(a), seed: 7, stages: createRealStages({ authored: a }), outDir, lints: defaultLints,
    llm: createCachedLlm({ mode, cacheDir, ...(transport ? { transport } : {}) }),
  });

describe("authored persona as pipeline input (#208, D-CM93)", () => {
  it("explain is free and checks the authored age: Frank (58) is not eligible for pneumonia, Linda (61) is", async () => {
    const e = async (a: AuthoredPersonaInput) =>
      explain({ disease: "pneumonia-cap", row: authoredRow(a), seed: 7, stages: createRealStages({ authored: a }), llm: createCachedLlm({ mode: "replay", cacheDir: tmp() }) });
    const frank = await e(FRANK);
    expect(frank.verdict.ok).toBe(false);
    expect(frank.text).toMatch(/58/);
    expect((await e(LINDA)).verdict.ok).toBe(true);
  });

  it("keeps the person, personality and voice verbatim and changes only the disease; replays byte-identically", async () => {
    const cache = tmp();
    const f = fake();
    const out = tmp();
    const live = await run(LINDA, "pneumonia-cap", cache, out, "live", f.transport);
    expect(f.calls).toEqual({ binding_draft: 1, case_audit: 1 }); // no persona enrichment: the person is authored
    const text = readFileSync(live.casePath, "utf8");
    const c = JSON.parse(text) as MvpCaseFile;
    expect(validateCase(c).ok).toBe(true);
    expect(c.caseId).toBe(authoredCaseId(LINDA, "pneumonia-cap", 7));
    expect(c.caseId).not.toMatch(/-r\d+-s\d+$/); // never listed as a dataset-row combination
    const own = base.personas.find((p) => p.id === "P-worrier")!;
    expect(c.personas[0]!.id).toBe("P-worrier");
    expect(c.personas[0]!.person).toEqual(own.person);
    expect(c.personas[0]!.personality).toEqual(own.personality);
    expect(c.personas[0]!.opener).toBe(BINDING.opener); // the disease-specific part is new
    expect(c.medical.conditions[0]!.label).toMatch(/pneumonia/i);
    expect(f.prompts.join("\n")).toContain("Linda Hoffmann");

    const replay = await run(LINDA, "pneumonia-cap", cache, tmp(), "replay");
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
