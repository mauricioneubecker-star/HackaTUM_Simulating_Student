/** Case lab personality designer routes (#203): variants of authored cases, written to a temp folder, no network. */
import { mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import type { FastifyInstance } from "fastify";
import type { CaseFactoryPlayResponse, CaseFactoryVariantBasesResponse, CaseFactoryVariantResponse, ScriptedStudent } from "@vip/shared";
import { loadCaseFactoryOptions } from "../src/caseFactory.js";
import { buildServer } from "../src/server.js";
import { REPO_ROOT, testDeps } from "./helpers.js";

let app: FastifyInstance | undefined;
let tmp: string | undefined;

afterEach(async () => {
  await app?.close();
  app = undefined;
  if (tmp) rmSync(tmp, { recursive: true, force: true });
  tmp = undefined;
});

/**
 * Server with the lab on and a temp generated folder.
 * @returns The app.
 */
async function start(): Promise<FastifyInstance> {
  tmp = mkdtempSync(join(tmpdir(), "case-var-"));
  const options = { ...loadCaseFactoryOptions({ CASE_FACTORY: "1" }, REPO_ROOT)!, generatedDir: tmp };
  app = await buildServer({ ...testDeps({ env: { ALLOW_DEBUG: "true" } }).deps, caseFactory: options });
  return app;
}

const post = (a: FastifyInstance, payload: object) => a.inject({ method: "POST", url: "/api/case-factory/variant", payload });

describe("GET /api/case-factory/variant-bases", () => {
  it("lists authored cases with each persona's personality", async () => {
    const a = await start();
    const body = (await a.inject({ method: "GET", url: "/api/case-factory/variant-bases" })).json() as CaseFactoryVariantBasesResponse;
    const angina = body.bases.find((b) => b.caseId === "angina-stable-001")!;
    expect(angina.personas.length).toBeGreaterThan(0);
    const p = angina.personas[0]!;
    expect(p.personality.behaviour.style).toBeTruthy();
    expect(Array.isArray(p.personality.salient)).toBe(true);
  });
});

describe("POST /api/case-factory/variant", () => {
  it("writes a one-persona variant with the preset applied, and it plays", async () => {
    const a = await start();
    const bases = (await a.inject({ method: "GET", url: "/api/case-factory/variant-bases" })).json() as CaseFactoryVariantBasesResponse;
    const personaId = bases.bases.find((b) => b.caseId === "angina-stable-001")!.personas[1]?.personaId ?? bases.bases[0]!.personas[0]!.personaId;
    const res = await post(a, { caseId: "angina-stable-001", personaId, preset: "distrustful" });
    expect(res.statusCode).toBe(200);
    const v = res.json() as CaseFactoryVariantResponse;
    expect(v.caseId).toMatch(/^gen-var-angina-stable-001-[0-9a-f]{8}$/);
    expect(v.baseCaseId).toBe("angina-stable-001");
    expect(v.personaIds).toEqual([personaId]);
    expect(v.personality.behaviour.style).toBe("distrustful");
    expect(v.personality.behaviour.disclosurePolicy).toBe("guarded");
    expect(v.personality.salient.length).toBeGreaterThan(0);
    const file = JSON.parse(readFileSync(join(tmp!, `${v.caseId}.case.json`), "utf8")) as { personas: { id: string; personality: { ocean: { A: number } } }[]; provenance: { source: string; llmDrafted: boolean } };
    expect(file.personas).toHaveLength(1);
    expect(file.personas[0]!.personality.ocean.A).toBe(25);
    expect(file.provenance).toMatchObject({ source: "case-factory", llmDrafted: false });
    // The case is playable through the normal session route.
    const play = (await a.inject({ method: "POST", url: "/api/case-factory/play", payload: { caseId: v.caseId } })).json() as CaseFactoryPlayResponse;
    expect(play.personaIds).toEqual([personaId]);
    expect((await a.inject({ method: "POST", url: "/api/sessions", payload: { caseId: v.caseId, personaId, mode: "text" } })).statusCode).toBe(201);
  });

  it("is idempotent for the same settings and differs for other ones", async () => {
    const a = await start();
    const personaId = ((await a.inject({ method: "GET", url: "/api/case-factory/variant-bases" })).json() as CaseFactoryVariantBasesResponse).bases[0]!.personas[0]!.personaId;
    const caseId = ((await a.inject({ method: "GET", url: "/api/case-factory/variant-bases" })).json() as CaseFactoryVariantBasesResponse).bases[0]!.caseId;
    const one = (await post(a, { caseId, personaId, preset: "chatty" })).json() as CaseFactoryVariantResponse;
    const two = (await post(a, { caseId, personaId, preset: "chatty" })).json() as CaseFactoryVariantResponse;
    const three = (await post(a, { caseId, personaId, preset: "chatty", behaviour: { rapportStart: 0.1 } })).json() as CaseFactoryVariantResponse;
    expect(two.caseId).toBe(one.caseId);
    expect(three.caseId).not.toBe(one.caseId);
    expect(readdirSync(tmp!).sort()).toEqual([`${one.caseId}.case.json`, `${three.caseId}.case.json`].sort());
  });

  it("applies explicit ocean and behaviour over the preset and clamps to 20-80 / 0-1", async () => {
    const a = await start();
    const b = ((await a.inject({ method: "GET", url: "/api/case-factory/variant-bases" })).json() as CaseFactoryVariantBasesResponse).bases[0]!;
    const personaId = b.personas[0]!.personaId;
    const v = (await post(a, { caseId: b.caseId, personaId, preset: "chatty", ocean: { O: 5, C: 100, E: 50, A: 33, N: 80 }, behaviour: { verbosity: "terse", rapportStart: 7 } })).json() as CaseFactoryVariantResponse;
    expect(v.personality.ocean).toEqual({ O: 20, C: 80, E: 50, A: 33, N: 80 });
    expect(v.personality.behaviour).toMatchObject({ style: "verbose", verbosity: "terse", rapportStart: 1 });
  });

  it("answers 404 for an unknown case or persona, 400 for a bad body", async () => {
    const a = await start();
    const b = ((await a.inject({ method: "GET", url: "/api/case-factory/variant-bases" })).json() as CaseFactoryVariantBasesResponse).bases[0]!;
    expect((await post(a, { caseId: "nope-001", personaId: "P-x" })).statusCode).toBe(404);
    const res = await post(a, { caseId: b.caseId, personaId: "P-nobody" });
    expect(res.statusCode).toBe(404);
    expect((res.json() as { error: string }).error).toBe("unknown_persona");
    expect((await post(a, { caseId: b.caseId, personaId: b.personas[0]!.personaId, preset: "grumpy" })).statusCode).toBe(400);
    expect((await post(a, { caseId: b.caseId, personaId: b.personas[0]!.personaId, ocean: { O: 50 } })).statusCode).toBe(400);
    expect((await post(a, { caseId: "../x", personaId: "P" })).statusCode).toBe(404);
  });
});

describe("GET /api/case-factory/script (#205)", () => {
  const get = (a: FastifyInstance, q: string) => a.inject({ method: "GET", url: `/api/case-factory/script?${q}` });

  it("returns a script for an authored case and persona, ending on the closing line", async () => {
    const a = await start();
    const res = await get(a, "caseId=migraine-noaura-001&personaId=P-overthinker");
    expect(res.statusCode).toBe(200);
    const s = res.json() as ScriptedStudent;
    expect(s.caseId).toBe("migraine-noaura-001");
    expect(s.personaId).toBe("P-overthinker");
    expect(s.lines.length).toBeGreaterThanOrEqual(10);
    expect(s.lines[0]!.purpose).toBe("free release");
    expect(s.lines.at(-1)!.text).toMatch(/that's all/);
  });

  it("returns a script for a freshly written variant (generated folder)", async () => {
    const a = await start();
    const v = (await post(a, { caseId: "migraine-noaura-001", personaId: "P-pragmatic", preset: "distrustful" }).then((r) => r.json())) as CaseFactoryVariantResponse;
    const res = await get(a, `caseId=${v.caseId}&personaId=P-pragmatic`);
    expect(res.statusCode).toBe(200);
    expect((res.json() as ScriptedStudent).caseId).toBe(v.caseId);
  });

  it("404 for an unknown case or persona, 400 without query", async () => {
    const a = await start();
    expect((await get(a, "caseId=nope&personaId=P-x")).statusCode).toBe(404);
    const r = await get(a, "caseId=migraine-noaura-001&personaId=P-nope");
    expect(r.statusCode).toBe(404);
    expect((r.json() as { error: string }).error).toBe("unknown_persona");
    expect((await get(a, "")).statusCode).toBe(400);
  });
});
