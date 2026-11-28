/**
 * TurnController: the LiveKit-free core of pipeline A in gated mode (T-CM10). It turns a final student transcript
 * (spoken or typed) into exactly one realtime response whose ONLY instructions are `reply.speakerPrompt`, and commits
 * what was heard back to the Encounter.
 *
 *   student text ─▶ encounter.turn(text) ─▶ reply.speakerPrompt ─▶ speak(prompt)  (= session.generateReply({instructions}))
 *   SpeechHandle done (its `chatItems`: heard text, interrupted) ─▶ encounter.commit(replyId, {heardText, interrupted}, {latency})
 *
 * Engine calls run one at a time (promise chain). A newer call aborts an older one that has not returned yet, and a
 * new student speech start aborts the in-flight engine call ({@link noteUserTurnStarted}); a reply that comes back
 * after its abort is committed at once as interrupted with empty heard text (event `reply_aborted`), like the cascade
 * (`PatientAgent`), so the next turn does not wait for the Encounter's pending-commit rule.
 *
 * Reply to item matching: every spoken reply is bound to the `SpeechHandle` that `session.generateReply` returned
 * (voice/speech_handle.js: `addDoneCallback` :291, `chatItems` :215, `exception()`). `_itemAdded` pushes the assistant
 * message into `chatItems` (agent_activity.js:3787) before the handle is marked done, so the done callback commits
 * exactly that reply's heard text. A handle that ends without an assistant item (barge-in before any audio, or a failed
 * / timed-out response, realtime_model.js:1867 rejects after 10 s) is committed at once as unspoken, and a failure also
 * publishes a recoverable error. No text matching, no "newest reply" guess.
 *
 * Round-2 review: (a) student text whose engine call was aborted stays in `pending` and is sent joined with the next
 * non-empty turn (like the cascade's `pickEngineCall`); an empty turn (noise) re-sends it. (b) New speech aborts the
 * in-flight engine call only after `minInterruptionMs` (persona timing, same value as LiveKit's interruption
 * `minDuration`, turnHandling.ts). (c) LiveKit's 5 s interruption watchdog (speech_handle.js:332-344) may mark a handle
 * done before the reply task adds its item (agent_activity.js:3787; `_itemAdded` still pushes it later, :510-517): if
 * audio had started, the done callback polls for that item for at most `lateItemWaitMs` (250 ms, under the Encounter's
 * 300 ms pending-commit wait) before committing the reply as unspoken. Not verifiable without a live run.
 */
import type { Encounter, EncounterReply, VipStateEvent } from "@vip/shared";
import { LatencyTracker } from "../../latency.js";

/** The slice of {@link Encounter} the controller uses (a stub in tests). */
export type EncounterPort = Pick<Encounter, "open" | "turn" | "commit" | "ended">;

/** A reply handed to the realtime model, bound to its speech handle. */
interface SpokenReply {
  replyId: string;
  tracker: LatencyTracker;
  /** True once its commit was started (guards against a second commit). */
  committed: boolean;
  /** True once the patient's audio started (`noteAgentSpeaking` while this was the newest reply). */
  audioStarted: boolean;
}

/** Default max wait for a late assistant item after the handle was marked done with audio already started, ms. */
export const DEFAULT_LATE_ITEM_WAIT_MS = 250;
/** Poll interval of that wait, ms. */
const LATE_ITEM_POLL_MS = 10;

/** Constructor options of {@link TurnController}. */
export interface TurnControllerOptions {
  encounter: EncounterPort;
  /**
   * Starts exactly one realtime response with these instructions (`session.generateReply({ instructions })`) and
   * returns its speech handle; the controller commits from the handle's `chatItems` when it is done.
   */
  speak: (instructions: string) => SpeechHandleLike;
  /** Sends one `vip.state` event (recoverable `error` when an engine call fails). Default: none. */
  publish?: (e: VipStateEvent) => void;
  /** Logger for non-fatal problems (default console.warn). */
  log?: (line: string) => void;
  /** Wall clock in epoch ms (default Date.now; injectable for tests). */
  now?: () => number;
  /**
   * Persona `timing.minInterruptionMs`: new student speech aborts the in-flight engine call only after it lasted this
   * long (a cough must not kill the reply). Default 0 (abort at once).
   */
  minInterruptionMs?: number;
  /**
   * Max wait for a late assistant item when a handle is done without one although audio had started (LiveKit's 5 s
   * interruption watchdog, speech_handle.js:332-344). Must stay below the Encounter's 300 ms pending-commit wait.
   * Default {@link DEFAULT_LATE_ITEM_WAIT_MS}.
   */
  lateItemWaitMs?: number;
}

/** One student turn as the controller needs it. */
export interface StudentTurn {
  /** Final transcript (realtime input transcription) or typed text. */
  text: string;
  /** t0 of the turn's latency, epoch ms: end of student speech (voice) or the time the text arrived (typed). */
  t0: number;
  /** Delay from t0 to the turn being committed (voice only; becomes `marks.eou`). */
  eouMs?: number;
  /** When the final transcript arrived, epoch ms (voice only; becomes `marks.transcriptFinal`). */
  transcriptAt?: number;
}

/** The slice of LiveKit's `SpeechHandle` the controller uses (a stub in tests). */
export interface SpeechHandleLike {
  addDoneCallback(callback: (sh: SpeechHandleLike) => void): void;
  /** Chat items the speech produced (assistant message with the heard text, truncated at barge-in). */
  readonly chatItems: readonly AssistantItemLike[];
  /** Error the speech ended with, if any (failed or timed-out response). */
  exception(): unknown;
}

/** A chat item of a speech handle (structural subset of LiveKit's `ChatItem`). */
export interface AssistantItemLike {
  type?: string;
  role?: string;
  textContent?: string | undefined;
  interrupted?: boolean;
}

/**
 * Build the `encounter.commit` arguments for an assistant item.
 * @param item The assistant message (`textContent` is the output transcript, truncated at barge-in).
 * @returns The heard-text report.
 */
export function heardOfItem(item: AssistantItemLike): { heardText: string; interrupted: boolean } {
  return { heardText: item.textContent ?? "", interrupted: item.interrupted === true };
}

/**
 * Build the latency tracker of a new turn from what pipeline A can observe: t0, `eou` (turn commit delay) and
 * `transcriptFinal` (realtime input transcription arrival). `firstAudio` is added later from the agent state change;
 * `ttsRequest` / `ttsFirstAudio` stay absent (no TTS hop).
 * @param turn The student turn (or `{ t0 }` only for the opener and typed input).
 * @returns The tracker.
 */
export function trackerForTurn(turn: Pick<StudentTurn, "t0" | "eouMs" | "transcriptAt">): LatencyTracker {
  const t = new LatencyTracker();
  t.setT0(turn.t0);
  if (turn.eouMs !== undefined) t.onEou(turn.eouMs);
  if (turn.transcriptAt !== undefined) t.onFinalTranscript(turn.transcriptAt);
  return t;
}

/**
 * Consume a reply's text to its end, ignoring it (lets the engine's `done` resolve; an external-speaker reply has no
 * text items, so this ends at once).
 * @param text Reply text deltas.
 * @returns Resolves when drained (never rejects).
 */
async function drain(text: AsyncIterable<string>): Promise<void> {
  try {
    for await (const _ of text) {
      /* discard */
    }
  } catch {
    /* an aborted or failed stream is fine here */
  }
}

/** Gated-mode turn logic of pipeline A. */
export class TurnController {
  private readonly opts: TurnControllerOptions;
  private readonly now: () => number;
  private readonly log: (line: string) => void;
  private opened = false;
  /** Newest reply handed to the realtime model (receives the `firstAudio` mark); older ones commit via their own handle. */
  private current: SpokenReply | undefined;
  /** Tail of the engine-call chain. */
  private chain: Promise<void> = Promise.resolve();
  /** The newest call: its controller and whether it settled. */
  private last: { abort: AbortController; settled: boolean } | undefined;
  /** The student started a turn while the patient was speaking. */
  private bargedIn = false;
  /** Student text no reply was started for yet (its engine call was aborted); joined with the next turn's text. */
  private pending: string[] = [];
  /** Timer that aborts the in-flight engine call once new speech lasted `minInterruptionMs`. */
  private abortTimer: ReturnType<typeof setTimeout> | undefined;

  /**
   * @param opts Encounter, speak function, optional publisher / logger / clock.
   */
  constructor(opts: TurnControllerOptions) {
    this.opts = opts;
    this.now = opts.now ?? Date.now;
    this.log = opts.log ?? ((l) => console.warn(`[vip] ${l}`));
  }

  /**
   * A student turn starts (VAD `user_state_changed` to speaking, or the typed-input callback before LiveKit interrupts).
   * `studentInterrupted` of the next engine turn is true if any start of the turn happened while the patient spoke.
   * @param agentSpeaking `session.agentState === "speaking"` at that moment.
   * @param immediate Abort the in-flight engine call at once (typed input), ignoring `minInterruptionMs`.
   * @returns Nothing.
   */
  noteUserTurnStarted(agentSpeaking: boolean, immediate = false): void {
    this.bargedIn ||= agentSpeaking;
    // A reply whose engine call is still running is stale once the student speaks again: abort it (its reply, if the
    // engine returns one anyway, is committed as `reply_aborted` and never voiced; its text is kept, see `pending`).
    // Only after the speech lasted `minInterruptionMs`, so a cough does not kill the reply. A reply already handed to
    // the realtime model is stopped by LiveKit's own interruption (agent_activity.js:2014-2030), not here.
    const min = this.opts.minInterruptionMs ?? 0;
    if (immediate || min <= 0) {
      this.abortInFlight();
      return;
    }
    if (this.abortTimer) return;
    this.abortTimer = setTimeout(() => {
      this.abortTimer = undefined;
      this.abortInFlight();
    }, min);
    this.abortTimer.unref?.();
  }

  /**
   * The student's speech ended (VAD `user_state_changed` to listening): speech shorter than `minInterruptionMs` does
   * not abort the engine call.
   * @returns Nothing.
   */
  noteUserTurnEnded(): void {
    clearTimeout(this.abortTimer);
    this.abortTimer = undefined;
  }

  /**
   * Abort the newest engine call if it has not returned yet.
   * @returns Nothing.
   */
  private abortInFlight(): void {
    if (this.last && !this.last.settled) this.last.abort.abort();
  }

  /**
   * LiveKit decided an interruption was false (the patient resumes).
   * @returns Nothing.
   */
  noteFalseInterruption(): void {
    this.bargedIn = false;
  }

  /**
   * The patient started speaking: `firstAudio` mark of the reply handed to the model last.
   * @param at Epoch ms (`agent_state_changed.createdAt`).
   * @returns Nothing.
   */
  noteAgentSpeaking(at: number): void {
    if (this.current) {
      this.current.audioStarted = true;
      this.current.tracker.onAgentSpeaking(at);
    }
  }

  /**
   * Speak the encounter's opener (`encounter.open`), once.
   * @returns Resolves when the realtime response was requested (or the opener failed or was skipped).
   */
  async open(): Promise<void> {
    if (this.opened) return;
    const tracker = trackerForTurn({ t0: this.now() });
    await this.run(tracker, (signal, t0) => {
      this.opened = true; // attempted once: an aborted or failed opener is not retried (no second session_started)
      return this.opts.encounter.open({ signal, t0 });
    });
  }

  /**
   * Answer one student turn (spoken: from `onUserTurnCompleted`; typed: from the text input callback). Unanswered
   * earlier text (its engine call was aborted) is joined with this text, like the cascade's `pickEngineCall`. An empty
   * text (cough, noise) re-sends the unanswered text, if any, so the student is not left in silence.
   * @param turn The final text with its latency observations.
   * @returns Resolves when the realtime response was requested (or the turn failed or was skipped).
   */
  async turn(turn: StudentTurn): Promise<void> {
    const text = turn.text.trim();
    if (text) {
      this.pending.push(text);
    } else {
      // Noise: wait for the running call (it may still be unwinding after an abort), then re-send what is unanswered.
      await this.chain;
      if (this.pending.length === 0 || (this.last && !this.last.settled)) return;
    }
    const tracker = trackerForTurn(turn);
    let tookBargeIn = false;
    let taken: string[] = [];
    await this.run(
      tracker,
      (signal, t0) => {
        tookBargeIn = this.bargedIn;
        this.bargedIn = false;
        taken = this.pending.splice(0);
        return this.opts.encounter.turn(taken.join(" "), { signal, t0, studentInterrupted: tookBargeIn });
      },
      () => {
        if (tookBargeIn) this.bargedIn = true;
      },
      () => {
        // aborted: keep what the engine call carried, ahead of any newer text
        this.pending = [...taken, ...this.pending];
        taken = [];
      },
    );
  }

  /**
   * A reply's speech handle is done: commit what was heard (its assistant item), or, without an item (barge-in before
   * any audio, failed or timed-out response), commit it at once as unspoken; a failure also publishes an error.
   * @param rec The reply bound to the handle.
   * @param sh The finished handle.
   * @returns Resolves when the Encounter has committed (never rejects).
   */
  private async onSpeechDone(rec: SpokenReply, sh: SpeechHandleLike): Promise<void> {
    if (rec.committed) return;
    rec.committed = true;
    if (this.current === rec) this.current = undefined;
    const isAssistant = (i: AssistantItemLike): boolean => i.type === "message" && i.role === "assistant";
    let item = sh.chatItems.findLast(isAssistant);
    // LiveKit's interruption watchdog can mark the handle done before the reply task added its item
    // (agent_activity.js:3787); `_itemAdded` still pushes it afterwards (speech_handle.js:510-517). If audio had
    // started, give it a bounded moment before committing the reply as unspoken.
    if (!item && rec.audioStarted && !sh.exception()) {
      const until = Date.now() + (this.opts.lateItemWaitMs ?? DEFAULT_LATE_ITEM_WAIT_MS);
      while (!item && Date.now() < until) {
        await new Promise<void>((r) => setTimeout(r, LATE_ITEM_POLL_MS));
        item = sh.chatItems.findLast(isAssistant);
      }
    }
    if (item) {
      if (!item.interrupted) this.bargedIn = false;
      try {
        await this.opts.encounter.commit(rec.replyId, heardOfItem(item), { latency: rec.tracker.take() });
      } catch (e) {
        this.log(`commit failed: ${e instanceof Error ? e.message : String(e)}`);
      }
      return;
    }
    if (this.opts.encounter.ended) return;
    const err = sh.exception();
    if (err) {
      this.log(`realtime response failed: ${err instanceof Error ? err.message : String(err)}`);
      this.opts.publish?.({ type: "error", message: "The patient could not answer just now.", recoverable: true });
    }
    this.commitUnspoken(rec.replyId, err ? "response_failed" : "reply_aborted");
  }

  /**
   * Run one serialized engine call and hand its `speakerPrompt` to the realtime model.
   * @param tracker The turn's latency tracker.
   * @param call Performs the engine call (`encounter.open` / `turn`) with the call's signal and t0.
   * @param onNoReply Called when the call produced no spoken reply (restores the barge-in flag).
   * @param onAbort Called when the call was aborted (after `onNoReply`).
   * @returns Resolves when done (never rejects).
   */
  private async run(
    tracker: LatencyTracker,
    call: (signal: AbortSignal, t0: number) => Promise<EncounterReply>,
    onNoReply?: () => void,
    onAbort?: () => void,
  ): Promise<void> {
    const abort = new AbortController();
    // Abort the previous call if it has not returned yet (running, or queued behind another one).
    if (this.last && !this.last.settled) this.last.abort.abort();
    const self = { abort, settled: false };
    this.last = self;
    const prev = this.chain;
    let settle!: () => void;
    this.chain = new Promise<void>((r) => (settle = r));
    const encounter = this.opts.encounter;
    try {
      await prev;
      if (abort.signal.aborted || encounter.ended) {
        onNoReply?.();
        if (abort.signal.aborted) onAbort?.();
        return;
      }
      const reply = await call(abort.signal, tracker.t0Value ?? this.now());
      void drain(reply.text);
      if (abort.signal.aborted) {
        onNoReply?.();
        onAbort?.();
        this.commitUnspoken(reply.replyId, "reply_aborted");
        return;
      }
      const prompt = reply.speakerPrompt?.trim();
      if (!prompt) {
        onNoReply?.();
        this.log(`reply ${reply.replyId} has no speakerPrompt (engine without externalSpeaker?); nothing to say`);
        if (!encounter.ended) this.opts.publish?.({ type: "error", message: "The patient could not answer just now.", recoverable: true });
        this.commitUnspoken(reply.replyId, "no_speaker_prompt");
        return;
      }
      if (encounter.ended) {
        onNoReply?.();
        return;
      }
      const rec: SpokenReply = { replyId: reply.replyId, tracker, committed: false, audioStarted: false };
      this.current = rec;
      try {
        const handle = this.opts.speak(prompt);
        handle.addDoneCallback((sh) => {
          this.onSpeechDone(rec, sh).catch((e: unknown) => this.log(`speech done handling failed: ${String(e)}`));
        });
      } catch (e) {
        rec.committed = true;
        this.current = undefined;
        onNoReply?.();
        this.log(`speak failed: ${e instanceof Error ? e.message : String(e)}`);
        if (!encounter.ended) this.opts.publish?.({ type: "error", message: "The patient could not answer just now.", recoverable: true });
        this.commitUnspoken(reply.replyId, "speak_failed");
      }
    } catch (e) {
      onNoReply?.();
      if (abort.signal.aborted) onAbort?.();
      if (abort.signal.aborted || encounter.ended) return;
      this.log(`engine call failed: ${e instanceof Error ? e.message : String(e)}`);
      this.opts.publish?.({ type: "error", message: "The patient could not answer just now.", recoverable: true });
    } finally {
      self.settled = true;
      settle();
    }
  }

  /**
   * Commit a reply nobody will hear: interrupted, empty heard text, the given event.
   * @param replyId The unspoken reply.
   * @param event Turn-log event (`reply_aborted`, `no_speaker_prompt`, `speak_failed`).
   * @returns Nothing (a failed commit is logged).
   */
  private commitUnspoken(replyId: string, event: string): void {
    if (this.opts.encounter.ended) return;
    this.opts.encounter
      .commit(replyId, { heardText: "", interrupted: true }, { events: [event] })
      .catch((e: unknown) => this.log(`commit of unspoken reply failed: ${e instanceof Error ? e.message : String(e)}`));
  }
}
