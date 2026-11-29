/**
 * Case lab backend (#142, D-MN5): a thin `/api/case-factory/*` wrapper around the case-factory spike. This is the ONLY file
 * of `apps/server` that may import `spikes/case-factory/src/*`, and it is loaded (dynamic import in server.ts / main.ts)
 * only when the server env `CASE_FACTORY=1` is set; without it no route exists and no spike code is loaded.
 *
 * Replay (committed cache) is free and the default; `live` is paid and answers 403 `live_disabled` unless
 * `CASE_FACTORY_LIVE=1` (then `CASE_FACTORY_MAX_USD` caps this whole server process across all requests, default 1.0; live
 * generates run one at a time; the optional `CASE_FACTORY_MAX_USD_TOTAL` caps the spike's ledger across processes).
 * The routes exist only with `CASE_FACTORY=1` AND `ALLOW_DEBUG` (tutor-only is enforced here, not just in the UI; see server.ts).
 */
import { createHash } from "node:crypto";
import { mkdir, readFile, readdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import {
  PERSONALITY_PRESETS,
  buildScriptedStudent,
  clampOcean,
  createUsageRecorder,
  findRepoRoot,
  oceanTraitLines,
  readGeneratedCase,
  toCaseSummary,
  validateCase,
  withGeneratedCases,
  formatIssue,
} from "@vip/engine";
import type {
  CaseFactoryAuditRound,
  CaseFactoryCaseCard,
  CaseFactoryConstraint,
  CaseFactoryCachedCombo,
  CaseFactoryCachedResponse,
  CaseFactoryDiseasesResponse,
  CaseFactoryExplainResponse,
  CaseFactoryGenerateResponse,
  CaseFactoryPersonOption,
  CaseFactoryPersonOptionsResponse,
  CaseFactoryPersonasResponse,
  CaseFactoryPersonalityView,
  CaseFactoryPlayResponse,
  CaseFactoryVariantBasesResponse,
  CaseFactoryVariantResponse,
  CaseRepository,
  MvpCaseFile,
  MvpPersona,
  PersonaId,
  ScriptedStudent,
} from "@vip/shared";
import { createCachedLlm, openAiTransport, CacheMissError, BudgetExceededError, ResponseParseError, type CachedLlm, type Transport } from "../../../spikes/case-factory/src/llm.js";
import { AuditFailedError } from "../../../spikes/case-factory/src/audit/audit.js";
import { BindingRejectedError } from "../../../spikes/case-factory/src/binding/draft.js";
import { DEFAULT_LEDGER } from "../../../spikes/case-factory/src/cli.js";
import { lintsFor } from "../../../spikes/case-factory/src/lints.js";
import { defaultOutDir, explain, generate } from "../../../spikes/case-factory/src/pipeline.js";
import { authoredCaseId, authoredRow, type AuthoredPersonaInput } from "../../../spikes/case-factory/src/persona/authored.js";
import { DEFAULT_ROWS_PATH, loadRows, samplePersona } from "../../../spikes/case-factory/src/persona/sample.js";
import { createRealStages, slugOf, PersonaRejectedError } from "../../../spikes/case-factory/src/stages-real.js";
import { WriteRefusedError } from "../../../spikes/case-factory/src/writer.js";
import type { Stages, Verdict } from "../../../spikes/case-factory/src/types.js";
import { ApiHttpError } from "./errors.js";

/** Settings of the Case lab routes. */
export interface CaseFactoryOptions {
  /** `CASE_FACTORY_LIVE=1`: `mode: "live"` is allowed. */
  live: boolean;
  /** Spend cap of the whole server process in USD, summed over all requests (live only). */
  maxUsd: number;
  /** Optional cap on the ledger total across processes (live only). */
  maxUsdTotal?: number;
  /** Usage log directory for live calls (default: the recorder's `logs/usage/<day>`); tests point it at a temp dir. */
  usageDir?: string;
  /** Folder of generated cases (default `<repo>/cases/generated`). */
  generatedDir: string;
  /** Spend ledger of the spike (default: the spike's committed one). */
  ledgerPath?: string;
  /** Replay cache folder (default: the spike's). */
  cacheDir?: string;
  /** Registry folder with the disease modules (default: the spike's). */
  registryDir?: string;
  /** Dataset rows file (default: the committed excerpt). */
  rowsPath?: string;
  /** Stage implementations (tests may inject; default: the real ones). */
  stages?: Stages;
  /** Live LLM transport (tests only; default OpenAI). */
  transport?: Transport;
}

/**
 * Case lab settings from the server env.
 * @param env Process env.
 * @param repoRoot Repo root (default: found from this file).
 * @returns Options, or undefined when `CASE_FACTORY` is not `1` (the feature is off).
 */
export function loadCaseFactoryOptions(env: Record<string, string | undefined>, repoRoot = findRepoRoot(import.meta.dirname)): CaseFactoryOptions | undefined {
  if (env.CASE_FACTORY?.trim() !== "1") return undefined;
  const maxUsd = positiveUsd(env, "CASE_FACTORY_MAX_USD");
  const maxUsdTotal = positiveUsd(env, "CASE_FACTORY_MAX_USD_TOTAL");
  return {
    live: env.CASE_FACTORY_LIVE?.trim() === "1",
    maxUsd: maxUsd ?? 1.0,
    ...(maxUsdTotal !== undefined ? { maxUsdTotal } : {}),
    generatedDir: defaultOutDir(repoRoot),
  };
}

/**
 * A positive USD amount from the env.
 * @param env Process env.
 * @param name Variable name.
 * @returns The amount, or undefined when the variable is unset or empty.
 * @throws Error when it is set but not a number greater than 0 (never silently replaced by a default).
 */
function positiveUsd(env: Record<string, string | undefined>, name: string): number | undefined {
  const raw = env[name]?.trim();
  if (!raw) return undefined;
  const n = Number(raw);
  if (!Number.isFinite(n) || n <= 0) throw new Error(`${name}="${raw}" is invalid: expected a number greater than 0 (USD). Fix it or unset it.`);
  return n;
}

export { withGeneratedCases };

const ExplainSchema = z.object({
  disease: z.string().regex(/^[a-z0-9][a-z0-9-]*$/, "unsafe disease id"),
  row: z.number().int().min(0).nullish(),
  seed: z.number().int().min(0).max(2_147_483_647),
});
const GenerateSchema = ExplainSchema.extend({ mode: z.enum(["replay", "live"]) });
const PersonKeySchema = z.object({ caseId: z.string().min(1).max(200), personaId: z.string().min(1).max(200) });
const GenerateForPersonSchema = z.object({
  baseCaseId: z.string().min(1).max(200),
  personaId: z.string().min(1).max(200),
  disease: z.string().regex(/^[a-z0-9][a-z0-9-]*$/, "unsafe disease id"),
  mode: z.enum(["replay", "live"]),
  seed: z.number().int().min(0).max(2_147_483_647).default(7),
});
const ScriptQuerySchema = z.object({ caseId: z.string().min(1).max(200), personaId: z.string().min(1).max(200) });
const PlaySchema = z.object({ caseId: z.string().min(1).max(200) });
const OceanSchema = z.object({ O: z.number().finite(), C: z.number().finite(), E: z.number().finite(), A: z.number().finite(), N: z.number().finite() }).strict();
const STYLE_OPTIONS = ["neutral", "anxious", "distrustful", "impatient", "stoic_minimiser", "verbose", "withdrawn"] as const;
const VERBOSITY_OPTIONS = ["terse", "average", "chatty"] as const;
const DISCLOSURE_OPTIONS = ["open", "guarded", "minimising", "concealing"] as const;
const VariantSchema = z
  .object({
    caseId: z.string().min(1).max(200),
    personaId: z.string().min(1).max(100),
    preset: z.enum(["neutral", "overanxious", "distrustful", "stoic_minimiser", "chatty", "impatient", "withdrawn"]).optional(),
    ocean: OceanSchema.optional(),
    behaviour: z
      .object({
        style: z.enum(STYLE_OPTIONS),
        verbosity: z.enum(VERBOSITY_OPTIONS),
        disclosurePolicy: z.enum(DISCLOSURE_OPTIONS),
        rapportStart: z.number().finite(),
      })
      .partial()
      .strict()
      .optional(),
  })
  .strict();

/**
 * Personality of a persona as the designer shows it.
 * @param p Persona.
 * @returns Ocean (if any), behaviour and the salient trait lines.
 */
function personalityViewOf(p: MvpPersona): CaseFactoryPersonalityView {
  const { style, verbosity, disclosurePolicy, rapportStart } = p.personality.behaviour;
  return {
    ...(p.personality.ocean ? { ocean: { ...p.personality.ocean } } : {}),
    behaviour: { style, verbosity, disclosurePolicy, rapportStart },
    salient: oceanTraitLines(p.personality.ocean),
  };
}

/**
 * Validate a body.
 * @param schema Zod schema.
 * @param body Parsed request body.
 * @returns The parsed value.
 * @throws ApiHttpError 400 `invalid_body`.
 */
function parse<T>(schema: z.ZodType<T>, body: unknown): T {
  const r = schema.safeParse(body);
  if (!r.success) throw new ApiHttpError(400, "invalid_body", r.error.issues.map((i) => ({ path: i.path.join("."), message: i.message })));
  return r.data;
}

/**
 * Map the spike's verdict to the wire constraints.
 * @param v Verdict of `explain`.
 * @returns One entry per constraint result (the closing "accepted" line is `text`, not a constraint).
 */
function constraintsOf(v: Verdict): CaseFactoryConstraint[] {
  return v.findings.map((f) => ({
    id: f.id,
    status: f.passed ? "pass" : f.severity === "error" ? "reject" : "warn",
    message: f.message,
    ...(f.suggestion ? { suggestion: f.suggestion } : {}),
  }));
}

/**
 * Reader-friendly reason of a rejected constraint line of `explain` ("row 5: 58-year-old man, <label> module: people aged
 * 60 to 120, person is 58 (hard) → rejected"): the stand-in row and the verdict wording are dropped, the person's name leads.
 * @param name Person's name.
 * @param message Constraint message.
 * @returns e.g. "Frank Miller: community-acquired pneumonia module: people aged 60 to 120, person is 58".
 */
export function reasonOf(name: string, message: string): string {
  return `${name}: ${message.replace(/^row \d+: [^,]+, /, "").replace(/ \((hard|warn)\) → \w+$/, "")}`;
}

/**
 * Compact summary of a generated case for the result card.
 * @param c Validated case.
 * @returns The card.
 */
export function cardOf(c: MvpCaseFile): CaseFactoryCaseCard {
  const p = c.personas[0];
  if (!p) throw new Error("case has no persona");
  const lieOf = (u: unknown): CaseFactoryCaseCard["lie"] | undefined => {
    const x = u as { kind?: string; stated?: string; caughtWhen?: unknown[] } | undefined;
    return x?.kind === "lie" && typeof x.stated === "string" ? { stated: x.stated, caughtWhen: (x.caughtWhen ?? []).map(String) } : undefined;
  };
  const lie =
    Object.values(p.factOverrides ?? {}).map((o) => lieOf(o?.untruth)).find(Boolean) ??
    c.medical.facts.map((f) => lieOf(f.untruth)).find(Boolean);
  const occupation = (p.person as { occupation?: string }).occupation;
  return {
    personaName: p.person.name,
    age: p.person.age,
    sex: p.person.sex,
    ...(occupation ? { occupation } : {}),
    opener: p.opener,
    ice: p.ice.map((i) => ({ type: i.type, text: i.text })),
    ...(lie ? { lie } : {}),
    review: c.review,
  };
}

/**
 * Register the Case lab routes.
 * @param app Fastify app.
 * @param opts Settings.
 * @param cases Case repository for the personality designer (variants of authored or generated cases); without it those routes are not registered.
 * @returns Nothing.
 */
export function registerCaseFactory(app: FastifyInstance, opts: CaseFactoryOptions, cases?: CaseRepository): void {
  const stages = opts.stages ?? createRealStages({ ...(opts.registryDir ? { registryDir: opts.registryDir } : {}), ...(opts.rowsPath ? { rowsPath: opts.rowsPath } : {}) });
  const registryDir = opts.registryDir ?? join(import.meta.dirname, "..", "..", "..", "spikes", "case-factory", "registry", "diseases");
  const rowsPath = opts.rowsPath ?? DEFAULT_ROWS_PATH;

  // Live spend of this server process over all requests (the spike's own counter is per client, i.e. per request).
  let processSpent = 0;
  // Live generates run one at a time, so the spend check below and the spend itself cannot interleave.
  let liveQueue: Promise<unknown> = Promise.resolve();
  const transport: Transport = async (req) => {
    try {
      return await (opts.transport ?? (liveTransport ??= openAiTransport()))(req);
    } catch (e) {
      throw new TransportFailedError(e);
    }
  };
  let liveTransport: Transport | undefined;

  /**
   * Replay client (free: a cache miss is an error) or a live one capped by what is left of the process cap.
   * @param live Whether the request asked for live.
   * @returns Client, a flush function for the usage recorder and `settle`, which adds the client's spend to the process counter.
   */
  const clientFor = (live: boolean): { llm: CachedLlm; flush: () => Promise<void>; settle: () => void } => {
    if (!live) return { llm: createCachedLlm({ mode: "replay", ...(opts.cacheDir ? { cacheDir: opts.cacheDir } : {}) }), flush: async () => {}, settle: () => {} };
    const left = opts.maxUsd - processSpent;
    if (left <= 0) throw new BudgetExceededError(processSpent, 0, opts.maxUsd);
    const recorder = createUsageRecorder({ source: "server", runId: "case-factory-lab", ...(opts.usageDir ? { dir: opts.usageDir } : {}) });
    const llm = createCachedLlm({
      mode: "live",
      maxUsd: left,
      ledgerPath: opts.ledgerPath ?? DEFAULT_LEDGER,
      ...(opts.maxUsdTotal !== undefined ? { maxUsdTotal: opts.maxUsdTotal } : {}),
      ...(opts.cacheDir ? { cacheDir: opts.cacheDir } : {}),
      transport,
      recorder,
    });
    return { llm, flush: () => recorder.flush(), settle: () => void (processSpent += llm.spentUsd()) };
  };

  /**
   * Run `task` after all earlier live tasks have finished.
   * @param task The live generate.
   * @returns Its result.
   */
  const serialised = <T>(task: () => Promise<T>): Promise<T> => {
    const run = liveQueue.then(task, task);
    liveQueue = run.catch(() => undefined);
    return run;
  };

  /**
   * Resolve the dataset row ("seeded random" = the one the seed picks).
   * @param row Requested row or null.
   * @param seed Seed.
   * @returns Row index.
   */
  const resolveRow = (row: number | null | undefined, seed: number): number => {
    const rows = loadRows(rowsPath);
    if (row !== null && row !== undefined) {
      if (row >= rows.length) throw new ApiHttpError(400, "invalid_body", [{ path: "row", message: `row ${row} out of range (0..${rows.length - 1})` }]);
      return row;
    }
    return samplePersona(rows, seed).rowIndex;
  };

  /**
   * Check the disease slug exists in the registry.
   * @param disease Slug from the body.
   * @returns Nothing.
   * @throws ApiHttpError 400 `unknown_disease`.
   */
  const checkDisease = async (disease: string): Promise<void> => {
    const slugs = await diseaseSlugs(registryDir);
    if (!slugs.includes(slugOf(disease))) throw new ApiHttpError(400, "unknown_disease");
  };

  /**
   * Turn a spike failure into an API error.
   * @param e Thrown value.
   * @returns Never (rejects with the API error).
   */
  const fail = async (e: unknown): Promise<never> => {
    if (e instanceof ApiHttpError) throw e;
    if (e instanceof CacheMissError) throw new ApiHttpError(409, "not_in_replay_cache", { message: "This combination is not in the replay cache; live generation is off. " + (await cachedHint()) });
    if (e instanceof BudgetExceededError) throw new ApiHttpError(402, "budget_exceeded", { message: e.message });
    if (e instanceof PersonaRejectedError || e instanceof WriteRefusedError || e instanceof ResponseParseError || e instanceof BindingRejectedError || e instanceof AuditFailedError) {
      throw new ApiHttpError(422, "generation_failed", { message: e.message });
    }
    if (e instanceof TransportFailedError) throw new ApiHttpError(502, "upstream_unavailable", { message: e.message });
    if (e instanceof Error && e.message.startsWith("hard constraint failed")) throw new ApiHttpError(422, "rejected_by_constraints", { message: e.message });
    throw e;
  };

  /**
   * Hint for a replay-cache miss, built from the combinations that exist now.
   * @returns One sentence.
   */
  const cachedHint = async (): Promise<string> => {
    const combos = await cachedCombos(opts.generatedDir);
    return combos.length === 0 ? "No combination is cached yet." : `Pick a cached one: ${combos.map((c) => `${c.disease} row ${c.row} seed ${c.seed}`).join("; ")}.`;
  };

  /**
   * The explain result for a request.
   * @param llm Client.
   * @param disease Disease slug.
   * @param row Row index.
   * @param seed Seed.
   * @param st Stages (default: the dataset-row ones; the authored-person routes pass stages built from the person).
   * @returns The wire response.
   */
  const explainOf = async (llm: CachedLlm, disease: string, row: number, seed: number, st: Stages = stages): Promise<CaseFactoryExplainResponse> => {
    const r = await explain({ disease, row, seed, llm, stages: st });
    return { row, accepted: r.verdict.ok, enriched: r.enriched, constraints: constraintsOf(r.verdict), text: r.text };
  };

  /**
   * Whether a disease can produce a case now (D-CM88): a cached combo exists, or some dataset row passes the
   * existing explain check (replay only, free). An explain error keeps the disease visible.
   * @param id Disease slug.
   * @param cached Cached combos.
   * @returns True when the lab should offer the disease.
   */
  const isOffered = async (id: string, cached: CaseFactoryCachedCombo[]): Promise<boolean> => {
    if (cached.some((c) => slugOf(c.disease) === id)) return true;
    try {
      const llm = clientFor(false).llm;
      const verdicts = await Promise.all(loadRows(rowsPath).map((_, row) => explainOf(llm, id, row, 7)));
      return verdicts.some((v) => v.accepted);
    } catch {
      return true;
    }
  };

  app.get("/api/case-factory/diseases", async (): Promise<CaseFactoryDiseasesResponse> => {
    const cached = await cachedCombos(opts.generatedDir);
    const all = await Promise.all(
      (await diseaseSlugs(registryDir)).map(async (id) => {
        const m = JSON.parse(await readFile(join(registryDir, `${id}.module.json`), "utf8")) as { label?: string };
        return { id, label: m.label ?? id, offered: await isOffered(id, cached) };
      }),
    );
    return { diseases: all.filter((d) => d.offered).map(({ id, label }) => ({ id, label })) };
  });

  app.get("/api/case-factory/personas", async (): Promise<CaseFactoryPersonasResponse> => ({
    rows: loadRows(rowsPath).map((r, index) => ({
      index,
      age: r.age,
      sex: r.sex === "Weiblich" ? ("female" as const) : ("male" as const),
      occupation: r.occupation,
      place: `${r.kreis}, ${r.bundesland}`,
      household: r.household_type,
    })),
  }));

  app.get("/api/case-factory/cached", async (): Promise<CaseFactoryCachedResponse> => ({ combos: await cachedCombos(opts.generatedDir), ...(opts.live ? { live: true } : {}) }));

  app.post("/api/case-factory/explain", async (req): Promise<CaseFactoryExplainResponse> => {
    const body = parse(ExplainSchema, req.body);
    await checkDisease(body.disease);
    const row = resolveRow(body.row, body.seed);
    try {
      // Always replay: explain is free; the enrichment-dependent checks run only when cached.
      return await explainOf(clientFor(false).llm, body.disease, row, body.seed);
    } catch (e) {
      return await fail(e);
    }
  });

  /**
   * Generate one case (replay or live) with the given stages and shape the wire response. Live runs are serialised and
   * counted against the process cap; paid calls count even when the generate fails later.
   * @param mode Replay (free) or live (paid).
   * @param disease Disease slug.
   * @param row Dataset row, or the authored person's stand-in row.
   * @param seed Seed.
   * @param st Stages (dataset-row ones, or built from an authored person).
   * @param authored The authored persona for a keep-person run.
   * @returns The response.
   */
  const produce = (mode: "replay" | "live", disease: string, row: number, seed: number, st: Stages, authored?: AuthoredPersonaInput): Promise<CaseFactoryGenerateResponse> => {
    const run = async (): Promise<CaseFactoryGenerateResponse> => {
      let client: ReturnType<typeof clientFor> | undefined;
      try {
        client = clientFor(mode === "live");
        const { llm } = client;
        const r = await generateWith(llm, disease, row, seed, st, authored);
        const caseId = caseIdOf(r.casePath);
        const caseFile = await readGeneratedCase(opts.generatedDir, caseId);
        if (!caseFile) throw new ApiHttpError(500, "internal");
        const lock = JSON.parse(await readFile(r.lockPath, "utf8")) as { auditRounds?: CaseFactoryAuditRound[]; findings?: { message: string; severity?: string }[] };
        // Free: after a generate run the enrichment is cached, so the post-enrichment checks are included.
        const after = await explainOf(llm, disease, row, seed, st);
        const lockWarnings = (lock.findings ?? []).filter((f) => f.severity !== "error").map((f) => f.message);
        return {
          caseId,
          row,
          mode,
          explain: after,
          auditRounds: (lock.auditRounds ?? []).map((a) => ({ round: a.round, model: a.model, findings: a.findings, previous: a.previous })),
          warnings: [...new Set([...r.warnings, ...lockWarnings])],
          card: cardOf(caseFile),
        };
      } catch (e) {
        return await fail(e);
      } finally {
        client?.settle();
        await client?.flush();
      }
    };
    return mode === "live" ? serialised(run) : run();
  };

  app.post("/api/case-factory/generate", async (req): Promise<CaseFactoryGenerateResponse> => {
    const body = parse(GenerateSchema, req.body);
    if (body.mode === "live" && !opts.live) throw new ApiHttpError(403, "live_disabled");
    await checkDisease(body.disease);
    return produce(body.mode, body.disease, resolveRow(body.row, body.seed), body.seed, stages);
  });

  /**
   * Run the pipeline with the shared stages.
   * @param llm Client.
   * @param disease Disease slug.
   * @param row Row.
   * @param seed Seed.
   * @param st Stages.
   * @param authored Authored persona (keep-person runs only): its verbatim text is exempt from the B7 lint.
   * @returns Written paths and warnings.
   */
  async function generateWith(llm: CachedLlm, disease: string, row: number, seed: number, st: Stages, authored?: AuthoredPersonaInput): Promise<Awaited<ReturnType<typeof generate>>> {
    return generate({ disease, row, seed, llm, stages: st, outDir: opts.generatedDir, lints: lintsFor(authored) });
  }

  app.post("/api/case-factory/play", async (req): Promise<CaseFactoryPlayResponse> => {
    const { caseId } = parse(PlaySchema, req.body);
    const caseFile = await readGeneratedCase(opts.generatedDir, caseId);
    if (!caseFile) throw new ApiHttpError(404, "unknown_case");
    return { caseId: caseFile.caseId, personaIds: caseFile.personas.map((p) => p.id), summary: toCaseSummary(caseFile) };
  });

  if (!cases) return;

  /**
   * An authored person (#208, D-CM93): found in the case repository (or the generated folder), as pipeline input.
   * @param baseCaseId Case the person was authored in.
   * @param personaId Persona id.
   * @returns The person and the stages built from it.
   * @throws ApiHttpError 404 `unknown_case` / `unknown_persona`.
   */
  const authoredOf = async (baseCaseId: string, personaId: string): Promise<{ input: AuthoredPersonaInput; stages: Stages; row: number }> => {
    const caseFile = (await cases.get(baseCaseId)) ?? (await readGeneratedCase(opts.generatedDir, baseCaseId));
    if (!caseFile) throw new ApiHttpError(404, "unknown_case");
    const persona = caseFile.personas.find((p) => p.id === personaId);
    if (!persona) throw new ApiHttpError(404, "unknown_persona");
    const input: AuthoredPersonaInput = { baseCaseId: caseFile.caseId, persona };
    return {
      input,
      row: authoredRow(input),
      stages: createRealStages({ ...(opts.registryDir ? { registryDir: opts.registryDir } : {}), authored: input }),
    };
  };

  /** #208: per disease, whether this authored person is eligible (module constraints, free, no LLM) and whether a case is already generated. */
  app.get("/api/case-factory/person-options", async (req): Promise<CaseFactoryPersonOptionsResponse> => {
    const { caseId, personaId } = parse(PersonKeySchema, req.query);
    const { input, stages: st, row } = await authoredOf(caseId, personaId);
    const llm = clientFor(false).llm;
    const options: CaseFactoryPersonOption[] = await Promise.all(
      (await diseaseSlugs(registryDir)).map(async (id): Promise<CaseFactoryPersonOption> => {
        const m = JSON.parse(await readFile(join(registryDir, `${id}.module.json`), "utf8")) as { label?: string };
        const label = m.label ?? id;
        const done = authoredCaseId(input, id, 7);
        const cached = (await readGeneratedCase(opts.generatedDir, done)) !== undefined;
        try {
          const v = await explainOf(llm, id, row, 7, st);
          const reasons = v.constraints.filter((c) => c.status === "reject").map((c) => reasonOf(input.persona.person.name, c.message));
          return { disease: id, label, eligible: v.accepted, reasons, cached, ...(cached ? { caseId: done } : {}) };
        } catch {
          // An explain that cannot run is not a verdict: keep the disease selectable and let generate report the error.
          return { disease: id, label, eligible: true, reasons: [], cached, ...(cached ? { caseId: done } : {}) };
        }
      }),
    );
    return { caseId: input.baseCaseId, personaId: input.persona.id, options };
  });

  /** #208: the same authored person with another disease: person, personality and voice stay, only the disease part is new. */
  app.post("/api/case-factory/generate-for-person", async (req): Promise<CaseFactoryGenerateResponse> => {
    const body = parse(GenerateForPersonSchema, req.body);
    if (body.mode === "live" && !opts.live) throw new ApiHttpError(403, "live_disabled");
    await checkDisease(body.disease);
    const { input, stages: st, row } = await authoredOf(body.baseCaseId, body.personaId);
    return produce(body.mode, body.disease, row, body.seed, st, input);
  });

  app.get("/api/case-factory/variant-bases", async (): Promise<CaseFactoryVariantBasesResponse> => {
    const { cases: list } = await cases.list();
    return {
      presets: PERSONALITY_PRESETS,
      options: { style: [...STYLE_OPTIONS], verbosity: [...VERBOSITY_OPTIONS], disclosurePolicy: [...DISCLOSURE_OPTIONS] },
      bases: list.map((c) => ({
        caseId: c.caseId,
        setting: c.medical.scenario.setting,
        personas: c.personas.map((p) => ({ personaId: p.id, name: p.person.name, age: p.person.age, sex: p.person.sex, personality: personalityViewOf(p) })),
      })),
    };
  });

  /** #205: the scripted student for an authored, generated or variant case; tutor only like every lab route. */
  app.get("/api/case-factory/script", async (req): Promise<ScriptedStudent> => {
    const { caseId, personaId } = parse(ScriptQuerySchema, req.query);
    const caseFile = (await cases.get(caseId)) ?? (await readGeneratedCase(opts.generatedDir, caseId));
    if (!caseFile) throw new ApiHttpError(404, "unknown_case");
    if (!caseFile.personas.some((p) => p.id === personaId)) throw new ApiHttpError(404, "unknown_persona");
    return buildScriptedStudent(caseFile, personaId as PersonaId);
  });

  app.post("/api/case-factory/variant", async (req): Promise<CaseFactoryVariantResponse> => {
    const body = parse(VariantSchema, req.body);
    const base = await cases.get(body.caseId);
    if (!base) throw new ApiHttpError(404, "unknown_case");
    const persona = base.personas.find((p) => p.id === body.personaId);
    if (!persona) throw new ApiHttpError(404, "unknown_persona");

    const copy = structuredClone(persona) as MvpPersona;
    const pers = copy.personality as MvpPersona["personality"] & { oceanSource?: string; preset?: string };
    if (body.preset) {
      const preset = PERSONALITY_PRESETS[body.preset];
      pers.behaviour = { ...pers.behaviour, ...preset.behaviour };
      pers.ocean = { ...preset.ocean };
      if ("oceanSource" in pers) pers.oceanSource = "preset";
      pers.preset = body.preset;
    }
    if (body.ocean) {
      pers.ocean = clampOcean(body.ocean);
      if ("oceanSource" in pers) pers.oceanSource = "sliders";
      delete pers.preset;
    }
    if (body.behaviour) {
      const b = body.behaviour;
      pers.behaviour = {
        ...pers.behaviour,
        ...(b.style ? { style: b.style } : {}),
        ...(b.verbosity ? { verbosity: b.verbosity } : {}),
        ...(b.disclosurePolicy ? { disclosurePolicy: b.disclosurePolicy } : {}),
        ...(b.rapportStart !== undefined ? { rapportStart: Math.round(Math.min(1, Math.max(0, b.rapportStart)) * 100) / 100 } : {}),
      };
    }
    if (pers.ocean) pers.ocean = clampOcean(pers.ocean);

    // Same settings give the same id (the hash covers the persona and the resulting personality), so a repeat is a rewrite.
    const hash = createHash("sha1").update(JSON.stringify([copy.id, pers.ocean ?? null, pers.behaviour])).digest("hex").slice(0, 8);
    const caseId = `gen-var-${base.caseId}-${hash}`;
    const variant = { ...structuredClone(base), caseId, review: "unreviewed" as const, provenance: { source: "case-factory" as const, llmDrafted: false, generator: "case-lab-variant" }, personas: [copy] };
    const checked = validateCase(variant);
    if (!checked.ok) throw new ApiHttpError(422, "variant_invalid", { message: checked.errors.map(formatIssue).join("; ") });
    await mkdir(opts.generatedDir, { recursive: true });
    await writeFile(join(opts.generatedDir, `${caseId}.case.json`), `${JSON.stringify(variant, null, 2)}\n`);
    return {
      caseId,
      baseCaseId: base.caseId,
      personaIds: [copy.id],
      summary: toCaseSummary(checked.caseFile),
      personality: personalityViewOf(checked.caseFile.personas[0]),
    };
  });
}

/** The live transport threw (network, auth, rate limit, server error): mapped to 502. */
class TransportFailedError extends Error {
  constructor(cause: unknown) {
    super(`The model provider call failed: ${cause instanceof Error ? cause.message : String(cause)}`);
    this.name = "TransportFailedError";
  }
}

/**
 * Registry slugs (modules that have a `<slug>.module.json`).
 * @param dir Registry folder.
 * @returns Sorted slugs.
 */
async function diseaseSlugs(dir: string): Promise<string[]> {
  const files = await readdir(dir).catch(() => [] as string[]);
  return files.filter((f) => f.endsWith(".module.json")).map((f) => f.slice(0, -".module.json".length)).sort();
}

/**
 * Combinations the replay cache can generate: the committed `gen-<disease>-r<row>-s<seed>.case.json` files.
 * @param dir Generated-cases folder.
 * @returns Combos sorted by disease, row, seed.
 */
async function cachedCombos(dir: string): Promise<CaseFactoryCachedCombo[]> {
  const files = await readdir(dir).catch(() => [] as string[]);
  const combos: CaseFactoryCachedCombo[] = [];
  for (const f of files) {
    const m = /^(gen-(.+)-r(\d+)-s(\d+))\.case\.json$/.exec(f);
    if (m) combos.push({ disease: m[2]!, row: Number(m[3]), seed: Number(m[4]), caseId: m[1]! });
  }
  return combos.sort((a, b) => a.disease.localeCompare(b.disease) || a.row - b.row || a.seed - b.seed);
}

/**
 * Case id from the written path.
 * @param casePath Path of `<id>.case.json`.
 * @returns The id.
 */
function caseIdOf(casePath: string): string {
  const name = casePath.split(/[\\/]/).pop() ?? "";
  return name.slice(0, -".case.json".length);
}
