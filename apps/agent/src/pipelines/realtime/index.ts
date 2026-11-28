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
    if (ev.isFinal) agent.noteTranscript(ev.transcript, ev.createdAt);
  });
  session.on(E.AgentStateChanged, (ev) => {
    if (ev.newState === "speaking") agent.noteAgentSpeaking(ev.createdAt);
  });
  session.on(E.ConversationItemAdded, (ev) => {
    const item = ev.item;
    if (item.type === "message" && item.role === "assistant")
      agent.onAssistantItem(item).catch((e: unknown) => console.warn(`[vip] assistant item handling failed: ${String(e)}`));
  });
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
    const agent = new RealtimePatientAgent({ encounter: ctx.encounter, publish: ctx.publish });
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
        // Typed input: same path as speech (engine, speakerPrompt). The default callback would send the text to the
        // model as a user message and generate a reply without the engine.
        textInputCallback: (sess, ev) => {
          agent.noteUserState("speaking", sess.agentState === "speaking", Date.now());
          sess.interrupt();
          return agent.handleTyped(ev.text);
        },
      },
    });
    return session;
  },
};
