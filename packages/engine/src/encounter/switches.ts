/**
 * The switches recorded in the session start line (CONTRACTS §3 0.2.17, #103). An explicit allowlist of non-secret
 * setting names: a key, token or secret can never get in, whatever the environment holds.
 */

/** Env var names that may appear in `SessionStartLine.switches`. Add a name only if its value is never a secret. */
export const SWITCH_ALLOWLIST: readonly string[] = [
  "ENGINE",
  "SPEAKER",
  "SPEAKER_MODEL",
  "LLM_MODE",
  "DIRECTOR",
  "BRAIN_MODEL",
  "BRAIN_TIMEOUT_MS",
  "BRAIN_EARLY_RESOLVE",
  "ORDER_SPEECH",
  "BRAIN_REASONING",
  "SLOW_BRAIN",
  "SLOW_BRAIN_MODEL",
  "SLOW_BRAIN_REASONING",
  "SLOW_BRAIN_EVERY",
  "SLOW_BRAIN_TIMEOUT_MS",
  "SPEAKER_ANTI_REPEAT",
  "SPECULATIVE_SPEAKER", // #218
  "SPECULATIVE_SPEAKER_STRICTNESS", // #218
  "ANALYZER_MODEL",
  "ANALYZER_TIMEOUT_MS",
  "REFLECTOR_MODEL",
  "VOICE_PIPELINE",
  "REALTIME_MODEL",
  "REALTIME_TRANSCRIBE_MODEL",
  "REALTIME_GATING",
  "ENDPOINT_FLOOR_MS",
  "MAX_ENDPOINTING_MS_CAP",
  "TURN_DETECTOR",
  "AVATAR",
  "INTERRUPTION_MIN_WORDS",
  "TTS_PER_SENTENCE",
  "FILLER_SLOW_MS",
  "STT_PROVIDER",
  "STT_PROVIDERS",
  "STT_MODEL",
  "STT_JUNK_FILTER",
  "STT_NOISE_REDUCTION",
  "STT_VAD_THRESHOLD",
  "STT_VAD_SILENCE_MS",
  "TTS_PROVIDER",
  "TTS_MODEL",
  "VAD_ACTIVATION_THRESHOLD",
  "VAD_MIN_SILENCE_MS",
  "VAD_MIN_SPEECH_MS",
];

/**
 * Pick the allowlisted, set (non-blank) variables from an environment.
 * @param env Usually `process.env`.
 * @param extra Extra switches the caller knows (e.g. a resolved pipeline name); they win over `env`. Keys outside
 *   the allowlist are dropped too.
 * @returns A plain record of allowlisted switches (strings as set, numbers / booleans from `extra`).
 */
export function pickSwitches(
  env: Record<string, string | undefined>,
  extra: Record<string, string | number | boolean | undefined> = {},
): Record<string, string | number | boolean> {
  const out: Record<string, string | number | boolean> = {};
  for (const key of SWITCH_ALLOWLIST) {
    const v = extra[key] ?? env[key]?.trim();
    if (v !== undefined && v !== "") out[key] = v;
  }
  return out;
}

/**
 * Reads `ORDER_SPEECH` (#135): the kill switch for diagnostic orders taken from the student's words. Server and agent
 * pass the result as `EncounterOptions.orderDetection`.
 * @param env Environment (usually process.env).
 * @returns False for `0`, `false`, `off`, `no` (any case); true otherwise (default on).
 */
export function orderSpeechFromEnv(env: Record<string, string | undefined>): boolean {
  const raw = env["ORDER_SPEECH"]?.trim().toLowerCase();
  return !(raw === "0" || raw === "false" || raw === "off" || raw === "no");
}
