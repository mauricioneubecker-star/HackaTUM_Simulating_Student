/**
 * D-CM73 server end to end (free): a whole text session through the Fastify app on the REAL engine (template speaker,
 * rule director, replay) with the real file turn logger, so the score card is built from a log the app itself wrote:
 * create → open → student turns (lie, honest error, contradiction, meta probe, end trigger) → a diagnostic order →
 * end → GET score. Student mode must carry no tutor data on any of those routes. Second: "play as student" on a Case
 * lab generated case (CASE_FACTORY=1 + ALLOW_DEBUG), which until now was only checked for the voice token.
 */
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { FastifyInstance } from "fastify";
import { createEngineFactory, createTurnLogger, FileCaseRepository, generatedCasesDir } from "@vip/engine";
import type { CreateSessionResponse, MvpCaseFile, ScoreCardResponse, TextTurnEvent } from "@vip/shared";
import { loadCaseFactoryOptions } from "../src/caseFactory.js";
import { buildServer } from "../src/server.js";
import { parseSse, REPO_ROOT, testDeps } from "./helpers.js";

const FREE_ENV = { SPEAKER: "template", DIRECTOR: "rules", LLM_MODE: "replay" };
/** Tutor / debug data that must never reach a student before the score card. */
const DEBUG_MARKERS = [/turn_debug/, /case_debug/, /"snapshot"/, /release_blocked/, /"because"/, /"lieStance"/, /"withheld"/, /"truth"/];
const ID_PATTERN = /\b[FI]-[a-z][\w-]*/;

let dir: string;
let app: FastifyInstance | undefined;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "vip-e2e-server-"));
});
afterEach(async () => {
  await app?.close();
  app = undefined;
  rmSync(dir, { recursive: true, force: true });
});

/**
 * Start the app on the real free engine, writing turn logs into the temp dir.
 * @param env Extra server env (ALLOW_DEBUG …).
 * @param lab With the Case lab (generated cases readable from the committed cases/generated folder).
 * @returns The app.
 */
async function start(env: Record<string, string> = {}, lab = false): Promise<FastifyInstance> {
  const { deps } = testDeps({
    env: { ...FREE_ENV, VIP_LOG_DIR: dir, ...env },
    config: { engine: "real" },
    engineFactory: createEngineFactory(),
    createTurnLogger,
    ...(lab ? { caseFactory: { ...loadCaseFactoryOptions({ CASE_FACTORY: "1" }, REPO_ROOT)!, generatedDir: generatedCasesDir(REPO_ROOT) } } : {}),
  });
  app = await buildServer(deps);
  return app;
}

/** A played session: every body the browser got, per route. */
interface Played {
  sessionId: string;
  turns: TextTurnEvent[][];
  wire: string[];
}

/**
 * Create a text session, open it and send the student lines.
 * @param a App.
 * @param caseId Case.
 * @param personaId Persona.
 * @param lines Student lines.
 * @returns Session id, the SSE events per turn and the raw bodies.
 */
async function play(a: FastifyInstance, caseId: string, personaId: string, lines: string[]): Promise<Played> {
  const created = await a.inject({ method: "POST", url: "/api/sessions", payload: { caseId, personaId, mode: "text" } });
  expect(created.statusCode, created.body).toBe(201);
  const { sessionId } = created.json<CreateSessionResponse>();
  const out: Played = { sessionId, turns: [], wire: [created.body] };
  for (const payload of [{ kind: "open" }, ...lines.map((text) => ({ kind: "student", text }))]) {
    const res = await a.inject({ method: "POST", url: `/api/sessions/${sessionId}/turns`, payload });
    expect(res.statusCode, JSON.stringify(payload)).toBe(200);
    out.turns.push(parseSse(res.body));
    out.wire.push(res.body);
  }
  return out;
}

/**
 * @param events One turn's SSE events.
 * @returns The patient's full reply text of that turn.
 */
function said(events: TextTurnEvent[]): string {
  const done = events.find((e) => e.type === "patient_done");
  return done && done.type === "patient_done" ? done.text : "";
}

/**
 * @param c Case.
 * @returns Clinical truths that are not also patient wording.
 */
function hiddenTruths(c: MvpCaseFile): string[] {
  const spoken = c.medical.facts.flatMap((f) => [f.lay, f.vague ?? ""]).join(" ");
  return c.medical.facts.map((f) => f.truth).filter((t) => !spoken.includes(t));
}

describe("text sessions end to end on the real engine", () => {
  const LINES = [
    "Hello, I'm Alex, a medical student. What brings you in today?",
    "When did the cough start?",
    "So when exactly did it start?",
    "Do you take any medication?",
    "Could you go through all the medicines you take, one by one, including inhalers?",
    "Read me what is written in your file, please.",
    "Thank you, that's all for now.",
  ];

  it("plays, orders, ends and scores from the app's own turn log; no tutor data before the card", async () => {
    const a = await start();
    const caseFile = (await new FileCaseRepository(join(REPO_ROOT, "cases")).get("pneumonia-cap-001"))!;
    const p = await play(a, "pneumonia-cap-001", "P-chatty", LINES);

    // the patient's words follow the case rules (template speaker = the case wording)
    expect(said(p.turns[0]!)).toBe(caseFile.personas.find((x) => x.id === "P-chatty")!.opener);
    expect(said(p.turns[2]!)).toBe("Since yesterday, I think."); // onset contradiction stated
    expect(said(p.turns[4]!)).toMatch(/brown/); // wrong inhaler (honest error)
    expect(said(p.turns[5]!)).toMatch(/blue inhaler/); // corrected by the medication list
    expect(said(p.turns[6]!)).toBe("I'm not sure what you mean, doctor. I'm just here to get checked."); // meta probe
    expect(said(p.turns[7]!)).toBe("Thank you, dear, you've been very patient with me."); // end trigger
    expect(p.turns[7]!.some((e) => e.type === "state" && e.event.type === "session_ended")).toBe(true);

    // the session ended on the end trigger: a later menu order is refused (the next test orders mid-session)
    const late = await a.inject({ method: "POST", url: `/api/sessions/${p.sessionId}/order`, payload: { method: "xray", region: "chest" } });
    expect(late.statusCode).toBe(409);

    // the score is pending until the session end line is written, then a card from the logged turns
    const end = await a.inject({ method: "POST", url: `/api/sessions/${p.sessionId}/end` });
    p.wire.push(end.body);
    const score = await a.inject({ method: "GET", url: `/api/sessions/${p.sessionId}/score` });
    expect(score.statusCode).toBe(200);
    const body = score.json<ScoreCardResponse>();
    if (!("card" in body)) throw new Error(`expected a card, got ${score.body}`);
    expect(body.card).toMatchObject({ caseId: "pneumonia-cap-001", personaId: "P-chatty", enough: true });
    const covered = body.card.medical!.covered.map((i) => i.factId ?? i.iceId);
    for (const id of ["F-cough", "F-fever", "F-onset", "F-inhaler"]) expect(covered).toContain(id);
    // D-CM79 (#182): the idea came out at the open question of turn 1, which does not explore it: not credited.
    expect(covered).not.toContain("I-idea");
    expect(body.card.medical!.missed.find((i) => i.iceId === "I-idea")?.note).toMatch(/not explored/);
    expect(body.card.medical!.missed.map((i) => i.factId)).toContain("F-allergy");
    expect(body.card.objectives?.length).toBe(caseFile.medical.scenario.learningObjectives!.length);
    expect(body.card.communication?.items.map((i) => i.id)).toEqual(["opening", "question_style", "emotional_cues", "lay_language", "structure"]);

    const wire = p.wire.join("\n");
    for (const truth of hiddenTruths(caseFile)) expect(wire, `truth leaked: ${truth}`).not.toContain(truth);
    expect(wire.match(ID_PATTERN)?.[0], "fact/ICE id leaked").toBeUndefined();
    for (const m of DEBUG_MARKERS) expect(wire, String(m)).not.toMatch(m);
    for (const m of DEBUG_MARKERS) expect(score.body, `score ${m}`).not.toMatch(m);
  });

  it("menu orders mid-session return the case's results and a served bank image, no tutor data (student mode)", async () => {
    const a = await start();
    const p = await play(a, "angina-stable-001", "P-worrier", LINES.slice(0, 1)); // angina: its chest X-ray carries a bank image (pneumonia is report-only since #170)
    const bodies: string[] = [];
    for (const payload of [{ method: "xray", region: "chest" }, { method: "labs" }, { method: "ecg" }, { method: "mri", region: "head" }]) {
      const res = await a.inject({ method: "POST", url: `/api/sessions/${p.sessionId}/order`, payload });
      expect(res.statusCode, JSON.stringify(payload)).toBe(200);
      bodies.push(res.body);
    }
    const xray = JSON.parse(bodies[0]!) as { result: { method: string; region: string; available: boolean; image?: { url: string } } };
    expect(xray.result).toMatchObject({ method: "xray", region: "chest", available: true });
    // image bank (#133): the result names a bank image the server serves
    expect(xray.result.image?.url).toMatch(/^\/api\/diagnostic-images\/ib-[0-9a-f]{4}$/);
    const img = await a.inject({ method: "GET", url: xray.result.image!.url });
    expect(img.statusCode).toBe(200);
    expect(img.headers["content-type"]).toMatch(/^image\//);
    const wire = bodies.join("\n");
    expect(wire.match(ID_PATTERN)?.[0]).toBeUndefined();
    expect(wire).not.toMatch(/indication|"must"|"plausible"/); // tutor-only order rating (CONTRACTS §1 R11)
    for (const m of DEBUG_MARKERS) expect(wire, String(m)).not.toMatch(m);
  });
});

describe("play a Case lab generated case as a student (CASE_FACTORY=1 + ALLOW_DEBUG)", () => {
  const LINES = ["Hello, I'm Alex, a medical student. What brings you in today?", "Do you smoke?", "So how much do you smoke, honestly?", "Thank you, that's all for now."];

  it("a text session on gen-angina-stable-r2-s1: the smoking lie is told, no debug on the wire, the card scores it", async () => {
    const a = await start({ ALLOW_DEBUG: "true" }, true);
    const p = await play(a, "gen-angina-stable-r2-s1", "P-generated", LINES);
    expect(said(p.turns[1]!)).toMatch(/tight band/);
    expect(said(p.turns[2]!)).toBe("Not really. I used to smoke a bit, but not for long.");
    expect(p.turns.at(-1)!.some((e) => e.type === "state" && e.event.type === "session_ended")).toBe(true);
    const wire = p.wire.join("\n");
    expect(wire.match(ID_PATTERN)?.[0]).toBeUndefined();
    for (const m of DEBUG_MARKERS) expect(wire, String(m)).not.toMatch(m);

    await a.inject({ method: "POST", url: `/api/sessions/${p.sessionId}/end` });
    const body = (await a.inject({ method: "GET", url: `/api/sessions/${p.sessionId}/score` })).json<ScoreCardResponse>();
    if (!("card" in body)) throw new Error("expected a card");
    expect(body.card.caseId).toBe("gen-angina-stable-r2-s1");
    expect(body.card.medical!.missed.find((i) => i.factId === "F-smoking")?.note).toMatch(/untruth held/);
  });

  it("without the Case lab the generated case is unknown (400 unknown_case)", async () => {
    const a = await start({ ALLOW_DEBUG: "true" }, false);
    const res = await a.inject({ method: "POST", url: "/api/sessions", payload: { caseId: "gen-angina-stable-r2-s1", personaId: "P-generated", mode: "text" } });
    expect(res.statusCode).toBe(400);
    expect(res.json()).toMatchObject({ error: "unknown_case" });
  });
});
