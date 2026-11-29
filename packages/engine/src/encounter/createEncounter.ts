/**
 * `createEncounter` (T-CM6 S1.0): transport-free session orchestration around one PatientEngine.
 * Contract and rules: packages/shared/src/encounter.ts (CONTRACTS §5 0.1.2+), brief docs/build/T-CM6-demo-integration.md §3.0.
 *
 * Owns: VipStateEvent construction (incl. the student-safe `patient_body`, ./bodyPoints.ts), the debug-gating /
 * leak rule, per-turn latency assembly (S1.0b, ./latency.ts), TurnLogLine writing (./buildTurnLogLine.ts) and the
 * pending-commit rule; since §5 0.1.31 also diagnostic orders (`order()`, OD-10 #77: lookup, `diagnostic_result`,
 * OrderLogLine; never touches the engine). Since §5 0.2.1 (#135) `turn()` also places the orders the brain heard in
 * the student's words (`reply.plan.orders`). Agent, server and CLI only adapt it.
 *
 * Edge cases (cold review 2026-11-28):
 *   - `late_commit` has no line of its own; it is attached to the next written line (lost if none follows).
 *   - `end()` / `close()` do not commit a reply that is still pending, so it gets no log line; a commit that
 *     arrives after `end()` is still logged.
 *   - A failed forced commit (pending-commit rule) is logged to stderr and does not block the next turn.
 */

import type {
  CommitResult,
  CreateEncounter,
  DiagnosticMethod,
  DiagnosticResult,
  Encounter,
  EncounterCommitExtra,
  EncounterEvent,
  EncounterOptions,
  EncounterReply,
  EncounterTurnOptions,
  ImagingRegion,
  MvpBehaviour,
  MvpFact,
  Ocean,
  OrderLogLine,
  PatientReply,
  TurnPlan,
  ReplyResult,
  SessionEndLine,
  SessionSnapshot,
  SpokenReport,
  TurnLatency,
  VipControlMessage,
  VipStateEvent,
} from "@vip/shared";
import { DEFAULT_PENDING_COMMIT_WAIT_MS } from "@vip/shared";
import { effectiveFacts } from "../director/caseView.js";
import { indicationFor, lookupDiagnostic } from "../diagnostics/lookup.js";
import { ReleaseRules } from "../director/releaseAllowed.js";
import { buildBodyPoints } from "./bodyPoints.js";
import { buildCaseDebug } from "./caseDebug.js";
import { buildTurnLogLine } from "./buildTurnLogLine.js";
import { assembleTurnLatency, hasCompleteSentence, type StreamTimes } from "./latency.js";
import { turnDirector, turnGuards } from "./turnGuards.js";
import { buildWithheld } from "./withheld.js";

/**
 * Max wait in commit() for the engine's `reply.done` (the transport has finished playback, so the stream normally
 * ended already). Guards against a transport that never consumed `reply.text`; the line is then logged with a
 * placeholder result and event `reply_result_missing`.
 */
const DONE_WAIT_MS = 1000;

/**
 * Max wait for `reply.done` when the pending-commit rule commits a reply itself (voice: the cut-off stream is still
 * draining after the barge-in abort). Short, because the next student turn waits for it.
 */
const FORCED_DONE_WAIT_MS = 150;

const EMPTY_COMMIT: CommitResult = { revealed: [], iceRevealed: [], unheard: [] };

/** A reply awaiting (or going through) its commit. */
interface PendingReply {
  reply: PatientReply;
  student: string;
  t0: number;
  brainStart: number;
  stream: StreamTimes;
  /** Events of this turn made by the Encounter itself (#135: `order:*`, `order_incomplete:*`); go onto its log line. */
  events: string[];
  commitStarted: boolean;
  /** Resolves when commit() starts for this reply. */
  started: Promise<void>;
  markStarted: () => void;
  /** Resolves when the commit finished (log written, events emitted). */
  settled: Promise<void>;
  markSettled: () => void;
}

/**
 * Promise with an external resolver.
 * @returns The promise and its resolve function.
 */
function deferred(): { promise: Promise<void>; resolve: () => void } {
  let resolve!: () => void;
  const promise = new Promise<void>((r) => (resolve = r));
  return { promise, resolve };
}

/**
 * Resolve with `p`'s value, or with undefined after `ms`.
 * @param p Promise to wait for.
 * @param ms Max wait in ms.
 * @returns The value or undefined on timeout.
 */
async function within<T>(p: Promise<T>, ms: number): Promise<T | undefined> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<undefined>((r) => (timer = setTimeout(() => r(undefined), ms)));
  try {
    return await Promise.race([p, timeout]);
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Wrap a reply's text stream to record first delta, first complete sentence and stream end.
 * @param src Engine text deltas.
 * @param times Receives epoch-ms observations.
 * @param now Clock.
 * @param signal Turn signal; an aborted stream gets no `replyEnd`.
 * @returns The same deltas.
 */
async function* tracked(
  src: AsyncIterable<string>,
  times: StreamTimes,
  now: () => number,
  signal?: AbortSignal,
): AsyncIterable<string> {
  let acc = "";
  for await (const delta of src) {
    if (delta) {
      times.firstDelta ??= now();
      acc += delta;
      if (times.firstSentenceReady === undefined && hasCompleteSentence(acc)) times.firstSentenceReady = now();
    }
    yield delta;
  }
  if (signal?.aborted) return;
  const end = now();
  if (times.firstSentenceReady === undefined && acc.trim()) times.firstSentenceReady = end;
  times.replyEnd = end;
}

/**
 * Stand-in result when the engine's `done` did not resolve in time (stream never consumed).
 * @returns A zero result marked aborted.
 */
function missingResult(): ReplyResult {
  return {
    raw: "",
    clean: "",
    sentences: [],
    aborted: true,
    usage: { inputTokens: 0, outputTokens: 0 },
    timings: { analyzeMs: 0, planMs: 0, speakerTotalMs: 0 },
  };
}

class EncounterImpl implements Encounter {
  /** Session id (= the engine's). */
  readonly sessionId: string;
  private debugOn: boolean;
  private endedFlag = false;
  private pending: PendingReply | undefined;
  /** In-flight commit, so turn() / close() can wait for it. */
  private committing: PendingReply | undefined;
  /** Replies committed by the pending-commit rule; a later commit for them is a `late_commit`. */
  private readonly forced = new Set<string>();
  /** Events to attach to the next log line (e.g. `late_commit`, which has no line of its own). */
  private carryEvents: string[] = [];
  private readonly listeners = new Set<(e: EncounterEvent) => void>();
  private readonly now: () => number;
  /** The persona's effective facts that carry a body point, in case-file order. */
  private readonly bodyFacts: MvpFact[];
  /** Last `patient_body` list sent (JSON), so an unchanged list is not re-sent; "[]" = nothing shown yet. */
  private lastBody = "[]";
  /** True once `case_debug` was sent (once per session, T-CM38 #67). */
  private caseDebugSent = false;
  /** Release rules of the persona (for `withheld`); undefined for an unknown persona. */
  private readonly rules: ReleaseRules | undefined;
  /** Epoch ms of `open()` (session duration). */
  private openedAt: number | undefined;
  /** Why the session ended (first `finish`), for the end line. */
  private endReason: SessionEndLine["reason"] | undefined;
  /** Turn lines written and event counts, for the session end line. */
  private turnLines = 0;
  private readonly counts = { brain_fallback: 0, stt_dropped: 0, release_blocked: 0 };
  /** True once the session end line was written. */
  private endLineWritten = false;
  /** True once `open()` emitted `session_started` (a `set_debug` before it is covered by `open()`). */
  private opened = false;

  /** @param opts Encounter options (engine, case, logger, mode, debug flags, models). */
  constructor(private readonly opts: EncounterOptions) {
    this.sessionId = opts.engine.sessionId;
    this.debugOn = opts.debug && opts.allowDebug;
    this.now = opts.now ?? Date.now;
    const { caseFile, engine } = opts;
    // effectiveFacts throws for an unknown persona; open() tolerates one too, so this must not throw either.
    const hasPersona = caseFile.personas.some((p) => p.id === engine.personaId);
    this.rules = hasPersona ? new ReleaseRules(caseFile, engine.personaId) : undefined;
    this.bodyFacts = hasPersona ? effectiveFacts(caseFile, engine.personaId).filter((f) => f.body) : [];
  }

  /** @returns Effective debug flag. */
  get debug(): boolean {
    return this.debugOn;
  }
  /** @returns True after `session_ended` was emitted. */
  get ended(): boolean {
    return this.endedFlag;
  }
  /** @returns Reply awaiting its commit, if any. */
  get pendingReplyId(): string | undefined {
    return this.pending?.reply.replyId;
  }

  /**
   * Start the encounter: `session_started`, then the opener and its `patient_emotion`.
   * @param opts Signal and latency t0.
   * @returns The opener in flight.
   */
  async open(opts: EncounterTurnOptions = {}): Promise<EncounterReply> {
    if (this.endedFlag) throw new Error(`Encounter ${this.sessionId} has ended`);
    const t0 = opts.t0 ?? this.now();
    this.opened = true;
    this.openedAt = this.now();
    const { engine, caseFile } = this.opts;
    const persona = caseFile.personas.find((p) => p.id === engine.personaId);
    this.writeStartLine(persona);
    this.emitState({
      type: "session_started",
      sessionId: this.sessionId,
      caseId: engine.caseId,
      personaId: engine.personaId,
      personaName: persona?.person.name ?? engine.personaId,
      doorNote: caseFile.medical.scenario.doorNote,
    });
    this.maybeSendCaseDebug();
    const brainStart = this.now();
    const reply = await engine.open(opts.signal);
    return this.start(reply, "", t0, brainStart, opts.signal);
  }

  /**
   * One student turn (pending-commit rule first).
   * @param studentText Final transcript or typed text.
   * @param opts Signal, studentInterrupted, latency t0.
   * @returns The reply in flight.
   */
  async turn(studentText: string, opts: EncounterTurnOptions = {}): Promise<EncounterReply> {
    const t0 = opts.t0 ?? this.now();
    if (this.endedFlag) throw new Error(`Encounter ${this.sessionId} has ended`);
    await this.resolvePending();
    if (this.endedFlag) throw new Error(`Encounter ${this.sessionId} has ended`);
    const brainStart = this.now();
    const reply = await this.opts.engine.respond(studentText, {
      ...(opts.signal ? { signal: opts.signal } : {}),
      ...(opts.studentInterrupted !== undefined ? { studentInterrupted: opts.studentInterrupted } : {}),
    });
    // #135: before start(), so the results reach the transport ahead of the reply's first delta.
    // Not on an aborted turn: its reply is discarded and, in voice mode, its text is sent again with the next
    // one (`reply_aborted`), which places the order then; placing it here too would place it twice.
    const orderEvents = opts.signal?.aborted ? [] : this.placeSpokenOrders(reply.plan.orders);
    return this.start(reply, studentText, t0, brainStart, opts.signal, orderEvents);
  }

  /**
   * Commit what was heard; writes the turn line (see Encounter.commit).
   * @param replyId Reply to commit.
   * @param spoken Heard text and interruption flag.
   * @param extra Transport latency and events.
   * @returns The engine's commit result (empty for unknown / already committed replies).
   */
  async commit(replyId: string, spoken: SpokenReport, extra: EncounterCommitExtra = {}): Promise<CommitResult> {
    const p = this.pending;
    if (!p || p.reply.replyId !== replyId) {
      if (this.forced.delete(replyId)) this.carryEvents.push("late_commit");
      return EMPTY_COMMIT;
    }
    return this.doCommit(p, spoken, extra, DONE_WAIT_MS);
  }

  /**
   * Apply a control message; unknown types are ignored.
   * @param msg Parsed control message.
   * @returns Nothing.
   */
  control(msg: VipControlMessage): void {
    if (msg.type === "end_session") this.end("user");
    else if (msg.type === "set_debug" && this.opts.allowDebug) {
      this.debugOn = msg.debug;
      // #129: every off -> on switch re-sends `case_debug` (the web drops it on off, so no tutor data is kept).
      if (!msg.debug) this.caseDebugSent = false;
      if (this.opened) this.maybeSendCaseDebug();
    } else if (msg.type === "order" && !this.endedFlag) this.order(msg.method, msg.region);
  }

  /**
   * One diagnostic order (OD-10, #77): look the result up in the case, emit `diagnostic_result` (every mode, no debug
   * gate) and write one OrderLogLine if the logger supports it. Never calls the engine; the snapshot is only read
   * for the turn counter.
   * Since #132: an optional region for xray / mri; the order line also says how the case rates the order. The line's
   * region and rating follow the result: an imaging order without a region counts as the region of the entry that
   * answered it.
   * @param method What the student ordered.
   * @param region X-ray / MRI: the region to image (ignored for labs / ecg).
   * @returns The result.
   */
  order(method: DiagnosticMethod, region?: ImagingRegion): DiagnosticResult {
    return this.placeOrder(method, region, "button");
  }

  /**
   * Place the orders the brain heard in the student's words this turn (#135; `TurnPlan.orders`, already guarded).
   * Labs / ECG and imaging with a region are placed like a menu order, logged with source "speech". Imaging without a
   * region places nothing (the patient asks back), unless the student named a body part that is no `ImagingRegion`
   * (`regionUnknown`): that order is placed without a region and answered by the case's region-less entry, else
   * "not available" (event `order_region_unknown:<method>` next to `order:<method>`), so nobody is asked "of what?"
   * in a loop. Never throws: a failed order becomes an event.
   * Not called for a turn whose signal is already aborted when the engine returns (see `turn()`).
   * @param orders The plan's orders, if any.
   * @returns Events for this turn's log line: `order:<method>[:<region>]`, `order_incomplete:<method>`,
   *   `order_region_unknown:<method>`, `order_failed:<method>`; empty when there is no order or `orderDetection` is
   *   false.
   */
  private placeSpokenOrders(orders: TurnPlan["orders"]): string[] {
    const events: string[] = [];
    if (!orders || this.opts.orderDetection === false) return events;
    for (const o of orders) {
      const imaging = o.method === "xray" || o.method === "mri";
      const otherRegion = imaging && !o.region && o.regionUnknown === true;
      if (imaging && !o.region && !otherRegion) {
        events.push(`order_incomplete:${o.method}`);
        continue;
      }
      try {
        const result = this.placeOrder(o.method, imaging ? o.region : undefined, "speech", otherRegion);
        events.push(`order:${o.method}${result.region ? `:${result.region}` : ""}`);
        if (otherRegion) events.push(`order_region_unknown:${o.method}`);
      } catch (err) {
        // E.g. the session ended while the engine was answering: the student's turn must still get its reply.
        console.error(`[encounter ${this.sessionId}] spoken order failed`, err);
        events.push(`order_failed:${o.method}`);
      }
    }
    return events;
  }

  /**
   * Place one order, whoever asked for it. `order()` is the menu path; an order taken from the doctor's words
   * (#135, {@link placeSpokenOrders}) calls this with "speech", so the public `order()` needs no extra parameter.
   * @param method What was ordered.
   * @param region X-ray / MRI: the region to image; dropped for labs / ecg.
   * @param source How the order was placed (logged only).
   * @param otherRegion #135: an X-ray / MRI of a body part that is no `ImagingRegion` (see `lookupDiagnostic`).
   * @returns The result.
   */
  private placeOrder(
    method: DiagnosticMethod,
    region: ImagingRegion | undefined,
    source: NonNullable<OrderLogLine["source"]>,
    otherRegion = false,
  ): DiagnosticResult {
    if (this.endedFlag) throw new Error(`Encounter ${this.sessionId} has ended`);
    const { caseFile, engine, logger, mode } = this.opts;
    const imagingRegion = method === "xray" || method === "mri" ? region : undefined;
    const patientSex = caseFile.personas.find((p) => p.id === engine.personaId)?.person.sex;
    const result = lookupDiagnostic(caseFile, method, imagingRegion, { ...(otherRegion ? { otherRegion } : {}), ...(patientSex ? { patientSex } : {}) });
    // Tutor data: goes into the log line only, never into the result or a state event. Rated with the result's region
    // (the ordered one, or the region of the entry that answered an order without one), so the line and the result
    // the student got describe the same study.
    const indication = indicationFor(caseFile, method, result.region);
    this.emitState({ type: "diagnostic_result", result });
    logger.writeOrder?.({
      v: "0.2",
      kind: "order",
      ts: new Date(this.now()).toISOString(),
      sessionId: this.sessionId,
      caseId: engine.caseId,
      personaId: engine.personaId,
      mode,
      turn: engine.snapshot().turn,
      method,
      available: result.available,
      ...(result.region ? { region: result.region } : {}),
      ...(indication ? { indication } : {}),
      source,
    });
    return result;
  }

  /**
   * Send the tutor-only `case_debug` once per on-switch, when debug is effective (same gate as `turn_debug`) and the persona
   * exists. Never in student mode.
   * @returns Nothing.
   */
  private maybeSendCaseDebug(): void {
    const { caseFile, engine } = this.opts;
    if (!this.debugOn || this.caseDebugSent || !caseFile.personas.some((p) => p.id === engine.personaId)) return;
    this.caseDebugSent = true;
    this.emitState({ type: "case_debug", case: buildCaseDebug(caseFile, engine.personaId) });
  }

  /**
   * End from the transport side; emits `session_ended` once.
   * @param reason Why it ended.
   * @returns Nothing.
   */
  end(reason: "user" | "timeout" | "error"): void {
    this.finish(reason);
  }

  /**
   * Subscribe to events.
   * @param listener Called synchronously for every event, in order.
   * @returns Unsubscribe function.
   */
  on(listener: (e: EncounterEvent) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  /**
   * Wait for an in-flight commit, then close the logger.
   * @returns Resolves when the log is on disk.
   */
  async close(): Promise<void> {
    if (this.committing) await this.committing.settled;
    this.writeEndLine();
    await this.opts.logger.close();
  }

  /**
   * Register a fresh reply as pending, emit `patient_emotion`, wrap it for the transport.
   * @param reply Engine reply.
   * @param student Student text of this turn ("" for the opener).
   * @param t0 Latency t0, epoch ms.
   * @param brainStart When the engine was called, epoch ms.
   * @param signal Turn signal.
   * @param events Events of this turn made by the Encounter (#135), for its log line.
   * @returns The transport view of the reply.
   */
  private start(
    reply: PatientReply,
    student: string,
    t0: number,
    brainStart: number,
    signal?: AbortSignal,
    events: string[] = [],
  ): EncounterReply {
    const started = deferred();
    const settled = deferred();
    const stream: StreamTimes = {};
    this.pending = {
      reply,
      student,
      t0,
      brainStart,
      stream,
      events,
      commitStarted: false,
      started: started.promise,
      markStarted: started.resolve,
      settled: settled.promise,
      markSettled: settled.resolve,
    };
    const { label, intensity } = reply.plan.affect;
    this.emitState({ type: "patient_emotion", turn: reply.turn, emotion: label, intensity, at: this.now() });
    return {
      replyId: reply.replyId,
      turn: reply.turn,
      emotion: { label, intensity },
      affect: {
        anxiety: reply.plan.affect.anxiety,
        irritation: reply.plan.affect.irritation,
        sadness: reply.plan.affect.sadness,
        pain: reply.plan.affect.pain,
        embarrassment: reply.plan.affect.embarrassment,
      },
      tts: reply.tts,
      text: tracked(reply.text, stream, this.now, signal),
      ...(reply.segments ? { segments: reply.segments } : {}),
      ...(reply.speakerPrompt !== undefined ? { speakerPrompt: reply.speakerPrompt } : {}),
      ending: reply.plan.end !== undefined,
      done: reply.done.then((r) => ({ clean: r.clean, aborted: r.aborted })),
    };
  }

  /**
   * Pending-commit rule: wait ≤ pendingCommitWaitMs for the pending reply's commit, else commit it as
   * interrupted with unknown heard text (event `commit_missing`); also waits for a commit already in flight.
   * @returns Resolves when no reply is pending any more.
   */
  private async resolvePending(): Promise<void> {
    const p = this.pending;
    if (p && !p.commitStarted)
      await within(p.started, this.opts.pendingCommitWaitMs ?? DEFAULT_PENDING_COMMIT_WAIT_MS);
    if (this.pending && !this.pending.commitStarted) {
      const missing = this.pending;
      this.forced.add(missing.reply.replyId);
      try {
        await this.doCommit(
          missing,
          { heardText: "", interrupted: true },
          { events: ["commit_missing"] },
          FORCED_DONE_WAIT_MS,
        );
      } catch (err) {
        // A failed forced commit must not cost the student's next turn.
        console.error(`[encounter ${this.sessionId}] forced commit failed`, err);
      }
    }
    if (this.committing) await this.committing.settled;
  }

  /**
   * Commit to the engine, then emit `turn_debug` (debug only), write the line, emit `turn_logged`, and end on an
   * end trigger.
   * @param p The pending reply.
   * @param spoken What was heard.
   * @param extra Transport latency and events.
   * @param doneWaitMs Max wait for `reply.done`.
   * @returns The engine's commit result.
   */
  private async doCommit(
    p: PendingReply,
    spoken: SpokenReport,
    extra: EncounterCommitExtra,
    doneWaitMs: number,
  ): Promise<CommitResult> {
    p.commitStarted = true;
    this.pending = undefined;
    this.committing = p;
    p.markStarted();
    const { engine, logger, mode, models } = this.opts;
    try {
      const commit = engine.commit(p.reply.replyId, spoken);
      const result = await within(p.reply.done, doneWaitMs);
      const events = [
        ...this.carryEvents.splice(0),
        ...p.events,
        ...(result?.events ?? []),
        ...(commit.events ?? []),
        ...(extra.events ?? []),
      ];
      if (!result) events.push("reply_result_missing");
      const latency: TurnLatency = assembleTurnLatency({
        t0: p.t0,
        brainStart: p.brainStart,
        ...(result ? { result } : {}),
        stream: p.stream,
        ...(extra.latency ? { extra: extra.latency } : {}),
        mode,
      });
      const snapshot = engine.snapshot();
      const line = buildTurnLogLine({
        mode,
        engine: this.opts.engineLabel ?? "engine@dev",
        ...(this.opts.pipeline ? { pipeline: this.opts.pipeline } : {}),
        models,
        snapshot,
        student: p.student,
        reply: p.reply,
        result: result ?? missingResult(),
        spoken,
        commit,
        latency,
        events,
        ...(result?.director ? { director: result.director } : {}),
        ...(extra.filler ? { filler: extra.filler } : {}),
        ...(this.rules ? { withheld: buildWithheld(this.rules, p.reply.plan, snapshot, events) } : {}),
      });
      const plan = p.reply.plan;
      this.countEvents(events);
      this.turnLines++;
      if (this.debugOn)
        this.emitState({
          type: "turn_debug",
          debug: {
            turn: plan.turn,
            topics: plan.analysis.topics,
            acts: plan.analysis.acts,
            released: plan.releases,
            iceReleased: plan.iceReleases,
            deflections: plan.deflections,
            ...turnGuards(result, events), // tutor/debug only (#49): flags + blocked releases
            ...turnDirector(result, events), // tutor/debug only (#49, §2 0.3.9): plan source + merged events
          },
          commit,
          rapport: plan.rapport,
          affect: plan.affect,
          latency,
          snapshot,
        });
      this.emitBody(plan.turn, snapshot);
      logger.write(line);
      this.emit({ kind: "turn_logged", line });
      if (plan.end) this.finish("end_trigger");
      return commit;
    } finally {
      if (this.committing === p) this.committing = undefined;
      p.markSettled();
    }
  }

  /**
   * Write the session start line (when the logger supports session lines).
   * @param persona The played persona, if the case has it.
   * @returns Nothing.
   */
  private writeStartLine(persona: { personality: { ocean?: Ocean; behaviour: MvpBehaviour } } | undefined): void {
    const { logger, engine, mode } = this.opts;
    if (!logger.writeSession || !persona) return;
    logger.writeSession({
      v: "0.2",
      kind: "session",
      phase: "start",
      ts: new Date(this.now()).toISOString(),
      sessionId: this.sessionId,
      caseId: engine.caseId,
      personaId: engine.personaId,
      mode,
      engine: this.opts.engineLabel ?? "engine@dev",
      ...(this.opts.pipeline ? { pipeline: this.opts.pipeline } : {}),
      personality: {
        ...(persona.personality.ocean ? { ocean: persona.personality.ocean } : {}),
        behaviour: persona.personality.behaviour,
      },
      switches: { ...(this.opts.switches ?? {}) },
    });
  }

  /**
   * Write the session end line once (reason, turn count, duration, event counts).
   * @returns Nothing.
   */
  private writeEndLine(): void {
    const { logger, engine, mode } = this.opts;
    if (this.endLineWritten || this.openedAt === undefined || !logger.writeSession) return;
    this.endLineWritten = true;
    const now = this.now();
    logger.writeSession({
      v: "0.2",
      kind: "session",
      phase: "end",
      ts: new Date(now).toISOString(),
      sessionId: this.sessionId,
      caseId: engine.caseId,
      personaId: engine.personaId,
      mode,
      reason: this.endReason ?? "closed",
      turns: this.turnLines,
      durationMs: now - this.openedAt,
      counts: { ...this.counts },
    });
  }

  /**
   * Add a turn's events to the session counts (`brain_fallback`, `stt_dropped*`, `release_blocked:*`).
   * @param events The turn's merged events.
   * @returns Nothing.
   */
  private countEvents(events: readonly string[]): void {
    for (const e of events) {
      if (e.startsWith("brain_fallback")) this.counts.brain_fallback++;
      else if (e.startsWith("stt_dropped")) this.counts.stt_dropped++;
      else if (e.startsWith("release_blocked:")) this.counts.release_blocked++;
    }
  }

  /**
   * Emit `patient_body` (student and tutor mode) if the body-figure list changed since the last one sent.
   * @param turn The committed turn.
   * @param snapshot Engine state after the commit.
   * @returns Nothing.
   */
  private emitBody(turn: number, snapshot: SessionSnapshot): void {
    if (this.bodyFacts.length === 0) return;
    const points = buildBodyPoints(this.bodyFacts, snapshot.facts);
    const json = JSON.stringify(points);
    if (json === this.lastBody) return;
    this.lastBody = json;
    this.emitState({ type: "patient_body", turn, points });
  }

  /**
   * Emit `session_ended` once (snapshot only with debug on).
   * @param reason Why it ended.
   * @returns Nothing.
   */
  private finish(reason: "end_trigger" | "user" | "timeout" | "error"): void {
    if (this.endedFlag) return;
    this.endedFlag = true;
    this.endReason = reason;
    this.emitState({
      type: "session_ended",
      reason,
      ...(this.debugOn ? { snapshot: this.opts.engine.snapshot() } : {}),
    });
  }

  /**
   * Emit a client-safe state event.
   * @param event The state event.
   * @returns Nothing.
   */
  private emitState(event: VipStateEvent): void {
    this.emit({ kind: "state", event });
  }

  /**
   * Deliver an event to all listeners; a throwing listener does not break the encounter.
   * @param e The event.
   * @returns Nothing.
   */
  private emit(e: EncounterEvent): void {
    for (const l of [...this.listeners]) {
      try {
        l(e);
      } catch (err) {
        console.error(`[encounter ${this.sessionId}] listener failed`, err);
      }
    }
  }
}

/**
 * Create an Encounter for one session.
 * @param opts Engine, case, logger, mode, debug flags, models (+ optional pipeline, engine label, wait, clock).
 * @returns The Encounter.
 */
export const createEncounter: CreateEncounter = (opts) => new EncounterImpl(opts);
