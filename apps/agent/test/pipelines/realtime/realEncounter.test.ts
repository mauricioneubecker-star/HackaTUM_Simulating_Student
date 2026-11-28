/**
 * TurnController against the REAL `createEncounter` (@vip/engine) over the fake engine with `externalSpeaker`: the
 * pending-commit rule for a normal turn and for a barge-in. No `commit_missing` event may appear in the turn log.
 */
import { describe, expect, it } from "vitest";
import type { LlmClient, TurnLogLine, TurnLogger } from "@vip/shared";
import { createEncounter } from "@vip/engine";
import { fakeEngineFactory } from "@vip/shared/testing";
import { loadRepoCase } from "@vip/shared/testing/contract";
import { TurnController } from "../../../src/pipelines/realtime/TurnController.js";
import { FakeHandle, assistantItem, tick } from "./harness.js";

const CASE = loadRepoCase("angina-stable-001");

/** In-memory turn logger. */
class MemoryLogger implements TurnLogger {
  lines: TurnLogLine[] = [];
  /**
   * @param line Line to keep.
   * @returns Nothing.
   */
  write(line: TurnLogLine): void {
    this.lines.push(line);
  }
  /** @returns Resolves at once. */
  async close(): Promise<void> {}
}

/**
 * Build controller + real encounter + fake engine.
 * @returns The pieces.
 */
function setup() {
  const engine = fakeEngineFactory.create({
    caseFile: CASE,
    personaId: "P-downplayer",
    llm: {} as LlmClient,
    config: { speakerModel: "none", externalSpeaker: true },
    sessionId: "rt-real",
  });
  const logger = new MemoryLogger();
  const encounter = createEncounter({
    engine,
    caseFile: CASE,
    logger,
    mode: "voice",
    debug: false,
    allowDebug: false,
    models: { speaker: "realtime:test" },
    pendingCommitWaitMs: 300,
  });
  const handles: FakeHandle[] = [];
  const controller = new TurnController({
    encounter,
    speak: () => {
      const h = new FakeHandle();
      handles.push(h);
      return h;
    },
    log: () => {},
  });
  return { controller, encounter, logger, handles };
}

describe("TurnController over the real Encounter", () => {
  it("normal turn and barge-in: commits arrive inside the pending-commit window, no commit_missing", async () => {
    const { controller, encounter, logger, handles } = setup();
    await controller.open();
    handles[0]!.finish([assistantItem("Hello.")]);
    await tick(10);
    await controller.turn({ text: "Do you smoke?", t0: Date.now() });
    expect(handles).toHaveLength(2);
    handles[1]!.finish([assistantItem("Now and then.")]);
    await tick(10);
    // barge-in: the reply is cut off; the handle's commit is made right before the next turn starts
    await controller.turn({ text: "How many cigarettes a day?", t0: Date.now() });
    handles[2]!.finish([assistantItem("Well, I", true)]);
    await tick(10);
    await controller.turn({ text: "Any allergies?", t0: Date.now() });
    handles[3]!.finish([assistantItem("Not that I know of.")]);
    await tick(20);
    await encounter.end("user");
    expect(logger.lines.length).toBeGreaterThanOrEqual(4);
    for (const l of logger.lines) expect(l.events).not.toContain("commit_missing");
    expect(logger.lines.some((l) => l.interrupted && l.patientHeard === "Well, I")).toBe(true);
  });
});
