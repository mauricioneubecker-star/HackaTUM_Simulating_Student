/**
 * RealtimePatientAgent (T-CM10 S1.2, gated mode): the LiveKit hook mapping of pipeline A.
 *
 * Answers to the brief's open question (verified in the INSTALLED @livekit/agents 1.11.0 sources, `dist/` below):
 *
 * 1. Which hook gives the final student transcript before the reply, with `turnDetection: null`?
 *    None directly. With server turn detection off, `AgentActivity.userTurnCompletedImpl` (voice/agent_activity.js:2470)
 *    first calls `realtimeSession.commitAudio()` (:2478-2488), then `agent.onUserTurnCompleted(chatCtx, newMessage)` (:2536),
 *    and only afterwards its own `generateReply` (:2631). The hook's `newMessage` is EMPTY here: there is no STT in the
 *    session, so `info.newTranscript` is "" (audio_recognition.js:1430). The Realtime API transcribes the committed
 *    audio afterwards; that arrives as the session event `user_input_transcribed` (`isFinal`), emitted by
 *    `onInputAudioTranscriptionCompleted` (:1493-1520). So: `onUserTurnCompleted` waits for the next final transcript
 *    ({@link TranscriptInbox}), calls the engine, starts the reply itself and throws `voice.StopResponse`
 *    (:2536-2540: the hook's StopResponse returns before LiveKit's own `generateReply`).
 *
 * 2. `generateReply({instructions})` or `updateInstructions`?
 *    `session.generateReply({ instructions })` per turn. It reaches `RealtimeSession.generateReply(instructions)`
 *    (agent_activity.js:4214), which sends `response.create` with `response.instructions` (llm/openai_realtime/
 *    realtime_model.js:1850-1883). `updateInstructions` would send a persistent `session.update` (:645-658) that
 *    stays in the session and goes stale; per-response instructions do not.
 *
 * 3. Do per-turn instructions replace or append to the session instructions?
 *    The plugin APPENDS client-side: `realtime_model.js:709-716` builds `${session.instructions}\n${perTurn}` and puts
 *    that into `response.create.instructions` (which, at API level, overrides the session instructions for that one
 *    response, so the model sees session + per-turn text). Consequence: the Agent's session instructions are kept
 *    EMPTY (`""`, falsy, so the concatenation is skipped) and the model receives exactly `speakerPrompt` and nothing
 *    else in its instructions. (Not verified without a live run: how the API treats an empty session instruction.)
 *
 * Typed `lk.chat` input never reaches `onUserTurnCompleted`; `textInputCallback` (room_io/room_io.js:33, default
 * `interrupt()` + `generateReply({userInput})`) is replaced in `index.ts` by a callback that calls {@link handleTyped}.
 *
 * Commit: each reply is bound to the `SpeechHandle` `generateReply` returns and committed from its `chatItems` when the
 * handle is done (see `TurnController.ts`), not from a session-wide `conversation_item_added`.
 *
 * KNOWN GAP against brief §7 ("the realtime model never receives anything outside SpeakerContext"): the realtime
 * conversation keeps the student's committed audio and the model's own earlier replies, so the model hears more than
 * `speakerPrompt`. Only the INSTRUCTIONS are exactly `speakerPrompt`. Accepted and documented by the human in D-CM25
 * (no context stripping); measure it in the A/B run (S1.4).
 *
 * Audio leaves through the standard session audio output.
 */
import { voice } from "@livekit/agents";
import type { llm } from "@livekit/agents";
import type { Encounter, VipStateEvent } from "@vip/shared";
import { TranscriptInbox, type FinalTranscript } from "./TranscriptInbox.js";
import { TurnController } from "./TurnController.js";

/** Default wait for the realtime transcript of a committed turn, ms. */
export const DEFAULT_TRANSCRIPT_TIMEOUT_MS = 5000;

/** Constructor options of {@link RealtimePatientAgent}. */
export interface RealtimePatientAgentOptions {
  encounter: Pick<Encounter, "open" | "turn" | "commit" | "ended">;
  /** Sends one `vip.state` event (recoverable `error`). Default: none. */
  publish?: (e: VipStateEvent) => void;
  /** Logger for non-fatal problems (default console.warn). */
  log?: (line: string) => void;
  /** Wall clock in epoch ms (default Date.now; injectable for tests). */
  now?: () => number;
  /** Max wait for the realtime transcript of a turn (default {@link DEFAULT_TRANSCRIPT_TIMEOUT_MS}). */
  transcriptTimeoutMs?: number;
  /** Persona `timing.minInterruptionMs`: speech must last this long before it aborts an in-flight engine call (default 0). */
  minInterruptionMs?: number;
}

/** The patient in pipeline A: the realtime model speaks; this agent only decides when and with which instructions. */
export class RealtimePatientAgent extends voice.Agent {
  private readonly opts: RealtimePatientAgentOptions;
  private readonly now: () => number;
  private readonly log: (line: string) => void;
  /** Final transcripts of the realtime input transcription, fed by {@link noteTranscript}. */
  readonly inbox = new TranscriptInbox();
  /** Gated-mode turn logic (engine call, prompt injection, commit). */
  readonly controller: TurnController;
  /** End of the student's last speech (VAD), epoch ms: t0 of the voice turn. */
  private userStoppedAt: number | undefined;

  /**
   * @param opts Encounter, optional publisher / logger / clock / transcript timeout.
   */
  constructor(opts: RealtimePatientAgentOptions) {
    // Empty on purpose: the plugin prepends session instructions to per-turn ones (see file header, answer 3).
    super({ instructions: "" });
    this.opts = opts;
    this.now = opts.now ?? Date.now;
    this.log = opts.log ?? ((l) => console.warn(`[vip] ${l}`));
    this.controller = new TurnController({
      encounter: opts.encounter,
      speak: (instructions) => this.session.generateReply({ instructions }),
      ...(opts.publish ? { publish: opts.publish } : {}),
      log: this.log,
      now: this.now,
      ...(opts.minInterruptionMs ? { minInterruptionMs: opts.minInterruptionMs } : {}),
    });
  }

  /**
   * The student's VAD speech state changed.
   * @param newState `user_state_changed.newState`.
   * @param agentSpeaking `session.agentState === "speaking"`.
   * @param at Boundary time, epoch ms (`speechTimestamp ?? createdAt`).
   * @returns Nothing.
   */
  noteUserState(newState: string, agentSpeaking: boolean, at: number): void {
    if (newState === "speaking") this.controller.noteUserTurnStarted(agentSpeaking);
    else if (newState === "listening") {
      this.userStoppedAt = at;
      this.controller.noteUserTurnEnded();
    }
  }

  /**
   * Typed input is about to interrupt the patient: flags the barge-in and aborts a running engine call at once (no
   * minimum speech duration applies to typing).
   * @param agentSpeaking `session.agentState === "speaking"`.
   * @returns Nothing.
   */
  noteTypedInput(agentSpeaking: boolean): void {
    this.controller.noteUserTurnStarted(agentSpeaking, true);
  }

  /**
   * A final realtime input transcription arrived (`user_input_transcribed`, `isFinal`).
   * @param text The transcript (may be empty).
   * @param at Epoch ms.
   * @param itemId Realtime item id of the event, if any (a final of a timed-out turn is dropped by id).
   * @returns Nothing.
   */
  noteTranscript(text: string, at: number, itemId?: string | null): void {
    this.inbox.push({ text, at, ...(itemId ? { itemId } : {}) });
  }

  /**
   * A partial (non-final) realtime input transcription arrived: its item is in transcription.
   * @param itemId Realtime item id of the event.
   * @returns Nothing.
   */
  notePartialTranscript(itemId: string): void {
    this.inbox.notePartial(itemId);
  }

  /**
   * Speak the opener: `encounter.open()` then one realtime response with its speakerPrompt.
   * @returns Resolves when the response was requested.
   */
  override async onEnter(): Promise<void> {
    await this.controller.open();
  }

  /**
   * Spoken turn ended (VAD + endpointing; the audio is already committed). Waits for the realtime transcript, runs the
   * engine, starts the reply with `speakerPrompt` as its only instructions, then stops LiveKit's own reply.
   * @param _chatCtx Unused (the hook's message has no text, see file header).
   * @param _newMessage Unused.
   * @returns Never resolves normally.
   * @throws voice.StopResponse Always, so LiveKit does not generate a second reply.
   */
  override async onUserTurnCompleted(_chatCtx: llm.ChatContext, _newMessage: llm.ChatMessage): Promise<void> {
    const hookAt = this.now();
    // t0 and the stale-transcript drop happen BEFORE the wait: the audio was committed just before this hook, so any
    // transcript already queued belongs to an older turn (see TranscriptInbox).
    const t0 = this.userStoppedAt ?? hookAt;
    const stale = this.inbox.drainQueued();
    if (stale.length > 0) this.log(`dropped ${stale.length} stale realtime transcript(s) of an older turn`);
    const t: FinalTranscript | undefined = await this.inbox.next(this.opts.transcriptTimeoutMs ?? DEFAULT_TRANSCRIPT_TIMEOUT_MS);
    if (this.opts.encounter.ended) throw new voice.StopResponse();
    if (!t) {
      const late = this.inbox.markLate();
      this.log(`no realtime transcript for the committed turn; no reply (late item ids: ${late.join(",") || "none"})`);
      this.opts.publish?.({ type: "error", message: "The patient did not catch that.", recoverable: true });
    } else {
      // An empty transcript (cough, noise) still goes to the controller: it re-sends unanswered earlier text, if any.
      await this.controller.turn({
        text: t.text,
        t0,
        eouMs: Math.max(0, hookAt - t0),
        transcriptAt: t.at,
      });
    }
    throw new voice.StopResponse();
  }

  /**
   * Typed `lk.chat` input: same path as speech (engine, speakerPrompt, one realtime response).
   * @param text The typed text.
   * @returns Resolves when the realtime response was requested.
   */
  async handleTyped(text: string): Promise<void> {
    await this.controller.turn({ text, t0: this.now() });
  }

  /**
   * The patient started speaking (`agent_state_changed` to speaking): `firstAudio` mark.
   * @param at Epoch ms.
   * @returns Nothing.
   */
  noteAgentSpeaking(at: number): void {
    this.controller.noteAgentSpeaking(at);
  }

  /**
   * LiveKit decided an interruption was false.
   * @returns Nothing.
   */
  noteFalseInterruption(): void {
    this.controller.noteFalseInterruption();
  }
}
