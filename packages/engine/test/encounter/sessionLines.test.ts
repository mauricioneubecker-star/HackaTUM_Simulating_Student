/**
 * Session start / end lines (#103): written by the Encounter, skipped by every reader, switches allowlist,
 * summary row of runEval and the director.source grouping. Fakes only, temp dirs.
 */
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { LlmClient, SessionLogLine, TurnLogLine, TurnLogger } from "@vip/shared";
import { fakeEngineFactory } from "@vip/shared/testing";
import { loadRepoCase } from "@vip/shared/testing/contract";
import { afterEach, describe, expect, it } from "vitest";
import { parseTurnLog as parseDebrief } from "../../src/debrief/parseTurnLog.js";
import { runEval } from "../../src/eval/report.js";
import { createEncounter, pickSwitches } from "../../src/index.js";
import { makeLine } from "../eval/fixtures.js";

const CASE = loadRepoCase("angina-stable-001");
const dirs: string[] = [];
/** @returns A temp dir removed after the test. */
function tmp(): string {
  const d = mkdtempSync(join(tmpdir(), "vip-session-"));
  dirs.push(d);
  return d;
}
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

/** Logger that keeps turn and session lines. */
class MemoryLogger implements TurnLogger {
  lines: TurnLogLine[] = [];
  sessions: SessionLogLine[] = [];
  /** @param line Line. */
  write(line: TurnLogLine): void {
    this.lines.push(line);
  }
  /** @param line Line. */
  writeSession(line: SessionLogLine): void {
    this.sessions.push(line);
  }
  /** @returns Resolves. */
  async close(): Promise<void> {}
}

describe("pickSwitches", () => {
  it("keeps allowlisted names only and never a key or secret", () => {
    const out = pickSwitches(
      { OPENAI_API_KEY: "sk-fake-123", LIVEKIT_API_SECRET: "s3cret", DIRECTOR: "llm", VAD_MIN_SILENCE_MS: "400", STT_API_KEY: "k" },
      { SPEAKER: "llm", OPENAI_API_KEY: "sk-extra" },
    );
    expect(out).toEqual({ DIRECTOR: "llm", VAD_MIN_SILENCE_MS: "400", SPEAKER: "llm" });
    expect(JSON.stringify(out)).not.toContain("sk-");
  });
});

describe("Encounter session lines", () => {
  it("writes a start line at open() and an end line at close()", async () => {
    const logger = new MemoryLogger();
    const engine = fakeEngineFactory.create({
      caseFile: CASE,
      personaId: "P-downplayer",
      llm: {} as LlmClient,
      config: { speakerModel: "none" },
      sessionId: "sess-1",
    });
    let t = 1_764_300_000_000;
    const enc = createEncounter({
      engine,
      caseFile: CASE,
      logger,
      mode: "text",
      debug: false,
      allowDebug: false,
      models: { speaker: "template" },
      switches: pickSwitches({ OPENAI_API_KEY: "sk-fake", DIRECTOR: "rules" }),
      engineLabel: "engine@abc1234",
      now: () => (t += 10),
    });
    const r = await enc.open();
    let text = "";
    for await (const d of r.text) text += d;
    await enc.commit(r.replyId, { heardText: text, interrupted: false });
    enc.end("user");
    await enc.close();
    await enc.close();
    expect(logger.sessions).toHaveLength(2);
    const [start, end] = logger.sessions;
    expect(start).toMatchObject({
      kind: "session",
      phase: "start",
      sessionId: "sess-1",
      personaId: "P-downplayer",
      mode: "text",
      engine: "engine@abc1234",
      switches: { DIRECTOR: "rules" },
    });
    expect((start as { personality: { behaviour: unknown } }).personality.behaviour).toBeDefined();
    expect(JSON.stringify(logger.sessions)).not.toContain("sk-fake");
    expect(end).toMatchObject({
      kind: "session",
      phase: "end",
      reason: "user",
      turns: 1,
      counts: { brain_fallback: 0, stt_dropped: 0, release_blocked: 0 },
    });
    expect((end as { durationMs: number }).durationMs).toBeGreaterThan(0);
  });
});

describe("readers skip session lines", () => {
  const start = {
    v: "0.2",
    kind: "session",
    phase: "start",
    sessionId: "s1",
    caseId: "angina-stable-001",
    personaId: "P-downplayer",
    mode: "eval",
    ts: "2026-11-28T10:00:00.000Z",
    engine: "engine@abc1234",
    personality: { behaviour: {} },
    switches: { DIRECTOR: "llm" },
  };
  const end = {
    ...start,
    phase: "end",
    reason: "user",
    turns: 2,
    durationMs: 5000,
    counts: { brain_fallback: 1, stt_dropped: 0, release_blocked: 2 },
  };

  it("debrief parseTurnLog ignores them", () => {
    const text = [start, makeLine({ turn: 1 }), end].map((l) => JSON.stringify(l)).join("\n");
    expect(parseDebrief(text)).toHaveLength(1);
  });

  it("runEval ignores them for the checks and appends one summary row with the director.source grouping", () => {
    const dir = tmp();
    const file = join(dir, "s.jsonl");
    const llm = makeLine({
      turn: 1,
      director: { source: "llm" },
      deflections: [{ topic: "smoking", reason: "rapport_too_low" }],
      withheld: [{ id: "F-radiation", topic: "pain_radiation", why: "no_trigger" }],
      latency: { firstAudioMs: 900 } as TurnLogLine["latency"],
    });
    const fb = makeLine({
      turn: 2,
      director: { source: "fallback" },
      patientRaw: "Hm. {F-smoking}",
      patientHeard: "Hm.",
      latency: { firstAudioMs: 1500 } as TurnLogLine["latency"],
    });
    writeFileSync(file, [start, llm, fb, end].map((l) => JSON.stringify(l)).join("\n") + "\n");
    const out = join(dir, "out");
    const casesDir = join(process.cwd(), "../../cases");
    const res = runEval([file], { outDir: out, casesDir, runId: "run-1" });
    expect(res.reports).toHaveLength(1);
    expect(res.reports[0]!.metrics.turns).toBe(2);
    const rows = readFileSync(join(out, "summary.jsonl"), "utf8")
      .trim()
      .split("\n")
      .map((l) => JSON.parse(l));
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      runId: "run-1",
      gitSha: "test",
      turns: 2,
      leaks: 1,
      directorSource: { llm: 1, fallback: 1 },
      fallbackRate: 0.5,
      deflections: 1,
      withheld: 1,
      latency: { n: 2, p50: 900, p95: 1500 },
      switches: { DIRECTOR: "llm" },
      end: { reason: "user", turns: 2, counts: { brain_fallback: 1, release_blocked: 2 } },
    });
    expect(rows[0].bySource.llm).toMatchObject({ turns: 1, leaks: 0, latencyP50: 900 });
    expect(rows[0].bySource.fallback).toMatchObject({ turns: 1, leaks: 1 });
    expect(res.markdown).toContain("## Summary per director source");
    // a second run appends, it does not overwrite
    runEval([file], { outDir: out, casesDir, runId: "run-2" });
    expect(readFileSync(join(out, "summary.jsonl"), "utf8").trim().split("\n")).toHaveLength(2);
  });
});

describe("latency switches in the allowlist (T-CM109)", () => {
  it("records MAX_ENDPOINTING_MS_CAP, TURN_DETECTOR and AVATAR when set", async () => {
    const { pickSwitches } = await import("../../src/encounter/switches.js");
    expect(pickSwitches({ MAX_ENDPOINTING_MS_CAP: "1500", TURN_DETECTOR: "text", AVATAR: "anam" })).toEqual({
      MAX_ENDPOINTING_MS_CAP: "1500",
      TURN_DETECTOR: "text",
      AVATAR: "anam",
    });
  });
});
