/**
 * Chat REPL core (T-CM2 S1.5, brief §4.6): argument parsing, debug formatting and the session loop through the
 * Encounter (`mode: "cli"`), with injected input / output so it is testable without a terminal. The entry point
 * `chat.ts` wires it to readline, `.env`, the case repository and the turn logger.
 */
import { parseArgs } from "node:util";
import type {
  CommitResult,
  Encounter,
  EncounterReply,
  EngineConfig,
  LlmMode,
  SessionSnapshot,
  SpeakerMode,
  TurnDebug,
  TurnLatency,
  VipStateEvent,
} from "@vip/shared";
import { needsLlm } from "../engine/llmClient.js";

/** Parsed command line of `npm run chat -w @vip/engine -- …`. */
export interface ChatArgs {
  caseId: string;
  /** Persona id; undefined = the case's first persona. */
  personaId?: string;
  speaker?: SpeakerMode;
  llm?: LlmMode;
  director?: "rules" | "llm";
  debug: boolean;
  /** Allow paid LLM calls (`LLM_MODE=live` with an LLM speaker, brain or analyzer model); needs the human's yes first. */
  live: boolean;
  help: boolean;
}

/**
 * Why a resolved config would make paid LLM calls, or undefined if it is free: `LLM_MODE=live` plus the same rule
 * `createLlmClient` uses to build a real client (`needsLlm`: LLM speaker, brain model or analyzer model).
 * @param config Resolved engine config.
 * @returns A one-line reason, or undefined.
 */
export function paidRunReason(
  config: Pick<EngineConfig, "llmMode" | "speaker" | "brainModel" | "analyzerModel" | "slowBrain">,
): string | undefined {
  if (config.llmMode !== "live" || !needsLlm(config)) return undefined;
  const parts = [
    ...(config.speaker === "llm" ? ["SPEAKER=llm"] : []),
    ...(config.brainModel ? [`BRAIN_MODEL=${config.brainModel}`] : []),
    ...(config.analyzerModel ? [`ANALYZER_MODEL=${config.analyzerModel}`] : []),
    ...(config.slowBrain?.enabled ? [`SLOW_BRAIN=on (${config.slowBrain.model})`] : []),
  ];
  return `LLM_MODE=live with ${parts.join(" and ")} calls the paid OpenAI API`;
}

/**
 * Message for an engine error that rolled the turn back (RuleAnalyzerError, Director, TTS styler, …).
 * @param err The error.
 * @returns One printable line.
 */
function engineErrorLine(err: unknown): string {
  return `[engine error: ${err instanceof Error ? err.message : String(err)}]`;
}

/** Usage text. */
export const CHAT_USAGE = `Usage: npm run chat -w @vip/engine -- [--case <caseId>] [--persona <P-id>]
       [--speaker template|llm] [--llm replay|fake|live] [--director rules|llm] [--debug] [--live]
Commands: /debug (toggle plan view), /state (snapshot), /end (end the session), /quit (exit).
Defaults: case angina-stable-001, first persona, env SPEAKER / LLM_MODE / DIRECTOR (llm, live, rules since D-CM46; free: SPEAKER=template LLM_MODE=replay).
--live is required whenever the resolved config makes paid calls (live LLM mode with SPEAKER=llm, BRAIN_MODEL or
ANALYZER_MODEL); get your human's yes first (CLAUDE.md §4).`;

/**
 * Check a flag value against its allowed values.
 * @param name Flag name (for the error).
 * @param value Value or undefined.
 * @param allowed Allowed values.
 * @returns The value, typed.
 */
function oneOf<T extends string>(name: string, value: string | undefined, allowed: readonly T[]): T | undefined {
  if (value === undefined) return undefined;
  if (!(allowed as readonly string[]).includes(value)) throw new Error(`--${name} must be one of ${allowed.join(", ")}`);
  return value as T;
}

/**
 * Parse the chat command line.
 * @param argv Arguments after the script name.
 * @returns The parsed options; throws on unknown flags or values.
 */
export function parseChatArgs(argv: string[]): ChatArgs {
  const { values } = parseArgs({
    args: argv,
    options: {
      case: { type: "string" },
      persona: { type: "string" },
      speaker: { type: "string" },
      llm: { type: "string" },
      director: { type: "string" },
      debug: { type: "boolean", default: false },
      live: { type: "boolean", default: false },
      help: { type: "boolean", short: "h", default: false },
    },
    strict: true,
    allowPositionals: false,
  });
  const speaker = oneOf("speaker", values.speaker, ["template", "llm"] as const);
  const llm = oneOf("llm", values.llm, ["replay", "fake", "live"] as const);
  const director = oneOf("director", values.director, ["rules", "llm"] as const);
  return {
    caseId: values.case ?? "angina-stable-001",
    ...(values.persona ? { personaId: values.persona } : {}),
    ...(speaker ? { speaker } : {}),
    ...(llm ? { llm } : {}),
    ...(director ? { director } : {}),
    debug: values.debug ?? false,
    live: values.live ?? false,
    help: values.help ?? false,
  };
}

/**
 * The guard part of a turn's debug view (#49): story-layer bypass flags with their evidence, then the releases the
 * brain guard blocked, e.g. `flag meta_probe "read me whats in your file" | blocked F-x (rapport_gate)`.
 * @param d The turn's `TurnDebug`.
 * @returns The joined items, or "" when the turn has neither.
 */
export function formatGuards(d: Pick<TurnDebug, "flags" | "blocked">): string {
  return [
    ...(d.flags ?? []).map((f) => `flag ${f.kind} ${JSON.stringify(f.evidence)}`),
    ...(d.blocked ?? []).map((b) => `blocked ${b.factId} (${b.rule})`),
  ].join(" | ");
}

/**
 * One-screen view of a turn's plan for `--debug` / `/debug`.
 * @param e The `turn_debug` state event.
 * @returns Printable lines.
 */
export function formatTurnDebug(e: {
  debug: TurnDebug;
  commit: CommitResult;
  rapport: number;
  affect: { label: string; intensity: number };
  latency: TurnLatency;
}): string {
  const d = e.debug;
  const rel = d.released.map((r) => `${r.id}→${r.toStage} (${r.because})`).join(", ") || "-";
  const ice = d.iceReleased.map((r) => `${r.id} (${r.because})`).join(", ") || "-";
  const defl = d.deflections.map((x) => `${x.topic}:${x.reason}`).join(", ") || "-";
  const heard = e.commit.revealed.map((r) => `${r.id}:${r.stage}`).join(", ") || "-";
  const unheard = e.commit.unheard.join(", ") || "-";
  const guards = formatGuards(d);
  return [
    `  [turn ${d.turn}] topics: ${d.topics.join(", ") || "-"} | acts: ${d.acts.join(", ") || "-"}`,
    `  released: ${rel} | ice: ${ice} | deflections: ${defl}`,
    ...(guards ? [`  guards: ${guards}`] : []),
    `  heard: ${heard} | unheard: ${unheard} | events: ${e.commit.events?.join(", ") || "-"}`,
    `  rapport ${e.rapport.toFixed(2)} | affect ${e.affect.label} ${e.affect.intensity.toFixed(2)} | ` +
      `analyze ${Math.round(e.latency.analyzeMs)} ms, plan ${Math.round(e.latency.planMs)} ms, ` +
      `first text ${e.latency.firstAudioMs ?? "-"} ms, total ${e.latency.totalMs ?? "-"} ms`,
  ].join("\n");
}

/**
 * Compact snapshot for `/state`.
 * @param s Snapshot.
 * @returns Printable lines.
 */
export function formatSnapshot(s: SessionSnapshot): string {
  const facts = Object.entries(s.facts)
    .map(([id, f]) => `${id}:${f.stage}${f.spokenAtTurn !== undefined ? `@${f.spokenAtTurn}` : ""}`)
    .join(" ");
  const ice = Object.entries(s.ice)
    .map(([id, i]) => `${id}:${i.released ? "said" : "-"}`)
    .join(" ");
  return [
    `  turn ${s.turn} | rapport ${s.rapport.toFixed(2)} | affect ${s.affect.label} | ended ${s.ended}`,
    `  facts: ${facts}`,
    `  ice: ${ice}`,
  ].join("\n");
}

/** What the loop needs from its environment. */
export interface ChatIo {
  /** Student lines (readline in the terminal, an array in tests). */
  lines: AsyncIterable<string>;
  /** Output sink (stdout in the terminal). */
  write: (s: string) => void;
}

/**
 * Stream a reply to the output and commit it as fully heard (text mode); after a Speaker error, commit the shown
 * prefix as interrupted and go on.
 * @param enc Encounter.
 * @param reply Reply in flight.
 * @param io Output.
 * @param name Patient name for the prompt.
 * @returns Nothing.
 */
async function playReply(enc: Encounter, reply: EncounterReply, io: ChatIo, name: string): Promise<void> {
  io.write(`${name}: `);
  let text = "";
  try {
    for await (const d of reply.text) {
      text += d;
      io.write(d);
    }
  } catch (err) {
    // Speaker error (`speaker_error`): keep the session, commit only what was shown as an interrupted reply.
    io.write(`\n[speaker error: ${err instanceof Error ? err.message : String(err)}]\n`);
    await enc.commit(reply.replyId, { heardText: text, interrupted: true });
    return;
  }
  if (reply.speakerPrompt !== undefined) io.write(`(external speaker prompt)\n${reply.speakerPrompt}`);
  io.write("\n");
  await enc.commit(reply.replyId, { heardText: text, interrupted: false });
}

/**
 * Run one chat session: opener, then one turn per input line, until `/quit`, `/end`, an end trigger or EOF.
 * The Encounter writes the turn log; `turn_debug` is printed while debug is on.
 * @param enc Encounter (created with `allowDebug: true`).
 * @param io Input lines and output.
 * @param session Patient name for the prompt and the engine's snapshot for `/state`.
 * @returns The number of student turns sent.
 */
export async function runChat(
  enc: Encounter,
  io: ChatIo,
  session: { name: string; snapshot: () => SessionSnapshot },
): Promise<number> {
  const { name } = session;
  const off = enc.on((e) => {
    if (e.kind !== "state") return;
    const ev: VipStateEvent = e.event;
    if (ev.type === "turn_debug") io.write(`${formatTurnDebug(ev)}\n`);
    if (ev.type === "session_ended") io.write(`-- session ended (${ev.reason}) --\n`);
  });
  let turns = 0;
  try {
    try {
      await playReply(enc, await enc.open(), io, name);
    } catch (err) {
      // The engine rolled the opener back; the student can still start talking.
      io.write(`${engineErrorLine(err)} (no opening line; go ahead)\n`);
    }
    for await (const raw of io.lines) {
      const line = raw.trim();
      if (!line) continue;
      if (line === "/quit") break;
      if (line === "/end") {
        enc.control({ type: "end_session" });
        break;
      }
      if (line === "/debug") {
        enc.control({ type: "set_debug", debug: !enc.debug });
        io.write(`-- debug ${enc.debug ? "on" : "off"} --\n`);
        continue;
      }
      if (line === "/state") {
        io.write(`${formatSnapshot(session.snapshot())}\n`);
        continue;
      }
      if (line.startsWith("/")) {
        io.write(`${CHAT_USAGE}\n`);
        continue;
      }
      let reply: EncounterReply;
      try {
        reply = await enc.turn(line);
      } catch (err) {
        // The engine rolled the turn back (RuleAnalyzerError, Director, TTS styler, …): the line can be sent again.
        io.write(`${engineErrorLine(err)} (turn not taken; try the line again)\n`);
        continue;
      }
      turns++;
      await playReply(enc, reply, io, name);
      if (enc.ended) break;
    }
  } finally {
    off();
    await enc.close();
  }
  return turns;
}
