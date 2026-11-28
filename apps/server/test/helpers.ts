/** Test helpers for @vip/server: dependency bundle with the fake engine, read-only repo cases and an in-memory turn log. */
import { FileCaseRepository, findRepoRoot, loadEngineConfig } from "@vip/engine";
import type { CreateTurnLogger, LlmClient, TurnLogLine } from "@vip/shared";
import { fakeEngineFactory } from "@vip/shared/testing";
import type { ServerConfig } from "../src/config.js";
import type { ServerDeps } from "../src/server.js";

/** Repo root of this checkout (the repo's `cases/` folder is read, never written). */
export const REPO_ROOT = findRepoRoot(import.meta.dirname);

/** Fixed test clock (epoch ms). */
export const FIXED_NOW = 1_764_000_000_000;

/** Turn log that keeps every line in memory, per session id. */
export class MemoryLogger {
  /** Lines written so far, keyed by session id. */
  readonly lines = new Map<string, TurnLogLine[]>();
  /** Session ids whose logger was closed. */
  readonly closed = new Set<string>();

  /** `CreateTurnLogger` that writes into this instance. */
  readonly create: CreateTurnLogger = ({ sessionId }) => ({
    write: (line) => {
      const list = this.lines.get(sessionId) ?? [];
      list.push(line);
      this.lines.set(sessionId, list);
    },
    close: async () => {
      this.closed.add(sessionId);
    },
  });
}

/** LLM client that yields nothing and never touches the network. */
const SILENT_LLM: LlmClient = {
  // eslint-disable-next-line require-yield
  stream: async function* () {
    // no items
  },
};

/**
 * Build ServerDeps for tests: fake engine, the repo's case files, in-memory log, fixed clock, no Fastify logger.
 * @param over Overrides: `env` feeds loadEngineConfig (e.g. ALLOW_DEBUG), `config` is merged into the server config,
 *   any other key replaces that dependency.
 * @returns Deps plus the MemoryLogger behind `createTurnLogger`.
 */
export function testDeps(
  over: { env?: Record<string, string | undefined>; config?: Partial<ServerConfig> } & Partial<Omit<ServerDeps, "config">> = {},
): { deps: ServerDeps; log: MemoryLogger } {
  const { env = {}, config = {}, ...rest } = over;
  const engineConfig = loadEngineConfig(env, { repoRoot: REPO_ROOT });
  const log = new MemoryLogger();
  const deps: ServerDeps = {
    config: { engine: "fake", port: 0, webOrigin: "http://localhost:5173", livekit: undefined, ...config },
    engineConfig,
    cases: new FileCaseRepository(engineConfig.casesDir),
    engineFactory: fakeEngineFactory,
    createLlm: () => SILENT_LLM,
    createTurnLogger: log.create,
    now: () => FIXED_NOW,
    logger: false,
    ...rest,
  };
  return { deps, log };
}
