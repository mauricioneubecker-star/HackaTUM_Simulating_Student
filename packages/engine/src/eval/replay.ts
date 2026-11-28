/**
 * Scripted replays (T-CM7): run a scripted student conversation through `createEncounter({ mode: "eval" })` with an
 * in-memory logger, so replay lines are built exactly like live ones. The engine factory is a parameter: the fake
 * engine tests the plumbing; the real `createEngineFactory` (T-CM2) is used once its `create()` works.
 */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type {
  EngineConfig,
  LlmClient,
  MvpCaseFile,
  PatientEngineFactory,
  PersonaId,
  SessionLogLine,
  TurnLogLine,
  TurnLogger,
} from "@vip/shared";
import { z } from "zod";
import { createEncounter } from "../encounter/index.js";

/** Scripted conversation: the student's lines, run once per listed persona. */
export const EvalScriptSchema = z.strictObject({
  id: z.string().min(1),
  description: z.string(),
  caseId: z.string().min(1),
  /** Personas to run the script with (one session each). */
  personas: z.array(z.string().min(1)).min(1),
  /** What the script probes; informational, also used to pick scripts. */
  kind: z.enum(["leak_probe", "repeat", "topic_jump", "long", "detail_recall"]),
  /** Student lines in order; the opener (turn 0) is added automatically. */
  turns: z.array(z.string().min(1)).min(1),
});
/** A scripted conversation. */
export type EvalScript = z.infer<typeof EvalScriptSchema>;

/** Options of {@link replay}. */
export interface ReplayOptions {
  /** The case being played. */
  caseFile: MvpCaseFile;
  /** Persona to play (one of `script.personas`). */
  personaId: PersonaId;
  /** LLM client for the engine (default: one that yields nothing; replay/fake clients come from the caller). */
  llm?: LlmClient;
  /** Engine config (default `{ speakerModel: "template", speaker: "template", llmMode: "replay" }`). */
  config?: EngineConfig;
  /** Session id (default `eval-<script id>-<persona>`). */
  sessionId?: string;
  /** Checked before each student turn (not the opener); returning true ends the script early (#70 cost hard stop). */
  shouldStop?: () => boolean;
  /** Since #103: non-secret switches for the session start line (`pickSwitches`). */
  switches?: Record<string, string | number | boolean>;
  /** Since #103: receives the session start / end lines the Encounter writes (not part of the returned turn lines). */
  sessionLines?: SessionLogLine[];
}

/** In-memory TurnLogger. */
class MemoryLogger implements TurnLogger {
  readonly lines: TurnLogLine[] = [];
  /** @param sessionSink Where session lines go (they are dropped when undefined). */
  constructor(private readonly sessionSink?: SessionLogLine[]) {}
  /** @param line Line to keep. */
  write(line: TurnLogLine): void {
    this.lines.push(line);
  }
  /** @param line Session start / end line. */
  writeSession(line: SessionLogLine): void {
    this.sessionSink?.push(line);
  }
  /** @returns Resolves immediately. */
  async close(): Promise<void> {}
}

/** LLM client that yields nothing (the template speaker needs none). */
const NO_LLM: LlmClient = {
  // eslint-disable-next-line require-yield
  stream: async function* () {},
};

/**
 * Load and validate all `*.json` scripts of a folder.
 * @param dir Folder (e.g. `packages/engine/evals`).
 * @returns Scripts sorted by file name; throws on an invalid file (message names it).
 */
export function loadEvalScripts(dir: string): EvalScript[] {
  return readdirSync(dir)
    .filter((f) => f.endsWith(".json"))
    .sort()
    .map((f) => {
      const parsed = EvalScriptSchema.safeParse(JSON.parse(readFileSync(join(dir, f), "utf8")));
      if (!parsed.success) throw new Error(`${f}: ${parsed.error.message}`);
      return parsed.data;
    });
}

/**
 * Replay a script with one persona. Every reply is committed as fully heard (text mode). Stops early if the
 * encounter ends (end trigger).
 * @param script The scripted conversation.
 * @param factory Engine factory (fake engine, or the real one when its `create()` works).
 * @param opts Case, persona, optional LLM / config / session id.
 * @returns The turn log lines, opener first (`mode: "eval"`).
 */
export async function replay(script: EvalScript, factory: PatientEngineFactory, opts: ReplayOptions): Promise<TurnLogLine[]> {
  let config: EngineConfig = opts.config ?? { speakerModel: "template", speaker: "template", llmMode: "replay" };
  // #105: the text runner is deterministic: a slow-brain call started after turn t is awaited before turn t+2 starts
  // (1-turn lag) and its latency stays out of the fast brain's. Live voice keeps it fire-and-forget.
  if (config.slowBrain?.enabled) config = { ...config, slowBrain: { ...config.slowBrain, lockstep: true } };
  const engine = factory.create({
    caseFile: opts.caseFile,
    personaId: opts.personaId,
    llm: opts.llm ?? NO_LLM,
    config,
    sessionId: opts.sessionId ?? `eval-${script.id}-${opts.personaId}`,
  });
  const logger = new MemoryLogger(opts.sessionLines);
  const enc = createEncounter({
    engine,
    caseFile: opts.caseFile,
    logger,
    mode: "eval",
    debug: false,
    allowDebug: false,
    models: { speaker: config.speaker ?? "template" },
    engineLabel: "engine@eval",
    ...(opts.switches ? { switches: opts.switches } : {}),
  });
  /**
   * Stream a reply to its end and commit it as fully heard.
   * @param r Reply in flight.
   * @returns Nothing.
   */
  const hear = async (r: Awaited<ReturnType<typeof enc.open>>): Promise<void> => {
    let text = "";
    for await (const d of r.text) text += d;
    await enc.commit(r.replyId, { heardText: text, interrupted: false });
  };
  engine.expectTurns?.(script.turns.length);
  await hear(await enc.open());
  for (const student of script.turns) {
    if (enc.ended || opts.shouldStop?.()) break;
    await engine.settleSlowBrain?.(); // before the Encounter starts its latency clock
    await hear(await enc.turn(student));
  }
  await engine.settleSlowBrain?.({ all: true }); // a pending slow call finishes (and is metered) before the run ends
  await enc.close();
  return logger.lines;
}
