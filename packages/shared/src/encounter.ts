/**
 * Encounter: transport-free session orchestration (CONTRACTS.md §5, since 0.1.2).
 *
 * One Encounter wraps one PatientEngine for one session and is the single place for
 *   - the debug-gating / leak rule (turn_debug and snapshots only when debug is on and allowed),
 *   - latency bookkeeping (TurnLatency per turn),
 *   - VipStateEvent emission (session_started, patient_emotion, turn_debug, patient_body, session_ended),
 *   - TurnLogLine writing (one line per committed patient turn),
 *   - the "pending commit" rule (below).
 * Transports only adapt it: the agent (T-CM4) maps LiveKit hooks and topics onto it, the server
 * (T-CM5) maps HTTP + SSE onto it, the CLI (T-CM2) maps readline onto it. Implemented by
 * `createEncounter` in @vip/engine (packages/engine/src/encounter/, T-CM6 S1.0).
 *
 *   open() ─▶ state(session_started) · state(patient_emotion) ─▶ EncounterReply (stream text)
 *   commit(replyId, spoken, extra) ─▶ engine.commit ─▶ state(turn_debug)? ─▶ state(patient_body)? ─▶ TurnLogLine ─▶ turn_logged
 *                                  ─▶ state(session_ended {reason:"end_trigger"}) if the reply ended the encounter
 *   turn(text) ─▶ (pending commit rule) ─▶ engine.respond ─▶ state(patient_emotion) ─▶ EncounterReply
 *   control({type:"end_session"}) ─▶ state(session_ended {reason:"user", snapshot only if debug})
 *   order(method) / control({type:"order"}) ─▶ lookupDiagnostic ─▶ state(diagnostic_result) ─▶ OrderLogLine (never calls the engine)
 *
 * Pending commit rule (typed input vs. interrupted reply): if turn() is called while the previous
 * reply is still uncommitted (voice: `lk.chat` interrupts the patient, and LiveKit's
 * `conversation_item_added` for the cut-off reply may arrive after the next `llmNode` call),
 * turn() first waits up to `pendingCommitWaitMs` (default 300 ms) for that commit. If it is still
 * missing, it commits the reply as **interrupted with unknown heard text** (`heardText: ""`,
 * `interrupted: true`, event "commit_missing"), never as fully heard (the engine's own autocommit
 * would count unheard facts as revealed). A late commit for that reply is ignored (empty result,
 * event "late_commit").
 */

import type { AffectDimension, AffectState, CommitResult, EmotionLabel, PatientEngine, PatientReply, ReplyResult, SpokenReport } from "./runtime.js";
import type { DiagnosticMethod, ImagingRegion, MvpCaseFile, Unit } from "./case.js";
import type { DiagnosticResult, TurnLatency, VipControlMessage, VipStateEvent, VoicePipeline } from "./protocol.js";
import type { TurnLogger, TurnLogLine } from "./turnlog.js";

/** Default wait for a missing commit before the next turn (see the pending commit rule above). */
export const DEFAULT_PENDING_COMMIT_WAIT_MS = 300;

/** Options of `createEncounter`. */
export interface EncounterOptions {
  /** Engine for this session (fake or real); the Encounter is its only caller. */
  engine: PatientEngine;
  /** The case being played; used only for `session_started` (persona name, door note). */
  caseFile: MvpCaseFile;
  /** Where TurnLogLines go (`createTurnLogger` from @vip/engine, or an in-memory fake in tests). */
  logger: TurnLogger;
  /** Turn-log mode of the caller. */
  mode: TurnLogLine["mode"];
  /** Tutor mode requested by the client (CreateSessionRequest.debug / DispatchMetadata.debug). */
  debug: boolean;
  /**
   * Server-side switch (env `ALLOW_DEBUG`, README §6). When false, `debug` is forced to false and
   * `set_debug` is ignored. A convenience switch, not a security boundary (CONTRACTS §2/§4).
   */
  allowDebug: boolean;
  /** Models for the turn log (speaker, stt, tts, analyzer). */
  models: TurnLogLine["models"];
  /**
   * Since §5 0.1.10: voice pipeline of this session (DispatchMetadata.pipeline, else the agent default), copied into
   * every `TurnLogLine.pipeline`. Omit in text / cli / eval mode.
   */
  pipeline?: VoicePipeline;
  /** `TurnLogLine.engine`, default "engine@dev"; server and agent pass `engineLabel()` = "engine@" + git short SHA (#66). */
  engineLabel?: string;
  /**
   * Since §5 0.1.32 (#103, additive): non-secret switches in force, copied into the session start line (§3 0.2.17).
   * Build it with `pickSwitches` from @vip/engine (an allowlist); never pass keys or secrets.
   */
  switches?: Record<string, string | number | boolean>;
  /**
   * Since §5 0.2.1 (#135, additive): place the diagnostic orders the brain heard in the student's words
   * (`TurnPlan.orders`) after each `turn()`. Default true; false = the kill switch (env `ORDER_SPEECH=off` in server
   * and agent): nothing is placed from speech, `order()` and the `order` control message still work.
   * Since §5 0.2.4 the engine has the same switch (`EngineConfig.orderSpeech`, set by `loadEngineConfig` from the
   * same env var), so with it off the patient does not react to a spoken order either.
   */
  orderDetection?: boolean;
  /** Pending commit rule wait, ms (default DEFAULT_PENDING_COMMIT_WAIT_MS). */
  pendingCommitWaitMs?: number;
  /** Wall clock in epoch ms (default Date.now; injectable for tests). */
  now?: () => number;
}

/** Per-turn options of `open()` / `turn()`. */
export interface EncounterTurnOptions {
  /** Aborts the Speaker (client disconnect, barge-in, stream cancel). */
  signal?: AbortSignal;
  /** The student cut the patient off before this turn (affect signal). */
  studentInterrupted?: boolean;
  /**
   * t0 of this turn's latency, epoch ms: end of student speech (voice) or request start (text).
   * Default: the time `turn()` / `open()` was called.
   */
  t0?: number;
}

/**
 * What a transport gets for one reply. Deliberately narrow: no plan, no fact ids, so a transport
 * cannot leak hidden data by accident (the plan reaches clients only as turn_debug, debug only).
 */
export interface EncounterReply {
  replyId: string;
  turn: number;
  /** Emotion of this reply (also sent as `patient_emotion` before the reply is returned). */
  emotion: { label: EmotionLabel; intensity: Unit };
  /** Optional: this reply's affect dimensions (`plan.affect`), so a transport can read the zone against the persona baseline (#213, D-CM105). */
  affect?: Pick<AffectState, AffectDimension>;
  /** TTS settings for the agent's ttsNode (OpenAI adapter view, see PatientReply.tts). */
  tts: PatientReply["tts"];
  /** Clean text deltas; the Encounter records the first delta's time (text-mode firstAudioMs). */
  text: AsyncIterable<string>;
  /** Per-sentence view with tags, only if the engine provides it (PatientReply.segments, stage 2+). */
  segments?: PatientReply["segments"];
  /**
   * Since §5 0.1.14, external-speaker pipelines only (`EngineConfig.externalSpeaker`, e.g. realtime, T-CM10): the
   * instructions for the external speaker, copied from `PatientReply.speakerPrompt`. Holds released wording only.
   */
  speakerPrompt?: string;
  /** True if this reply ends the encounter (end trigger); `session_ended` follows its commit. */
  ending: boolean;
  /** Resolves when the Speaker stream ended or was aborted. */
  done: Promise<Pick<ReplyResult, "clean" | "aborted">>;
}

/** Measurements only the transport can make, passed with the commit. */
export interface EncounterCommitExtra {
  /**
   * e.g. voice: sttMs, ttsFirstAudioMs, firstAudioMs (t0 → first audio frame). Text mode: omit (first delta is used).
   * Since §2 0.3.3 the transport also passes the marks it observed (`marks.eou`, `transcriptFinal`, `ttsRequest`,
   * `ttsFirstAudio`, `firstAudio`, ms since t0); the Encounter merges them with the engine's `ReplyResult.timings.marks`.
   */
  latency?: Partial<TurnLatency>;
  /** Extra TurnLogLine events, e.g. "stt_empty". */
  events?: string[];
  /** Since §5 0.1.37 (#213): the reaction filler that played before this reply (voice); copied to `TurnLogLine.filler`. */
  filler?: TurnLogLine["filler"];
}

/**
 * Events of an Encounter. Only `kind: "state"` is client-safe: transports forward those (and only
 * those) to the browser. `turn_logged` carries hidden data (releases, because) for in-process
 * consumers such as a later debrief (K13) or live checker; never send it to a client.
 */
export type EncounterEvent =
  | { kind: "state"; event: VipStateEvent }
  | { kind: "turn_logged"; line: TurnLogLine };

/** One session, transport-free. Calls are sequential, like PatientEngine's. */
export interface Encounter {
  readonly sessionId: string;
  /** Effective debug flag (requested debug && allowDebug, then `set_debug`). */
  readonly debug: boolean;
  /** True after `session_ended` was emitted. */
  readonly ended: boolean;
  /** Reply awaiting its commit, if any. */
  readonly pendingReplyId: string | undefined;
  /**
   * Start the encounter: emits `session_started` and `patient_emotion`, returns the opener.
   * @param opts Signal and latency t0.
   * @returns The opener reply in flight.
   */
  open(opts?: EncounterTurnOptions): Promise<EncounterReply>;
  /**
   * One student turn: applies the pending commit rule, calls engine.respond, emits `patient_emotion`.
   * @param studentText Final transcript or typed text.
   * @param opts Signal, studentInterrupted, latency t0.
   * @returns The reply in flight.
   */
  turn(studentText: string, opts?: EncounterTurnOptions): Promise<EncounterReply>;
  /**
   * Report what was heard: commits to the engine, emits `turn_debug` (debug only) and `patient_body` (since 0.1.20:
   * student and tutor mode, only when the list of body points changed), writes the TurnLogLine, emits `turn_logged`,
   * and `session_ended {reason:"end_trigger"}` if the reply ended the encounter.
   * @param replyId Reply to commit.
   * @param spoken Heard text and interruption flag (text mode: full clean text, or the sent prefix + interrupted).
   * @param extra Transport-side latency and events.
   * @returns The engine's commit result (empty for unknown or already committed replies).
   */
  commit(replyId: string, spoken: SpokenReport, extra?: EncounterCommitExtra): Promise<CommitResult>;
  /**
   * Apply a control message (`end_session` → session_ended(user); `set_debug` → toggles debug if allowed).
   * Transports parse `vip.control` leniently and drop unknown types before calling this.
   * @param msg Parsed control message.
   * @returns Nothing.
   */
  control(msg: VipControlMessage): void;
  /**
   * Since §5 0.1.31 (OD-10, #77): one diagnostic order. Looks the result up in the case (`lookupDiagnostic`), emits
   * `diagnostic_result` in every mode (no debug gate), and writes one `OrderLogLine` through `TurnLogger.writeOrder`
   * when the logger has it. Never calls the engine and never changes the snapshot, so a result cannot change what
   * the patient says. Allowed before `open()`, while a reply is in flight, and repeatedly (same result each time).
   * `control({type:"order"})` calls it, but is ignored after the end instead of throwing.
   * Since §5 0.1.36 (#132): optional `region` for xray / mri (ignored for labs / ecg); the order line also gets
   * `region` (the result's region), `indication` (only when the case has an `indications` list) and `source`.
   * @param method What the student ordered.
   * @param region X-ray / MRI: the region to image.
   * @returns The result (also sent as `diagnostic_result`).
   * @throws After the session ended (`Encounter <id> has ended`), like `turn()`.
   */
  order(method: DiagnosticMethod, region?: ImagingRegion): DiagnosticResult;
  /**
   * End the encounter from the transport side (idempotent): emits `session_ended` once.
   * @param reason Why it ended.
   * @returns Nothing.
   */
  end(reason: "user" | "timeout" | "error"): void;
  /**
   * Subscribe to events (synchronous delivery, in order).
   * @param listener Called for every event.
   * @returns Unsubscribe function.
   */
  on(listener: (e: EncounterEvent) => void): () => void;
  /** Flush and close the turn logger. @returns Resolves when the log is on disk. */
  close(): Promise<void>;
}

/** Signature of `createEncounter` exported by @vip/engine (T-CM6). */
export type CreateEncounter = (opts: EncounterOptions) => Encounter;
