/** LiveKit metrics -> usage entries (T-CM41, #72). Types: @livekit/agents 1.11.0 metrics/base.d.ts. */
import type { metrics } from "@livekit/agents";
import { describe, expect, it } from "vitest";
import { metricsToUsage, usageMetricsHandler } from "../src/usageMetrics.js";

const models = { stt: "gpt-4o-transcribe", tts: "gpt-4o-mini-tts", realtime: "gpt-realtime" };
const m = (x: object): metrics.AgentMetrics => x as metrics.AgentMetrics;

describe("metricsToUsage (#72)", () => {
  it("maps STT audio duration to minutes", () => {
    expect(metricsToUsage(m({ type: "stt_metrics", audioDurationMs: 30000 }), models)).toEqual({ kind: "stt", model: "gpt-4o-transcribe", audioMinutes: 0.5 });
  });
  it("estimates TTS tokens from characters and duration, with a note", () => {
    const e = metricsToUsage(m({ type: "tts_metrics", charactersCount: 100, audioDurationMs: 60000 }), models);
    expect(e).toMatchObject({ kind: "tts", model: "gpt-4o-mini-tts", inputTokens: 25, audioOutputTokens: 1250 });
    expect(e?.note).toMatch(/estimated/);
  });
  it("uses reported TTS tokens when present", () => {
    const e = metricsToUsage(m({ type: "tts_metrics", charactersCount: 100, audioDurationMs: 1, inputTokens: 9, outputTokens: 99 }), models);
    expect(e).toMatchObject({ inputTokens: 9, audioOutputTokens: 99 });
    expect(e?.note).toBeUndefined();
  });
  it("splits realtime audio and text tokens", () => {
    const e = metricsToUsage(
      m({
        type: "realtime_model_metrics",
        inputTokens: 100,
        outputTokens: 50,
        inputTokenDetails: { audioTokens: 60, textTokens: 40, imageTokens: 0, cachedTokens: 10 },
        outputTokenDetails: { audioTokens: 45, textTokens: 5, imageTokens: 0 },
      }),
      models,
    );
    expect(e).toEqual({ kind: "realtime", model: "gpt-realtime", inputTokens: 100, cachedTokens: 10, audioInputTokens: 60, outputTokens: 5, audioOutputTokens: 45 });
  });
  it("ignores non-billable, empty and unpriced metrics", () => {
    expect(metricsToUsage(m({ type: "vad_metrics" }), models)).toBeUndefined();
    expect(metricsToUsage(m({ type: "stt_metrics", audioDurationMs: 0 }), models)).toBeUndefined();
    expect(metricsToUsage(m({ type: "tts_metrics", charactersCount: 5, audioDurationMs: 5 }), { ...models, tts: "eleven_x" })).toBeUndefined();
  });
  it("#75: ElevenLabs TTS is recorded by characters with a list-price usd estimate", () => {
    const e = metricsToUsage(
      m({ type: "tts_metrics", charactersCount: 250, audioDurationMs: 9000, metadata: { modelProvider: "ElevenLabs", modelName: "eleven_flash_v2_5" } }),
      models,
    );
    expect(e).toEqual({ kind: "tts", model: "eleven_flash_v2_5", usd: 0.01, note: "elevenlabs: 250 characters x $0.04/1k (list-price estimate)" });
    // Configured model as fallback when the metrics carry no model name.
    expect(metricsToUsage(m({ type: "tts_metrics", charactersCount: 1000, audioDurationMs: 1 }), { ...models, tts: "eleven_multilingual_v2" })).toMatchObject({
      model: "eleven_multilingual_v2",
      usd: 0.08,
    });
    expect(metricsToUsage(m({ type: "tts_metrics", charactersCount: 0, audioDurationMs: 5, metadata: { modelName: "eleven_flash_v2_5" } }), models)).toBeUndefined();
  });
  it("the handler records through the recorder", () => {
    const seen: unknown[] = [];
    usageMetricsHandler({ record: (e) => void seen.push(e), flush: async () => {} }, models)(m({ type: "stt_metrics", audioDurationMs: 60000 }));
    expect(seen).toHaveLength(1);
  });
});
