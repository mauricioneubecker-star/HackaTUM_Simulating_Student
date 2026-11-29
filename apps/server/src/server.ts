/** Fastify app for the VIP HTTP API (T-CM5): CORS, SSE, ApiError bodies for every error, routes, session expiry. */
import cors from "@fastify/cors";
import { fastifySSE } from "@fastify/sse";
import Fastify, { type FastifyInstance } from "fastify";
import type { CaseRepository, CreateTurnLogger, EngineEnvConfig, LlmClient, PatientEngineFactory } from "@vip/shared";
import type { CaseFactoryOptions } from "./caseFactory.js";
import type { ServerConfig } from "./config.js";
import { ApiHttpError, toApiError } from "./errors.js";
import { registerRoutes } from "./routes.js";
import { SessionStore } from "./sessions.js";

/** Default idle time after which a session expires. */
export const DEFAULT_IDLE_MS = 30 * 60_000;

/** How often idle sessions are swept. */
const SWEEP_INTERVAL_MS = 60_000;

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
  createLlm: (sessionId?: string) => LlmClient;
  /** createTurnLogger from @vip/engine; tests pass an in-memory one. */
  createTurnLogger: CreateTurnLogger;
  /** Clock in epoch ms; shared with the Encounter so turn timings use one clock. */
  now: () => number;
  /** Idle time after which a session expires; default 30 min. */
  idleMs?: number;
  /**
   * Case lab settings (#142, D-MN5); set only with server env CASE_FACTORY=1 and honoured only when `engineConfig.allowDebug` (ALLOW_DEBUG) is on. Present: `caseFactory.ts` is loaded, its routes
   * exist, `cases.get` also finds generated cases (`list` unchanged) and /api/health says `caseFactory: true`.
   */
  caseFactory?: CaseFactoryOptions;
  /** Fastify logger (main: true, tests: false). */
  logger?: boolean;
}

/**
 * Build the app: CORS for `config.webOrigin`, @fastify/sse, the error and not-found handlers, the routes, the idle
 * sweep timer (unref'd) and an onClose hook that stops the timer and closes every session (flushes the turn logs).
 * Does not call `ready()` or `listen()`, so callers (tests) can still add hooks or routes.
 * @param deps Server dependencies.
 * @returns The Fastify instance.
 */
export async function buildServer(givenDeps: ServerDeps): Promise<FastifyInstance> {
  let given = givenDeps;
  // The only place that loads the case-factory spike: off unless CASE_FACTORY=1 (D-MN5).
  // Tutor-only is enforced here: the lab also needs ALLOW_DEBUG (a plain `CASE_FACTORY=1` with debug off exposes nothing).
  if (given.caseFactory && !given.engineConfig.allowDebug) given = { ...given, caseFactory: undefined };
  let deps = given;
  const lab = given.caseFactory ? await import("./caseFactory.js") : undefined;
  if (lab && given.caseFactory) deps = { ...given, cases: lab.withGeneratedCases(given.cases, given.caseFactory.generatedDir) };
  const app = Fastify({ logger: deps.logger ?? false });
  // An array origin reflects only an exact match; other origins get no allow-origin header.
  await app.register(cors, { origin: [deps.config.webOrigin] });
  await app.register(fastifySSE);

  app.setErrorHandler((err, req, reply) => {
    const { status, body } = toApiError(err);
    if (status >= 500) req.log.error({ err }, "request failed");
    return reply.status(status).send(body);
  });
  app.setNotFoundHandler((_req, reply) => {
    const { status, body } = toApiError(new ApiHttpError(404, "not_found"));
    return reply.status(status).send(body);
  });

  const sessions = new SessionStore({
    now: deps.now,
    idleMs: deps.idleMs ?? DEFAULT_IDLE_MS,
    onError: (id, err) => app.log.error({ err, sessionId: id }, "closing session failed"),
  });
  registerRoutes(app, deps, sessions);
  if (lab && deps.caseFactory) lab.registerCaseFactory(app, deps.caseFactory, deps.cases);

  const timer = setInterval(() => {
    sessions.sweep().then(
      (ids) => {
        if (ids.length > 0) app.log.info({ sessionIds: ids }, "idle sessions expired");
      },
      (err: unknown) => app.log.error({ err }, "session sweep failed"),
    );
  }, SWEEP_INTERVAL_MS);
  timer.unref();
  app.addHook("onClose", async () => {
    clearInterval(timer);
    await sessions.closeAll();
  });

  return app;
}
