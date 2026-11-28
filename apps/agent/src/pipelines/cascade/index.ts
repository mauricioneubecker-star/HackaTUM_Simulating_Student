/** Cascade pipeline (B): STT, engine (via Encounter), per-reply TTS. */
import { voice } from "@livekit/agents";
import * as openai from "@livekit/agents-plugin-openai";
import { LatencyTracker } from "../../latency.js";
import { makeTurnDetector, timingToTurnHandling } from "../../turnHandling.js";
import type { PipelineContext, VoicePipelineImpl } from "../types.js";
import { PatientAgent } from "./PatientAgent.js";

export { PatientAgent } from "./PatientAgent.js";
export { pickEngineCall } from "./pickEngineCall.js";

const E = voice.AgentSessionEventTypes;

/**
 * Wire the AgentSession events to the latency tracker, the agent's commit path and the error / close handling.
 * @param session The session.
 * @param agent The patient agent.
 * @param tracker Latency tracker.
 * @param ctx Pipeline context.
 * @returns Nothing.
 */
function wireSessionEvents(
  session: voice.AgentSession,
  agent: PatientAgent,
  tracker: LatencyTracker,
  ctx: PipelineContext,
): void {
  session.on(E.UserStateChanged, (ev) => {
    if (ev.oldState === "speaking" && ev.newState === "listening") agent.noteUserStoppedSpeaking(ev.createdAt);
  });
  session.on(E.UserInputTranscribed, (ev) => {
    if (ev.isFinal) tracker.onFinalTranscript(ev.createdAt);
  });
  session.on(E.AgentStateChanged, (ev) => {
    if (ev.newState === "speaking") tracker.onAgentSpeaking(ev.createdAt);
  });
  session.on(E.MetricsCollected, (ev) => {
    const m = ev.metrics;
    if (m.type === "eou_metrics") tracker.onEou(m.endOfUtteranceDelayMs);
    else if (m.type === "tts_metrics") tracker.onTtsMetrics(m.ttfbMs);
  });
  session.on(E.ConversationItemAdded, (ev) => {
    const item = ev.item;
    if (item.type === "message" && item.role === "assistant") void agent.onAssistantItem(item);
  });
  session.on(E.AgentFalseInterruption, () => console.warn("[vip] agent_false_interruption"));
  session.on(E.Error, (ev) => {
    const recoverable = ev.error.recoverable !== false;
    console.warn(`[vip] session error (recoverable=${recoverable}): ${String((ev.error as { error?: unknown }).error ?? ev.error)}`);
    ctx.publish({ type: "error", message: "A voice component had a problem.", recoverable });
    if (!recoverable) ctx.encounter.end("error");
  });
  session.on(E.Close, () => ctx.encounter.end("user"));
}

/** The cascade pipeline implementation. */
export const cascadePipeline: VoicePipelineImpl = {
  name: "cascade",
  externalSpeaker: false,

  /**
   * Build the AgentSession (VAD, STT, per-persona turn handling, placeholder LLM) and start it in the room.
   * @param ctx Pipeline context.
   * @returns The started session.
   */
  async start(ctx: PipelineContext): Promise<voice.AgentSession> {
    const { profile, providers, env } = ctx;
    const tracker = new LatencyTracker();
    const agent = new PatientAgent({ encounter: ctx.encounter, profile, tts: providers.tts, tracker });
    const v = profile.voice;
    const session = new voice.AgentSession({
      vad: ctx.vad,
      stt: providers.stt(),
      // Never called (llmNode is overridden) but required by LiveKit; not gpt-4.1-mini (D-CM17).
      llm: new openai.LLM({ model: "gpt-4o-mini", apiKey: env.OPENAI_API_KEY ?? "unused-placeholder" }),
      tts: providers.tts.forReply({ tts: { voice: v.ttsVoice, instructions: v.baseInstructions, speed: v.speed } }, v),
      turnHandling: { ...timingToTurnHandling(profile.timing, env), turnDetection: makeTurnDetector(env) },
    });
    wireSessionEvents(session, agent, tracker, ctx);
    await session.start({ agent, room: ctx.job.room });
    return session;
  },
};
