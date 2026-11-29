/**
 * Graceful avatar exit (#113): the session's audio output while the Anam avatar runs. It forwards every frame to the
 * avatar's `DataStreamAudioOutput` and, once the avatar leaves mid-session (Anam Free plan: 3-minute sessions),
 * switches to a normal room audio track (`ParticipantAudioOutput`, what RoomIO publishes without an avatar). The voice
 * session keeps running; the web falls back to the still portrait or SVG face because the avatar participant is gone.
 *
 * Why a wrapper: RoomIO wraps `session.output.audio` in its TranscriptionSynchronizer at `session.start`, so the output
 * cannot be replaced mid-session without breaking transcript sync and the commit path (#92). This output is set once,
 * before `session.start`, and only its internal target changes.
 * Segment accounting (the `voice.AudioOutput` contract of @livekit/agents 1.11.0, `dist/voice/io.js`): a segment runs
 * from its first `captureFrame` to `flush()`, and the sink reports one playback-finished per segment. Playback events
 * of the current target are re-emitted. At the switch, segments already flushed to the avatar but not reported
 * finished are settled as interrupted (their RPC partner is gone); a segment still being captured continues on the
 * fallback, which then reports its end (so the rest of the sentence is heard on the room track). While the room
 * track is being published, frames wait instead of going to the departed avatar; the switch has a deadline.
 */
import { voice } from "@livekit/agents";
import type { AudioFrame } from "@livekit/rtc-node";

type Output = voice.AudioOutput;

/** Sample rate of both targets. The Anam plugin's DataStream output declares none, so the agent would not resample. */
export const AVATAR_AUDIO_SAMPLE_RATE = 24_000;
/** Deadline for publishing the room track (ParticipantAudioOutput.start waits for the web to subscribe) (ms). */
export const FALLBACK_START_TIMEOUT_MS = 5_000;

/** One audio output that can switch, once, from a primary (avatar) target to a fallback (room track) target. */
export class FailoverAudioOutput extends voice.AudioOutput {
  #target: Output;
  readonly #primary: Output;
  readonly #makeFallback: () => Promise<Output>;
  readonly #timeoutMs: number;
  #phase: "primary" | "switching" | "fallback" | "failed" = "primary";
  #markSwitchStarted: () => void = () => undefined;
  readonly #switchStarted: Promise<void>;
  #markSwitchDone: () => void = () => undefined;
  readonly #switchDone: Promise<void>;
  /** Bumped by clearBuffer: a frame that waited through the switch is dropped if an interruption came meanwhile. */
  #clearGen = 0;
  /** A segment is being captured (first frame seen, not flushed yet). */
  #open = false;
  /** playback-started was re-emitted for the segment being captured. */
  #openStarted = false;
  /** The fallback's first playback-started belongs to a segment whose start was already reported: swallow it. */
  #swallowFallbackStart = false;
  /** The segment open at the switch: it ends on the fallback only if a frame of it reaches the fallback. */
  #carry: "none" | "pending" | "on_fallback" = "none";
  /** The current wrapper segment on the fallback: did the room track count it, did we already settle it. */
  #seg = { accepted: false, settled: false };
  /** The current segment was settled early: drop its remaining frames until flush (keeps SyncedAudioOutput aligned). */
  #dropUntilFlush = false;
  /** The capture currently running on the fallback (clearBuffer waits for it before judging acceptance). */
  #inflight: Promise<void> | undefined;

  /**
   * @param primary The avatar's audio output (the Anam plugin's `DataStreamAudioOutput`).
   * @param makeFallback Creates and starts the fallback output (publishes the room audio track).
   * @param timeoutMs Deadline for `makeFallback` (default `FALLBACK_START_TIMEOUT_MS`).
   */
  constructor(primary: Output, makeFallback: () => Promise<Output>, timeoutMs = FALLBACK_START_TIMEOUT_MS) {
    super(primary.sampleRate ?? AVATAR_AUDIO_SAMPLE_RATE, undefined, { pause: false });
    this.#target = primary;
    this.#primary = primary;
    this.#makeFallback = makeFallback;
    this.#timeoutMs = timeoutMs;
    this.#switchStarted = new Promise((resolve) => (this.#markSwitchStarted = resolve));
    this.#switchDone = new Promise((resolve) => (this.#markSwitchDone = resolve));
    this.#follow(primary);
  }

  /** True once `failover()` has switched to the fallback target. */
  get switched(): boolean {
    return this.#phase === "fallback";
  }

  /**
   * Re-emit the playback events of `t` while it is the current target.
   * @param t A target output.
   */
  #follow(t: Output): void {
    t.on(voice.AudioOutput.EVENT_PLAYBACK_STARTED, (ev: voice.PlaybackStartedEvent) => {
      if (t !== this.#target) return;
      if (t !== this.#primary && this.#swallowFallbackStart) {
        this.#swallowFallbackStart = false;
        return;
      }
      if (this.#open) this.#openStarted = true;
      this.onPlaybackStarted(ev.createdAt);
    });
    t.on(voice.AudioOutput.EVENT_PLAYBACK_FINISHED, (ev: voice.PlaybackFinishedEvent) => {
      if (t === this.#target) this.onPlaybackFinished(ev);
    });
    t.on(voice.AudioOutput.EVENT_PLAYBACK_PROGRESSED, (ev: voice.PlaybackProgressedEvent) => {
      if (t === this.#target) this.onPlaybackProgressed(ev);
    });
  }

  override get _playbackStartIsEstimated(): boolean {
    return this.#target._playbackStartIsEstimated;
  }

  override async captureFrame(frame: AudioFrame): Promise<void> {
    await super.captureFrame(frame);
    if (!this.#open) this.#seg = { accepted: false, settled: false };
    this.#open = true;
    if (this.#dropUntilFlush) return;
    if (this.#phase === "primary") {
      // A write to the departed avatar may never resolve: stop waiting for it once the switch starts (frame lost).
      await Promise.race([this.#primary.captureFrame(frame), this.#switchStarted]);
      return;
    }
    if (this.#phase === "switching") {
      const gen = this.#clearGen;
      await this.#switchDone; // the frame waits for the room track instead of going to the departed avatar
      if (gen !== this.#clearGen) {
        this.#settleEmptyCarry(); // interrupted while held: nothing of this segment will reach the room track
        return;
      }
    }
    if (this.#phase !== "fallback") return; // switch failed: the session is being ended
    if (this.#carry === "pending") this.#carry = "on_fallback";
    const seg = this.#seg;
    const before = this.#target.capturedPlayoutSegments;
    const capture = this.#target.captureFrame(frame);
    this.#inflight = capture.then(
      () => undefined,
      () => undefined,
    );
    try {
      await capture;
    } finally {
      if (this.#target.capturedPlayoutSegments > before) seg.accepted = true;
    }
  }

  /**
   * After the switch, the room track can drop a whole segment without counting it (a clearBuffer before its first
   * frame was accepted, ParticipantAudioOutput 1.11.0); nobody would report that segment finished, and the pipeline
   * waits on SyncedAudioOutput, which never asks this output. Settle it here, once. A carried segment that never
   * reached the fallback is settled by `#settleEmptyCarry` instead.
   * @param seg The segment to judge.
   */
  #settleIfDropped(seg: { accepted: boolean; settled: boolean }): void {
    if (seg.accepted || seg.settled || this.pendingPlayoutSegments === 0) return;
    seg.settled = true;
    this.onPlaybackFinished({ playbackPosition: 0, interrupted: true });
    if (seg === this.#seg && this.#open) this.#dropUntilFlush = true;
  }

  /**
   * The segment open at the switch ended without any frame on the fallback (all of it went to the departed avatar):
   * nobody will report it finished, so settle it as interrupted. Idempotent.
   */
  #settleEmptyCarry(): void {
    if (this.#carry === "pending" && this.pendingPlayoutSegments > 0) {
      this.onPlaybackFinished({ playbackPosition: 0, interrupted: true });
      this.#dropUntilFlush = true; // the segment is over; its boundary stays where SyncedAudioOutput has it
    }
    this.#carry = "none";
  }

  /**
   * Report `n` pending segments finished as interrupted (no sink will).
   * @param n How many.
   */
  #settle(n: number): void {
    for (let i = 0; i < n; i++) this.onPlaybackFinished({ playbackPosition: 0, interrupted: true });
  }

  override flush(): void {
    const wasOpen = this.#open;
    const seg = this.#seg;
    super.flush();
    this.#open = false;
    this.#openStarted = false;
    this.#swallowFallbackStart = false;
    this.#target.flush();
    if (this.#phase === "failed") {
      this.#settle(this.pendingPlayoutSegments);
    } else if (this.#carry === "pending") {
      this.#settleEmptyCarry();
    } else if (this.#phase === "fallback" && wasOpen) {
      this.#settleIfDropped(seg);
    }
    this.#carry = "none";
    this.#dropUntilFlush = false;
  }

  override clearBuffer(): void {
    this.#clearGen++;
    const wasOpen = this.#open;
    const seg = this.#seg;
    this.#target.clearBuffer();
    if (this.#phase === "failed") {
      this.#settle(this.pendingPlayoutSegments);
      return;
    }
    if (this.#carry === "pending") {
      this.#settleEmptyCarry();
      return;
    }
    if (this.#phase === "fallback" && wasOpen) {
      // Judge only after a capture still running on the room track has been accepted or dropped.
      void (this.#inflight ?? Promise.resolve()).then(() => this.#settleIfDropped(seg));
    }
  }

  override onAttached(): void {
    this.#target.onAttached();
  }

  override onDetached(): void {
    this.#target.onDetached();
  }

  /**
   * Switch to the fallback target, once (later calls resolve at once). Segments the avatar never reported finished
   * are settled as interrupted, except the one still being captured, which the fallback finishes.
   * @returns Resolves when the fallback target is live.
   * @throws If the fallback cannot be created in time (the caller ends the session then).
   */
  async failover(): Promise<void> {
    if (this.#phase !== "primary") return;
    this.#phase = "switching";
    this.#markSwitchStarted();
    const old = this.#target;
    let fallback: Output;
    try {
      fallback = await withDeadline(this.#makeFallback(), this.#timeoutMs);
    } catch (e) {
      this.#phase = "failed";
      this.#markSwitchDone();
      this.#settle(this.pendingPlayoutSegments);
      throw e;
    }
    this.#follow(fallback);
    this.#target = fallback;
    this.#swallowFallbackStart = this.#open && this.#openStarted;
    this.#carry = this.#open ? "pending" : "none";
    this.#seg = { accepted: false, settled: false }; // a carried segment counts only from its first fallback frame
    this.#settle(this.pendingPlayoutSegments - (this.#open ? 1 : 0));
    this.#phase = "fallback";
    this.#markSwitchDone();
    old.onDetached();
    fallback.onAttached();
  }
}

/**
 * Resolve with `p` unless `ms` pass first; a result that arrives late is closed (an unused room track).
 * @param p The fallback being created.
 * @param ms Deadline.
 * @returns The fallback.
 */
function withDeadline(p: Promise<Output>, ms: number): Promise<Output> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let late = false;
  const deadline = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      late = true;
      reject(new Error(`room audio track not live within ${ms} ms`));
    }, ms);
  });
  p.then(
    (out) => {
      if (late) void (out as { close?: () => Promise<void> }).close?.().catch(() => undefined);
    },
    () => undefined,
  );
  return Promise.race([p, deadline]).finally(() => clearTimeout(timer));
}
