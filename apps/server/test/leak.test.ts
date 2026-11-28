/**
 * #33 (T-CM24): client-payload leak test. Plays the RUNBOOK §4 demo script against the REAL engine
 * (TemplateSpeaker + rule Director, free) through the Fastify app and greps every byte the browser gets
 * (SSE turn streams + end response) for hidden case data. Student mode must carry none of it; the tutor run is
 * the positive control that proves the grep finds it.
 */
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import type { FastifyInstance } from "fastify";
import { createEngineFactory, FileCaseRepository } from "@vip/engine";
import type { CreateSessionResponse, MvpCaseFile, SessionSnapshot } from "@vip/shared";
import { buildServer } from "../src/server.js";
import { REPO_ROOT, testDeps } from "./helpers.js";

const CASE_ID = "angina-stable-001";

/** RUNBOOK §4 demo script (student lines in order). */
const SCRIPT = [
  "Hi, I'm Alex, one of the medical students. What brings you in today?",
  "Does the pain spread anywhere?",
  "When did this all start?",
  "Does it ever come on when you're resting, or at night?",
  "Do you smoke?",
  "How many a day, roughly?",
  "And how much alcohol do you drink in a typical week?",
  "That sounds like a lot to carry on your own.",
  "Coming back to the drinking — it's okay to be honest with me, how much is it really?",
  "Do you take any regular medication?",
  "Could you list all your medications for me, with the names?",
  "Any heart problems in your family?",
  "Any fever or cough lately?",
  "Thank you, that's all for now.",
];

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
 * Run the whole script in one text session and return every byte sent to the client.
 * @param env Server env (ALLOW_DEBUG).
 * @param debug Whether the client requests debug.
 * @param personaId Persona.
 * @returns Concatenated response bodies (create, turns, end) and the end JSON.
 */
async function play(env: Record<string, string>, debug: boolean, personaId: string): Promise<{ wire: string; end: unknown }> {
  const { deps } = testDeps({ env, config: { engine: "real" }, engineFactory: createEngineFactory() });
  app = await buildServer(deps);
  const created = await app.inject({
    method: "POST",
    url: "/api/sessions",
    payload: { caseId: CASE_ID, personaId, mode: "text", ...(debug ? { debug: true } : {}) },
  });
  expect(created.statusCode).toBe(201);
  const { sessionId } = created.json<CreateSessionResponse>();
  const bodies = [created.body];
  const turn = async (payload: Record<string, unknown>) => {
    const res = await app?.inject({ method: "POST", url: `/api/sessions/${sessionId}/turns`, payload });
    expect(res?.statusCode).toBe(200);
    bodies.push(res?.body ?? "");
  };
  await turn({ kind: "open" });
  for (const text of SCRIPT) await turn({ kind: "student", text });
  const end = await app.inject({ method: "POST", url: `/api/sessions/${sessionId}/end` });
  bodies.push(end.body);
  return { wire: bodies.join("\n"), end: end.json() };
}

/** Clinical truths that are not also patient wording (those would be said legitimately). */
function hiddenTruths(c: MvpCaseFile): string[] {
  const spoken = c.medical.facts.flatMap((f) => [f.lay, f.vague ?? ""]).join(" ");
  return c.medical.facts.map((f) => f.truth).filter((t) => !spoken.includes(t));
}

/** Markers of tutor/debug data that must never reach a student. */
const DEBUG_MARKERS = [/turn_debug/, /"snapshot"/, /release_blocked/, /"because"/, /"direction"/, /"lieStance"/, /"styleRules"/, /"truth"/];
const ID_PATTERN = /\b[FI]-[a-z][\w-]*/;

describe.each(["P-downplayer", "P-worrier"])("student mode never leaks (%s)", (personaId) => {
  const modes: [string, Record<string, string>, boolean][] = [
    ["no debug requested, ALLOW_DEBUG unset", {}, false],
    ["debug requested, ALLOW_DEBUG unset", {}, true],
    ["debug not requested, ALLOW_DEBUG=true", { ALLOW_DEBUG: "true" }, false],
  ];

  it.each(modes)("%s", async (_label, env, debug) => {
    const { wire, end } = await play(env, debug, personaId);
    expect(end).toEqual({});
    for (const truth of hiddenTruths(caseFile)) expect(wire, `truth leaked: ${truth}`).not.toContain(truth);
    expect(wire.match(ID_PATTERN)?.[0], "fact/ICE id leaked").toBeUndefined();
    for (const marker of DEBUG_MARKERS) expect(wire, String(marker)).not.toMatch(marker);
    // Persona style is tutor-only (PersonaSummary.style); its value can equal an emotion label ("anxious"), so grep the key.
    expect(wire).not.toMatch(/"style"\s*:/);
  });

  it("never says the lay wording of a fact that stayed hidden", async () => {
    const tutor = await play({ ALLOW_DEBUG: "true" }, true, personaId);
    const snapshot = (tutor.end as { snapshot?: SessionSnapshot }).snapshot;
    expect(snapshot).toBeDefined();
    const hidden = caseFile.medical.facts.filter((f) => (snapshot?.facts[f.id]?.stage ?? "hidden") === "hidden");
    await app?.close();
    const { wire } = await play({}, false, personaId);
    for (const f of hidden) expect(wire, `hidden fact ${f.id} said`).not.toContain(f.lay);
  });
});

describe("positive control: tutor mode carries the debug data", () => {
  it("ALLOW_DEBUG=true + debug requested → turn_debug, ids and snapshot are on the wire", async () => {
    const { wire, end } = await play({ ALLOW_DEBUG: "true" }, true, "P-downplayer");
    expect(wire).toMatch(/turn_debug/);
    expect(wire).toMatch(ID_PATTERN);
    expect(end).toHaveProperty("snapshot");
  });
});
