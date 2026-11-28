/**
 * TurnController: the LiveKit-free core of pipeline A in gated mode (T-CM10). It turns a final student transcript
 * (spoken or typed) into exactly one realtime response whose ONLY instructions are `reply.speakerPrompt`, and commits
 * what was heard back to the Encounter.
 *
 *   student text ─▶ encounter.turn(text) ─▶ reply.speakerPrompt ─▶ speak(prompt)  (= session.generateReply({instructions}))
 *   assistant item (heard text, interrupted) ─▶ encounter.commit(replyId, {heardText, interrupted}, {latency})
 *
 * Engine calls run one at a time (promise chain). A newer call aborts an older one that has not returned yet; a reply
 * that comes back after its abort is committed at once as interrupted with empty heard text (event `reply_aborted`),
 * like the cascade (`PatientAgent`), so the next turn does not wait for the Encounter's pending-commit rule.
 *
 * Why one `current` reply and no text matching (unlike the cascade): the Encounter holds a single pending reply, and
 * a new `turn()` force-commits an uncommitted older one itself (`commit_missing`), so an assistant item can only
 * belong to the newest reply. A late item of an older, already force-committed reply would be mistaken for the
 * newest one; that race is narrow (needs an item arriving after the next student turn started) and is listed as a
 * risk in the T-CM10 report.
 */
import type { Encounter, EncounterReply, VipStateEvent } from "@vip/shared";
import { LatencyTracker } from "../../latency.js";

/** The slice of {@link Encounter} the controller uses (a stub in tests). */
export type EncounterPort = Pick<Encounter, "open" | "turn" | "commit" | "ended">;

/**
 * An `EncounterReply` with the engine's `speakerPrompt`. The shared `EncounterReply` type does not carry the field yet
 * (CONTRACTS §5 0.1.3 puts it on `PatientReply` only); the Encounter must pass it through for `externalSpeaker`.
 */
export type ReplyWithPrompt = EncounterReply & { speakerPrompt?: string };

/** Constructor options of {@link TurnController}. */
export interface TurnControllerOptions {
  encounter: EncounterPort;
  /** Starts exactly one realtime response with these instructions (`session.generateReply({ instructions })`). */
  speak: (instructions: string) => void;
  /** Sends one `vip.state` event (recoverable `error` when an engine call fails). Default: none. */
  publish?: (e: VipStateEvent) => void;
  /** Logger for non-fatal problems (default console.warn). */
  log?: (line: string) => void;
  /** Wall clock in epoch ms (default Date.now; injectable for tests). */
  now?: () => number;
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

/** What the controller needs from an assistant `conversation_item_added`. */
export interface AssistantItemLike {
  textContent?: string | undefined;
  interrupted: boolean;
}

/**
 * Build the `encounter.commit` arguments for an assistant item.
 * @param item The assistant message (`textContent` is the output transcript, truncated at barge-in).
 * @returns The heard-text report.
 */
export function heardOfItem(item: AssistantItemLike): { heardText: string; interrupted: boolean } {
  return { heardText: item.textContent ?? "", interrupted: item.interrupted };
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
  /** Reply that was handed to the realtime model and has no commit yet. */
  private current: { replyId: string; tracker: LatencyTracker } | undefined;
  /** Tail of the engine-call chain. */
  private chain: Promise<void> = Promise.resolve();
  /** The newest call: its controller and whether it settled. */
  private last: { abort: AbortController; settled: boolean } | undefined;
  /** The student started a turn while the patient was speaking. */
  private bargedIn = false;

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
   * @returns Nothing.
   */
  noteUserTurnStarted(agentSpeaking: boolean): void {
    this.bargedIn ||= agentSpeaking;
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
    this.current?.tracker.onAgentSpeaking(at);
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
   * Answer one student turn (spoken: from `onUserTurnCompleted`; typed: from the text input callback).
   * @param turn The final text with its latency observations.
   * @returns Resolves when the realtime response was requested (or the turn failed or was skipped).
   */
  async turn(turn: StudentTurn): Promise<void> {
    const text = turn.text.trim();
    if (!text) return;
    const tracker = trackerForTurn(turn);
    let tookBargeIn = false;
    await this.run(
      tracker,
      (signal, t0) => {
        tookBargeIn = this.bargedIn;
        this.bargedIn = false;
        return this.opts.encounter.turn(text, { signal, t0, studentInterrupted: tookBargeIn });
      },
      () => {
        if (tookBargeIn) this.bargedIn = true;
      },
    );
  }

  /**
   * Commit what the student heard for the reply this assistant item belongs to (see the file header).
   * @param item The assistant message of `conversation_item_added`.
   * @returns Resolves when the Encounter has committed (never rejects).
   */
  async onAssistantItem(item: AssistantItemLike): Promise<void> {
    if (!item.interrupted) this.bargedIn = false;
    const cur = this.current;
    if (!cur) {
      this.log(`assistant item without a waiting reply (heard ${(item.textContent ?? "").length} chars); not committed`);
      return;
    }
    this.current = undefined;
    try {
      await this.opts.encounter.commit(cur.replyId, heardOfItem(item), { latency: cur.tracker.take() });
    } catch (e) {
      this.log(`commit failed: ${e instanceof Error ? e.message : String(e)}`);
    }
  }

  /**
   * Run one serialized engine call and hand its `speakerPrompt` to the realtime model.
   * @param tracker The turn's latency tracker.
   * @param call Performs the engine call (`encounter.open` / `turn`) with the call's signal and t0.
   * @param onNoReply Called when the call produced no spoken reply (restores the barge-in flag).
   * @returns Resolves when done (never rejects).
   */
  private async run(
    tracker: LatencyTracker,
    call: (signal: AbortSignal, t0: number) => Promise<EncounterReply>,
    onNoReply?: () => void,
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
        return;
      }
      const reply: ReplyWithPrompt = await call(abort.signal, tracker.t0Value ?? this.now());
      void drain(reply.text);
      if (abort.signal.aborted) {
        onNoReply?.();
        this.commitUnspoken(reply.replyId, "reply_aborted");
        return;
      }
      const prompt = reply.speakerPrompt?.trim();
      if (!prompt) {
        onNoReply?.();
        this.log(`reply ${reply.replyId} has no speakerPrompt (engine without externalSpeaker?); nothing to say`);
        this.opts.publish?.({ type: "error", message: "The patient could not answer just now.", recoverable: true });
        this.commitUnspoken(reply.replyId, "no_speaker_prompt");
        return;
      }
      this.current = { replyId: reply.replyId, tracker };
      try {
        this.opts.speak(prompt);
      } catch (e) {
        this.current = undefined;
        onNoReply?.();
        this.log(`speak failed: ${e instanceof Error ? e.message : String(e)}`);
        this.opts.publish?.({ type: "error", message: "The patient could not answer just now.", recoverable: true });
        this.commitUnspoken(reply.replyId, "speak_failed");
      }
    } catch (e) {
      onNoReply?.();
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
    this.opts.encounter
      .commit(replyId, { heardText: "", interrupted: true }, { events: [event] })
      .catch((e: unknown) => this.log(`commit of unspoken reply failed: ${e instanceof Error ? e.message : String(e)}`));
  }
}
