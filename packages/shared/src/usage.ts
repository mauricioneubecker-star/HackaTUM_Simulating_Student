/**
 * Usage recording seam (CONTRACTS §5 0.1.24, T-CM41, #72): every paid call reports what it used, whichever path ran it.
 * Types only; the file-backed implementation is `createUsageRecorder` in `@vip/engine`. Prices: `pricing.ts`.
 */

/** Which kind of paid call a record describes. */
export type UsageKind = "speaker" | "brain" | "slow_brain" | "analyzer" | "stt" | "tts" | "realtime";

/** Which program produced the record. */
export type UsageSource = "agent" | "server" | "cli" | "scenario" | "probe";

/** What a caller reports for one paid call (context is bound when the recorder is created). */
export interface UsageEntry {
  kind: UsageKind;
  model: string;
  /** All text input tokens, cached ones included. */
  inputTokens?: number;
  cachedTokens?: number;
  /** Audio input tokens (realtime), priced at the audio-input rate. */
  audioInputTokens?: number;
  outputTokens?: number;
  /** STT audio minutes. */
  audioMinutes?: number;
  /** TTS / realtime audio output tokens. */
  audioOutputTokens?: number;
  /** Overrides the computed price. */
  usd?: number;
  /** Approximations used (e.g. "tts tokens estimated from characters"). */
  note?: string;
}

/** One line of `logs/usage/<YYYY-MM-DD>.jsonl`. */
export interface UsageRecord extends UsageEntry {
  /** ISO timestamp. */
  ts: string;
  sessionId?: string;
  source: UsageSource;
  /** Initials of the person running it (env `VIP_WHO`). */
  who?: string;
  /** Issue the run belongs to (env `VIP_ISSUE`). */
  issue?: string;
}

/** Sink for usage; the default implementation appends to a gitignored local file and never touches the ledger. */
export interface UsageRecorder {
  /**
   * Record one paid call. Must not throw and must not block the call path.
   * @param entry What was used.
   */
  record(entry: UsageEntry): void;
  /**
   * Wait until everything recorded so far is written.
   * @returns Resolves when written.
   */
  flush(): Promise<void>;
}
