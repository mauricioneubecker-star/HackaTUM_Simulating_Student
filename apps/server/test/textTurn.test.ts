/** S1.2: runTextTurn against a real Encounter with the fake engine (abort, engine errors, Speaker errors). */
import { beforeAll, describe, expect, it } from "vitest";
import { FileCaseRepository, createEncounter } from "@vip/engine";
import type { Encounter, MvpCaseFile, PatientEngine, PatientReply, PersonaId, TextTurnEvent, TextTurnRequest } from "@vip/shared";
import { fakeEngineFactory } from "@vip/shared/testing";
import { runTextTurn } from "../src/textTurn.js";
import { MemoryLogger, REPO_ROOT, testDeps } from "./helpers.js";

const CASE_ID = "angina-stable-001";
const PERSONA = "P-downplayer" as PersonaId;

let caseFile: MvpCaseFile;

beforeAll(async () => {
  const found = await new FileCaseRepository(`${REPO_ROOT}/cases`).get(CASE_ID);
  if (!found) throw new Error(`case ${CASE_ID} missing`);
  caseFile = found;
});

/**
 * A real Encounter around a (possibly wrapped) fake engine, logging into memory.
 * @param wrap Optional wrapper around the fake engine.
 * @returns The encounter, its log and session id.
 */
function makeEncounter(wrap: (e: PatientEngine) => PatientEngine = (e) => e): {
  encounter: Encounter;
  log: MemoryLogger;
  sessionId: string;
} {
  const { deps } = testDeps();
  const sessionId = "s-test";
  const engine = wrap(
    fakeEngineFactory.create({ caseFile, personaId: PERSONA, llm: deps.createLlm(), config: deps.engineConfig, sessionId }),
  );
  const log = new MemoryLogger();
  const encounter = createEncounter({
    engine,
    caseFile,
    logger: log.create({ dir: "unused", sessionId }),
    mode: "text",
    debug: false,
    allowDebug: false,
    models: { speaker: "template" },
    pendingCommitWaitMs: 50,
  });
  return { encounter, log, sessionId };
}

/**
 * Wrap an engine so that both open and respond use a different reply.
 * @param engine Engine to wrap.
 * @param change Maps each reply (or throws).
 * @returns The wrapped engine.
 */
function mapReplies(engine: PatientEngine, change: (r: PatientReply) => PatientReply): PatientEngine {
  return {
    sessionId: engine.sessionId,
    caseId: engine.caseId,
    personaId: engine.personaId,
    profile: engine.profile,
    open: async (signal) => change(await engine.open(signal)),
    respond: async (text, o) => change(await engine.respond(text, o)),
    commit: (id, spoken) => engine.commit(id, spoken),
    snapshot: () => engine.snapshot(),
  };
}

/**
 * Run one turn and collect every event.
 * @param encounter Encounter.
 * @param req Turn request.
 * @param opts Optional abort controller (aborted after the first delta) and onOpened.
 * @returns The events, and whether onOpened ran.
 */
async function collect(
  encounter: Encounter,
  req: TextTurnRequest,
  opts: { abortAfterFirstDelta?: boolean } = {},
): Promise<{ events: TextTurnEvent[]; opened: boolean; logs: string[] }> {
  const ac = new AbortController();
  let opened = false;
  const logs: string[] = [];
  const turn = runTextTurn(encounter, req, {
    signal: ac.signal,
    t0: Date.now(),
    log: (msg) => logs.push(msg),
    onOpened: () => (opened = true),
  });
  const events: TextTurnEvent[] = [];
  for await (const { data } of turn.events) {
    events.push(data);
    if (opts.abortAfterFirstDelta && data.type === "patient_delta") ac.abort();
  }
  await turn.done;
  return { events, opened, logs };
}

describe("runTextTurn", () => {
  it("open: state events before deltas, patient_done with the joined text, one log line", async () => {
    const { encounter, log, sessionId } = makeEncounter();
    const { events, opened } = await collect(encounter, { kind: "open" });
    const opener = caseFile.personas.find((p) => p.id === PERSONA)!.opener;
    expect(events[0]).toMatchObject({ type: "state", event: { type: "session_started" } });
    expect(events[1]).toMatchObject({ type: "state", event: { type: "patient_emotion", turn: 0 } });
    const deltas = events.filter((e) => e.type === "patient_delta").map((e) => e.text);
    expect(deltas.length).toBeGreaterThan(1);
    expect(events.at(-1)).toEqual({ type: "patient_done", turn: 0, text: opener, emotion: "neutral" });
    expect(deltas.join("")).toBe(opener);
    expect(opened).toBe(true);
    const lines = log.lines.get(sessionId) ?? [];
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatchObject({ mode: "text", interrupted: false, patientHeard: opener });
  });

  it("abort after the first delta: no patient_done, commit of the sent prefix as interrupted", async () => {
    const { encounter, log, sessionId } = makeEncounter();
    const { events, opened } = await collect(encounter, { kind: "open" }, { abortAfterFirstDelta: true });
    const opener = caseFile.personas.find((p) => p.id === PERSONA)!.opener;
    const sent = events.filter((e) => e.type === "patient_delta").map((e) => e.text).join("");
    expect(events.some((e) => e.type === "patient_done")).toBe(false);
    expect(sent.length).toBeGreaterThan(0);
    expect(sent.length).toBeLessThan(opener.length);
    expect(opener.startsWith(sent)).toBe(true);
    expect(opened).toBe(true);
    const lines = log.lines.get(sessionId) ?? [];
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatchObject({ interrupted: true, patientHeard: sent.trim() }); // the Encounter trims patientHeard (#49)
  });

  it("engine throws in open: one error event, the stream ends, done resolves, onOpened not called", async () => {
    const { encounter, log, sessionId } = makeEncounter((e) => ({
      ...mapReplies(e, (r) => r),
      open: async () => {
        throw new Error("engine down");
      },
    }));
    const { events, opened, logs } = await collect(encounter, { kind: "open" });
    expect(events.filter((e) => e.type === "error")).toEqual([{ type: "error", message: "The patient could not answer." }]);
    expect(events.at(-1)?.type).toBe("error");
    expect(JSON.stringify(events)).not.toContain("engine down");
    expect(opened).toBe(false);
    expect(logs).toHaveLength(1);
    expect(log.lines.get(sessionId) ?? []).toHaveLength(0);
  });

  it("Speaker stream throws after one delta: error event, log line now with interrupted true, no commit_missing later", async () => {
    let broken = true;
    /**
     * Yield the first delta of `src`, then throw (only while `broken`).
     * @param src Original deltas.
     * @returns Deltas.
     */
    async function* breakAfterFirst(src: AsyncIterable<string>): AsyncIterable<string> {
      for await (const d of src) {
        yield d;
        if (broken) throw new Error("speaker failed");
      }
    }
    const { encounter, log, sessionId } = makeEncounter((e) => mapReplies(e, (r) => ({ ...r, text: breakAfterFirst(r.text) })));
    const { events } = await collect(encounter, { kind: "open" });
    expect(events.some((e) => e.type === "patient_done")).toBe(false);
    expect(events.at(-1)).toEqual({ type: "error", message: "The patient could not answer." });
    const sent = events.filter((e) => e.type === "patient_delta").map((e) => e.text).join("");
    const lines = log.lines.get(sessionId) ?? [];
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatchObject({ interrupted: true, patientHeard: sent.trim() }); // the Encounter trims patientHeard (#49)

    broken = false;
    await collect(encounter, { kind: "student", text: "Do you smoke?" });
    const after = log.lines.get(sessionId) ?? [];
    expect(after).toHaveLength(2);
    expect(after[1]?.events ?? []).not.toContain("commit_missing");
  });

  it("engine rejects because the turn was aborted: no error event, nothing logged, done resolves", async () => {
    const { encounter } = makeEncounter((e) => ({
      ...mapReplies(e, (r) => r),
      respond: (_text, o) =>
        new Promise<PatientReply>((_resolve, reject) => {
          o?.signal?.addEventListener("abort", () => reject(new DOMException("aborted", "AbortError")), { once: true });
        }),
    }));
    await collect(encounter, { kind: "open" });
    const ac = new AbortController();
    const logs: string[] = [];
    const turn = runTextTurn(encounter, { kind: "student", text: "Do you smoke?" }, {
      signal: ac.signal,
      t0: Date.now(),
      log: (msg) => logs.push(msg),
    });
    setTimeout(() => ac.abort(), 20);
    const events: TextTurnEvent[] = [];
    for await (const { data } of turn.events) events.push(data);
    await turn.done;
    expect(events.some((e) => e.type === "error")).toBe(false);
    expect(logs).toEqual([]);
  });
});
