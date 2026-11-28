import * as openai from "@livekit/agents-plugin-openai";

/** Default realtime model (the plugin's own default, `DEFAULT_REALTIME_MODEL_OPTIONS.model` in @livekit/agents 1.11.0). */
export const DEFAULT_REALTIME_MODEL = "gpt-realtime";

/** Default model for the realtime session's input transcription (the plugin's default). */
export const DEFAULT_REALTIME_TRANSCRIBE_MODEL = "gpt-4o-mini-transcribe";

/**
 * Read the realtime model id from the environment.
 * @param env Environment (`REALTIME_MODEL`).
 * @returns The model id (default {@link DEFAULT_REALTIME_MODEL}).
 */
export function realtimeModelId(env: Record<string, string | undefined>): string {
  return env.REALTIME_MODEL || DEFAULT_REALTIME_MODEL;
}

/**
 * Build the OpenAI Realtime model for gated mode (pipeline A, T-CM10). Server turn detection is OFF
 * (`turnDetection: null`: our VAD, turn detector and engine decide when a reply is generated), input audio transcription
 * is ON (the student's final transcript comes from it). Lives here so `@livekit/agents-plugin-openai` stays inside
 * providers/ (D-CM13). Construction makes no network call (the websocket opens on `session()`), but needs a key.
 * @param env Environment (`OPENAI_API_KEY`, `REALTIME_MODEL`, `REALTIME_TRANSCRIBE_MODEL`).
 * @param opts Realtime voice id (already mapped, see `realtime/voices.ts`) and optional model override.
 * @returns The realtime model.
 * @throws If no API key is available (the plugin's own error).
 */
export function openaiRealtimeModel(
  env: Record<string, string | undefined>,
  opts: { voice: string; model?: string },
): openai.realtime.RealtimeModel {
  return new openai.realtime.RealtimeModel({
    model: opts.model ?? realtimeModelId(env),
    voice: opts.voice,
    turnDetection: null,
    inputAudioTranscription: { model: env.REALTIME_TRANSCRIBE_MODEL || DEFAULT_REALTIME_TRANSCRIBE_MODEL, language: "en" },
    ...(env.OPENAI_API_KEY ? { apiKey: env.OPENAI_API_KEY } : {}),
  });
}
