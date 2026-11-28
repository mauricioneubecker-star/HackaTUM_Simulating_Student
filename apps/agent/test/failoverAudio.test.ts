/** FailoverAudioOutput (#113): avatar → room audio track switch without breaking segment accounting. */
import { initializeLogger, voice } from "@livekit/agents";
import { AudioFrame } from "@livekit/rtc-node";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { FailoverAudioOutput } from "../src/avatar/failoverAudio.js";

/** A scriptable sink: records calls; the test decides when playback starts / finishes. */
class FakeOut extends voice.AudioOutput {
  frames = 0;
  flushed = 0;
  cleared = 0;
  hang = false;
  /** Swallow the next frame without counting a segment (ParticipantAudioOutput's drop on an early clearBuffer). */
  dropNext = false;
  constructor() {
    super(24_000, undefined, { pause: false });
  }
  override async captureFrame(frame: AudioFrame): Promise<void> {
    if (this.dropNext) {
      this.dropNext = false;
      return;
    }
    await super.captureFrame(frame);
    this.frames++;
    if (this.hang) await new Promise<void>(() => undefined); // like a write to a departed avatar
  }
  override flush(): void {
    super.flush();
    this.flushed++;
  }
  override clearBuffer(): void {
    this.cleared++;
  }
  started(at = 1): void {
    this.onPlaybackStarted(at);
  }
  finished(interrupted = false): void {
    this.onPlaybackFinished({ playbackPosition: 1, interrupted });
  }
}

/**
 * A 10 ms frame of silence.
 * @returns The frame.
 */
function frame(): AudioFrame {
  return new AudioFrame(new Int16Array(240), 24_000, 1, 240);
}

/**
 * A wrapper on a fresh primary and fallback, with its re-emitted events recorded.
 * @returns Wrapper, targets and the event log.
 */
function setup() {
  const primary = new FakeOut();
  const fallback = new FakeOut();
  const makeFallback = vi.fn(async () => fallback);
  const out = new FailoverAudioOutput(primary, makeFallback);
  const events: string[] = [];
  out.on(voice.AudioOutput.EVENT_PLAYBACK_STARTED, () => events.push("started"));
  out.on(voice.AudioOutput.EVENT_PLAYBACK_FINISHED, (ev: voice.PlaybackFinishedEvent) =>
    events.push(ev.interrupted ? "finished:interrupted" : "finished"),
  );
  return { primary, fallback, makeFallback, out, events };
}

describe("FailoverAudioOutput", () => {
  beforeAll(() => initializeLogger({ pretty: false, level: "silent" }));

  it("forwards frames, flush and clearBuffer to the avatar and re-emits its playback events", async () => {
    const { primary, out, events } = setup();
    await out.captureFrame(frame());
    primary.started();
    out.flush();
    out.clearBuffer();
    expect([primary.frames, primary.flushed, primary.cleared]).toEqual([1, 1, 1]);
    const playout = out.waitForPlayout();
    primary.finished();
    await expect(playout).resolves.toMatchObject({ interrupted: false });
    expect(events).toEqual(["started", "finished"]);
    expect(out.switched).toBe(false);
    expect(out.sampleRate).toBe(24_000);
  });

  it("switches while idle: later replies go to the room track, the avatar's late events are ignored", async () => {
    const { primary, fallback, out, events } = setup();
    await out.failover();
    expect(out.switched).toBe(true);
    primary.started(); // a stray event from the departed avatar
    await out.captureFrame(frame());
    fallback.started();
    out.flush();
    fallback.finished();
    expect([primary.frames, fallback.frames, fallback.flushed]).toEqual([0, 1, 1]);
    expect(events).toEqual(["started", "finished"]);
    expect(out.pendingPlayoutSegments).toBe(0);
  });

  it("settles a segment the avatar never reported finished as interrupted", async () => {
    const { primary, out, events } = setup();
    await out.captureFrame(frame());
    primary.started();
    out.flush(); // fully sent to the avatar, its playback-finished RPC never comes
    const playout = out.waitForPlayout();
    await out.failover();
    await expect(playout).resolves.toMatchObject({ interrupted: true });
    expect(events).toEqual(["started", "finished:interrupted"]);
    expect(out.pendingPlayoutSegments).toBe(0);
  });

  it("continues a sentence in progress on the room track: one start, one finish for the segment", async () => {
    const { primary, fallback, out, events } = setup();
    await out.captureFrame(frame());
    primary.started();
    await out.failover();
    await out.captureFrame(frame()); // rest of the sentence
    fallback.started(); // the fallback's own start of the same segment: swallowed
    out.flush();
    fallback.finished();
    expect([primary.frames, fallback.frames]).toEqual([1, 1]);
    expect(events).toEqual(["started", "finished"]);
    expect(out.pendingPlayoutSegments).toBe(0);
  });

  it("settles queued segments but keeps the open one when both exist", async () => {
    const { primary, fallback, out, events } = setup();
    await out.captureFrame(frame());
    primary.started();
    out.flush(); // segment 1 queued at the avatar
    await out.captureFrame(frame());
    primary.started(); // segment 2 open
    await out.failover();
    expect(events).toEqual(["started", "started", "finished:interrupted"]);
    await out.captureFrame(frame());
    out.flush();
    fallback.finished();
    expect(events.at(-1)).toBe("finished");
    expect(out.pendingPlayoutSegments).toBe(0);
  });

  it("settles an open segment that ends without reaching the room track (flush or clearBuffer)", async () => {
    for (const end of ["flush", "clearBuffer"] as const) {
      const { primary, fallback, out, events } = setup();
      await out.captureFrame(frame());
      primary.started();
      await out.failover();
      const playout = out.waitForPlayout();
      out[end]();
      await expect(playout).resolves.toMatchObject({ interrupted: true });
      expect(events).toEqual(["started", "finished:interrupted"]);
      fallback.finished(); // nothing captured there: ignored by the fallback itself
      expect(out.pendingPlayoutSegments).toBe(0);
    }
  });

  it("releases a frame write that hangs on the departed avatar once the room track is live", async () => {
    const { primary, fallback, out } = setup();
    primary.hang = true;
    const write = out.captureFrame(frame());
    await new Promise((r) => setTimeout(r, 0)); // the frame is now stuck in the avatar write
    expect(primary.frames).toBe(1);
    await out.failover();
    await expect(write).resolves.toBeUndefined();
    await out.captureFrame(frame());
    expect(fallback.frames).toBe(1);
  });

  it("holds frames that arrive while the room track is being published and delivers them there", async () => {
    let publish: (o: FakeOut) => void = () => undefined;
    const primary = new FakeOut();
    const fallback = new FakeOut();
    const out = new FailoverAudioOutput(primary, () => new Promise<FakeOut>((r) => (publish = r)));
    const switching = out.failover();
    const write = out.captureFrame(frame());
    await new Promise((r) => setTimeout(r, 0));
    expect([primary.frames, fallback.frames]).toEqual([0, 0]); // waiting, not sent to the departed avatar
    publish(fallback);
    await switching;
    await write;
    out.flush();
    expect([primary.frames, fallback.frames, fallback.flushed]).toEqual([0, 1, 1]);
    const playout = out.waitForPlayout();
    fallback.finished();
    await expect(playout).resolves.toMatchObject({ interrupted: false });
  });

  it("drops a held frame when an interruption comes during the switch", async () => {
    let publish: (o: FakeOut) => void = () => undefined;
    const fallback = new FakeOut();
    const out = new FailoverAudioOutput(new FakeOut(), () => new Promise<FakeOut>((r) => (publish = r)));
    const switching = out.failover();
    const write = out.captureFrame(frame());
    await new Promise((r) => setTimeout(r, 0));
    out.clearBuffer();
    publish(fallback);
    await switching;
    await write;
    expect(fallback.frames).toBe(0);
    await expect(out.waitForPlayout()).resolves.toMatchObject({ interrupted: true });
  });

  it("gives up after the deadline: held frames are released, pending playout settles, a late track is closed", async () => {
    let publish: (o: FakeOut & { close: () => Promise<void> }) => void = () => undefined;
    const late = Object.assign(new FakeOut(), { close: vi.fn(async () => undefined) });
    const out = new FailoverAudioOutput(new FakeOut(), () => new Promise((r) => (publish = r)), 20);
    const switching = out.failover();
    const write = out.captureFrame(frame());
    await expect(switching).rejects.toThrow(/not live within 20 ms/);
    await expect(write).resolves.toBeUndefined();
    await expect(out.waitForPlayout()).resolves.toMatchObject({ interrupted: true });
    expect(out.switched).toBe(false);
    publish(late);
    await new Promise((r) => setTimeout(r, 0));
    expect(late.close).toHaveBeenCalledOnce();
  });

  it("settles a segment the room track dropped uncounted on flush", async () => {
    const { fallback, out } = setup();
    await out.failover();
    fallback.dropNext = true; // e.g. clearBuffer landed before its first frame was accepted
    await out.captureFrame(frame());
    out.flush();
    expect(out.pendingPlayoutSegments).toBe(0);
    await expect(out.waitForPlayout()).resolves.toMatchObject({ interrupted: true });
  });

  // Production: the pipeline waits on SyncedAudioOutput, which never calls this output's waitForPlayout, so every
  // settle must already have happened on flush / clearBuffer. These tests check the counters directly.
  it("settles a room-track-dropped segment on clearBuffer (interruption, no flush)", async () => {
    const { fallback, out, events } = setup();
    await out.failover();
    fallback.dropNext = true;
    await out.captureFrame(frame());
    out.clearBuffer();
    await new Promise((r) => setTimeout(r, 0));
    expect(out.pendingPlayoutSegments).toBe(0);
    expect(events).toEqual(["finished:interrupted"]);
  });

  it("does not settle early: a frame still in flight on the room track is judged after it lands", async () => {
    const { fallback, out, events } = setup();
    await out.failover();
    let release: () => void = () => undefined;
    const slow = new Promise<void>((r) => (release = r));
    const orig = fallback.captureFrame.bind(fallback);
    fallback.captureFrame = async (f: AudioFrame) => {
      await orig(f); // counted by the room track …
      await slow; // … but the capture is still running when the interruption comes
    };
    const write = out.captureFrame(frame());
    await new Promise((r) => setTimeout(r, 0));
    out.clearBuffer();
    release();
    await write;
    await new Promise((r) => setTimeout(r, 0));
    expect(events).toEqual([]); // accepted: the room track reports its end, not us
    fallback.finished(true);
    expect(events).toEqual(["finished:interrupted"]);
    expect(out.pendingPlayoutSegments).toBe(0);
  });

  it("after a failed switch, flush and clearBuffer settle everything (the session is being ended)", async () => {
    for (const end of ["flush", "clearBuffer"] as const) {
      const out = new FailoverAudioOutput(new FakeOut(), () => Promise.reject(new Error("publish failed")));
      await expect(out.failover()).rejects.toThrow();
      await out.captureFrame(frame()); // counted, forwarded nowhere
      out[end]();
      expect(out.pendingPlayoutSegments, end).toBe(0);
    }
  });

  it("drops the rest of a segment settled early until flush, so no second finish is reported", async () => {
    const { fallback, out, events } = setup();
    await out.failover();
    fallback.dropNext = true;
    await out.captureFrame(frame());
    out.clearBuffer();
    await new Promise((r) => setTimeout(r, 0));
    await out.captureFrame(frame()); // a late frame of the same (settled) segment
    expect(fallback.frames).toBe(0);
    out.flush();
    expect(events).toEqual(["finished:interrupted"]);
    await out.captureFrame(frame()); // next reply: forwarded again
    expect(fallback.frames).toBe(1);
  });

  it("uses 24 kHz when the avatar output declares no sample rate (the Anam plugin)", () => {
    const primary = new FakeOut();
    Object.defineProperty(primary, "sampleRate", { value: undefined });
    expect(new FailoverAudioOutput(primary, async () => new FakeOut()).sampleRate).toBe(24_000);
  });

  it("switches once; a failing room track rejects", async () => {
    const { out, makeFallback } = setup();
    await Promise.all([out.failover(), out.failover()]);
    expect(makeFallback).toHaveBeenCalledOnce();
    const broken = new FailoverAudioOutput(new FakeOut(), () => Promise.reject(new Error("publish failed")));
    await expect(broken.failover()).rejects.toThrow("publish failed");
  });
});
