/**
 * S1.9: text sessions with the real engine (createEngineFactory, defaultDeps) through the unchanged server.
 * fastify.inject, free modes only (SPEAKER=template, DIRECTOR=rules, LLM_MODE=replay), the repo's case files,
 * in-memory turn log. Questions from the RUNBOOK §4 demo script (angina-stable-001, P-downplayer).
 */
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import type { FastifyInstance } from "fastify";
import { FileCaseRepository, createEngineFactory, createLlmClient, loadEngineConfig } from "@vip/engine";
import type { CreateSessionResponse, HealthResponse, MvpCaseFile, TextTurnEvent, TextTurnRequest, TurnDebug } from "@vip/shared";
import { speakerLabel } from "../src/config.js";
import { buildServer } from "../src/server.js";
import { REPO_ROOT, collapse, parseSse, testDeps, type MemoryLogger } from "./helpers.js";

const CASE_ID = "angina-stable-001";
const PERSONA = "P-downplayer";
/** Free engine modes: no LLM client is built, nothing touches the network. */
const FREE_ENV = { SPEAKER: "template", DIRECTOR: "rules", LLM_MODE: "replay" };

/** RUNBOOK §4 rows #1, #5, #6 after the open turn: chief complaint full, smoking vague, then full. */
const SCRIPT: TextTurnRequest[] = [
  { kind: "open" },
  { kind: "student", text: "Hi, I'm Alex, one of the medical students. What brings you in today?" },
  { kind: "student", text: "Do you smoke?" },
  { kind: "student", text: "How many a day, roughly?" },
];
/** RUNBOOK §4 row #14: the end trigger. */
const CLOSING: TextTurnRequest = { kind: "student", text: "Thank you, that's all for now." };

let caseFile: MvpCaseFile;
let app: FastifyInstance | undefined;

beforeAll(async () => {
  const found = await new FileCaseRepository(`${REPO_ROOT}/cases`).get(CASE_ID);
  if (!found) throw new Error(`case ${CASE_ID} missing`);
  caseFile = found;
});

afterEach(async () => {
  await app?.close();
  app = undefined;
});

/**
 * Build a server with the real engine factory and the same LLM client wiring as main.ts (no API key).
 * @param env Extra env for loadEngineConfig (e.g. ALLOW_DEBUG).
 * @returns The app and its in-memory turn log.
 */
async function startReal(env: Record<string, string> = {}): Promise<{ app: FastifyInstance; log: MemoryLogger }> {
  const { deps, log } = testDeps({ env: { ...FREE_ENV, ...env }, config: { engine: "real" }, engineFactory: createEngineFactory() });
  deps.createLlm = () => createLlmClient(deps.engineConfig, {});
  app = await buildServer(deps);
  return { app, log };
}

/**
 * Create a text session on the demo case.
 * @param server App.
 * @param debug Request tutor mode.
 * @returns The session id.
 */
async function createText(server: FastifyInstance, debug = false): Promise<string> {
  const res = await server.inject({
    method: "POST",
    url: "/api/sessions",
    payload: { caseId: CASE_ID, personaId: PERSONA, mode: "text", debug },
  });
  expect(res.statusCode).toBe(201);
  return res.json<CreateSessionResponse>().sessionId;
}

/**
 * Post one turn and return the raw SSE body.
 * @param server App.
 * @param id Session id.
 * @param req Turn request.
 * @returns The body.
 */
async function turnBody(server: FastifyInstance, id: string, req: TextTurnRequest): Promise<string> {
  const res = await server.inject({ method: "POST", url: `/api/sessions/${id}/turns`, payload: req });
  expect(res.statusCode).toBe(200);
  expect(res.headers["content-type"]).toMatch(/^text\/event-stream/);
  return res.body;
}

/**
 * Run turns in order and collect their SSE bodies.
 * @param server App.
 * @param id Session id.
 * @param reqs Turn requests.
 * @returns One body per turn.
 */
async function runTurns(server: FastifyInstance, id: string, reqs: TextTurnRequest[]): Promise<string[]> {
  const bodies: string[] = [];
  for (const req of reqs) bodies.push(await turnBody(server, id, req));
  return bodies;
}

/**
 * The patient_done event of a turn.
 * @param events Turn events.
 * @returns The event; throws if missing.
 */
function doneOf(events: TextTurnEvent[]): Extract<TextTurnEvent, { type: "patient_done" }> {
  const done = events.find((e): e is Extract<TextTurnEvent, { type: "patient_done" }> => e.type === "patient_done");
  if (!done) throw new Error("no patient_done");
  return done;
}

/**
 * The turn_debug payload of a turn.
 * @param events Turn events.
 * @returns The turn_debug state event; throws if missing.
 */
function debugOf(events: TextTurnEvent[]): { debug: TurnDebug; commit: { revealed: { id: string; stage: string }[] } } {
  for (const e of events) if (e.type === "state" && e.event.type === "turn_debug") return e.event;
  throw new Error("no turn_debug");
}

/** Student-safe state events a turn may or may not carry, depending on the case data (e.g. `patient_body`). */
const OPTIONAL_STATE = new Set(["state:patient_body"]);

/**
 * Collapsed event labels of a turn without the optional student-safe state events.
 * @param events Turn events.
 * @returns The labels that every turn of this script must carry, in order.
 */
function coreLabels(events: TextTurnEvent[]): string[] {
  return collapse(events).filter((l) => !OPTIONAL_STATE.has(l));
}

/**
 * Release / reveal pairs as comparable strings.
 * @param items Items with an id and a stage.
 * @returns `id:stage` strings.
 */
function idStages(items: { id: string; toStage?: string; stage?: string }[]): string[] {
  return items.map((r) => `${r.id}:${r.toStage ?? r.stage}`);
}

describe("real engine: health", () => {
  it("reports engine real", async () => {
    const { app: server } = await startReal();
    const res = await server.inject({ method: "GET", url: "/api/health" });
    expect(res.json<HealthResponse>()).toMatchObject({ ok: true, engine: "real" });
  });
});

describe("real engine: student mode", () => {
  // Hidden case data on the wire (truths, fact ids, brain internals) is covered by leak.test.ts.
  it("streams the expected event order with non-empty answers, no turn_debug and session_ended at the end", async () => {
    const { app: server } = await startReal({ ALLOW_DEBUG: "true" });
    const id = await createText(server);
    const turns = (await runTurns(server, id, [...SCRIPT, CLOSING])).map(parseSse);

    const answer = ["state:patient_emotion", "patient_delta+", "patient_done"];
    expect(turns.map(coreLabels)).toEqual([
      ["state:session_started", ...answer],
      answer,
      answer,
      answer,
      [...answer, "state:session_ended"],
    ]);
    for (const events of turns) expect(collapse(events)).not.toContain("state:turn_debug");
    turns.forEach((events, i) => {
      expect(doneOf(events)).toMatchObject({ turn: i });
      expect(doneOf(events).text.trim()).not.toBe("");
    });
    expect(doneOf(turns[0]!).text.startsWith(caseFile.personas.find((p) => p.id === PERSONA)!.opener)).toBe(true);
    expect(turns.at(-1)!.at(-1)).toEqual({ type: "state", event: { type: "session_ended", reason: "end_trigger" } });

    const end = await server.inject({ method: "POST", url: `/api/sessions/${id}/end` });
    expect(end.statusCode).toBe(200);
    expect(end.json()).toEqual({});
  });
});

describe("coreLabels", () => {
  it("drops an optional patient_body state event and keeps everything else", () => {
    const events = [
      { type: "state", event: { type: "patient_emotion", emotion: "neutral", intensity: 0 } },
      { type: "patient_delta", text: "a" },
      { type: "patient_done", turn: 1, text: "a" },
      { type: "state", event: { type: "patient_body", turn: 1, points: [] } },
    ] as unknown as TextTurnEvent[];
    expect(coreLabels(events)).toEqual(["state:patient_emotion", "patient_delta+", "patient_done"]);
  });
});

describe("real engine: tutor mode", () => {
  it("turn_debug lists the released facts and the turn log carries the same released / revealed ids", async () => {
    const { app: server, log } = await startReal({ ALLOW_DEBUG: "true" });
    const id = await createText(server, true);
    const turns = (await runTurns(server, id, SCRIPT)).map(parseSse);
    const lines = log.lines.get(id) ?? [];
    expect(lines).toHaveLength(SCRIPT.length);

    turns.forEach((events, i) => {
      const { debug, commit } = debugOf(events);
      const line = lines[i]!;
      expect(debug.turn).toBe(i);
      expect(idStages(line.released)).toEqual(idStages(debug.released));
      expect(idStages(line.revealed)).toEqual(idStages(commit.revealed));
      expect(line).toMatchObject({ mode: "text", interrupted: false, engine: expect.stringMatching(/^engine@([0-9a-f]{7}|dev)$/), models: { speaker: "template" } }); // #66
    });

    const fact = (factId: string) => caseFile.medical.facts.find((f) => f.id === factId)!;
    expect(idStages(lines[1]!.released)).toContain("F-pain:full");
    expect(doneOf(turns[1]!).text).toContain(fact("F-pain").lay);
    expect(idStages(lines[2]!.released)).toEqual(["F-smoking:vague"]);
    expect(doneOf(turns[2]!).text).toBe(fact("F-smoking").vague);
    expect(idStages(lines[3]!.released)).toEqual(["F-smoking:full"]);
    expect(doneOf(turns[3]!).text).toBe(fact("F-smoking").lay);
    expect(idStages(lines[3]!.revealed)).toEqual(["F-smoking:full"]);
  });

  it("the end trigger ends the session with session_ended; /end returns the snapshot", async () => {
    const { app: server } = await startReal({ ALLOW_DEBUG: "true" });
    const id = await createText(server, true);
    await runTurns(server, id, SCRIPT);
    const events = parseSse(await turnBody(server, id, CLOSING));
    expect(events.at(-1)).toMatchObject({ type: "state", event: { type: "session_ended", reason: "end_trigger" } });
    const end = await server.inject({ method: "POST", url: `/api/sessions/${id}/end` });
    expect(end.statusCode).toBe(200);
    expect(end.json()).toMatchObject({
      snapshot: { sessionId: id, caseId: CASE_ID, ended: true, facts: { "F-pain": { stage: "full" }, "F-smoking": { stage: "full" } } },
    });
  });
});

describe("speakerLabel", () => {
  it("is the speaker mode for template and the model name for llm", () => {
    expect(speakerLabel(loadEngineConfig({ SPEAKER: "template" }, { repoRoot: REPO_ROOT }))).toBe("template");
    expect(speakerLabel(loadEngineConfig({ SPEAKER: "llm", SPEAKER_MODEL: "m-1" }, { repoRoot: REPO_ROOT }))).toBe("m-1");
  });
});
