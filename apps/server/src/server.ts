/** Fastify app for the VIP HTTP API (T-CM5): CORS, ApiError bodies for every error, case picker routes. */
import cors from "@fastify/cors";
import Fastify, { type FastifyInstance } from "fastify";
import { toCaseSummary } from "@vip/engine";
import type {
  CaseRepository,
  CaseSummary,
  CreateTurnLogger,
  EngineEnvConfig,
  HealthResponse,
  LlmClient,
  PatientEngineFactory,
} from "@vip/shared";
import type { ServerConfig } from "./config.js";
import { ApiHttpError, toApiError } from "./errors.js";

/** Everything the server needs; main.ts builds the real bundle, tests a fake one. */
export interface ServerDeps {
  config: ServerConfig;
  /** loadEngineConfig(process.env, { repoRoot }); holds allowDebug, casesDir and logDir. */
  engineConfig: EngineEnvConfig;
  /** new FileCaseRepository(engineConfig.casesDir). */
  cases: CaseRepository;
  /** fake: fakeEngineFactory (@vip/shared/testing); real: createEngineFactory(). */
  engineFactory: PatientEngineFactory;
  /** One LLM client per session, like the agent. */
  createLlm: () => LlmClient;
  /** createTurnLogger from @vip/engine; tests pass an in-memory one. */
  createTurnLogger: CreateTurnLogger;
  /** Clock in epoch ms; shared with the Encounter so turn timings use one clock. */
  now: () => number;
  /** Idle time after which a session expires; default 30 min. */
  idleMs?: number;
  /** Fastify logger (main: true, tests: false). */
  logger?: boolean;
}

/**
 * Build the app: CORS for `config.webOrigin`, the error and not-found handlers, and the routes.
 * Does not call `ready()` or `listen()`, so callers (tests) can still add hooks or routes.
 * @param deps Server dependencies.
 * @returns The Fastify instance.
 */
export async function buildServer(deps: ServerDeps): Promise<FastifyInstance> {
  const app = Fastify({ logger: deps.logger ?? false });
  // An array origin reflects only an exact match; other origins get no allow-origin header.
  await app.register(cors, { origin: [deps.config.webOrigin] });

  app.setErrorHandler((err, req, reply) => {
    const { status, body } = toApiError(err);
    if (status >= 500) req.log.error({ err }, "request failed");
    return reply.status(status).send(body);
  });
  app.setNotFoundHandler((_req, reply) => {
    const { status, body } = toApiError(new ApiHttpError(404, "not_found"));
    return reply.status(status).send(body);
  });

  app.get("/api/health", async (): Promise<HealthResponse> => ({
    ok: true,
    engine: deps.config.engine,
    voice: deps.config.livekit !== undefined,
    debugAllowed: deps.engineConfig.allowDebug,
  }));

  app.get("/api/cases", async (): Promise<CaseSummary[]> => (await deps.cases.list()).cases.map(toCaseSummary));

  return app;
}
