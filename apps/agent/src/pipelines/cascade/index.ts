/** Cascade pipeline (B): STT, engine (via Encounter), per-reply TTS. */
import { voice } from "@livekit/agents";
import { resolveAppearance } from "@vip/engine";
import { planAvatar, startAvatar } from "../../avatar/anam.js";
import { placeholderLlm } from "../../providers/index.js";
import { sttPrompt } from "../../providers/openai.js";
import { sttJunkFilterEnabled } from "../../sttJunkFilter.js";
import { makeTurnDetector, timingToTurnHandling } from "../../turnHandling.js";
import { usageMetricsHandler } from "../../usageMetrics.js";
import { handleSessionError } from "../sessionErrors.js";
import type { PipelineContext, VoicePipelineImpl } from "../types.js";
import { lieTopicsOf, fillerSlowMs } from "./fillerChoice.js";
import { FillerBank, fillerInstructions, fillerMode, fillerPhrases, fillersEnabled } from "./fillers.js";
import { PatientAgent } from "./PatientAgent.js";

export { PatientAgent } from "./PatientAgent.js";
export { pickEngineCall } from "./pickEngineCall.js";

const E = voice.AgentSessionEventTypes;

/**
 * Map LiveKit's close reason to the Encounter's end reason.
 * @param ev The session's `close` event (`reason`: `CloseReason` or a custom shutdown reason; `error` if any).
 * @returns "error" for an error close, else "user" (participant left, job shutdown, user-initiated close).
 */
export function endReasonOfClose(ev: { reason: string; error: unknown }): "user" | "error" {
  return ev.error || ev.reason === voice.CloseReason.ERROR ? "error" : "user";
}

/**
 * Wire the AgentSession events to the agent (latency marks, barge-in, commit path) and the error / close handling
 * (`handleSessionError`: aborts from interruptions are ignored, #3).
 * User-side latency marks come from the user message's metrics in `llmNode`, not from session events (review #3).
 * @param session The session.
 * @param agent The patient agent.
 * @param ctx Pipeline context.
 * @returns Nothing.
 */
export function wireSessionEvents(
  session: voice.AgentSession,
  agent: PatientAgent,
  ctx: Pick<PipelineContext, "publish" | "encounter" | "usage" | "voiceModels" | "warmup">,
): void {
  session.on(E.UserStateChanged, (ev) => {
    if (ev.newState !== "speaking") return;
    agent.noteUserTurnStarted(session.agentState === "speaking");
    ctx.warmup?.(); // #83: open the LLM connection while the student talks (never blocks, rate-limited)
  });
  session.on(E.AgentStateChanged, (ev) => {
    if (ev.newState === "speaking") agent.noteAgentSpeaking(ev.createdAt);
  });
  session.on(E.MetricsCollected, (ev) => {
    if (ev.metrics.type === "tts_metrics") agent.noteTtsMetrics(ev.metrics.ttfbMs);
    if (ctx.voiceModels) usageMetricsHandler(ctx.usage, ctx.voiceModels)(ev.metrics);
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
  session.on(E.Error, (ev) => handleSessionError(ev, ctx));
  session.on(E.Close, (ev) => ctx.encounter.end(endReasonOfClose(ev)));
}

/**
 * #93 CP2 wiring (#189: a seam so it is tested): only with an active avatar does the agent put cue tags into the
 * transcript and does the session send `lk.transcription` as JSON lines (Anam's format); without one nothing changes.
 * @param agent The patient agent (cues are switched on here).
 * @param avatar The avatar handle (`active` = Anam accepted the session).
 * @returns Extra `session.start` options: `{ outputOptions: { jsonFormat: true } }` or `{}`.
 */
export function avatarStartOptions(
  agent: Pick<PatientAgent, "enableAvatarCues">,
  avatar: { readonly active: boolean },
): { outputOptions?: { jsonFormat: true } } {
  if (!avatar.active) return {};
  agent.enableAvatarCues();
  return { outputOptions: { jsonFormat: true } };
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
    const recordUsage = ctx.voiceModels ? usageMetricsHandler(ctx.usage, ctx.voiceModels) : undefined;
    // #85: thinking sounds in the persona's voice, synthesised once after the session started (REACTION_FILLERS=off).
    const fillers = fillersEnabled(env) ? new FillerBank(fillerPhrases(profile.style), { log: (l) => console.warn(`[vip] ${l}`) }) : undefined;
    const agent = new PatientAgent({
      encounter: ctx.encounter,
      ...(fillers ? { fillers } : {}),
      ...(ctx.caseFile ? { fillerCase: lieTopicsOf(ctx.caseFile, ctx.meta.personaId) } : {}), // #213: lie-tell opt-in
      fillerSlowMs: fillerSlowMs(env), // #213: FILLER_SLOW_MS, default 1500
      profile,
      tts: providers.tts,
      perSentenceTts: env.TTS_PER_SENTENCE?.trim() === "1", // #75 step 4, off until the listen check
      sttJunkFilter: sttJunkFilterEnabled(env), // #98, default on
      sttPrompt: sttPrompt(env), // #98: an echo of the opt-in STT prompt is dropped
      publish: ctx.publish,
      onTtsMetrics: (m) => recordUsage?.(m), // #153: per-reply/per-sentence TTS instances are not the session TTS
      onTtsError: (e) => ctx.publish({ type: "error", message: "The patient's voice had a problem.", recoverable: e.recoverable }),
    });
    const v = profile.voice;
    const session = new voice.AgentSession({
      vad: ctx.vad,
      stt: providers.stt(),
      // Never called (llmNode is overridden) but required by LiveKit (providers/openai.ts).
      llm: placeholderLlm(env),
      tts: providers.tts.forReply({ tts: { voice: v.ttsVoice, instructions: v.baseInstructions, speed: v.speed } }, v),
      turnHandling: { ...timingToTurnHandling(profile.timing, env), turnDetection: makeTurnDetector(env) },
    });
    wireSessionEvents(session, agent, ctx);
    // #93: optional live avatar (AVATAR=anam); must start before session.start. No-op with the default AVATAR=none.
    const avatar = await startAvatar(session, ctx.job.room, planAvatar(env, ctx.caseFile ? resolveAppearance(ctx.caseFile, ctx.meta.personaId) : undefined));
    // #93 CP2: with the avatar on, each reply's emotion goes to Anam as a Director Notes cue in the transcript, which
    // Anam reads as JSON lines (Anam LiveKit configuration). Without an avatar nothing changes.
    const avatarOptions = avatarStartOptions(agent, avatar);
    agent.setFillerMode(fillerMode(env, avatar.active)); // #202: lead-in with the avatar, early say() otherwise
    // #85: synthesise the thinking sounds once, in the background and in parallel, started before the session so the clips are ready from turn 1 (a few characters of TTS; usage logged like replies).
    // Also with the avatar (Anam lip-syncs them like replies). A turn before they are ready simply gets no sound.
    if (fillers) {
      const fillerTts = providers.tts.forReply(
        { tts: { voice: v.ttsVoice, instructions: fillerInstructions(v.baseInstructions), speed: v.speed } },
        v,
      );
      fillerTts.on("metrics_collected", (m) => recordUsage?.(m));
      void fillers.prepare(fillerTts);
    }
    await session.start({
      agent,
      room: ctx.job.room,
      ...avatarOptions,
      inputOptions: {
        // Typed barge-in: note whether the patient is speaking before LiveKit's default callback interrupts it.
        textInputCallback: (sess, ev) => {
          agent.noteUserTurnStarted(sess.agentState === "speaking");
          return voice.DEFAULT_TEXT_INPUT_CALLBACK(sess, ev);
        },
      },
    });
    // #113: if the avatar leaves mid-session, the voice switches to a normal room audio track and the session goes on
    // (the web shows the SVG face again). Only if that switch fails is the call ended (the web offers text mode).
    avatar.afterSessionStart({
      active: () => !ctx.encounter.ended,
      onFailed: () => {
        if (ctx.encounter.ended) return;
        ctx.publish({ type: "error", message: "The patient's voice connection ended.", recoverable: false });
        ctx.encounter.end("error");
      },
    });
    return session;
  },
};
