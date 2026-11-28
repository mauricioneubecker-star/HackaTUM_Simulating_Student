import type { TurnTimingProfile } from "@vip/shared";
import { describe, expect, it } from "vitest";
import { pickTurnDetectorKind, timingToTurnHandling } from "../src/turnHandling.js";

const timings: Record<string, TurnTimingProfile> = {
  impatient: { minInterruptionMs: 300, minEndpointingMs: 300, maxEndpointingMs: 1500 },
  neutral: { minInterruptionMs: 500, minEndpointingMs: 500, maxEndpointingMs: 3000 },
  withdrawn: { minInterruptionMs: 800, minEndpointingMs: 1100, maxEndpointingMs: 4500 },
};

describe("timingToTurnHandling", () => {
  it.each(Object.entries(timings))("%s: vad interruption, preemptive off, ms values", (_n, t) => {
    const h = timingToTurnHandling(t, {});
    expect(h.interruption).toEqual({ mode: "vad", minDuration: t.minInterruptionMs });
    expect(h.preemptiveGeneration?.enabled).toBe(false);
    expect(h.endpointing).toMatchObject({ minDelay: t.minEndpointingMs, maxDelay: t.maxEndpointingMs });
  });

  it("impatient endpoints sooner than withdrawn", () => {
    const a = timingToTurnHandling(timings.impatient!, {}).endpointing?.minDelay ?? 0;
    const b = timingToTurnHandling(timings.withdrawn!, {}).endpointing?.minDelay ?? 0;
    expect(a).toBeLessThan(b);
  });
});

describe("pickTurnDetectorKind", () => {
  it("defaults to text", () => expect(pickTurnDetectorKind({})).toBe("text"));
  it("accepts audio", () => expect(pickTurnDetectorKind({ TURN_DETECTOR: "audio" })).toBe("audio"));
  it("rejects unknown values", () => expect(() => pickTurnDetectorKind({ TURN_DETECTOR: "x" })).toThrow(/TURN_DETECTOR/));
});
