/**
 * Case lab: a disease swap keeps the authored person (#208, D-CM93). Fake transport only (free, no network, no paid call);
 * generated cases and the replay cache go to temp folders.
 */
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import type { FastifyInstance } from "fastify";
import type { ApiError, CaseFactoryGenerateResponse, CaseFactoryPersonOptionsResponse, MvpCaseFile } from "@vip/shared";
import { loadCaseFactoryOptions, reasonOf, type CaseFactoryOptions } from "../src/caseFactory.js";
import type { Transport } from "../../../spikes/case-factory/src/llm.js";
import { buildServer } from "../src/server.js";
import { REPO_ROOT, testDeps } from "./helpers.js";

let app: FastifyInstance | undefined;
const scratch: string[] = [];

afterEach(async () => {
  await app?.close();
  app = undefined;
  for (const d of scratch.splice(0)) rmSync(d, { recursive: true, force: true });
});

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

/**
 * Fake model transport: answers the binding and audit calls, counts them.
 * @param calls Counter.
 * @returns The transport.
 */
const fake = (calls: Record<string, number>): Transport => async (req) => {
  calls[req.schemaName] = (calls[req.schemaName] ?? 0) + 1;
  const out = req.schemaName === "binding_draft" ? BINDING : req.schemaName === "case_audit" ? { findings: [], previous: [] } : undefined;
  if (!out) throw new Error(`unexpected LLM call: ${req.schemaName}`);
  return { content: JSON.stringify(out), inputTokens: 100, cachedTokens: 0, outputTokens: 50 };
};

/**
 * Server with the lab on, its own generated folder, replay cache and ledger.
 * @param extra Overrides of the lab options.
 * @returns The app and the generated folder.
 */
async function start(extra: Partial<CaseFactoryOptions> = {}): Promise<{ a: FastifyInstance; generated: string; cache: string }> {
  const root = mkdtempSync(join(tmpdir(), "case-person-"));
  scratch.push(root);
  const generated = join(root, "generated");
  const cache = join(root, "cache");
  const options = { ...loadCaseFactoryOptions({ CASE_FACTORY: "1" }, REPO_ROOT)!, generatedDir: generated, cacheDir: cache, ledgerPath: join(root, "ledger.json"), usageDir: join(root, "usage"), ...extra };
  app = await buildServer({ ...testDeps({ env: { ALLOW_DEBUG: "true" } }).deps, caseFactory: options });
  return { a: app, generated, cache };
}

const get = (a: FastifyInstance, url: string) => a.inject({ method: "GET", url });
const post = (a: FastifyInstance, payload: object) => a.inject({ method: "POST", url: "/api/case-factory/generate-for-person", payload });
const optionsOf = async (a: FastifyInstance, caseId: string, personaId: string): Promise<CaseFactoryPersonOptionsResponse> =>
  (await get(a, `/api/case-factory/person-options?caseId=${caseId}&personaId=${personaId}`)).json() as CaseFactoryPersonOptionsResponse;

describe("GET /api/case-factory/person-options (free, no LLM)", () => {
  it("marks pneumonia not eligible for Frank (58) with the reason, and eligible for Linda (61)", async () => {
    const { a } = await start();
    const frank = await optionsOf(a, "angina-stable-001", "P-downplayer");
    const pneumonia = frank.options.find((o) => o.disease === "pneumonia-cap")!;
    expect(pneumonia).toMatchObject({ eligible: false, cached: false });
    expect(pneumonia.reasons[0]).toMatch(/^Frank Miller: .*people aged 60 to 120, person is 58$/);
    expect(pneumonia.reasons[0]).not.toMatch(/row \d|rejected|\(hard\)/);
    expect(frank.options.find((o) => o.disease === "t2dm-newonset")).toMatchObject({ eligible: true });
    const linda = await optionsOf(a, "angina-stable-001", "P-worrier");
    expect(linda.options.find((o) => o.disease === "pneumonia-cap")).toMatchObject({ eligible: true, reasons: [] });
  });

  it("404s an unknown case or persona", async () => {
    const { a } = await start();
    expect((await get(a, "/api/case-factory/person-options?caseId=nope&personaId=P-x")).statusCode).toBe(404);
    const res = await get(a, "/api/case-factory/person-options?caseId=angina-stable-001&personaId=P-nope");
    expect(res.statusCode).toBe(404);
    expect((res.json() as ApiError).error).toBe("unknown_persona");
  });

  it("reasonOf drops the stand-in row and the verdict wording", () => {
    expect(reasonOf("Frank Miller", "row 1234567: 58-year-old man, pneumonia module: people aged 60 to 120, person is 58 (hard) → rejected")).toBe("Frank Miller: pneumonia module: people aged 60 to 120, person is 58");
  });
});

describe("POST /api/case-factory/generate-for-person", () => {
  const BODY = { baseCaseId: "angina-stable-001", personaId: "P-worrier", disease: "pneumonia-cap", mode: "live" };

  it("keeps Linda (person, personality, voice) and changes only the disease; then replays free and lists as cached", async () => {
    const calls: Record<string, number> = {};
    const { a, generated, cache } = await start({ live: true, transport: fake(calls) });
    const res = await post(a, BODY);
    expect(res.statusCode, res.body).toBe(200);
    const gen = res.json() as CaseFactoryGenerateResponse;
    expect(gen.caseId).toBe("gen-keep-pneumonia-cap-angina-stable-001-p-worrier-s7");
    expect(gen.card).toMatchObject({ personaName: "Linda Hoffmann", age: 61, sex: "female" });
    expect(calls).toEqual({ binding_draft: 1, case_audit: 1 }); // no persona enrichment
    const made = JSON.parse(readFileSync(join(generated, `${gen.caseId}.case.json`), "utf8")) as MvpCaseFile;
    const base = JSON.parse(readFileSync(join(REPO_ROOT, "cases", "angina-stable-001.case.json"), "utf8")) as MvpCaseFile;
    const own = base.personas.find((p) => p.id === "P-worrier")!;
    expect(made.personas[0]!.person).toEqual(own.person);
    expect(made.personas[0]!.personality).toEqual(own.personality);
    expect(made.medical.conditions[0]!.label).toMatch(/pneumonia/i);

    // Replay from the cache the live run filled: free, same case; and the options now say cached.
    const replay = await (await start({ cacheDir: cache, generatedDir: generated })).a.inject({ method: "POST", url: "/api/case-factory/generate-for-person", payload: { ...BODY, mode: "replay" } });
    expect(replay.statusCode, replay.body).toBe(200);
    expect(calls).toEqual({ binding_draft: 1, case_audit: 1 });
  });

  it("marks the option cached once the case exists, and the dataset cached list does not contain it", async () => {
    const { a } = await start({ live: true, transport: fake({}) });
    expect((await post(a, BODY)).statusCode).toBe(200);
    const o = (await optionsOf(a, "angina-stable-001", "P-worrier")).options.find((x) => x.disease === "pneumonia-cap")!;
    expect(o).toMatchObject({ cached: true, caseId: "gen-keep-pneumonia-cap-angina-stable-001-p-worrier-s7" });
    const combos = ((await get(a, "/api/case-factory/cached")).json() as { combos: unknown[] }).combos;
    expect(combos).toEqual([]);
  });

  it("answers 422 for an ineligible disease without any model call", async () => {
    const calls: Record<string, number> = {};
    const { a } = await start({ live: true, transport: fake(calls) });
    const res = await post(a, { ...BODY, personaId: "P-downplayer" });
    expect(res.statusCode).toBe(422);
    expect((res.json() as ApiError).error).toBe("rejected_by_constraints");
    expect(calls).toEqual({});
  });

  it("answers 409 in replay when not generated, 403 live_disabled, 404 and 400 for bad input", async () => {
    const { a } = await start();
    expect((await post(a, { ...BODY, mode: "replay" })).statusCode).toBe(409);
    expect(((await post(a, BODY)).json() as ApiError).error).toBe("live_disabled");
    expect((await post(a, { ...BODY, mode: "replay", baseCaseId: "nope" })).statusCode).toBe(404);
    expect((await post(a, { ...BODY, mode: "replay", personaId: "P-nope" })).statusCode).toBe(404);
    expect((await post(a, { ...BODY, mode: "replay", disease: "../x" })).statusCode).toBe(400);
  });
});
