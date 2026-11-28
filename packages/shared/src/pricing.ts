/**
 * One OpenAI price table and pricing helper for the whole repo (T-CM41, #72; D-MN1 spend ledger).
 * `scripts/usage.ts`, the scenario runner, the usage recorder and the agent's session-end spend line all price through
 * `priceUsage`. Dependency-free on purpose (`@vip/shared` stays light).
 */

/** USD per 1M tokens (standard tier) or per audio minute. */
export interface Price {
  /** Text input tokens. */
  input?: number;
  /** Cached text input tokens. */
  cachedInput?: number;
  /** Audio input tokens (realtime). */
  audioInput?: number;
  /** Text output tokens. */
  output?: number;
  /** Audio output tokens (TTS, realtime). */
  audioOutput?: number;
  /** Audio minutes (STT). */
  perMinute?: number;
}

/**
 * List prices read from https://developers.openai.com/api/docs/pricing on 2026-11-28 (standard tier). Add a model
 * here (with the date you read it) before logging usage for it; unknown models make `priceUsage` fail loudly.
 */
export const PRICES: Readonly<Record<string, Price>> = {
  "gpt-5.4-mini": { input: 0.75, cachedInput: 0.075, output: 4.5 },
  // #105 arm C2 (stronger slow brain): same family as the fast brain; standard tier, <=272K context, read from
  // https://developers.openai.com/api/docs/pricing on 2026-11-28 (above 272K input: 5.00 / 0.50 / 22.50).
  "gpt-5.4": { input: 2.5, cachedInput: 0.25, output: 15 },
  "gpt-4.1-mini": { input: 0.4, cachedInput: 0.1, output: 1.6 },
  "gpt-4o-transcribe": { perMinute: 0.006 },
  "gpt-4o-mini-transcribe": { perMinute: 0.003 },
  "gpt-4o-mini-tts": { input: 0.6, audioOutput: 12 },
  "gpt-realtime": { input: 4, cachedInput: 0.4, audioInput: 32, output: 16, audioOutput: 64 },
};

/** Models that never cost anything (template / replay / fakes). */
export const FREE_MODELS: ReadonlySet<string> = new Set(["template", "replay", "none", "fake", ""]);

/** The fields of a usage line that determine its price. */
export interface PricedUsage {
  model: string;
  /** All text input tokens, cached ones included. */
  inputTokens?: number;
  /** Cached part of `inputTokens`. */
  cachedTokens?: number;
  /** Audio input tokens (realtime); priced at `audioInput`, taken out of `inputTokens`. */
  audioInputTokens?: number;
  outputTokens?: number;
  audioMinutes?: number;
  audioOutputTokens?: number;
  /** Overrides the computed price. */
  usd?: number;
}

/**
 * Approximation: OpenAI's rule of thumb for English text, ~4 characters per token.
 * Used for TTS input when LiveKit reports only characters (OpenAI plugin 1.11.0 reports no tokens).
 */
export const CHARS_PER_TOKEN = 4;

/**
 * Approximation: gpt-4o-mini-tts audio output tokens per minute of speech. OpenAI's pricing page estimates
 * $0.015/min for this model at $12 per 1M audio output tokens, i.e. 1M / (12 / 0.015) min = 1250 tokens/min.
 */
export const TTS_AUDIO_TOKENS_PER_MINUTE = 1250;

/**
 * Convert a character count to an approximate token count.
 * @param chars Characters of synthesized text.
 * @returns Tokens (rounded up).
 */
export function tokensFromChars(chars: number): number {
  return Math.ceil(chars / CHARS_PER_TOKEN);
}

/**
 * Convert audio milliseconds to minutes.
 * @param ms Milliseconds.
 * @returns Minutes.
 */
export function minutesFromMs(ms: number): number {
  return ms / 60000;
}

/**
 * Convert TTS audio duration to approximate audio output tokens ({@link TTS_AUDIO_TOKENS_PER_MINUTE}).
 * @param ms Generated audio duration in milliseconds.
 * @returns Tokens (rounded).
 */
export function ttsAudioTokensFromMs(ms: number): number {
  return Math.round(minutesFromMs(ms) * TTS_AUDIO_TOKENS_PER_MINUTE);
}

/**
 * Cost of one usage line.
 * @param line Priced fields of the line.
 * @returns USD (the line's `usd` when set; 0 for a free model).
 * @throws If the model has no price and the line gives no `usd`.
 */
export function priceUsage(line: PricedUsage): number {
  if (typeof line.usd === "number") return line.usd;
  if (FREE_MODELS.has(line.model)) return 0;
  const p = PRICES[line.model];
  if (!p) throw new Error(`no price for model "${line.model}" (add it to PRICES in packages/shared/src/pricing.ts or give "usd")`);
  const cached = line.cachedTokens ?? 0;
  const audioIn = line.audioInputTokens ?? 0;
  const uncached = Math.max(0, (line.inputTokens ?? 0) - cached - audioIn);
  return (
    (uncached * (p.input ?? 0) +
      cached * (p.cachedInput ?? p.input ?? 0) +
      audioIn * (p.audioInput ?? p.input ?? 0) +
      (line.outputTokens ?? 0) * (p.output ?? 0) +
      (line.audioOutputTokens ?? 0) * (p.audioOutput ?? 0)) /
      1e6 +
    (line.audioMinutes ?? 0) * (p.perMinute ?? 0)
  );
}
