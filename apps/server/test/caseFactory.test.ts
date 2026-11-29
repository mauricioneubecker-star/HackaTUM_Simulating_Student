/** Case lab routes (#142, D-MN5): off by default, replay from the committed cache, no network, no paid call. */
import { copyFileSync, mkdtempSync, rmSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import type { FastifyInstance } from "fastify";
import type {
  ApiError,
  CaseFactoryCachedResponse,
  CaseFactoryDiseasesResponse,
  CaseFactoryExplainResponse,
  CaseFactoryGenerateResponse,
  CaseFactoryPersonasResponse,
  CaseFactoryPlayResponse,
  CaseSummary,
  HealthResponse,
} from "@vip/shared";
import { z } from "zod";
import { priceUsage } from "@vip/shared";
import { loadCaseFactoryOptions, type CaseFactoryOptions } from "../src/caseFactory.js";
import { BindingRejectedError } from "../../../spikes/case-factory/src/binding/draft.js";
import { DEFAULT_MODEL, type Transport } from "../../../spikes/case-factory/src/llm.js";
import type { StageContext, Stages } from "../../../spikes/case-factory/src/types.js";
import { buildServer } from "../src/server.js";
import { REPO_ROOT, testDeps } from "./helpers.js";

const LAB_ROUTES: [string, "GET" | "POST", object?][] = [
  ["/api/case-factory/diseases", "GET"],
  ["/api/case-factory/personas", "GET"],
  ["/api/case-factory/cached", "GET"],
  ["/api/case-factory/explain", "POST", { disease: "angina-stable", row: 0, seed: 7 }],
  ["/api/case-factory/generate", "POST", { disease: "angina-stable", row: 0, seed: 7, mode: "replay" }],
  ["/api/case-factory/play", "POST", { caseId: "gen-angina-stable-r0-s7" }],
];

/**
 * The committed replay cache predates #146/#147 (persona streams per (seed,row), names in code, behaviour from OCEAN,
 * persona-enrich@2): the cached calls no longer match, so tests that need a cache hit are skipped until a paid regenerate
 * is approved and committed. Set to false then.
 */
const REPLAY_CACHE_STALE = false;

let app: FastifyInstance | undefined;
let tmp: string | undefined;

afterEach(async () => {
  await app?.close();
  app = undefined;
  if (tmp) rmSync(tmp, { recursive: true, force: true });
  tmp = undefined;
});

/**
 * Write a copy of the committed dataset excerpt in which row 5 (the only row eligible for migraine since #206) is
 * replaced by row 0 (a man, out of the migraine module's scope), so no row is eligible for migraine.
 * @param dir Temp folder to write into.
 * @returns Path of the rows file.
 */
function rowsWithoutMigraineRow(dir: string): string {
  const file = JSON.parse(readFileSync(join(REPO_ROOT, "cases/sources/nemotron-personas-germany.rows.json"), "utf8")) as { rows: unknown[] };
  file.rows[5] = file.rows[0];
  const path = join(dir, "rows.json");
  writeFileSync(path, JSON.stringify(file));
  return path;
}

/**
 * Server with the Case lab on (generated cases go to a temp folder, never into the repo) or off.
 * @param on Whether the feature is enabled.
 * @param extra Overrides of the lab options.
 * @returns The app.
 */
async function start(on: boolean, extra: Partial<CaseFactoryOptions> = {}, env: Record<string, string> = { ALLOW_DEBUG: "true" }): Promise<FastifyInstance> {
  tmp = mkdtempSync(join(tmpdir(), "case-lab-"));
  const options = on ? { ...loadCaseFactoryOptions({ CASE_FACTORY: "1" }, REPO_ROOT)!, generatedDir: tmp, ...extra } : undefined;
  app = await buildServer({ ...testDeps({ env }).deps, ...(options ? { caseFactory: options } : {}) });
  return app;
}

/**
 * POST JSON.
 * @param a App.
 * @param url Path.
 * @param payload Body.
 * @returns The response.
 */
const post = (a: FastifyInstance, url: string, payload: object) => a.inject({ method: "POST", url, payload });

describe("Case lab is off by default", () => {
  it("answers 404 on every lab route and health has no caseFactory", async () => {
    const a = await start(false);
    for (const [url, method, payload] of LAB_ROUTES) {
      const res = await a.inject({ method, url, ...(payload ? { payload } : {}) });
      expect(res.statusCode, url).toBe(404);
      expect((res.json() as ApiError).error).toBe("not_found");
    }
    const health = (await a.inject({ method: "GET", url: "/api/health" })).json() as HealthResponse;
    expect("caseFactory" in health).toBe(false);
  });

  it("loadCaseFactoryOptions is undefined unless CASE_FACTORY=1", () => {
    expect(loadCaseFactoryOptions({}, REPO_ROOT)).toBeUndefined();
    expect(loadCaseFactoryOptions({ CASE_FACTORY: "0" }, REPO_ROOT)).toBeUndefined();
    const o = loadCaseFactoryOptions({ CASE_FACTORY: "1" }, REPO_ROOT)!;
    expect(o).toMatchObject({ live: false, maxUsd: 1 });
    expect(loadCaseFactoryOptions({ CASE_FACTORY: "1", CASE_FACTORY_LIVE: "1", CASE_FACTORY_MAX_USD: "0.4", CASE_FACTORY_MAX_USD_TOTAL: "5" }, REPO_ROOT)).toMatchObject({ live: true, maxUsd: 0.4, maxUsdTotal: 5 });
  });

  it("rejects a bad cap instead of silently using 1.0", () => {
    for (const bad of ["0", "-1", "abc", "NaN"]) {
      expect(() => loadCaseFactoryOptions({ CASE_FACTORY: "1", CASE_FACTORY_MAX_USD: bad }, REPO_ROOT), bad).toThrow(/CASE_FACTORY_MAX_USD/);
      expect(() => loadCaseFactoryOptions({ CASE_FACTORY: "1", CASE_FACTORY_MAX_USD_TOTAL: bad }, REPO_ROOT), bad).toThrow(/CASE_FACTORY_MAX_USD_TOTAL/);
    }
    expect(loadCaseFactoryOptions({ CASE_FACTORY: "1", CASE_FACTORY_MAX_USD: "" }, REPO_ROOT)).toMatchObject({ maxUsd: 1 });
  });

  it("is tutor-only on the server: no routes and no health flag without ALLOW_DEBUG", async () => {
    const a = await start(true, {}, { ALLOW_DEBUG: "false" });
    for (const [url, method, payload] of LAB_ROUTES) {
      expect((await a.inject({ method, url, ...(payload ? { payload } : {}) })).statusCode, url).toBe(404);
    }
    expect("caseFactory" in ((await a.inject({ method: "GET", url: "/api/health" })).json() as HealthResponse)).toBe(false);
  });
});

describe("Case lab routes (CASE_FACTORY=1)", () => {
  it("health says caseFactory and the case list is unchanged", async () => {
    const off = await start(false);
    const before = (await off.inject({ method: "GET", url: "/api/cases" })).json() as CaseSummary[];
    await off.close();
    const a = await start(true);
    expect(((await a.inject({ method: "GET", url: "/api/health" })).json() as HealthResponse).caseFactory).toBe(true);
    const after = (await a.inject({ method: "GET", url: "/api/cases" })).json() as CaseSummary[];
    expect(after).toEqual(before);
    expect(after.some((c) => c.caseId.startsWith("gen-"))).toBe(false);
  });

  it("lists migraine now that its couple-household row is eligible (#206)", async () => {
    const a = await start(true);
    const ids = ((await a.inject({ method: "GET", url: "/api/case-factory/diseases" })).json() as CaseFactoryDiseasesResponse).diseases.map((x) => x.id);
    expect(ids).toEqual(expect.arrayContaining(["angina-stable", "pneumonia-cap", "t2dm-newonset", "migraine-noaura"]));
  });

  it("hides diseases with no eligible persona row and no cached combo (#207, D-CM88)", async () => {
    tmp = mkdtempSync(join(tmpdir(), "case-lab-"));
    const options = { ...loadCaseFactoryOptions({ CASE_FACTORY: "1" }, REPO_ROOT)!, generatedDir: tmp, rowsPath: rowsWithoutMigraineRow(tmp) };
    app = await buildServer({ ...testDeps({ env: { ALLOW_DEBUG: "true" } }).deps, caseFactory: options });
    const ids = ((await app.inject({ method: "GET", url: "/api/case-factory/diseases" })).json() as CaseFactoryDiseasesResponse).diseases.map((x) => x.id);
    expect(ids).not.toContain("migraine-noaura");
    expect(ids).toEqual(expect.arrayContaining(["angina-stable", "pneumonia-cap", "t2dm-newonset"]));
  });

  it("keeps a disease with no eligible row when a combo of it is cached (#207)", async () => {
    tmp = mkdtempSync(join(tmpdir(), "case-lab-"));
    writeFileSync(join(tmp, "gen-migraine-noaura-r5-s7.case.json"), "{}");
    const options = { ...loadCaseFactoryOptions({ CASE_FACTORY: "1" }, REPO_ROOT)!, generatedDir: tmp, rowsPath: rowsWithoutMigraineRow(tmp) };
    app = await buildServer({ ...testDeps({ env: { ALLOW_DEBUG: "true" } }).deps, caseFactory: options });
    const ids = ((await app.inject({ method: "GET", url: "/api/case-factory/diseases" })).json() as CaseFactoryDiseasesResponse).diseases.map((x) => x.id);
    expect(ids).toContain("migraine-noaura");
  });

  it("lists the registry diseases and the dataset rows (demographics only)", async () => {
    const a = await start(true);
    const d = (await a.inject({ method: "GET", url: "/api/case-factory/diseases" })).json() as CaseFactoryDiseasesResponse;
    expect(d.diseases.map((x) => x.id)).toContain("angina-stable");
    expect(d.diseases[0]!.label).toMatch(/angina/);
    const p = (await a.inject({ method: "GET", url: "/api/case-factory/personas" })).json() as CaseFactoryPersonasResponse;
    expect(p.rows).toHaveLength(6);
    expect(p.rows[0]).toEqual({ index: 0, age: 58, sex: "male", occupation: "Warendisponent", place: "Warendorf, Nordrhein-Westfalen", household: "Paare mit Kind(ern)" });
    expect(Object.keys(p.rows[0]!).sort()).toEqual(["age", "household", "index", "occupation", "place", "sex"]);
  });

  it.skipIf(REPLAY_CACHE_STALE)("explains angina row 0 seed 7 from the cache (enriched) and row 4 without enrichment", async () => {
    const a = await start(true);
    const e = (await post(a, "/api/case-factory/explain", { disease: "angina-stable", row: 0, seed: 7 })).json() as CaseFactoryExplainResponse;
    expect(e).toMatchObject({ row: 0, accepted: true, enriched: true });
    expect(e.constraints.length).toBeGreaterThan(3);
    expect(e.constraints.every((c) => ["pass", "warn", "reject"].includes(c.status))).toBe(true);
    expect(e.text).toContain("Checks after persona enrichment");
    const e1 = (await post(a, "/api/case-factory/explain", { disease: "angina-stable", row: 4, seed: 99 })).json() as CaseFactoryExplainResponse;
    // Seed 99 was never enriched; the enrichment cache is per row and seed (rows 0-4 of seed 7 all are, #207).
    expect(e1).toMatchObject({ row: 4, accepted: true, enriched: false });
  });

  it("validates bodies: unknown disease, row out of range, bad seed", async () => {
    const a = await start(true);
    expect((await post(a, "/api/case-factory/explain", { disease: "no-such", row: 0, seed: 7 })).json()).toEqual({ error: "unknown_disease" });
    expect((await post(a, "/api/case-factory/explain", { disease: "angina-stable", row: 99, seed: 7 })).statusCode).toBe(400);
    expect((await post(a, "/api/case-factory/explain", { disease: "../x", row: 0, seed: 7 })).statusCode).toBe(400);
    expect((await post(a, "/api/case-factory/explain", { disease: "angina-stable", row: 0, seed: "x" })).statusCode).toBe(400);
  });

  it.skipIf(REPLAY_CACHE_STALE)("generates angina row 0 and 2 seed 7 (and the lying row 2 seed 1) in replay mode, then plays the case", async () => {
    const a = await start(true);
    for (const row of [0, 2]) {
      const res = await post(a, "/api/case-factory/generate", { disease: "angina-stable", row, seed: 7, mode: "replay" });
      expect(res.statusCode, res.body).toBe(200);
      const g = res.json() as CaseFactoryGenerateResponse;
      expect(g.caseId).toBe(`gen-angina-stable-r${row}-s7`);
      expect(g.mode).toBe("replay");
      expect(g.explain.accepted).toBe(true);
      expect(g.explain.enriched).toBe(true);
      expect(g.auditRounds.length).toBeGreaterThan(0);
      expect(g.auditRounds[0]).toMatchObject({ round: 0, findings: expect.any(Array), previous: expect.any(Array) });
      expect(Array.isArray(g.warnings)).toBe(true);
      expect(g.card.review).toBe("unreviewed");
      expect(g.card.opener.length).toBeGreaterThan(5);
      expect(g.card.ice).toHaveLength(3);
      expect(existsSync(join(tmp!, `${g.caseId}.case.json`))).toBe(true);
    }
    // row 2 seed 1 has the scripted lie; row 2 seed 7 no longer lies under behaviour-map@2 + lie-rule@2 (#163, D-CM74)
    const g2 = (await post(a, "/api/case-factory/generate", { disease: "angina-stable", row: 2, seed: 1, mode: "replay" })).json() as CaseFactoryGenerateResponse;
    expect(g2.caseId).toBe("gen-angina-stable-r2-s1");
    expect(g2.card.lie?.stated).toBeTruthy();
    const g7 = (await post(a, "/api/case-factory/generate", { disease: "angina-stable", row: 2, seed: 7, mode: "replay" })).json() as CaseFactoryGenerateResponse;
    expect(g7.card.lie).toBeUndefined();

    const play = (await post(a, "/api/case-factory/play", { caseId: "gen-angina-stable-r0-s7" })).json() as CaseFactoryPlayResponse;
    expect(play.caseId).toBe("gen-angina-stable-r0-s7");
    expect(play.personaIds).toEqual(["P-generated"]);
    expect(play.summary.personas[0]!.personaId).toBe("P-generated");

    // a normal text session starts with the generated case; the picker list stays the demo list
    const session = await post(a, "/api/sessions", { caseId: play.caseId, personaId: play.personaIds[0], mode: "text" });
    expect(session.statusCode).toBe(201);
    const list = (await a.inject({ method: "GET", url: "/api/cases" })).json() as CaseSummary[];
    expect(list.some((c) => c.caseId === play.caseId)).toBe(false);
  });

  it.skipIf(REPLAY_CACHE_STALE)("every generate on the long-lived server writes the same lock as the CLI (assembly hash included)", async () => {
    const a = await start(true);
    const committed = readFileSync(join(REPO_ROOT, "cases", "generated", "gen-angina-stable-r2-s7.lock.json"), "utf8");
    for (let i = 0; i < 2; i++) {
      // explain first, as the page does: it loads the assembly before generate (the bug recorded its hash only once)
      await post(a, "/api/case-factory/explain", { disease: "angina-stable", row: 2, seed: 7 });
      const res = await post(a, "/api/case-factory/generate", { disease: "angina-stable", row: 2, seed: 7, mode: "replay" });
      expect(res.statusCode, res.body).toBe(200);
      const lock = readFileSync(join(tmp!, "gen-angina-stable-r2-s7.lock.json"), "utf8");
      expect(lock).toContain("registry/diseases/angina-stable.assembly.json");
      expect(JSON.parse(lock)).toEqual(JSON.parse(committed));
    }
  });

  it("answers 409 for a combination that is not in the replay cache", async () => {
    const a = await start(true);
    const res = await post(a, "/api/case-factory/generate", { disease: "angina-stable", row: 1, seed: 99, mode: "replay" });
    expect(res.statusCode).toBe(409);
    const body = res.json() as ApiError;
    expect(body.error).toBe("not_in_replay_cache");
    expect(JSON.stringify(body.details)).toContain("not in the replay cache; live generation is off");
  });

  it("refuses live mode with 403 unless CASE_FACTORY_LIVE is set", async () => {
    const a = await start(true);
    const res = await post(a, "/api/case-factory/generate", { disease: "angina-stable", row: 1, seed: 7, mode: "live" });
    expect(res.statusCode).toBe(403);
    expect((res.json() as ApiError).error).toBe("live_disabled");
  });

  it("play: unknown, unsafe and missing ids", async () => {
    const a = await start(true);
    expect((await post(a, "/api/case-factory/play", { caseId: "gen-angina-stable-r0-s7" })).statusCode).toBe(404); // temp folder is empty
    expect((await post(a, "/api/case-factory/play", { caseId: "../../package" })).statusCode).toBe(404);
    expect((await post(a, "/api/case-factory/play", {})).statusCode).toBe(400);
  });
});

describe("GET /api/case-factory/cached", () => {
  it("lists the combinations found as gen-<disease>-r<row>-s<seed>.case.json, sorted, ignoring other files", async () => {
    const a = await start(true);
    for (const f of ["gen-angina-stable-r2-s7.case.json", "gen-angina-stable-r0-s7.case.json", "gen-angina-stable-r0-s7.lock.json", "notes.txt"]) writeFileSync(join(tmp!, f), "{}");
    const body = (await a.inject({ method: "GET", url: "/api/case-factory/cached" })).json() as CaseFactoryCachedResponse;
    expect(body.combos).toEqual([
      { disease: "angina-stable", row: 0, seed: 7, caseId: "gen-angina-stable-r0-s7" },
      { disease: "angina-stable", row: 2, seed: 7, caseId: "gen-angina-stable-r2-s7" },
    ]);
  });

  it("reports live: true only when CASE_FACTORY_LIVE allows paid generation (#208)", async () => {
    let a = await start(true, { live: false });
    expect(((await a.inject({ method: "GET", url: "/api/case-factory/cached" })).json() as CaseFactoryCachedResponse).live).toBeUndefined();
    await a.close();
    a = await start(true, { live: true });
    expect(((await a.inject({ method: "GET", url: "/api/case-factory/cached" })).json() as CaseFactoryCachedResponse).live).toBe(true);
  });

  it("is empty for an empty folder and the repo's committed cases include angina row 0 seed 7", async () => {
    const a = await start(true);
    expect(((await a.inject({ method: "GET", url: "/api/case-factory/cached" })).json() as CaseFactoryCachedResponse).combos).toEqual([]);
    const repo = loadCaseFactoryOptions({ CASE_FACTORY: "1" }, REPO_ROOT)!;
    await app!.close();
    app = await buildServer({ ...testDeps({ env: { ALLOW_DEBUG: "true" } }).deps, caseFactory: repo });
    const body = (await app.inject({ method: "GET", url: "/api/case-factory/cached" })).json() as CaseFactoryCachedResponse;
    expect(body.combos[0]).toMatchObject({ disease: "angina-stable", row: 0, seed: 7 });
  });
});

describe("Case lab live path (fake transport, free)", () => {
  const BODY = { disease: "angina-stable", row: 0, seed: 7, mode: "live" };
  const USAGE = { inputTokens: 100, cachedTokens: 0, outputTokens: 4000 };
  const CALL_USD = priceUsage({ model: DEFAULT_MODEL, ...USAGE });

  /**
   * Stages whose first step makes one paid call (distinct prompt, so never cached) and then fails like the spike does.
   * @param fail Error thrown after the call.
   * @returns Stages with only `disease` doing something.
   */
  const stagesThatSpend = (fail: () => Error): { stages: Stages; started: () => number } => {
    let n = 0;
    const stages = {
      disease: async (ctx: StageContext) => {
        await ctx.llm.call({ stage: "disease", promptVersion: "t", messages: [{ role: "user", content: `call ${++n}` }], schema: z.object({ ok: z.boolean() }), schemaName: "t", maxTokens: 4096 });
        throw fail();
      },
    } as unknown as Stages;
    return { stages, started: () => n };
  };
  const okTransport = (calls: { n: number }, delayMs = 0): Transport => async () => {
    calls.n++;
    await new Promise((r) => setTimeout(r, delayMs));
    return { content: '{"ok":true}', ...USAGE };
  };
  const ledgerTotal = (path: string): number => (JSON.parse(readFileSync(path, "utf8")) as { totalUsd: number }).totalUsd;

  let scratch: string | undefined;
  afterEach(() => {
    if (scratch) rmSync(scratch, { recursive: true, force: true });
    scratch = undefined;
  });

  /**
   * Live server with a cap that allows exactly one call (own temp ledger and cache, never the committed ones).
   * @param fail Stage error.
   * @param transport Fake transport.
   * @returns App and ledger path.
   */
  async function live(fail: () => Error, transport: Transport): Promise<{ a: FastifyInstance; ledgerPath: string }> {
    scratch = mkdtempSync(join(tmpdir(), "case-lab-live-"));
    const ledgerPath = join(scratch, "ledger.json");
    const { stages } = stagesThatSpend(fail);
    const a = await start(true, { live: true, maxUsd: CALL_USD * 1.5, stages, transport, ledgerPath, cacheDir: join(scratch, "cache"), usageDir: join(scratch, "usage") });
    return { a, ledgerPath };
  }

  it("keeps one process-wide cap: parallel and later live requests are refused once it is spent, the ledger never exceeds it", async () => {
    const calls = { n: 0 };
    const { a, ledgerPath } = await live(() => new BindingRejectedError([]), okTransport(calls, 20));
    const results = await Promise.all([1, 2, 3, 4].map(() => post(a, "/api/case-factory/generate", BODY)));
    expect(results.map((r) => r.statusCode).sort()).toEqual([402, 402, 402, 422]);
    expect(calls.n).toBe(1);
    expect(ledgerTotal(ledgerPath)).toBeLessThanOrEqual(CALL_USD * 1.5);
    expect((await post(a, "/api/case-factory/generate", BODY)).statusCode).toBe(402);
    expect(calls.n).toBe(1);
  });

  it("maps parse / binding / audit errors to 422 generation_failed and transport errors to 502", async () => {
    const { a } = await live(() => new BindingRejectedError([]), okTransport({ n: 0 }));
    const r = await post(a, "/api/case-factory/generate", BODY);
    expect(r.statusCode).toBe(422);
    expect((r.json() as ApiError).error).toBe("generation_failed");
    expect(JSON.stringify((r.json() as ApiError).details)).toContain("binding draft rejected");
    await a.close();

    const boom: Transport = async () => {
      throw new Error("connect ECONNRESET");
    };
    const { a: b } = await live(() => new Error("unused"), boom);
    const r2 = await post(b, "/api/case-factory/generate", BODY);
    expect(r2.statusCode).toBe(502);
    expect((r2.json() as ApiError).error).toBe("upstream_unavailable");
  });
});

describe("voice with a generated case (#168)", () => {
  it("creates a voice session for a gen- id: the agent loads it through the shared repository", async () => {
    tmp = mkdtempSync(join(tmpdir(), "case-lab-"));
    const options = { ...loadCaseFactoryOptions({ CASE_FACTORY: "1" }, REPO_ROOT)!, generatedDir: tmp };
    app = await buildServer({
      ...testDeps({ env: { ALLOW_DEBUG: "true" }, config: { livekit: { url: "wss://lk.example", apiKey: "devkey", apiSecret: "x".repeat(32) } } }).deps,
      caseFactory: options,
    });
    copyFileSync(join(REPO_ROOT, "cases", "generated", "gen-angina-stable-r0-s7.case.json"), join(tmp, "gen-angina-stable-r0-s7.case.json"));
    const res = await post(app, "/api/sessions", { caseId: "gen-angina-stable-r0-s7", personaId: "P-generated", mode: "voice" });
    expect(res.statusCode).toBe(201);
    expect((res.json() as { mode: string }).mode).toBe("voice");
    // An unknown gen- id is the normal unknown_case answer, not the old voice error.
    const missing = await post(app, "/api/sessions", { caseId: "gen-nope", personaId: "P-generated", mode: "voice" });
    expect((missing.json() as ApiError).error).not.toBe("voice_unsupported_for_generated_case");
  });
});
