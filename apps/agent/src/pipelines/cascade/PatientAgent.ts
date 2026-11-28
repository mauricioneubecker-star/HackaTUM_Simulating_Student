/**
 * PatientAgent (brief §4.3): the cascade hook mapping. The engine is called ONLY in `llmNode` (typed `lk.chat`
 * input never reaches `onUserTurnCompleted`); audio goes only through the session's standard audio output.
 */
import { tts as lkTts, toStream, voice } from "@livekit/agents";
import type { llm } from "@livekit/agents";
import { ReadableStream } from "node:stream/web";
import type { AudioFrame } from "@livekit/rtc-node";
import type { Encounter, EncounterReply, PersonaProfile } from "@vip/shared";
import type { LatencyTracker } from "../../latency.js";
import type { TtsAdapter } from "../../providers/index.js";
import { pickEngineCall, takeAwaitingReply, type AwaitingReply } from "./pickEngineCall.js";

/** Constructor options of {@link PatientAgent}. */
export interface PatientAgentOptions {
  encounter: Encounter;
  profile: PersonaProfile;
  tts: TtsAdapter;
  tracker: LatencyTracker;
  /** Logger for non-fatal problems (default console.warn). */
  log?: (line: string) => void;
}

/** The patient: LiveKit agent whose "LLM" is the engine behind the Encounter. */
export class PatientAgent extends voice.Agent {
  private readonly opts: PatientAgentOptions;
  private opened = false;
  private handledId: string | undefined;
  private lastUserEnd: number | undefined;
  private current: EncounterReply | undefined;
  private readonly awaiting: AwaitingReply[] = [];

  /**
   * @param opts Encounter, persona profile, TTS adapter, latency tracker.
   */
  constructor(opts: PatientAgentOptions) {
    super({ instructions: "The patient's words come from the engine; this prompt is never sent to an LLM." });
    this.opts = opts;
  }

  /**
   * Remember when the student stopped speaking (t0 of the next turn).
   * @param at Epoch ms (`user_state_changed` speaking to listening).
   * @returns Nothing.
   */
  noteUserStoppedSpeaking(at: number): void {
    this.lastUserEnd = at;
    this.opts.tracker.setT0(at);
  }

  /**
   * Start the conversation: `generateReply()` makes `llmNode` open the encounter.
   * @returns Resolves when the request was queued.
   */
  override async onEnter(): Promise<void> {
    this.session.generateReply();
  }

  /**
   * Engine call for this LLM request; returns the reply text as a stream (cancel aborts the engine turn).
   * @param chatCtx Chat context; its last user message is the student's input (spoken or typed).
   * @returns Text stream, or null when there is nothing new to answer.
   */
  override async llmNode(chatCtx: llm.ChatContext): Promise<ReadableStream<string> | null> {
    const call = pickEngineCall(chatCtx.items, this.handledId, this.opened);
    if (call.kind === "none") return null;
    const abort = new AbortController();
    let t0 = Date.now();
    if (call.kind === "turn") {
      this.handledId = call.itemId;
      t0 = this.lastUserEnd ?? t0;
      this.lastUserEnd = undefined;
      this.opts.tracker.setT0(t0);
    } else {
      this.opened = true;
      this.opts.tracker.setT0(t0);
    }
    const turnOpts = { signal: abort.signal, t0 };
    const reply =
      call.kind === "open"
        ? await this.opts.encounter.open(turnOpts)
        : await this.opts.encounter.turn(call.text, { ...turnOpts, studentInterrupted: call.studentInterrupted });
    this.current = reply;
    const entry: AwaitingReply = { replyId: reply.replyId, text: "" };
    this.awaiting.push(entry);
    return replyStream(reply.text, abort, entry);
  }

  /**
   * TTS with this reply's voice, instructions and speed (provider adapter builds the TTS instance).
   * @param text Reply text stream.
   * @returns Audio frames, or null if there is no current reply.
   */
  override async ttsNode(text: ReadableStream<string> | AsyncIterable<string>): Promise<ReadableStream<AudioFrame> | null> {
    const reply = this.current;
    if (!reply) return null;
    const input = text instanceof ReadableStream ? text : toStream(text);
    this.opts.tracker.onTtsRequest(Date.now());
    const adapter = this.opts.tts.forReply({ tts: reply.tts }, this.opts.profile.voice);
    const stream = adapter.stream({ connOptions: this.session.connOptions.ttsConnOptions });
    stream.updateInputStream(input);
    let closed = false;
    const cleanup = async (): Promise<void> => {
      if (closed) return;
      closed = true;
      stream.close();
      await input.cancel("tts node cleanup").catch(() => {});
    };
    return new ReadableStream<AudioFrame>({
      async start(controller) {
        try {
          for await (const chunk of stream) {
            if (chunk === lkTts.SynthesizeStream.END_OF_STREAM) break;
            controller.enqueue(chunk.frame);
          }
          if (stream.error) throw stream.error;
          controller.close();
        } catch (e) {
          controller.error(e);
        } finally {
          await cleanup();
        }
      },
      cancel: cleanup,
    });
  }

  /**
   * Commit what the student heard for the reply this assistant item belongs to.
   * @param item The assistant message of `conversation_item_added`.
   * @returns Resolves when the Encounter has committed (never rejects).
   */
  async onAssistantItem(item: { textContent?: string | undefined; interrupted: boolean }): Promise<void> {
    const heardText = item.textContent ?? "";
    const hit = takeAwaitingReply(this.awaiting, heardText);
    if (!hit) return;
    try {
      await this.opts.encounter.commit(
        hit.replyId,
        { heardText, interrupted: item.interrupted },
        { latency: this.opts.tracker.take() },
      );
    } catch (e) {
      (this.opts.log ?? console.warn)(`commit failed: ${e instanceof Error ? e.message : String(e)}`);
    }
  }
}

/**
 * Wrap the reply's async text into a ReadableStream whose cancel aborts the engine turn.
 * @param src Reply text deltas.
 * @param abort Controller tied to the engine call's signal.
 * @param entry Accumulates the generated text (used to match the assistant item to its reply).
 * @returns The text stream.
 */
function replyStream(src: AsyncIterable<string>, abort: AbortController, entry: AwaitingReply): ReadableStream<string> {
  const it = src[Symbol.asyncIterator]();
  let finished = false;
  return new ReadableStream<string>({
    async pull(controller) {
      try {
        const r = await it.next();
        if (r.done) {
          finished = true;
          controller.close();
        } else {
          entry.text += r.value;
          controller.enqueue(r.value);
        }
      } catch (e) {
        finished = true;
        controller.error(e);
      }
    },
    async cancel() {
      if (!finished) abort.abort();
      await it.return?.();
    },
  });
}
