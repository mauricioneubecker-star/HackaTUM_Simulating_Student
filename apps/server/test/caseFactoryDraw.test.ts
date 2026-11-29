/** Generate patient routes (#219, T-CM115): catalog and the free, deterministic draw. No LLM transport is ever called. */
import { copyFileSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { FastifyInstance } from "fastify";
import type { CaseFactoryCatalogResponse, CaseFactoryDrawResponse, CaseFactoryPlayResponse, CaseFactoryRecipeRequest } from "@vip/shared";
import { selectAppearance } from "@vip/engine";
import { loadCaseFactoryOptions, occupationLabel, type CaseFactoryOptions } from "../src/caseFactory.js";
import { loadRows, samplePersona } from "../../../spikes/case-factory/src/persona/sample.js";
import type { Transport } from "../../../spikes/case-factory/src/llm.js";
import { buildServer } from "../src/server.js";
import { REPO_ROOT, testDeps } from "./helpers.js";

let app: FastifyInstance | undefined;
let tmp: string | undefined;
const transport = vi.fn<Transport>(async () => {
  throw new Error("the draw must never call the LLM transport");
});

afterEach(async () => {
  await app?.close();
  app = undefined;
  if (tmp) rmSync(tmp, { recursive: true, force: true });
  tmp = undefined;
  transport.mockClear();
});

/**
 * Server with the Case lab on; generated cases go to a temp folder; the transport is a spy that throws.
 * @param extra Overrides of the lab options.
 * @returns The app.
 */
async function start(extra: Partial<CaseFactoryOptions> = {}): Promise<FastifyInstance> {
  tmp = mkdtempSync(join(tmpdir(), "case-draw-test-"));
  const options = { ...loadCaseFactoryOptions({ CASE_FACTORY: "1" }, REPO_ROOT)!, generatedDir: tmp, transport, ...extra };
  app = await buildServer({ ...testDeps({ env: { ALLOW_DEBUG: "true" } }).deps, caseFactory: options });
  return app;
}

/**
 * POST /draw.
 * @param a App.
 * @param body Recipe request.
 * @returns The raw response.
 */
const draw = (a: FastifyInstance, body: object) => a.inject({ method: "POST", url: "/api/case-factory/draw", payload: body });

/**
 * POST /draw expecting 200.
 * @param a App.
 * @param body Recipe request.
 * @returns The parsed response.
 */
async function drawOk(a: FastifyInstance, body: CaseFactoryRecipeRequest): Promise<CaseFactoryDrawResponse> {
  const res = await draw(a, body);
  expect(res.statusCode, res.body).toBe(200);
  return res.json() as CaseFactoryDrawResponse;
}

describe("GET /api/case-factory/catalog", () => {
  it("lists diseases, row facets, named personas with their personality, presets, budget and recent", async () => {
    const a = await start({ maxUsd: 1 });
    const c = (await a.inject({ method: "GET", url: "/api/case-factory/catalog" })).json() as CaseFactoryCatalogResponse;
    expect(c.rowCount).toBe(loadRows().length);
    expect(c.diseases.length).toBeGreaterThan(0);
    expect(c.rowFacets.sexes.length).toBeGreaterThan(0);
    expect(c.namedPersonas.length).toBeGreaterThan(0);
    expect(c.namedPersonas[0]!.personality.behaviour.style).toBeTruthy();
    expect(Object.keys(c.presets)).toContain("overanxious");
    expect(c.options.style.length).toBeGreaterThan(0);
    expect(c.live).toBe(false);
    expect(c.budget).toEqual({ capUsd: 1, spentUsd: 0, remainingUsd: 1 });
    expect(c.recent).toEqual([]);
  });
});

describe("POST /api/case-factory/draw", () => {
  it("is deterministic and free: the same request gives the same recipe, and no transport call happens", async () => {
    const a = await start({ live: true });
    const first = await drawOk(a, { seed: 11 });
    expect(await drawOk(a, { seed: 11 })).toEqual(first);
    expect(first.recipe.seed).toBe(11);
    expect(first.recipe.code).toContain("11");
    expect(transport).not.toHaveBeenCalled();
  });

  it("a plain seed with a disease picks the row of the plain generate route and finds the committed combination (cached)", async () => {
    const a = await start();
    const d = await drawOk(a, { seed: 7, disease: "angina-stable" });
    const row = samplePersona(loadRows(), 7).rowIndex;
    expect(d.recipe.person).toEqual({ kind: "row", row });
    expect(d.caseId).toBe(`gen-angina-stable-r${row}-s7`);
    expect(d.explain.accepted).toBe(true);
    expect(d.availability).toBe("cached");
    expect(d.personality.ocean).toEqual(samplePersona(loadRows(), 7).ocean);
    expect(d.personality.salient.length).toBeGreaterThan(0);
  });

  it("resamples rows the disease rejects and lists them as attempts", async () => {
    const a = await start();
    // A seed whose first pick is a person under 60, whom the pneumonia module rejects.
    const seed = [...Array(60).keys()].find((n) => loadRows()[samplePersona(loadRows(), n).rowIndex]!.age < 60)!;
    const d = await drawOk(a, { seed, disease: "pneumonia-cap" });
    expect(d.explain.accepted).toBe(true);
    expect(d.attempts.length).toBeGreaterThan(0);
    for (const t of d.attempts) expect(t.reasons.length).toBeGreaterThan(0);
    expect(d.attempts.map((t) => t.row)).not.toContain((d.recipe.person as { row: number }).row);
  });

  it("a pinned row that the disease rejects is reported, not resampled", async () => {
    const a = await start();
    const young = loadRows().findIndex((r) => r.age < 60);
    const d = await drawOk(a, { seed: 7, disease: "pneumonia-cap", person: { kind: "row", row: young } });
    expect(d.availability).toBe("rejected");
    expect(d.recipe.person).toEqual({ kind: "row", row: young });
    expect(d.explain.accepted).toBe(false);
  });

  it("respects a person filter", async () => {
    const a = await start();
    const d = await drawOk(a, { seed: 3, disease: "angina-stable", person: { kind: "filter", sex: "female" } });
    expect(d.person.sex).toBe("female");
    const none = await draw(a, { seed: 3, person: { kind: "filter", ageMin: 200 } });
    expect(none.statusCode).toBe(400);
  });

  it("a preset pin is shown before generation, enters the case id, and is never in the replay cache (live_disabled)", async () => {
    const a = await start();
    const plain = await drawOk(a, { seed: 7, disease: "angina-stable" });
    const d = await drawOk(a, { seed: 7, disease: "angina-stable", personality: { kind: "preset", preset: "overanxious" } });
    const cat = (await a.inject({ method: "GET", url: "/api/case-factory/catalog" })).json() as CaseFactoryCatalogResponse;
    expect(d.personality.ocean).toEqual(cat.presets.overanxious.ocean);
    expect(d.personality.behaviour).toEqual(cat.presets.overanxious.behaviour);
    expect(d.caseId).toMatch(new RegExp(`^${plain.caseId}-o[0-9a-f]{8}$`));
    expect(d.availability).toBe("live_disabled");
  });

  it("a custom OCEAN pin is clamped and derives its behaviour; a persona pin copies OCEAN and behaviour", async () => {
    const a = await start();
    const o = await drawOk(a, { seed: 7, disease: "angina-stable", personality: { kind: "ocean", ocean: { O: 5, C: 50, E: 50, A: 50, N: 99 } } });
    expect(o.personality.ocean).toEqual({ O: 20, C: 50, E: 50, A: 50, N: 80 });
    const cat = (await a.inject({ method: "GET", url: "/api/case-factory/catalog" })).json() as CaseFactoryCatalogResponse;
    const p = cat.namedPersonas[0]!;
    const l = await drawOk(a, { seed: 7, disease: "angina-stable", personality: { kind: "persona", caseId: p.caseId, personaId: p.personaId } });
    expect(l.personality.ocean).toEqual(p.personality.ocean);
    expect(l.personality.behaviour).toEqual(p.personality.behaviour);
    expect(l.recipe.person.kind).toBe("row");
  });

  it("availability: live with an estimate when live generation is on, budget_exceeded when the cap is too low", async () => {
    const pin = { kind: "preset", preset: "withdrawn" } as const;
    const a = await start({ live: true, maxUsd: 1 });
    const d = await drawOk(a, { seed: 7, disease: "angina-stable", personality: pin });
    expect(d.availability).toBe("live");
    expect(d.estimateUsd).toBeGreaterThan(0);
    await app!.close();
    const b = await start({ live: true, maxUsd: 0.001 });
    expect((await drawOk(b, { seed: 7, disease: "angina-stable", personality: pin })).availability).toBe("budget_exceeded");
    expect(transport).not.toHaveBeenCalled();
  });

  it("keeps a named person whole and refuses a personality pin on top", async () => {
    const a = await start();
    const cat = (await a.inject({ method: "GET", url: "/api/case-factory/catalog" })).json() as CaseFactoryCatalogResponse;
    const p = cat.namedPersonas[0]!;
    const d = await drawOk(a, { seed: 7, person: { kind: "keep", caseId: p.caseId, personaId: p.personaId } });
    expect(d.person.kind).toBe("keep");
    expect(d.person.name).toBe(p.name);
    expect(d.personality.behaviour).toEqual(p.personality.behaviour);
    expect(d.caseId).toContain("gen-keep-");
    const bad = await draw(a, { seed: 7, person: { kind: "keep", caseId: p.caseId, personaId: p.personaId }, personality: { kind: "preset", preset: "chatty" } });
    expect(bad.statusCode).toBe(400);
  });

  it("answers 400 for an unknown disease and 404 for an unknown persona", async () => {
    const a = await start();
    expect((await draw(a, { seed: 1, disease: "nope-disease" })).statusCode).toBe(400);
    expect((await draw(a, { seed: 1, disease: "angina-stable", personality: { kind: "persona", caseId: "nope", personaId: "P-x" } })).statusCode).toBe(404);
    expect((await draw(a, { seed: -1 })).statusCode).toBe(400);
  });
});

describe("POST /api/case-factory/generate with a personality pin (#219)", () => {
  it("a pinned personality is not in the replay cache and never falls back to the post-hoc variant route (409, no files)", async () => {
    const a = await start();
    const res = await a.inject({ method: "POST", url: "/api/case-factory/generate", payload: { disease: "angina-stable", row: 0, seed: 7, mode: "replay", personality: { kind: "preset", preset: "chatty" } } });
    expect(res.statusCode).toBe(409);
    expect((res.json() as { error: string }).error).toBe("not_in_replay_cache");
    expect(transport).not.toHaveBeenCalled();
  });
});

describe("POST /api/case-factory/play returns the real personality (#219, finding 5)", () => {
  it("a generated case's play answer carries its persona's OCEAN and behaviour", async () => {
    const a = await start();
    copyFileSync(join(REPO_ROOT, "cases", "generated", "gen-angina-stable-r0-s7.case.json"), join(tmp!, "gen-angina-stable-r0-s7.case.json"));
    const res = await a.inject({ method: "POST", url: "/api/case-factory/play", payload: { caseId: "gen-angina-stable-r0-s7" } });
    expect(res.statusCode).toBe(200);
    const play = res.json() as CaseFactoryPlayResponse;
    const view = play.personalities?.[play.personaIds[0]!];
    const committed = JSON.parse(readFileSync(join(REPO_ROOT, "cases", "generated", "gen-angina-stable-r0-s7.case.json"), "utf8")).personas[0].personality;
    expect(view?.ocean).toEqual(committed.ocean);
    expect(view?.behaviour).toEqual({ style: committed.behaviour.style, verbosity: committed.behaviour.verbosity, disclosurePolicy: committed.behaviour.disclosurePolicy, rapportStart: committed.behaviour.rapportStart });
    expect(view?.salient.length).toBeGreaterThanOrEqual(0);
  });
});

describe("no German dataset value in the draw (#219 polish)", () => {
  it("a retired row (dataset occupation \"Nicht zutreffend\") is described as retired, in English", async () => {
    const a = await start();
    const retired = loadRows().findIndex((r) => r.employment_status === "Ruhestand");
    const res = await draw(a, { seed: 7, disease: "angina-stable", person: { kind: "row", row: retired } });
    expect(res.statusCode).toBe(200);
    expect((res.json() as CaseFactoryDrawResponse).person.occupation).toBe("retired");
    expect(res.body).not.toContain("Nicht zutreffend");
    expect(res.body).not.toContain("Nordrhein");
  });

  it("a mapped occupation gets its English label; an unmapped one falls back to the English employment status, never the raw term", () => {
    const base = { occupation: "Warendisponent", employment_status: "Erwerbstätig" };
    expect(occupationLabel(base)).toMatch(/^goods dispatcher/);
    expect(occupationLabel({ occupation: "Zahnarzthelferin", employment_status: "Erwerbstätig" })).toBe("employed");
    expect(occupationLabel({ occupation: "Auszubildende", employment_status: "In Ausbildung" })).toBe("in training");
    expect(occupationLabel({ occupation: "Irgendwas", employment_status: "Unbekannt" })).toBe("occupation not recorded");
  });
});

describe("the draw and the recent list carry the look (#219 polish)", () => {
  it("a dataset person gets the look the written case would get, with a neutral portrait path and no provider or style names", async () => {
    const a = await start();
    const res = await draw(a, { seed: 7, disease: "angina-stable" });
    const d = res.json() as CaseFactoryDrawResponse;
    expect(d.appearance).toBeDefined();
    if (d.appearance!.quality !== "fallback") expect(d.appearance!.portrait).toMatch(/^looks\/look-[fm]-\d+s-\d+\.webp$/);
    expect(res.body).not.toMatch(/avatarId|providers|personas\/P-/i);
    // Same inputs, same look; and it is what the engine's selector gives for that row (seed row:<uuid>).
    expect((await drawOk(a, { seed: 7, disease: "angina-stable" })).appearance).toEqual(d.appearance);
    const row = loadRows()[(d.recipe.person as { row: number }).row]!;
    expect(selectAppearance({ age: row.age, sex: row.sex === "Weiblich" ? "female" : "male", employmentStatus: row.employment_status as never }, `row:${row.uuid}`).look.lookId).toBe(d.appearance!.lookId);
  });

  it("a kept person carries the look the authored case resolves, and a recent case carries its look", async () => {
    const a = await start();
    const cat = (await a.inject({ method: "GET", url: "/api/case-factory/catalog" })).json() as CaseFactoryCatalogResponse;
    const p = cat.namedPersonas[0]!;
    const kept = await drawOk(a, { seed: 7, person: { kind: "keep", caseId: p.caseId, personaId: p.personaId } });
    expect(kept.appearance?.lookId).toBeTruthy();
    copyFileSync(join(REPO_ROOT, "cases", "generated", "gen-angina-stable-r0-s7.case.json"), join(tmp!, "gen-angina-stable-r0-s7.case.json"));
    const after = (await a.inject({ method: "GET", url: "/api/case-factory/catalog" })).json() as CaseFactoryCatalogResponse;
    expect(after.recent[0]!.appearance).toBeDefined();
    expect(JSON.stringify(after.recent)).not.toMatch(/avatarId|providers|[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i);
  });
});
