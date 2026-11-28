/**
 * Test helpers for @vip/server: dependency bundle with the fake engine, read-only repo cases and an in-memory turn log;
 * a gated fake engine, SSE parsing and JWT decoding.
 */
import { FileCaseRepository, findRepoRoot, loadEngineConfig } from "@vip/engine";
import type {
  CreateTurnLogger,
  LlmClient,
  OrderLogLine,
  PatientEngine,
  PatientEngineFactory,
  TextTurnEvent,
  TurnLogLine,
} from "@vip/shared";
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
  /** Order lines written so far (#77), keyed by session id. */
  readonly orders = new Map<string, OrderLogLine[]>();
  /** Session ids whose logger was closed. */
  readonly closed = new Set<string>();

  /** `CreateTurnLogger` that writes into this instance. */
  readonly create: CreateTurnLogger = ({ sessionId }) => ({
    write: (line) => {
      const list = this.lines.get(sessionId) ?? [];
      list.push(line);
      this.lines.set(sessionId, list);
    },
    writeOrder: (line) => {
      const list = this.orders.get(sessionId) ?? [];
      list.push(line);
      this.orders.set(sessionId, list);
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

/** Promise with an external resolver. */
interface Deferred {
  promise: Promise<void>;
  resolve: () => void;
}

/**
 * Create a promise with an external resolver.
 * @returns The promise and its resolve function.
 */
function deferred(): Deferred {
  let resolve!: () => void;
  const promise = new Promise<void>((r) => (resolve = r));
  return { promise, resolve };
}

/** Fake-engine factory whose `open` / `respond` wait on a gate (see gatedFactory). */
export interface GatedFactory {
  factory: PatientEngineFactory;
  /** Resolves once an engine call is waiting at the closed gate. */
  entered(): Promise<void>;
  /** Open the gate: waiting and later calls go through. */
  release(): void;
  /** Close the gate again for the next calls. */
  arm(): void;
}

/**
 * Fake engine whose `open` and `respond` wait at a gate until `release()`, so a turn can be held in flight
 * (409 turn_in_flight, end while busy). The gate starts closed.
 * @returns The factory and its gate controls.
 */
export function gatedFactory(): GatedFactory {
  let gate = deferred();
  let entered = deferred();
  /**
   * Signal arrival at the gate, then wait for it to open.
   * @returns Resolves when the gate is open.
   */
  const pass = async (): Promise<void> => {
    entered.resolve();
    await gate.promise;
  };
  const factory: PatientEngineFactory = {
    create(opts) {
      const engine = fakeEngineFactory.create(opts);
      const gated: PatientEngine = {
        sessionId: engine.sessionId,
        caseId: engine.caseId,
        personaId: engine.personaId,
        profile: engine.profile,
        open: async (signal) => {
          await pass();
          return engine.open(signal);
        },
        respond: async (text, o) => {
          await pass();
          return engine.respond(text, o);
        },
        commit: (replyId, spoken) => engine.commit(replyId, spoken),
        snapshot: () => engine.snapshot(),
      };
      return gated;
    },
  };
  return {
    factory,
    entered: () => entered.promise,
    release: () => gate.resolve(),
    arm: () => {
      gate = deferred();
      entered = deferred();
    },
  };
}

/**
 * Parse an SSE body into its JSON events (one per `data:` line).
 * @param body Raw text/event-stream body.
 * @returns The events in order.
 */
export function parseSse(body: string): TextTurnEvent[] {
  return body
    .split("\n")
    .filter((line) => line.startsWith("data: "))
    .map((line) => JSON.parse(line.slice("data: ".length)) as TextTurnEvent);
}

/**
 * Type label of an event: `state:<event.type>` for state events, else the event type.
 * @param e Text turn event.
 * @returns The label.
 */
export function label(e: TextTurnEvent): string {
  return e.type === "state" ? `state:${e.event.type}` : e.type;
}

/**
 * Collapse runs of `patient_delta` into one `patient_delta+` (the fake streams words, the fixtures sentences).
 * @param events Text turn events.
 * @returns Event labels with delta runs collapsed.
 */
export function collapse(events: TextTurnEvent[]): string[] {
  const out: string[] = [];
  for (const e of events) {
    const l = e.type === "patient_delta" ? "patient_delta+" : label(e);
    if (l === "patient_delta+" && out.at(-1) === l) continue;
    out.push(l);
  }
  return out;
}

/**
 * Decode a JWT payload without verifying it.
 * @param jwt Token.
 * @returns The payload object.
 */
export function jwtPayload(jwt: string): Record<string, any> {
  return JSON.parse(Buffer.from(jwt.split(".")[1] ?? "", "base64url").toString("utf8")) as Record<string, any>;
}
