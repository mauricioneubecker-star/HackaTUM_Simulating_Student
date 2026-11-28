/**
 * `npm run chat -w @vip/engine -- --case angina-stable-001 --persona P-downplayer [--debug]` (T-CM2 S1.5, brief §4.6).
 * Text chat with the real engine through the Encounter (`mode: "cli"`): it writes the turn log
 * (`${VIP_LOG_DIR}/<date>/<sessionId>.jsonl`) and prints `turn_debug` while debug is on. Free by default
 * (`SPEAKER=template`, `LLM_MODE=replay`, `DIRECTOR=rules`); a config that makes paid calls (`LLM_MODE=live` with
 * `SPEAKER=llm` or `DIRECTOR=llm`) refuses to start without `--live` (human's yes first).
 */
import { randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { pathToFileURL } from "node:url";
import type { Encounter, EngineEnvConfig, PatientEngine } from "@vip/shared";
import { FileCaseRepository } from "../cases/repository.js";
import { createEncounter } from "../encounter/index.js";
import { findRepoRoot, loadEngineConfig } from "../engine/config.js";
import { createEngineFactory, type EngineDepsOverrides } from "../engine/factory.js";
import { createLlmClient } from "../engine/llmClient.js";
import { createTurnLogger } from "../log/turnLogger.js";
import { CHAT_USAGE, paidRunReason, parseChatArgs, runChat, type ChatArgs } from "./chatCore.js";

/** A ready chat session. */
export interface ChatSession {
  encounter: Encounter;
  engine: PatientEngine;
  config: EngineEnvConfig;
  /** Patient display name. */
  name: string;
  sessionId: string;
}

/**
 * Build engine, logger and Encounter for one chat (the same setup every caller uses).
 * @param args Parsed command line.
 * @param opts Environment, repo root, optional dependency overrides (tests).
 * @returns The session; throws for an unknown case or persona, and for a paid config without `--live`.
 */
export async function createChatSession(
  args: ChatArgs,
  opts: { env: Record<string, string | undefined>; repoRoot: string; deps?: EngineDepsOverrides },
): Promise<ChatSession> {
  const base = loadEngineConfig(opts.env, { repoRoot: opts.repoRoot });
  const config: EngineEnvConfig = {
    ...base,
    ...(args.speaker ? { speaker: args.speaker } : {}),
    ...(args.llm ? { llmMode: args.llm } : {}),
    ...(args.director ? { director: args.director } : {}),
  };
  const paid = paidRunReason(config);
  if (paid && !args.live) {
    throw new Error(`${paid}. Refusing to start without --live (get your human's yes first, CLAUDE.md §4).`);
  }
  const repo = new FileCaseRepository(config.casesDir);
  const caseFile = await repo.get(args.caseId);
  if (!caseFile) {
    const { cases, errors } = await repo.list();
    const known = cases.map((c) => c.caseId).join(", ") || "none";
    const bad = errors.map((e) => `${e.file}: ${e.issues[0] ?? "invalid"}`).join("; ");
    throw new Error(`unknown case "${args.caseId}" (valid: ${known}${bad ? `; invalid: ${bad}` : ""})`);
  }
  const persona = args.personaId ? caseFile.personas.find((p) => p.id === args.personaId) : caseFile.personas[0];
  if (!persona) {
    throw new Error(`unknown persona "${args.personaId}" (case has ${caseFile.personas.map((p) => p.id).join(", ")})`);
  }
  const sessionId = randomUUID();
  const engine = createEngineFactory(opts.deps).create({
    caseFile,
    personaId: persona.id,
    llm: createLlmClient(config),
    config,
    sessionId,
  });
  const encounter = createEncounter({
    engine,
    caseFile,
    logger: createTurnLogger({ dir: config.logDir, sessionId }),
    mode: "cli",
    debug: args.debug,
    allowDebug: true,
    models: {
      speaker: config.speaker === "llm" ? `${config.speakerModel} (${config.llmMode ?? "replay"})` : "template",
      ...(config.director === "llm" && config.brainModel ? { analyzer: `brain:${config.brainModel}` } : {}),
    },
  });
  return { encounter, engine, config, name: persona.person.name, sessionId };
}

/**
 * Entry point: `.env` from the repo root, then the readline loop.
 * @returns Resolves when the chat ends.
 */
async function main(): Promise<void> {
  const args = parseChatArgs(process.argv.slice(2));
  if (args.help) {
    console.log(CHAT_USAGE);
    return;
  }
  const repoRoot = findRepoRoot();
  const envFile = join(repoRoot, ".env");
  if (existsSync(envFile)) process.loadEnvFile(envFile); // built in (Node ≥ 21.7); no dotenv in @vip/engine
  const session = await createChatSession(args, { env: process.env, repoRoot });
  const { config } = session;
  console.log(
    `VIP chat · ${args.caseId} / ${session.name} · speaker ${config.speaker} · llm ${config.llmMode} · ` +
      `director ${config.director} · log ${join(config.logDir, new Date().toISOString().slice(0, 10), `${session.sessionId}.jsonl`)}`,
  );
  console.log("Type your question; /debug, /state, /end, /quit.\n");
  const rl = createInterface({ input: process.stdin, output: process.stdout, terminal: process.stdin.isTTY });
  try {
    await runChat(
      session.encounter,
      { lines: rl, write: (s) => process.stdout.write(s) },
      { name: session.name, snapshot: () => session.engine.snapshot() },
    );
  } finally {
    rl.close();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((err: unknown) => {
    console.error(err instanceof Error ? err.message : err);
    process.exitCode = 1;
  });
}
