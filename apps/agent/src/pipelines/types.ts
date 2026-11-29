/** Voice pipeline seam (D-CM14, README §9): the cascade (B) and, later, OpenAI Realtime (A, T-CM10). */
import type { JobContext, voice } from "@livekit/agents";
import type { Room } from "@livekit/rtc-node";
import type { MvpCaseFile, Encounter, UsageRecorder, EngineEnvConfig, DispatchMetadata, PersonaProfile, VipStateEvent, VoicePipeline } from "@vip/shared";
import type * as silero from "@livekit/agents-plugin-silero";
import type { createVoiceProviders } from "../providers/index.js";
import type { VoiceModels } from "../usageMetrics.js";

/** Everything a pipeline needs; built by `main.ts` (dispatch, engine, Encounter, state publishing). */
export interface PipelineContext {
  encounter: Encounter;
  profile: PersonaProfile;
  /** The case (#213: the voice agent reads the persona's lie topics for the filler choice). Optional: tests omit it. */
  caseFile?: MvpCaseFile;
  meta: DispatchMetadata;
  cfg: EngineEnvConfig;
  room: Room;
  /** Process environment (provider and turn-detector switches). */
  env: NodeJS.ProcessEnv;
  /** Sends one `vip.state` event (used for recoverable errors; Encounter events are forwarded by main). */
  publish(e: VipStateEvent): void;
  /** Silero VAD loaded in `prewarm`. */
  vad: silero.VAD;
  /** STT/TTS providers (created once at startup). */
  providers: ReturnType<typeof createVoiceProviders>;
  /** The job (for shutdown callbacks). */
  job: JobContext;
  /** Spend log (T-CM41, #72): STT / TTS / realtime metrics are recorded here. Absent in tests. */
  usage?: UsageRecorder;
  /** Configured model names, fallback when metrics carry none. */
  voiceModels?: VoiceModels;
  /**
   * #83 lever 2: warms the LLM connection when the student starts speaking (fire-and-forget, rate-limited, free).
   * Absent when the warm-up is off or no live LLM is used.
   */
  warmup?: () => void;
}

/** One voice pipeline implementation. */
export interface VoicePipelineImpl {
  name: VoicePipeline;
  /** cascade false, realtime true → `EngineConfig.externalSpeaker`. */
  externalSpeaker: boolean;
  /**
   * Build session and agent and call `session.start`.
   * @param ctx Pipeline context.
   * @returns The running session.
   */
  start(ctx: PipelineContext): Promise<voice.AgentSession>;
}
