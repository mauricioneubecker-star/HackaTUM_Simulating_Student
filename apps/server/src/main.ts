/**
 * VIP HTTP server entry point (T-CM5). `npm run dev -w @vip/server` runs this file with tsx.
 * Reads `<repo root>/.env` (existing env vars win), builds the deps and listens on PORT (default 8787).
 */
import { join } from "node:path";
import { loadEnv } from "@vip/shared/loadEnv";
import {
  FileCaseRepository,
  createEngineFactory,
  createLlmClient,
  createUsageRecorder,
  createTurnLogger,
  findRepoRoot,
  loadEngineConfig,
} from "@vip/engine";
import { fakeEngineFactory } from "@vip/shared/testing";
import { loadServerConfig } from "./config.js";
import { buildServer, type ServerDeps } from "./server.js";

// Anchor on this file, not the cwd (`npm run -w` starts in apps/server). loadEngineConfig does not read env files itself.
const repoRoot = findRepoRoot(import.meta.dirname);
loadEnv(repoRoot); // .env.shared + .env, process env wins (#210)

/**
 * Case lab settings, loaded lazily so the spike is not imported without CASE_FACTORY=1.
 * @param root Repo root.
 * @returns `{ caseFactory }` or nothing.
 */
async function caseFactoryDeps(root: string): Promise<Pick<ServerDeps, "caseFactory">> {
  const { loadCaseFactoryOptions } = await import("./caseFactory.js");
  const caseFactory = loadCaseFactoryOptions(process.env, root);
  return caseFactory ? { caseFactory } : {};
}

/**
 * Build the deps, start listening and close cleanly on SIGINT/SIGTERM.
 * @returns Resolves once the server listens.
 */
async function main(): Promise<void> {
  const config = loadServerConfig(process.env);
  const engineConfig = loadEngineConfig(process.env, { repoRoot });
  const cases = new FileCaseRepository(engineConfig.casesDir);
  const deps: ServerDeps = {
    config,
    engineConfig,
    cases,
    engineFactory: config.engine === "real" ? createEngineFactory() : fakeEngineFactory,
    createLlm: (sessionId) =>
      createLlmClient(engineConfig, { apiKey: process.env.OPENAI_API_KEY, usage: createUsageRecorder({ source: "server", sessionId }) }),
    createTurnLogger,
    now: Date.now,
    logger: true,
    // Case lab (D-MN5): the module is only loaded with CASE_FACTORY=1.
    ...(process.env.CASE_FACTORY?.trim() === "1" ? await caseFactoryDeps(repoRoot) : {}),
  };
  const app = await buildServer(deps);

  const { cases: valid, errors } = await cases.list();
  for (const e of errors) app.log.warn({ file: e.file, issues: e.issues }, "invalid case file skipped");
  app.log.info({ engine: config.engine, cases: valid.length, voice: config.livekit !== undefined }, "config loaded");

  let closing = false;
  /**
   * Close the app once, then exit.
   * @param signal Signal name, for the log.
   */
  const shutdown = (signal: string): void => {
    if (closing) return;
    closing = true;
    app.log.info(`${signal}: closing`);
    app.close().then(
      () => process.exit(0),
      (err: unknown) => {
        app.log.error({ err }, "close failed");
        process.exit(1);
      },
    );
  };
  process.on("SIGINT", () => shutdown("SIGINT"));
  process.on("SIGTERM", () => shutdown("SIGTERM"));

  // Default host "localhost": Fastify binds every address localhost resolves to, the same lookup the Vite proxy
  // target http://localhost:8787 uses.
  await app.listen({ port: config.port });
}

main().catch((err: unknown) => {
  console.error(`[vip-server] ${err instanceof Error ? err.message : String(err)}`);
  process.exit(1);
});
