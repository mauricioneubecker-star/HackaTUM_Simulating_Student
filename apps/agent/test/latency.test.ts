import { describe, expect, it } from "vitest";
import { LatencyTracker } from "../src/latency.js";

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

  it("keeps a transcript that arrives before t0 (clamped to 0)", () => {
    const t = new LatencyTracker();
    t.onFinalTranscript(95);
    t.setT0(100);
    expect(t.take().marks?.transcriptFinal).toBe(0);
  });
});
