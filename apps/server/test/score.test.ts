/** #119: GET /api/sessions/:id/score reads the turn log (also without a session in the store). */
import { mkdirSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { FastifyInstance } from "fastify";
import type { ApiError, ScoreCardResponse, TurnLogLine } from "@vip/shared";
import { readSessionTurns } from "../src/scoreLog.js";
import { buildServer } from "../src/server.js";
import { FIXED_NOW, testDeps } from "./helpers.js";

const ID = "11111111-2222-3333-4444-555555555555";
let dir: string;
let app: FastifyInstance | undefined;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "vip-score-"));
});
afterEach(async () => {
  await app?.close();
  app = undefined;
  rmSync(dir, { recursive: true, force: true });
});

/** @returns A minimal turn line (only the fields the score reads matter). */
function turn(n: number, caseId = "angina-stable-001"): TurnLogLine {
  return {
    v: "0.2", ts: "2026-11-28T10:00:00.000Z", sessionId: ID, caseId, personaId: "P-downplayer", mode: "text",
    engine: "engine@test", models: { speaker: "fake" }, turn: n, student: `question ${n}`, patientRaw: "Hm.", patientHeard: "Hm.",
    interrupted: false, topics: [], acts: ["closed_question"], analyzer: "rules", released: [], revealed: [], iceRevealed: [],
    deflections: [], rapport: 0.5,
    affect: { anxiety: 0, irritation: 0, sadness: 0, pain: 0, embarrassment: 0, label: "neutral", intensity: 0 },
    latency: { analyzeMs: 1, planMs: 1 }, tokens: { speakerIn: 0, speakerOut: 0 }, events: [],
  };
}

/** Write a log file under a day folder; `extra` lines are raw JSON strings. */
/** The Encounter's session end line (#103). */
const END = JSON.stringify({ v: "0.2", kind: "session", phase: "end", ts: "2026-11-28T10:05:00.000Z", sessionId: "x" });

function writeLog(day: string, lines: string[]): void {
  mkdirSync(join(dir, day), { recursive: true });
  writeFileSync(join(dir, day, `${ID}.jsonl`), lines.join("\n") + "\n");
}

describe("readSessionTurns", () => {
  it("returns [] without a log, skips kind lines and a broken last line", async () => {
    expect(await readSessionTurns(dir, ID)).toEqual([]);
    expect(await readSessionTurns(join(dir, "missing"), ID)).toEqual([]);
    writeLog("2026-11-27", [JSON.stringify({ kind: "session", sessionId: ID }), JSON.stringify(turn(1)), '{"turn":2,"ca']);
    writeLog("2026-11-28", [JSON.stringify(turn(2))]);
    expect((await readSessionTurns(dir, ID)).map((l) => l.turn)).toEqual([1, 2]);
  });
});

describe("GET /api/sessions/:id/score", () => {
  /** @returns The server with the temp log dir. */
  async function start(): Promise<FastifyInstance> {
    app = await buildServer(testDeps({ env: { VIP_LOG_DIR: dir } }).deps);
    return app;
  }

  it("returns pending without a log", async () => {
    const res = await (await start()).inject({ method: "GET", url: `/api/sessions/${ID}/score` });
    expect(res.statusCode).toBe(200);
    expect(res.json<ScoreCardResponse>()).toEqual({ pending: true });
  });

  it("returns the card for a logged session (no session in the store)", async () => {
    writeLog("2026-11-28", [...[1, 2, 3, 4, 5, 6].map((n) => JSON.stringify(turn(n))), END]);
    const res = await (await start()).inject({ method: "GET", url: `/api/sessions/${ID}/score` });
    const body = res.json<ScoreCardResponse>();
    expect(res.statusCode).toBe(200);
    if (!("card" in body)) throw new Error("expected a card");
    expect(body.card.caseId).toBe("angina-stable-001");
    expect(body.card.enough).toBe(true);
    expect(body.card.medical).not.toBeNull();
  });

  it("#196: the session's order lines give the diagnostics points and the efficiency line", async () => {
    const ord = (n: number, method: string, indication: string) =>
      JSON.stringify({ v: "0.2", kind: "order", ts: "2026-11-28T10:01:00.000Z", sessionId: ID, caseId: "angina-stable-001", personaId: "P-downplayer", mode: "text", turn: n, method, available: true, indication, source: "button" });
    writeLog("2026-11-28", [...[1, 2, 3, 4, 5, 6].map((n) => JSON.stringify(turn(n))), ord(3, "labs", "must"), ord(4, "mri", "not_relevant"), END]);
    const body = (await (await start()).inject({ method: "GET", url: `/api/sessions/${ID}/score` })).json<ScoreCardResponse>();
    if (!("card" in body)) throw new Error("expected a card");
    expect(body.card.orders).toMatchObject({ points: 1, max: 5, missingEssential: ["ECG"] });
    expect(body.card.orders?.ordered.map((o) => o.level)).toEqual(["must", "not_relevant"]);
    expect(body.card.efficiency).toMatchObject({ turns: 6, unnecessaryTests: 1 });
  });

  it("404 unknown_case when the logged case does not exist", async () => {
    writeLog("2026-11-28", [JSON.stringify(turn(1, "nope-001")), END]);
    const res = await (await start()).inject({ method: "GET", url: `/api/sessions/${ID}/score` });
    expect(res.statusCode).toBe(404);
    expect(res.json<ApiError>().error).toBe("unknown_case");
  });

  it("stays pending until the session end line, unless the log has been quiet for SCORE_SETTLE_MS", async () => {
    writeLog("2026-11-28", [1, 2, 3, 4, 5, 6].map((n) => JSON.stringify(turn(n))));
    const recent = new Date(FIXED_NOW - 1_000); // the server's clock is FIXED_NOW in tests
    utimesSync(join(dir, "2026-11-28", `${ID}.jsonl`), recent, recent);
    const fresh = await (await start()).inject({ method: "GET", url: `/api/sessions/${ID}/score` });
    expect(fresh.json<ScoreCardResponse>()).toEqual({ pending: true });
    const old = new Date(FIXED_NOW - 60_000);
    utimesSync(join(dir, "2026-11-28", `${ID}.jsonl`), old, old);
    const quiet = await app!.inject({ method: "GET", url: `/api/sessions/${ID}/score` });
    expect("card" in quiet.json<ScoreCardResponse>()).toBe(true);
  });

  it("#140: learning objectives only once the session end line is written, never on a quiet mid-session log", async () => {
    writeLog("2026-11-28", [1, 2, 3, 4, 5, 6].map((n) => JSON.stringify(turn(n))));
    const old = new Date(FIXED_NOW - 60_000);
    utimesSync(join(dir, "2026-11-28", `${ID}.jsonl`), old, old);
    const quiet = (await (await start()).inject({ method: "GET", url: `/api/sessions/${ID}/score` })).json<ScoreCardResponse>();
    if (!("card" in quiet)) throw new Error("expected a card");
    expect(quiet.card.medical).not.toBeNull();
    expect(quiet.card.objectives).toBeUndefined();
    writeLog("2026-11-28", [...[1, 2, 3, 4, 5, 6].map((n) => JSON.stringify(turn(n))), END]);
    const ended = (await app!.inject({ method: "GET", url: `/api/sessions/${ID}/score` })).json<ScoreCardResponse>();
    if (!("card" in ended)) throw new Error("expected a card");
    expect(ended.card.objectives?.map((o) => o.id)).toEqual(["obj-socrates", "obj-cv-risk", "obj-adherence", "obj-ice"]);
    expect(ended.card.medical).toEqual(quiet.card.medical);
  });

  it("400 for an id that could escape the log folder", async () => {
    const res = await (await start()).inject({ method: "GET", url: "/api/sessions/..%2F..%2Fx/score" });
    expect(res.statusCode).toBe(400);
  });
});
