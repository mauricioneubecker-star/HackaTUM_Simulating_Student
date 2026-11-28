/**
 * Graceful avatar exit (#113): the session's audio output while the Anam avatar runs. It forwards every frame to the
 * avatar's `DataStreamAudioOutput` and, once the avatar leaves mid-session (Anam Free plan: 3-minute sessions),
 * switches to a normal room audio track (`ParticipantAudioOutput`, what RoomIO publishes without an avatar). The voice
 * session keeps running; the web falls back to the SVG face because the avatar participant is gone.
 *
 * Why a wrapper: RoomIO wraps `session.output.audio` in its TranscriptionSynchronizer at `session.start`, so the output
 * cannot be replaced mid-session without breaking transcript sync and the commit path (#92). This output is set once,
 * before `session.start`, and only its internal target changes.
 * Segment accounting (the `voice.AudioOutput` contract of @livekit/agents 1.11.0, `dist/voice/io.js`): a segment runs
 * from its first `captureFrame` to `flush()`, and the sink reports one playback-finished per segment. Playback events
 * of the current target are re-emitted. At the switch, segments already flushed to the avatar but not reported
 * finished are settled as interrupted (their RPC partner is gone); a segment still being captured continues on the
 * fallback, which then reports its end (so the rest of the sentence is heard on the room track).
 */
import { voice } from "@livekit/agents";
import type { AudioFrame } from "@livekit/rtc-node";

type Output = voice.AudioOutput;

/** One audio output that can switch, once, from a primary (avatar) target to a fallback (room track) target. */
export class FailoverAudioOutput extends voice.AudioOutput {
  #target: Output;
  readonly #primary: Output;
  readonly #makeFallback: () => Promise<Output>;
  #switching = false;
  #markSwitched: () => void = () => undefined;
  readonly #switchedSignal: Promise<void>;
  /** A segment is being captured (first frame seen, not flushed yet). */
  #open = false;
  /** playback-started was re-emitted for the segment being captured. */
  #openStarted = false;
  /** The fallback's first playback-started belongs to a segment whose start was already reported: swallow it. */
  #swallowFallbackStart = false;
  /** The segment open at the switch: it ends on the fallback only if a frame of it reaches the fallback. */
  #carry: "none" | "pending" | "on_fallback" = "none";

  /**
   * @param primary The avatar's audio output (the Anam plugin's `DataStreamAudioOutput`).
   * @param makeFallback Creates and starts the fallback output (publishes the room audio track).
   */
  constructor(primary: Output, makeFallback: () => Promise<Output>) {
    super(primary.sampleRate, undefined, { pause: false });
    this.#target = primary;
    this.#primary = primary;
    this.#makeFallback = makeFallback;
    this.#switchedSignal = new Promise((resolve) => (this.#markSwitched = resolve));
    this.#follow(primary);
  }

  /** True once `failover()` has switched to the fallback target. */
  get switched(): boolean {
    return this.#target !== this.#primary;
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
    this.#open = true;
    const t = this.#target;
    // A write to the departed avatar may never resolve: stop waiting for it once the fallback is live (frame dropped).
    if (t === this.#primary) {
      await Promise.race([t.captureFrame(frame), this.#switchedSignal]);
      return;
    }
    if (this.#carry === "pending") this.#carry = "on_fallback";
    await t.captureFrame(frame);
  }

  /**
   * The segment open at the switch ended without any frame on the fallback (all of it went to the departed avatar):
   * nobody will report it finished, so settle it as interrupted. Idempotent.
   */
  #settleEmptyCarry(): void {
    if (this.#carry === "pending" && this.pendingPlayoutSegments > 0) {
      this.onPlaybackFinished({ playbackPosition: 0, interrupted: true });
    }
    this.#carry = "none";
  }

  override flush(): void {
    super.flush();
    this.#open = false;
    this.#openStarted = false;
    this.#swallowFallbackStart = false;
    this.#target.flush();
    this.#settleEmptyCarry();
  }

  override clearBuffer(): void {
    this.#target.clearBuffer();
    this.#settleEmptyCarry();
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
   * @throws If the fallback cannot be created (the caller ends the session then).
   */
  async failover(): Promise<void> {
    if (this.#switching) return;
    this.#switching = true;
    const old = this.#target;
    const fallback = await this.#makeFallback();
    this.#follow(fallback);
    this.#target = fallback;
    this.#markSwitched();
    this.#swallowFallbackStart = this.#open && this.#openStarted;
    this.#carry = this.#open ? "pending" : "none";
    const settle = this.pendingPlayoutSegments - (this.#open ? 1 : 0);
    for (let i = 0; i < settle; i++) this.onPlaybackFinished({ playbackPosition: 0, interrupted: true });
    old.onDetached();
    fallback.onAttached();
  }
}
