/**
 * HTTP routes of the VIP API (T-CM5): health, cases, sessions (text + voice), text turns over SSE, diagnostic orders
 * (#77), image-bank files (#133), session end.
 * Error codes: see errors.ts.
 */
import { randomUUID } from "node:crypto";
import { createReadStream } from "node:fs";
import { stat } from "node:fs/promises";
import { extname, join } from "node:path";
import type { FastifyInstance } from "fastify";
import { buildScoreCard, createEncounter, engineLabel, IMAGE_BANK_ID_RE, imageBankEntry, orderSpeechFromEnv, pickSwitches, toCaseSummary } from "@vip/engine";
import type {
  CaseDebug,
  CaseSummary,
  CreateSessionRequest,
  CreateSessionResponse,
  DispatchMetadata,
  EndSessionResponse,
  HealthResponse,
  MvpCaseFile,
  OrderResponse,
  PatientEngine,
  ScoreCardResponse,
  SetDebugResponse,
} from "@vip/shared";
import { DIAGNOSTIC_IMAGE_PATH } from "@vip/shared";
import { speakerLabel } from "./config.js";
import { ApiHttpError } from "./errors.js";
import { readSessionLog, SESSION_ID_RE } from "./scoreLog.js";

/**
 * A voice session's last lines arrive a moment after "End" (the agent commits the last reply first): the score waits
 * for the session end line, or until the log was quiet this long (a crashed session never writes one).
 */
export const SCORE_SETTLE_MS = 8000;
import { parseCreateSession, parseOrder, parseSetDebug, parseTextTurn } from "./schemas.js";
import type { ServerDeps } from "./server.js";
import type { SessionStore, TextSession } from "./sessions.js";
import { runTextTurn } from "./textTurn.js";
import { createVoiceToken } from "./voiceToken.js";

/** Content types of the image-bank files, by file extension (#133). */
const IMAGE_CONTENT_TYPES: Record<string, string> = { ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".png": "image/png" };

/** Route params of the per-session routes. */
interface SessionParams {
  id: string;
}

/**
 * Load the requested case and check the persona.
 * @param deps Server deps (case repository).
 * @param body Validated create-session body.
 * @returns The case file.
 * @throws ApiHttpError 400 `unknown_case` / `unknown_persona`.
 */
async function caseFor(deps: ServerDeps, body: CreateSessionRequest): Promise<MvpCaseFile> {
  const caseFile = await deps.cases.get(body.caseId);
  if (!caseFile) throw new ApiHttpError(400, "unknown_case");
  if (!caseFile.personas.some((p) => p.id === body.personaId)) throw new ApiHttpError(400, "unknown_persona");
  return caseFile;
}

/**
 * Create a voice session: sign a LiveKit token whose dispatch metadata starts the agent.
 * @param deps Server deps (LiveKit env, clock).
 * @param sessions Session store.
 * @param body Validated body (mode voice).
 * @param debug Effective debug flag.
 * @returns The 201 body.
 * @throws ApiHttpError 503 `voice_unavailable` without LiveKit env.
 */
async function createVoiceSession(
  deps: ServerDeps,
  sessions: SessionStore,
  body: CreateSessionRequest,
  debug: boolean,
): Promise<CreateSessionResponse> {
  // The voice agent reads only the normal cases folder, so it cannot play a Case lab case.
  if (body.caseId.startsWith("gen-")) {
    throw new ApiHttpError(400, "voice_unsupported_for_generated_case", { message: "Generated Case lab cases can only be played in text mode; the voice agent does not load them." });
  }
  const livekit = deps.config.livekit;
  if (!livekit) throw new ApiHttpError(503, "voice_unavailable");
  const sessionId = randomUUID();
  const meta: DispatchMetadata = {
    sessionId,
    caseId: body.caseId,
    personaId: body.personaId,
    debug,
    ...(body.pipeline ? { pipeline: body.pipeline } : {}),
  };
  const { token, roomName } = await createVoiceToken(meta, livekit);
  sessions.add({ mode: "voice", id: sessionId, lastActive: deps.now() });
  return { mode: "voice", sessionId, livekitUrl: livekit.url, token, roomName };
}

/**
 * Create a text session: engine from the factory, wrapped in an Encounter that logs to the turn log.
 * @param deps Server deps.
 * @param sessions Session store.
 * @param body Validated body (mode text).
 * @param caseFile The case.
 * @param debug Effective debug flag.
 * @returns The 201 body.
 * @throws ApiHttpError 503 `engine_unavailable` (details = message) when the engine cannot be created.
 */
function createTextSession(
  deps: ServerDeps,
  sessions: SessionStore,
  body: CreateSessionRequest,
  caseFile: MvpCaseFile,
  debug: boolean,
): CreateSessionResponse {
  const cfg = deps.engineConfig;
  const sessionId = randomUUID();
  let engine: PatientEngine;
  try {
    engine = deps.engineFactory.create({ caseFile, personaId: body.personaId, llm: deps.createLlm(sessionId), config: cfg, sessionId });
  } catch (err) {
    throw new ApiHttpError(503, "engine_unavailable", err instanceof Error ? err.message : String(err));
  }
  const encounter = createEncounter({
    engine,
    caseFile,
    logger: deps.createTurnLogger({ dir: cfg.logDir, sessionId }),
    mode: "text",
    debug,
    allowDebug: cfg.allowDebug,
    models: {
      speaker: speakerLabel(cfg),
      ...(cfg.analyzerModel ? { analyzer: cfg.analyzerModel } : {}),
    },
    now: deps.now,
    orderDetection: orderSpeechFromEnv(process.env), // #135: ORDER_SPEECH=off = no orders from the student's words
    // #103: non-secret switches for the session start line (allowlist in pickSwitches)
    switches: pickSwitches(process.env, {
      SPEAKER: cfg.speaker,
      SPEAKER_MODEL: cfg.speakerModel,
      LLM_MODE: cfg.llmMode,
      DIRECTOR: cfg.director,
      BRAIN_MODEL: cfg.brainModel,
      ANALYZER_MODEL: cfg.analyzerModel,
    }),
    engineLabel: engineLabel(deps.config.engine === "fake" ? "fake" : "engine"), // #66: engine@<sha>, CONTRACTS §3
  });
  const session: TextSession = { mode: "text", id: sessionId, encounter, opened: false, busy: false, lastActive: deps.now() };
  encounter.on((e) => {
    if (e.kind === "state" && e.event.type === "session_ended") session.endedEvent = e.event;
  });
  sessions.add(session);
  return { mode: "text", sessionId };
}

/**
 * Look up a text session for the per-session routes.
 * @param sessions Session store.
 * @param id Session id.
 * @returns The text session.
 * @throws ApiHttpError 404 `session_not_found`, 400 `not_a_text_session`.
 */
function textSession(sessions: SessionStore, id: string): TextSession {
  const s = sessions.get(id);
  if (!s) throw new ApiHttpError(404, "session_not_found");
  if (s.mode !== "text") throw new ApiHttpError(400, "not_a_text_session");
  return s;
}

/**
 * Register every API route.
 * @param app Fastify instance (cors and @fastify/sse already registered).
 * @param deps Server deps.
 * @param sessions Session store.
 * @returns Nothing.
 */
export function registerRoutes(app: FastifyInstance, deps: ServerDeps, sessions: SessionStore): void {
  app.get("/api/health", async (): Promise<HealthResponse> => ({
    ok: true,
    engine: deps.config.engine,
    voice: deps.config.livekit !== undefined,
    debugAllowed: deps.engineConfig.allowDebug,
    ...(deps.caseFactory ? { caseFactory: true } : {}),
  }));

  app.get("/api/cases", async (): Promise<CaseSummary[]> => (await deps.cases.list()).cases.map(toCaseSummary));

  app.post("/api/sessions", async (req, reply): Promise<CreateSessionResponse> => {
    const body = parseCreateSession(req.body);
    const caseFile = await caseFor(deps, body);
    const debug = (body.debug ?? false) && deps.engineConfig.allowDebug;
    const res =
      body.mode === "voice"
        ? await createVoiceSession(deps, sessions, body, debug)
        : createTextSession(deps, sessions, body, caseFile, debug);
    reply.code(201);
    return res;
  });

  app.post<{ Params: SessionParams }>(
    "/api/sessions/:id/turns",
    { sse: { kind: "manual", heartbeat: false } },
    async (req, reply): Promise<void> => {
      const t0 = deps.now();
      // Guards run synchronously, before any await, so the busy flag cannot race.
      const body = parseTextTurn(req.body);
      const s = textSession(sessions, req.params.id);
      if (s.busy) throw new ApiHttpError(409, "turn_in_flight");
      if (s.encounter.ended) throw new ApiHttpError(409, "session_ended");
      if (body.kind === "student" && !s.opened) throw new ApiHttpError(400, "open_first");
      if (body.kind === "open" && s.opened) throw new ApiHttpError(400, "already_open");
      // The client left while the body was parsed: @fastify/sse attaches its close listener only now, so it would
      // miss that close and wait for `drain` forever. Run no turn; Fastify sends nothing on a destroyed socket.
      if (reply.raw.destroyed) return;

      const abort = new AbortController();
      s.busy = true;
      s.turnAbort = abort;
      sessions.touch(s.id);
      const closed = new Promise<void>((resolve) => {
        reply.raw.once("close", () => {
          if (!reply.raw.writableEnded) abort.abort();
          resolve();
        });
      });

      const turn = runTextTurn(s.encounter, body, {
        signal: abort.signal,
        t0,
        log: (msg, err) => req.log.error({ err, sessionId: s.id }, msg),
        ...(body.kind === "open" ? { onOpened: () => (s.opened = true) } : {}),
      });
      const turnDone = turn.done.finally(() => {
        s.busy = false;
        s.turnAbort = undefined;
        s.turnDone = undefined;
        sessions.touch(s.id);
      });
      s.turnDone = turnDone;

      try {
        // A write stuck on `drain` after the client left must not pin the handler, so the socket close wins the race.
        await Promise.race([reply.sse.send(turn.events), closed]);
      } catch (err) {
        req.log.info({ err, sessionId: s.id }, "SSE send ended");
      }
      await turnDone;
    },
  );

  // OD-10 (#77): a pure lookup that never touches the engine, so there is no turn_in_flight check; the result is also
  // sent as `diagnostic_result` to a turn stream that is open at that moment.
  app.post<{ Params: SessionParams }>("/api/sessions/:id/order", async (req): Promise<OrderResponse> => {
    const body = parseOrder(req.body);
    const s = textSession(sessions, req.params.id);
    if (s.encounter.ended) throw new ApiHttpError(409, "session_ended");
    sessions.touch(s.id);
    return { result: s.encounter.order(body.method, body.region) };
  });

  // #133 (D-LM4): one image of the image bank (`DiagnosticResult.image.url`). The id is checked against a strict
  // pattern and then against the bank table (allow-list); the file name comes from the table entry only, never from
  // the URL, so no request can reach another file. No per-session check: voice sessions have no Encounter on this
  // server, and the images are public, licensed material that tells nothing about a case (opaque ids).
  app.get<{ Params: SessionParams }>(`${DIAGNOSTIC_IMAGE_PATH}:id`, async (req, reply) => {
    const entry = IMAGE_BANK_ID_RE.test(req.params.id) ? imageBankEntry(req.params.id) : undefined;
    const type = entry ? IMAGE_CONTENT_TYPES[extname(entry.file)] : undefined;
    if (!entry || !type) throw new ApiHttpError(404, "not_found");
    const path = join(deps.engineConfig.casesDir, "images", entry.file);
    const info = await stat(path).catch(() => undefined);
    if (!info?.isFile()) throw new ApiHttpError(404, "not_found");
    return reply
      .header("Content-Type", type)
      .header("Content-Length", info.size)
      .header("Cache-Control", "private, max-age=3600")
      .header("X-Content-Type-Options", "nosniff")
      .send(createReadStream(path));
  });

  // #129: tutor view on/off during a running text session. Ignored (always off) when ALLOW_DEBUG is false. The
  // case file (`case_debug`) is returned in the response because no turn stream may be open to carry it.
  app.post<{ Params: SessionParams }>("/api/sessions/:id/debug", async (req): Promise<SetDebugResponse> => {
    const body = parseSetDebug(req.body);
    const s = textSession(sessions, req.params.id);
    if (s.encounter.ended) throw new ApiHttpError(409, "session_ended");
    sessions.touch(s.id);
    if (!deps.engineConfig.allowDebug) return { debug: false };
    let caseDebug: CaseDebug | undefined;
    const off = s.encounter.on((e) => {
      if (e.kind === "state" && e.event.type === "case_debug") caseDebug = e.event.case;
    });
    try {
      s.encounter.control({ type: "set_debug", debug: body.debug });
    } finally {
      off();
    }
    return { debug: s.encounter.debug, ...(caseDebug ? { caseDebug } : {}) };
  });

  // #119 (D-MN4): score card from the turn log, so it also works for voice sessions and after the session was removed.
  app.get<{ Params: SessionParams }>("/api/sessions/:id/score", async (req): Promise<ScoreCardResponse> => {
    if (!SESSION_ID_RE.test(req.params.id)) throw new ApiHttpError(400, "invalid_body", "invalid session id");
    const log = await readSessionLog(deps.engineConfig.logDir, req.params.id);
    const lines = log.turns;
    const first = lines[0];
    if (!first) return { pending: true };
    if (!log.ended && deps.now() - log.lastWriteMs < SCORE_SETTLE_MS) return { pending: true };
    const caseFile = await deps.cases.get(first.caseId);
    if (!caseFile) throw new ApiHttpError(404, "unknown_case");
    const card = buildScoreCard(lines, caseFile, first.personaId);
    // #140 (D-CM56 Q2): learning objectives only after the session. A quiet log without the end line (a crashed
    // session, or a long pause mid-session) still gets the card, but without the objectives.
    if (!log.ended) delete card.objectives;
    return { card };
  });

  app.post<{ Params: SessionParams }>("/api/sessions/:id/end", async (req): Promise<EndSessionResponse> => {
    const s = textSession(sessions, req.params.id);
    s.turnAbort?.abort();
    s.encounter.control({ type: "end_session" });
    const snapshot = s.endedEvent?.snapshot;
    if (s.turnDone) {
      // Remove once the running turn has committed, so its log line is still written.
      void s.turnDone.finally(() => sessions.remove(s.id));
    } else {
      await sessions.remove(s.id);
    }
    return snapshot ? { snapshot } : {};
  });
}
