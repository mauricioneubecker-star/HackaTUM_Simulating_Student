/**
 * T-CM2 S1.5 chat CLI: argument parsing, formatting, and a full 10-turn session through the Encounter with the
 * fake director (the default deps still have the analyzer / policy stubs). Writes turn logs to a temp dir.
 */
import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import type { LlmStreamItem, Speaker, TurnLogLine } from "@vip/shared";
import { createChatSession } from "../../src/cli/chat.js";
import { formatSnapshot, paidRunReason, parseChatArgs, runChat } from "../../src/cli/chatCore.js";
import { defaultDeps } from "../../src/engine/deps.js";
import type { EngineDepsOverrides } from "../../src/engine/factory.js";
import { TemplateSpeaker } from "../../src/engine/stubs.js";
import { findRepoRoot } from "../../src/engine/config.js";
import { fakeDirectorDeps } from "./fakes.js";

const ROOT = findRepoRoot(import.meta.dirname);
const dirs: string[] = [];

afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

/**
 * Lines as an async iterable (stands in for readline).
 * @param lines Student input.
 * @returns Async iterable of the lines.
 */
async function* feed(lines: string[]): AsyncIterable<string> {
  for (const l of lines) yield l;
}

/**
 * Run a chat with the fake director into a temp log dir.
 * @param lines Student input.
 * @param debug Start with debug on.
 * @param deps Engine overrides (default: the fake director).
 * @returns Output text, turn-log lines and the number of turns sent.
 */
async function chat(lines: string[], debug = false, deps: EngineDepsOverrides = fakeDirectorDeps) {
  const logDir = mkdtempSync(join(tmpdir(), "vip-chat-"));
  dirs.push(logDir);
  const session = await createChatSession(
    { ...parseChatArgs(["--persona", "P-downplayer"]), debug },
    { env: { VIP_LOG_DIR: logDir }, repoRoot: ROOT, deps },
  );
  let out = "";
  const turns = await runChat(
    session.encounter,
    { lines: feed(lines), write: (s) => (out += s) },
    { name: session.name, snapshot: () => session.engine.snapshot() },
  );
  const [day] = readdirSync(logDir);
  const file = join(logDir, day!, `${session.sessionId}.jsonl`);
  const log = readFileSync(file, "utf8").trim().split("\n").map((l) => JSON.parse(l) as TurnLogLine);
  return { out, log, turns, session };
}

describe("parseChatArgs", () => {
  it("defaults and values", () => {
    expect(parseChatArgs([])).toEqual({ caseId: "angina-stable-001", debug: false, live: false, help: false });
    expect(
      parseChatArgs(["--case", "x", "--persona", "P-a", "--speaker", "llm", "--llm", "fake", "--director", "llm", "--debug"]),
    ).toEqual({ caseId: "x", personaId: "P-a", speaker: "llm", llm: "fake", director: "llm", debug: true, live: false, help: false });
    expect(parseChatArgs(["--live"]).live).toBe(true);
  });

  it("rejects unknown flags and values", () => {
    expect(() => parseChatArgs(["--speaker", "loud"])).toThrow(/--speaker must be one of/);
    expect(() => parseChatArgs(["--nope"])).toThrow();
  });
});

describe("chat session (fake director)", () => {
  it("10 turns on angina / P-downplayer: streamed answers, 11 valid cli log lines", async () => {
    const qs = [
      "Do you smoke?",
      "How many a day?",
      "Do you drink alcohol?",
      "Really, only one glass of wine?",
      "Does anything run in your family?",
      "Any allergies?",
      "Have you travelled abroad recently?",
      "Do you take any medication?",
      "Any fever?",
      "Thank you, that's all.",
    ];
    const { out, log, turns, session } = await chat(qs);
    expect(turns).toBe(10);
    expect(out).toContain(`${session.name}: Morning.`);
    expect(out).toContain("Twenty a day, for thirty years.");
    expect(out).toContain("-- session ended (end_trigger) --");
    expect(log).toHaveLength(11);
    expect(log.map((l) => l.turn)).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
    for (const l of log) expect(l).toMatchObject({ v: "0.2", mode: "cli", personaId: "P-downplayer" });
    expect(log[2]!.revealed).toEqual([{ id: "F-smoking", stage: "full" }]);
    expect(typeof log[1]!.latency.marks?.actorRequest).toBe("number");
  });

  it("/debug toggles the plan view, /state prints the snapshot, /end ends the session", async () => {
    const { out, log } = await chat(["/debug", "Do you smoke?", "/state", "/end", "Never sent."]);
    expect(out).toContain("-- debug on --");
    expect(out).toMatch(/\[turn 1\] topics: smoking/);
    expect(out).toContain("F-smoking→vague");
    expect(out).toContain("F-smoking:vague@1");
    expect(out).toContain("-- session ended (user) --");
    expect(log).toHaveLength(2);
  });

  it("a Speaker error is shown, the played part is committed as interrupted, and the chat goes on (review fix 6, #1)", async () => {
    const template = new TemplateSpeaker();
    const speaker: Speaker = {
      async *stream(ctx, signal): AsyncIterable<LlmStreamItem> {
        if (ctx.studentUtterance === "Do you smoke?") {
          yield { type: "delta", text: "Now and " };
          throw new Error("stream cut");
        }
        yield* template.stream(ctx, signal);
      },
    };
    const { out, log, turns } = await chat(["Do you smoke?", "Any allergies?"], false, {
      ...fakeDirectorDeps,
      speakers: { ...defaultDeps().speakers, template: () => speaker },
    });
    expect(turns).toBe(2);
    expect(out).toContain("[speaker error: stream cut]");
    expect(out).toContain("No allergies that I know of.");
    expect(log).toHaveLength(3);
    expect(log[1]).toMatchObject({ interrupted: true, revealed: [] });
    expect(log[1]!.events).toContain("speaker_error");
  });

  it("refuses a paid config without --live and says why (review fix 6, #1)", async () => {
    const env = { SPEAKER: "llm", LLM_MODE: "live" };
    await expect(
      createChatSession(parseChatArgs([]), { env, repoRoot: ROOT, deps: fakeDirectorDeps }),
    ).rejects.toThrow(/LLM_MODE=live with SPEAKER=llm .*--live/);
    await expect(
      createChatSession(parseChatArgs(["--director", "llm", "--llm", "live"]), { env: {}, repoRoot: ROOT, deps: fakeDirectorDeps }),
    ).rejects.toThrow(/DIRECTOR=llm/);
    expect(paidRunReason({ llmMode: "replay", speaker: "llm", director: "llm" })).toBeUndefined();
    expect(paidRunReason({ llmMode: "live", speaker: "template", director: "rules" })).toBeUndefined();
  });

  it("unknown case or persona fails with the valid choices", async () => {
    const opts = { env: {}, repoRoot: ROOT, deps: fakeDirectorDeps };
    await expect(createChatSession(parseChatArgs(["--case", "nope"]), opts)).rejects.toThrow(/valid: .*angina-stable-001/);
    await expect(createChatSession(parseChatArgs(["--persona", "P-x"]), opts)).rejects.toThrow(/P-downplayer/);
  });

  it("formatSnapshot lists stages", () => {
    expect(
      formatSnapshot({
        sessionId: "s",
        caseId: "c",
        personaId: "P-a",
        turn: 2,
        rapport: 0.5,
        affect: { anxiety: 0, irritation: 0, sadness: 0, pain: 0, embarrassment: 0, label: "calm", intensity: 0 },
        ended: false,
        facts: { "F-a": { stage: "vague", spokenAtTurn: 1 }, "F-b": { stage: "hidden" } },
        ice: { "I-a": { released: true, spokenAtTurn: 1 } },
      }),
    ).toContain("F-a:vague@1 F-b:hidden");
  });
});
