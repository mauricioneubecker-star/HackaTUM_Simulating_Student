import type { TurnTimingProfile } from "@vip/shared";
import { loadRepoCase } from "@vip/shared/testing/contract";
import { personaFactory } from "@vip/engine";
import { afterEach, describe, expect, it, vi } from "vitest";
import { STYLE_PRESETS } from "../../../packages/engine/src/persona/presets.js";
import { InferenceRunner } from "@livekit/agents";
import { dropUnusedTurnRunners, maxEndpointingCapMs, pickTurnDetectorKind, timingToTurnHandling } from "../src/turnHandling.js";

const timings: Record<string, TurnTimingProfile> = {
  impatient: { minInterruptionMs: 300, minEndpointingMs: 300, maxEndpointingMs: 1500 },
  neutral: { minInterruptionMs: 500, minEndpointingMs: 500, maxEndpointingMs: 3000 },
  withdrawn: { minInterruptionMs: 800, minEndpointingMs: 1100, maxEndpointingMs: 4500 },
};

afterEach(() => vi.restoreAllMocks());

describe("MAX_ENDPOINTING_MS_CAP (T-CM109)", () => {
  it("unset: presets unchanged", () => {
    expect(maxEndpointingCapMs({})).toBeUndefined();
    expect(timingToTurnHandling(timings.withdrawn!, {}).endpointing?.maxDelay).toBe(4500);
  });
  it("caps a longer persona wait and leaves a shorter one", () => {
    const env = { MAX_ENDPOINTING_MS_CAP: "1500" };
    expect(timingToTurnHandling(timings.neutral!, env).endpointing?.maxDelay).toBe(1500);
    expect(timingToTurnHandling({ ...timings.impatient!, maxEndpointingMs: 1200 }, env).endpointing?.maxDelay).toBe(1200);
  });
  it("accepts a cap of 1000", () => {
    expect(maxEndpointingCapMs({ MAX_ENDPOINTING_MS_CAP: "1000" })).toBe(1000);
    expect(timingToTurnHandling(timings.neutral!, { MAX_ENDPOINTING_MS_CAP: "1000" }).endpointing?.maxDelay).toBe(1000);
  });
  it("never goes below the persona minimum delay", () => {
    const h = timingToTurnHandling(timings.withdrawn!, { MAX_ENDPOINTING_MS_CAP: "500" });
    expect(h.endpointing?.minDelay).toBe(1100);
    expect(h.endpointing?.maxDelay).toBe(1100);
  });
  it.each(["abc", "100", "20000", "1.5", "-1"])("invalid %s warns and applies no cap", (v) => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    expect(timingToTurnHandling(timings.neutral!, { MAX_ENDPOINTING_MS_CAP: v }).endpointing?.maxDelay).toBe(3000);
    expect(warn).toHaveBeenCalled();
  });
});

describe("timingToTurnHandling", () => {
  it.each(Object.entries(timings))("%s: vad interruption, preemptive off, ms values", (_n, t) => {
    const h = timingToTurnHandling(t, {});
    expect(h.interruption).toEqual({
      mode: "vad",
      minDuration: t.minInterruptionMs,
      minWords: 2,
      falseInterruptionTimeout: 2000,
      resumeFalseInterruption: true,
    });
    expect(h.preemptiveGeneration?.enabled).toBe(false);
    expect(h.endpointing?.minDelay).toBeGreaterThanOrEqual(300);
    expect(h.endpointing?.maxDelay).toBe(t.maxEndpointingMs);
  });

  it.each(Object.entries(STYLE_PRESETS))("%s: all style presets respect the default floor", (_name, preset) => {
    const h = timingToTurnHandling(preset.timing);
    expect(h.endpointing?.minDelay).toBeGreaterThanOrEqual(300);
    expect(h.endpointing?.maxDelay).toBeGreaterThanOrEqual(h.endpointing?.minDelay ?? 0);
  });

  it("applies the default floor to all six case personas", () => {
    let count = 0;
    for (const caseId of ["angina-stable-001", "pneumonia-cap-001", "t2dm-newonset-001"]) {
      const caseFile = loadRepoCase(caseId);
      for (const persona of caseFile.personas) {
        const timing = personaFactory.build(caseFile, persona.id).timing;
        const h = timingToTurnHandling(timing);
        expect(h.endpointing?.minDelay, `${caseId}/${persona.id}`).toBeGreaterThanOrEqual(300);
        count++;
      }
    }
    expect(count).toBe(6);
  });

  it("raises short delays to the 300 ms default floor and preserves a longer persona delay", () => {
    expect(timingToTurnHandling(timings.impatient!).endpointing?.minDelay).toBe(300);
    expect(timingToTurnHandling({ ...timings.impatient!, minEndpointingMs: 100 }).endpointing?.minDelay).toBe(300);
    expect(timingToTurnHandling(timings.withdrawn!).endpointing?.minDelay).toBe(1100);
  });

  it.each(["200", "250", "500", "800", "5000", " 900 "])("honours a valid floor override %s", (value) => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const h = timingToTurnHandling({ ...timings.impatient!, minEndpointingMs: 100 }, { ENDPOINT_FLOOR_MS: value });
    expect(h.endpointing?.minDelay).toBe(Number(value));
    expect(warn).not.toHaveBeenCalled();
  });

  it("raises the maximum when the configured floor exceeds the persona maximum", () => {
    const h = timingToTurnHandling(timings.impatient!, { ENDPOINT_FLOOR_MS: "2000" });
    expect(h.endpointing).toEqual({ mode: "fixed", minDelay: 2000, maxDelay: 2000 });
  });

  it.each([undefined, "", "  "])("uses the default without warning for an empty override %j", (value) => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    expect(timingToTurnHandling(timings.impatient!, { ENDPOINT_FLOOR_MS: value }).endpointing?.minDelay).toBe(300);
    expect(warn).not.toHaveBeenCalled();
  });

  it.each(["199", "5001", "0", "-1", "NaN", "Infinity", "500.5", "1000ms", "1e3", "0x3e8"])(
    "warns once and falls back instead of throwing for invalid override %s", (value) => {
      const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
      const h = timingToTurnHandling(timings.impatient!, { ENDPOINT_FLOOR_MS: value, OPENAI_API_KEY: "not-for-logs" });
      expect(h.endpointing).toEqual({ mode: "fixed", minDelay: 300, maxDelay: 1500 });
      expect(warn).toHaveBeenCalledExactlyOnceWith(expect.stringMatching(/ENDPOINT_FLOOR_MS.*200.*5000.*300/));
      expect(warn.mock.calls.flat().join(" ")).not.toContain("not-for-logs");
    },
  );

  it("impatient endpoints sooner than withdrawn", () => {
    const a = timingToTurnHandling(timings.impatient!, {}).endpointing?.minDelay ?? 0;
    const b = timingToTurnHandling(timings.withdrawn!, {}).endpointing?.minDelay ?? 0;
    expect(a).toBeLessThan(b);
  });
});

describe("interruption words (#58: hall noise, \"mhm\")", () => {
  it("needs two words by default and resumes after a false interruption", () => {
    const i = timingToTurnHandling(timings.neutral!, {}).interruption;
    expect(i?.minWords).toBe(2);
    expect(i?.resumeFalseInterruption).toBe(true);
    expect(i?.falseInterruptionTimeout).toBe(2000);
  });

  it.each([["0", 0], ["1", 1], [" 3 ", 3], ["5", 5]])("honours INTERRUPTION_MIN_WORDS=%j", (value, words) => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    expect(timingToTurnHandling(timings.neutral!, { INTERRUPTION_MIN_WORDS: value }).interruption?.minWords).toBe(words);
    expect(warn).not.toHaveBeenCalled();
  });

  it.each(["6", "-1", "1.5", "two", "1e1"])("warns and uses 2 for invalid INTERRUPTION_MIN_WORDS=%s", (value) => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    expect(timingToTurnHandling(timings.neutral!, { INTERRUPTION_MIN_WORDS: value }).interruption?.minWords).toBe(2);
    expect(warn).toHaveBeenCalledExactlyOnceWith(expect.stringMatching(/INTERRUPTION_MIN_WORDS/));
  });
});

describe("pickTurnDetectorKind", () => {
  it("defaults to text", () => expect(pickTurnDetectorKind({})).toBe("text"));
  it("accepts audio", () => expect(pickTurnDetectorKind({ TURN_DETECTOR: "audio" })).toBe("audio"));
  it("rejects unknown values", () => expect(() => pickTurnDetectorKind({ TURN_DETECTOR: "x" })).toThrow(/TURN_DETECTOR/));
});

describe("dropUnusedTurnRunners (#164)", () => {
  /**
   * #164: with the tokenizer check answered from disk, the en runner could get the multilingual tokenizer
   * (transformers 4.2.0 dedupes in-flight loads by repo::filename); only the runner the agent uses stays.
   */
  it("removes only the multilingual text EOU runner, keeps en and other plugins' runners", () => {
    const registry = {
      lk_end_of_utterance_en: "file:///en.js",
      lk_end_of_utterance_multilingual: "file:///multilingual.js",
      other_plugin: "file:///other.js",
    };
    expect(dropUnusedTurnRunners(registry)).toEqual(["lk_end_of_utterance_multilingual"]);
    expect(Object.keys(registry)).toEqual(["lk_end_of_utterance_en", "other_plugin"]);
    expect(dropUnusedTurnRunners(registry)).toEqual([]);
  });

  /** #164: the method names come from the installed plugin, which registers both runners on import. */
  it("matches the runners the installed plugin registers", () => {
    const registry = { ...InferenceRunner.registeredRunners };
    expect(Object.keys(registry)).toEqual(
      expect.arrayContaining(["lk_end_of_utterance_en", "lk_end_of_utterance_multilingual"]),
    );
    dropUnusedTurnRunners(registry);
    expect(registry).toHaveProperty("lk_end_of_utterance_en");
    expect(registry).not.toHaveProperty("lk_end_of_utterance_multilingual");
  });
});
