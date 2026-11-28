/**
 * T-CM2 S1.0b: createTurnLogger writes one TurnLogLine per line, nothing else (brief §4.5).
 * Writes only into a temp dir.
 */
import { existsSync, mkdtempSync, readdirSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import type { OrderLogLine, TurnLogLine } from "@vip/shared";
import { createTurnLogger } from "../../src/index.js";

/**
 * A complete, valid TurnLogLine (§3 v0.2).
 * @param turn Turn number.
 * @returns Log line.
 */
function line(turn: number): TurnLogLine {
  return {
    v: "0.2",
    ts: "2026-11-28T11:00:00.000Z",
    sessionId: "s-test",
    caseId: "angina-stable-001",
    personaId: "P-downplayer",
    mode: "cli",
    engine: "engine@dev",
    models: { speaker: "template" },
    turn,
    student: turn === 0 ? "" : "Do you smoke?",
    patientRaw: "Now and then. {F-smoking}",
    patientHeard: "Now and then.",
    interrupted: false,
    topics: ["smoking"],
    acts: ["closed_question"],
    analyzer: "rules",
    released: [{ id: "F-smoking", toStage: "vague", because: "addressed:smoking" }],
    revealed: [{ id: "F-smoking", stage: "vague" }],
    iceRevealed: [],
    deflections: [],
    rapport: 0.35,
    affect: { anxiety: 0.2, irritation: 0.1, sadness: 0, pain: 0.1, embarrassment: 0, label: "neutral", intensity: 0.2 },
    latency: { analyzeMs: 1, planMs: 1 },
    tokens: { speakerIn: 0, speakerOut: 0 },
    events: [],
  };
}

describe("createTurnLogger", () => {
  it("writes each line verbatim as JSONL into <dir>/<YYYY-MM-DD>/<sessionId>.jsonl", async () => {
    const dir = mkdtempSync(join(tmpdir(), "vip-log-"));
    const logger = createTurnLogger({ dir, sessionId: "s-test" });
    logger.write(line(0));
    logger.write(line(1));
    await logger.close();

    const days = readdirSync(dir);
    expect(days).toHaveLength(1);
    expect(days[0]).toBe(new Date().toISOString().slice(0, 10)); // UTC, like TurnLogLine.ts
    const text = readFileSync(join(dir, days[0] ?? "", "s-test.jsonl"), "utf8");
    const rows = text.trimEnd().split("\n").map((row) => JSON.parse(row) as unknown);
    expect(rows).toEqual([line(0), line(1)]);
  });

  it("adds no logger fields (level, time, pid, hostname, msg)", async () => {
    const dir = mkdtempSync(join(tmpdir(), "vip-log-"));
    const logger = createTurnLogger({ dir, sessionId: "s-keys" });
    logger.write(line(2));
    await logger.close();
    const [day] = readdirSync(dir);
    const row = JSON.parse(readFileSync(join(dir, day ?? "", "s-keys.jsonl"), "utf8")) as Record<string, unknown>;
    expect(Object.keys(row).sort()).toEqual(Object.keys(line(2)).sort());
  });

  it("creates nested folders and close() resolves even without writes", async () => {
    const dir = join(mkdtempSync(join(tmpdir(), "vip-log-")), "nested", "logs");
    const logger = createTurnLogger({ dir, sessionId: "s-empty" });
    await expect(logger.close()).resolves.toBeUndefined();
    expect(existsSync(join(dir, new Date().toISOString().slice(0, 10), "s-empty.jsonl"))).toBe(true);
  });

  it("drops writes after close and close() is idempotent", async () => {
    const dir = mkdtempSync(join(tmpdir(), "vip-log-"));
    const logger = createTurnLogger({ dir, sessionId: "s-closed" });
    logger.write(line(0));
    const first = logger.close();
    logger.write(line(1));
    expect(logger.close()).toBe(first);
    await first;
    const [day] = readdirSync(dir);
    expect(readFileSync(join(dir, day ?? "", "s-closed.jsonl"), "utf8").trimEnd().split("\n")).toHaveLength(1);
  });

  it("never throws or crashes on an unusable log dir; close() still resolves", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    try {
      const logger = createTurnLogger({ dir: "/dev/null/not-a-dir", sessionId: "s-bad" });
      expect(() => logger.write(line(0))).not.toThrow();
      expect(() => logger.write(line(1))).not.toThrow();
      await expect(logger.close()).resolves.toBeUndefined();
      expect(warn).toHaveBeenCalledTimes(1);
    } finally {
      warn.mockRestore();
    }
  });

  it("sanitises the session id into a file name inside the day folder", async () => {
    const dir = mkdtempSync(join(tmpdir(), "vip-log-"));
    const logger = createTurnLogger({ dir, sessionId: "../../etc/passwd" });
    await logger.close();
    const [day] = readdirSync(dir);
    expect(readdirSync(join(dir, day ?? ""))).toEqual([".._.._etc_passwd.jsonl"]);
  });

  it("writeOrder appends order lines to the same file, in write order with the turn lines (#77)", async () => {
    const dir = mkdtempSync(join(tmpdir(), "vip-log-"));
    const logger = createTurnLogger({ dir, sessionId: "s-order" });
    const order: OrderLogLine = {
      v: "0.2",
      kind: "order",
      ts: "2026-11-28T11:00:01.000Z",
      sessionId: "s-order",
      caseId: "angina-stable-001",
      personaId: "P-downplayer",
      mode: "cli",
      turn: 0,
      method: "ecg",
      available: true,
    };
    logger.writeOrder?.(order);
    logger.write(line(0));
    logger.writeOrder?.({ ...order, turn: 0, method: "mri", available: false });
    await logger.close();
    logger.writeOrder?.(order); // after close: dropped
    const [day] = readdirSync(dir);
    const rows = readFileSync(join(dir, day ?? "", "s-order.jsonl"), "utf8")
      .trimEnd()
      .split("\n")
      .map((row) => JSON.parse(row) as unknown);
    expect(rows).toEqual([order, line(0), { ...order, method: "mri", available: false }]);
  });
});
