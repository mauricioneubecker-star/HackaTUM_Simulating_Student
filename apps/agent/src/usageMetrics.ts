/**
 * Map LiveKit Agents 1.11.0 `metrics_collected` payloads (`@livekit/agents` metrics/base.d.ts) to usage entries for the
 * spend log (T-CM41, #72). STT is priced per audio minute; TTS per text input token + audio output token; realtime per
 * token with audio split out.
 *
 * Approximations (marked in `note`): the OpenAI plugin 1.11.0 reports no TTS tokens, only `charactersCount` and
 * `audioDurationMs`; text tokens are then ~4 chars/token and audio output tokens ~1250/min (`@vip/shared` pricing.ts).
 * ElevenLabs TTS (#75) bills per character: its lines carry `usd` from `TTS_CHAR_PRICES` (list-price estimate) and
 * the character count in `note`.
 */
import type { metrics } from "@livekit/agents";
import { minutesFromMs, PRICES, tokensFromChars, TTS_CHAR_PRICES, ttsAudioTokensFromMs, type UsageEntry, type UsageRecorder } from "@vip/shared";

/** Configured model names, used when the metrics carry no `metadata.modelName`. */
export interface VoiceModels {
  stt: string;
  tts: string;
  realtime: string;
}

/**
 * Convert one metrics event to a usage entry.
 * @param m LiveKit metrics payload.
 * @param models Fallback model names.
 * @returns The entry, or undefined for non-billable metrics (VAD, EOU, placeholder LLM...), empty ones, and models
 *   without a price in `PRICES` or `TTS_CHAR_PRICES`.
 */
export function metricsToUsage(m: metrics.AgentMetrics, models: VoiceModels): UsageEntry | undefined {
  const pick = (name: string | undefined, fallback: string): string => (name && PRICES[name] ? name : fallback);
  switch (m.type) {
    case "stt_metrics": {
      const model = pick(m.metadata?.modelName, models.stt);
      if (!PRICES[model] || m.audioDurationMs <= 0) return undefined;
      return { kind: "stt", model, audioMinutes: minutesFromMs(m.audioDurationMs) };
    }
    case "tts_metrics": {
      const charModel = [m.metadata?.modelName, models.tts].find((n): n is string => !!n && Object.hasOwn(TTS_CHAR_PRICES, n));
      if (charModel) {
        if (m.charactersCount <= 0) return undefined;
        const perK = TTS_CHAR_PRICES[charModel] ?? 0;
        return {
          kind: "tts",
          model: charModel,
          usd: (m.charactersCount / 1000) * perK,
          note: `elevenlabs: ${m.charactersCount} characters x $${perK}/1k (list-price estimate)`,
        };
      }
      const model = pick(m.metadata?.modelName, models.tts);
      if (!PRICES[model]) return undefined;
      const reported = (m.inputTokens ?? 0) > 0 || (m.outputTokens ?? 0) > 0;
      if (!reported && m.charactersCount <= 0 && m.audioDurationMs <= 0) return undefined;
      return {
        kind: "tts",
        model,
        inputTokens: reported ? (m.inputTokens ?? 0) : tokensFromChars(m.charactersCount),
        audioOutputTokens: reported ? (m.outputTokens ?? 0) : ttsAudioTokensFromMs(m.audioDurationMs),
        ...(reported ? {} : { note: "tokens estimated from characters (~4/token) and audio duration (~1250/min)" }),
      };
    }
    case "realtime_model_metrics": {
      const model = pick(m.metadata?.modelName, models.realtime);
      if (!PRICES[model] || m.inputTokens + m.outputTokens <= 0) return undefined;
      return {
        kind: "realtime",
        model,
        inputTokens: m.inputTokens,
        cachedTokens: m.inputTokenDetails.cachedTokens,
        audioInputTokens: m.inputTokenDetails.audioTokens,
        outputTokens: m.outputTokenDetails.textTokens,
        audioOutputTokens: m.outputTokenDetails.audioTokens,
      };
    }
    default:
      return undefined;
  }
}

/**
 * Build the `metrics_collected` handler body that records billable metrics.
 * @param usage Recorder (absent: the handler does nothing).
 * @param models Fallback model names.
 * @returns Function to call with `ev.metrics`.
 */
export function usageMetricsHandler(usage: UsageRecorder | undefined, models: VoiceModels): (m: metrics.AgentMetrics) => void {
  return (m) => {
    if (!usage) return;
    const e = metricsToUsage(m, models);
    if (e) usage.record(e);
  };
}
