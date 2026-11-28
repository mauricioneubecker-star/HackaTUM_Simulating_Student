/**
 * Realtime pipeline (A, T-CM10 S1.2, gated mode): OpenAI Realtime speaks, our engine decides what it may say.
 * Hook mapping and the answers to the brief's open questions: `RealtimePatientAgent.ts` header.
 *
 * Session: `AgentSession({ vad, llm: RealtimeModel })`, server turn detection off, input transcription on, LiveKit VAD
 * plus the persona's endpointing / interruption timing. Note: the session has no STT, so the text turn detector
 * (`TURN_DETECTOR=text`) never sees a transcript and stays inert (audio_recognition.js:1197: it runs only with a
 * transcript or an audio detector); `minEndpointingMs` alone ends the turn. `TURN_DETECTOR=audio` works without STT.
 */
import { voice } from "@livekit/agents";
import { openaiRealtimeModel, realtimeModelId } from "../../providers/openaiRealtime.js";
import { makeTurnDetector, timingToTurnHandling } from "../../turnHandling.js";
import { endReasonOfClose } from "../cascade/index.js";
import type { PipelineContext, VoicePipelineImpl } from "../types.js";
import { RealtimePatientAgent } from "./RealtimePatientAgent.js";
import { realtimeVoiceFor } from "./voices.js";

export { realtimeModelId } from "../../providers/openaiRealtime.js";
export { RealtimePatientAgent } from "./RealtimePatientAgent.js";
export { realtimeVoiceFor } from "./voices.js";

const E = voice.AgentSessionEventTypes;

/**
 * Wire the AgentSession events to the agent (user state, transcripts, latency marks, commit path) and the error / close
 * handling (same as the cascade).
 * @param session The session.
 * @param agent The patient agent.
 * @param ctx Pipeline context.
 * @returns Nothing.
 */
export function wireSessionEvents(session: voice.AgentSession, agent: RealtimePatientAgent, ctx: Pick<PipelineContext, "publish" | "encounter">): void {
  session.on(E.UserStateChanged, (ev) => {
    agent.noteUserState(ev.newState, session.agentState === "speaking", ev.speechTimestamp ?? ev.createdAt);
  });
  session.on(E.UserInputTranscribed, (ev) => {
    // Every transcript event of a realtime item carries its id (agent_activity.js:1493-1500); the id-less interim event
    // emitted at speech start (:1483-1489) is ignored.
    if (ev.isFinal) agent.noteTranscript(ev.transcript, ev.createdAt, ev.itemId);
    else if (ev.itemId) agent.notePartialTranscript(ev.itemId);
  });
  session.on(E.AgentStateChanged, (ev) => {
    if (ev.newState === "speaking") agent.noteAgentSpeaking(ev.createdAt);
  });
  // No conversation_item_added handler: commits come from each reply's SpeechHandle (see TurnController.ts).
  session.on(E.AgentFalseInterruption, () => {
    agent.noteFalseInterruption();
    console.warn("[vip] agent_false_interruption");
  });
  session.on(E.Error, (ev) => {
    const recoverable = ev.error.recoverable !== false;
    console.warn(`[vip] session error (recoverable=${recoverable}): ${String((ev.error as { error?: unknown }).error ?? ev.error)}`);
    ctx.publish({ type: "error", message: "A voice component had a problem.", recoverable });
    if (!recoverable) ctx.encounter.end("error");
  });
  session.on(E.Close, (ev) => ctx.encounter.end(endReasonOfClose(ev)));
}

/** Default max wait for an interruption to finish before a typed turn starts, ms. */
export const TYPED_INTERRUPT_WAIT_MS = 500;

/** The slice of the session the typed-input callback uses. */
export interface TypedInputSession {
  agentState: string;
  /** `AgentSession.interrupt()`: a LiveKit `Future` whose `.await` settles when the interruption is processed. */
  interrupt(): { readonly await: Promise<unknown> };
}

/**
 * Interrupt the patient and wait (bounded) until the interrupted speech handle is done, so its commit (called from the
 * handle's done callback) reaches the Encounter before the typed turn does. `AgentSession.interrupt()` returns a Future
 * that resolves when the current speech is done (agent_activity.js:2400-2427, `addDoneCallback`) and throws if the
 * session is not running or the speech disallows interruptions; both are swallowed (logged), the wait is capped.
 * @param sess The session.
 * @param waitMs Max wait, ms.
 * @param log Logger for problems.
 * @returns Resolves when the interruption finished, failed, or the wait ran out.
 */
export async function interruptAndWait(
  sess: TypedInputSession,
  waitMs = TYPED_INTERRUPT_WAIT_MS,
  log: (l: string) => void = (l) => console.warn(`[vip] ${l}`),
): Promise<void> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const done = Promise.resolve(sess.interrupt().await).catch((e: unknown) => log(`interrupt failed: ${String(e)}`));
    await Promise.race([done, new Promise<void>((r) => (timer = setTimeout(r, waitMs)))]);
  } catch (e) {
    log(`interrupt failed: ${String(e)}`);
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Build the typed-input callback (`lk.chat`): same path as speech (engine, speakerPrompt). The default callback would
 * send the text to the model as a user message and generate a reply without the engine. The patient is interrupted
 * and the interruption awaited (bounded) before the engine turn starts.
 * @param agent The patient agent.
 * @param waitMs Max interruption wait, ms.
 * @returns The callback.
 */
export function makeTypedInputCallback(agent: RealtimePatientAgent, waitMs = TYPED_INTERRUPT_WAIT_MS) {
  return async (sess: TypedInputSession, ev: { text: string }): Promise<void> => {
    agent.noteTypedInput(sess.agentState === "speaking");
    await interruptAndWait(sess, waitMs);
    await agent.handleTyped(ev.text);
  };
}

/** The realtime pipeline implementation (gated mode only; open mode is S1.4, comparison only). */
export const realtimePipeline: VoicePipelineImpl = {
  name: "realtime",
  externalSpeaker: true,

  /**
   * Build the AgentSession (VAD, realtime model with server turn detection off, per-persona turn handling) and start
   * it in the room.
   * @param ctx Pipeline context.
   * @returns The started session.
   * @throws If `OPENAI_API_KEY` is missing (plugin error).
   */
  async start(ctx: PipelineContext): Promise<voice.AgentSession> {
    const { profile, env } = ctx;
    const agent = new RealtimePatientAgent({
      encounter: ctx.encounter,
      publish: ctx.publish,
      minInterruptionMs: profile.timing.minInterruptionMs,
    });
    const session = new voice.AgentSession({
      vad: ctx.vad,
      llm: openaiRealtimeModel(env, { voice: realtimeVoiceFor(profile.voice.ttsVoice), model: realtimeModelId(env) }),
      turnHandling: { ...timingToTurnHandling(profile.timing, env), turnDetection: makeTurnDetector(env) },
    });
    wireSessionEvents(session, agent, ctx);
    await session.start({
      agent,
      room: ctx.job.room,
      inputOptions: {
        // Typed input: same path as speech (engine, speakerPrompt), after a bounded wait for the interruption.
        textInputCallback: makeTypedInputCallback(agent),
      },
    });
    return session;
  },
};
