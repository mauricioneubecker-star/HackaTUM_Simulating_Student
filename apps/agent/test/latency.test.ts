import { describe, expect, it } from "vitest";
import { LatencyTracker, ReplyLatencies } from "../src/latency.js";

describe("LatencyTracker", () => {
  it("reports marks in ms since t0, rounded", () => {
    const t = new LatencyTracker();
    t.setT0(1000);
    t.onEou(300.4);
    t.onFinalTranscript(1650.6);
    t.onTtsRequest(2000);
    t.onTtsMetrics(250);
    t.onAgentSpeaking(2400);
    expect(t.take()).toEqual({
      marks: { eou: 300, transcriptFinal: 651, ttsRequest: 1000, ttsFirstAudio: 1250, firstAudio: 1400 },
    });
  });

  it("omits unobserved marks", () => {
    const t = new LatencyTracker();
    t.setT0(0);
    t.onAgentSpeaking(900);
    t.onTtsMetrics(100); // no ttsRequest: ttsFirstAudio unknown
    expect(t.take()).toEqual({ marks: { firstAudio: 900 } });
  });

  it("returns empty marks without t0 and resets between turns", () => {
    const t = new LatencyTracker();
    t.onAgentSpeaking(900);
    expect(t.take()).toEqual({ marks: {} });
    t.setT0(10);
    t.onAgentSpeaking(60);
    expect(t.take()).toEqual({ marks: { firstAudio: 50 } });
    expect(t.take()).toEqual({ marks: {} });
  });

  it("review #3: a measured first TTS frame wins over ttfb metrics", () => {
    const t = new LatencyTracker();
    t.setT0(0);
    t.onTtsRequest(1000);
    t.onTtsMetrics(400);
    t.onTtsFirstAudio(1150);
    expect(t.take().marks).toMatchObject({ ttsRequest: 1000, ttsFirstAudio: 1150 });
  });

  it("review #3: ReplyLatencies keeps marks per reply", () => {
    const book = new ReplyLatencies();
    const a = new LatencyTracker();
    a.setT0(0);
    a.onAgentSpeaking(100);
    const b = new LatencyTracker();
    b.setT0(1000);
    b.onAgentSpeaking(1300);
    book.set("r1", a);
    book.set("r2", b);
    expect(book.take("r2")).toEqual({ marks: { firstAudio: 300 } });
    expect(book.take("r1")).toEqual({ marks: { firstAudio: 100 } });
    expect(book.take("r1")).toEqual({ marks: {} });
    book.set("r3", new LatencyTracker());
    book.discard("r3");
    expect(book.size).toBe(0);
  });

  it("keeps a transcript that arrives before t0 (clamped to 0)", () => {
    const t = new LatencyTracker();
    t.onFinalTranscript(95);
    t.setT0(100);
    expect(t.take().marks?.transcriptFinal).toBe(0);
  });
});
