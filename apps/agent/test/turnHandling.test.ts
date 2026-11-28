import type { TurnTimingProfile } from "@vip/shared";
import { loadRepoCase } from "@vip/shared/testing/contract";
import { personaFactory } from "@vip/engine";
import { afterEach, describe, expect, it, vi } from "vitest";
import { STYLE_PRESETS } from "../../../packages/engine/src/persona/presets.js";
import { pickTurnDetectorKind, timingToTurnHandling } from "../src/turnHandling.js";

const timings: Record<string, TurnTimingProfile> = {
  impatient: { minInterruptionMs: 300, minEndpointingMs: 300, maxEndpointingMs: 1500 },
  neutral: { minInterruptionMs: 500, minEndpointingMs: 500, maxEndpointingMs: 3000 },
  withdrawn: { minInterruptionMs: 800, minEndpointingMs: 1100, maxEndpointingMs: 4500 },
};

afterEach(() => vi.restoreAllMocks());

describe("timingToTurnHandling", () => {
  it.each(Object.entries(timings))("%s: vad interruption, preemptive off, ms values", (_n, t) => {
    const h = timingToTurnHandling(t, {});
    expect(h.interruption).toEqual({ mode: "vad", minDuration: t.minInterruptionMs });
    expect(h.preemptiveGeneration?.enabled).toBe(false);
    expect(h.endpointing?.minDelay).toBeGreaterThanOrEqual(500);
    expect(h.endpointing?.maxDelay).toBe(t.maxEndpointingMs);
  });

  it.each(Object.entries(STYLE_PRESETS))("%s: all style presets respect the default floor", (_name, preset) => {
    const h = timingToTurnHandling(preset.timing);
    expect(h.endpointing?.minDelay).toBeGreaterThanOrEqual(500);
    expect(h.endpointing?.maxDelay).toBeGreaterThanOrEqual(h.endpointing?.minDelay ?? 0);
  });

  it("applies the default floor to all six case personas", () => {
    let count = 0;
    for (const caseId of ["angina-stable-001", "pneumonia-cap-001", "t2dm-newonset-001"]) {
      const caseFile = loadRepoCase(caseId);
      for (const persona of caseFile.personas) {
        const timing = personaFactory.build(caseFile, persona.id).timing;
        const h = timingToTurnHandling(timing);
        expect(h.endpointing?.minDelay, `${caseId}/${persona.id}`).toBeGreaterThanOrEqual(500);
        count++;
      }
    }
    expect(count).toBe(6);
  });

  it("raises short delays to 500 ms and preserves a longer persona delay", () => {
    expect(timingToTurnHandling(timings.impatient!).endpointing?.minDelay).toBe(500);
    expect(timingToTurnHandling(timings.withdrawn!).endpointing?.minDelay).toBe(1100);
  });

  it.each(["500", "800", "5000", " 900 "])("honours a valid floor override %s", (value) => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const h = timingToTurnHandling(timings.impatient!, { ENDPOINT_FLOOR_MS: value });
    expect(h.endpointing?.minDelay).toBe(Number(value));
    expect(warn).not.toHaveBeenCalled();
  });

  it("raises the maximum when the configured floor exceeds the persona maximum", () => {
    const h = timingToTurnHandling(timings.impatient!, { ENDPOINT_FLOOR_MS: "2000" });
    expect(h.endpointing).toEqual({ mode: "fixed", minDelay: 2000, maxDelay: 2000 });
  });

  it.each([undefined, "", "  "])("uses the default without warning for an empty override %j", (value) => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    expect(timingToTurnHandling(timings.impatient!, { ENDPOINT_FLOOR_MS: value }).endpointing?.minDelay).toBe(500);
    expect(warn).not.toHaveBeenCalled();
  });

  it.each(["499", "5001", "0", "-1", "NaN", "Infinity", "500.5", "1000ms", "1e3", "0x3e8"])(
    "warns once and falls back instead of throwing for invalid override %s", (value) => {
      const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
      const h = timingToTurnHandling(timings.impatient!, { ENDPOINT_FLOOR_MS: value, OPENAI_API_KEY: "not-for-logs" });
      expect(h.endpointing).toEqual({ mode: "fixed", minDelay: 500, maxDelay: 1500 });
      expect(warn).toHaveBeenCalledExactlyOnceWith(expect.stringMatching(/ENDPOINT_FLOOR_MS.*500.*5000.*500/));
      expect(warn.mock.calls.flat().join(" ")).not.toContain("not-for-logs");
    },
  );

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
