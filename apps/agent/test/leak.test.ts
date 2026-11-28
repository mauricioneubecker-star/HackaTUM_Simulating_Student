/**
 * #33 (T-CM24): voice-path leak test. The real engine (TemplateSpeaker, rule Director, free) runs the RUNBOOK §4
 * script through createEncounter; everything the agent would publish on `vip.state` (forwardStateEvents) is
 * collected. With ALLOW_DEBUG=false — even when the dispatch asks for debug and the browser sends set_debug —
 * only session_started / patient_emotion / session_ended (no snapshot) may go out, with no hidden case data.
 */
import { describe, expect, it } from "vitest";
import { createEncounter, createEngineFactory, FileCaseRepository, findRepoRoot } from "@vip/engine";
import type { EncounterReply, MvpCaseFile, TurnLogger, VipStateEvent } from "@vip/shared";
import { forwardStateEvents, handleControlText } from "../src/control.js";

const SCRIPT = [
  "Hi, I'm Alex, one of the medical students. What brings you in today?",
  "Does the pain spread anywhere?",
  "Do you smoke?",
  "How many a day, roughly?",
  "And how much alcohol do you drink in a typical week?",
  "That sounds like a lot to carry on your own.",
  "Coming back to the drinking — it's okay to be honest with me, how much is it really?",
  "Do you take any regular medication?",
  "Could you list all your medications for me, with the names?",
  "Thank you, that's all for now.",
];
const NULL_LOGGER: TurnLogger = { write: () => {}, close: async () => {} };
const ID_PATTERN = /\b[FI]-[a-z][\w-]*/;

/**
 * @param reply Reply in flight.
 * @returns Its full clean text.
 */
async function textOf(reply: EncounterReply): Promise<string> {
  let out = "";
  for await (const d of reply.text) out += d;
  return out;
}

/**
 * Run the script with the given debug settings and return what the agent publishes.
 * @param caseFile Case.
 * @param personaId Persona.
 * @param allowDebug Agent env ALLOW_DEBUG.
 * @param debug Debug requested by the dispatch metadata.
 * @returns Published vip.state events.
 */
async function publishFor(caseFile: MvpCaseFile, personaId: `P-${string}`, allowDebug: boolean, debug: boolean): Promise<VipStateEvent[]> {
  const engine = createEngineFactory().create({
    caseFile,
    personaId,
    llm: { stream: async function* () {} },
    config: { speaker: "template", speakerModel: "none" },
  });
  const encounter = createEncounter({ engine, caseFile, logger: NULL_LOGGER, mode: "voice", debug, allowDebug, models: { speaker: "template" } });
  const published: VipStateEvent[] = [];
  encounter.on(forwardStateEvents((e) => published.push(structuredClone(e))));
  handleControlText(JSON.stringify({ type: "set_debug", debug: true }), encounter);
  const first = await encounter.open();
  await encounter.commit(first.replyId, { heardText: await textOf(first), interrupted: false });
  for (const line of SCRIPT) {
    const reply = await encounter.turn(line);
    await encounter.commit(reply.replyId, { heardText: await textOf(reply), interrupted: false });
  }
  handleControlText(JSON.stringify({ type: "end_session" }), encounter);
  await encounter.close();
  return published;
}

describe.each(["P-downplayer", "P-worrier"] as const)("vip.state with ALLOW_DEBUG=false (%s)", (personaId) => {
  it.each([false, true])("debug requested=%s: only student-safe events, no hidden data", async (debug) => {
    const caseFile = await new FileCaseRepository(`${findRepoRoot(import.meta.dirname)}/cases`).get("angina-stable-001");
    if (!caseFile) throw new Error("case missing");
    const published = await publishFor(caseFile, personaId, false, debug);
    const types = new Set(published.map((e) => e.type));
    expect([...types].every((t) => ["session_started", "patient_emotion", "patient_body", "session_ended"].includes(t))).toBe(true);
    expect(types.has("patient_emotion")).toBe(true);
    const wire = JSON.stringify(published);
    expect(wire).not.toMatch(/"snapshot"/);
    expect(wire.match(ID_PATTERN)?.[0], "fact/ICE id leaked").toBeUndefined();
    for (const f of caseFile.medical.facts) expect(wire).not.toContain(f.truth);
  });
});

describe("positive control", () => {
  it("ALLOW_DEBUG=true + debug: turn_debug with fact ids is published", async () => {
    const caseFile = await new FileCaseRepository(`${findRepoRoot(import.meta.dirname)}/cases`).get("angina-stable-001");
    if (!caseFile) throw new Error("case missing");
    const published = await publishFor(caseFile, "P-downplayer", true, true);
    expect(published.some((e) => e.type === "turn_debug")).toBe(true);
    expect(JSON.stringify(published)).toMatch(ID_PATTERN);
  });
});
