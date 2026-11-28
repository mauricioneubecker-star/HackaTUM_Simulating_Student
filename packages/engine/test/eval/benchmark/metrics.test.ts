import { describe, expect, it } from "vitest";
import { countWords, distribution, measureTranscript, questionForm, validateBenchTranscript } from "../../../src/eval/benchmark/metrics.js";
import type { BenchTranscript } from "../../../src/eval/benchmark/types.js";

const transcript = (turns: BenchTranscript["turns"]): BenchTranscript => ({ source: "primock57", id: "synthetic", licence: "synthetic fixture", turns });

describe("benchmark form measurements", () => {
  it("uses interpolated quantiles, retains zero/negative values, and leaves empty samples missing", () => {
    expect(distribution([])).toEqual({ n: 0, median: null, p90: null });
    expect(distribution([0])).toEqual({ n: 1, median: 0, p90: 0 });
    expect(distribution([4, 1, 3, 2])).toEqual({ n: 4, median: 2.5, p90: 3.7 });
    expect(distribution([-100, 200]).median).toBe(50);
    expect(() => distribution([NaN])).toThrow(/finite/);
    expect(() => distribution([Infinity])).toThrow(/finite/);
  });

  it("counts words rather than punctuation and reuses sentence handling for abbreviations", () => {
    expect(countWords("Um, maybe I feel a bit tired.")).toBe(7);
    expect(countWords(" ... ")).toBe(0);
    const result = measureTranscript(transcript([{ role: "patient", text: "Dr. Smith said hello. I paused." }]));
    expect(result.sentences).toEqual([2]);
  });

  it.each([
    [undefined, "none"], ["", "none"], ["How many?", "wh_prompt"], ["Tell me more.", "wh_prompt"],
    ["Could you tell me more?", "auxiliary"], ["Do you rest?", "auxiliary"], ["Please continue.", "other"],
  ])("classifies only the surface form of %j", (text, expected) => {
    expect(questionForm(text)).toBe(expected);
  });

  it("keeps overlap, supplied durations, disfluencies and adjacent question forms", () => {
    const result = measureTranscript(transcript([
      { role: "clinician", text: "How do you feel?", startMs: 0, endMs: 1000 },
      { role: "patient", text: "Um, maybe I feel a bit tired.", startMs: 900, endMs: 2500 },
      { role: "clinician", text: "Do you rest?", startMs: 2600, endMs: 3000 },
      { role: "patient", text: "I think so. Uh, yes.", startMs: 3200, endMs: 4000 },
      { role: "patient", text: "Maybe." },
    ]));
    expect(result.patientTurns).toBe(3);
    expect(result.patientWords).toBe(13);
    expect(result.words).toEqual([7, 5, 1]);
    expect(result.responseGapsMs).toEqual([-100, 200]);
    expect(result.patientDurationsMs).toEqual([1600, 800]);
    expect(result.disfluencies).toBe(2);
    expect(result.hedges).toBe(4);
    expect(result.questionWords).toEqual({ wh_prompt: [7], auxiliary: [5], other: [], none: [1] });
  });

  it("does not count clinician speech, substring fillers or fabricated timing", () => {
    const result = measureTranscript(transcript([
      { role: "clinician", text: "Um, perhaps angina?" },
      { role: "patient", text: "Summer weather is fine." },
      { role: "patient", text: "  " },
    ]));
    expect(result.patientTurns).toBe(1);
    expect(result.patientWords).toBe(4);
    expect(result.disfluencies).toBe(0);
    expect(result.hedges).toBe(0);
    expect(result.distinctJargonHits).toBe(0);
    expect(result.responseGapsMs).toEqual([]);
    expect(result.patientDurationsMs).toEqual([]);
  });

  it("uses shared jargon hits, deduplicated within each turn", () => {
    const result = measureTranscript(transcript([{ role: "patient", text: "Angina angina hypertension." }]));
    expect(result.distinctJargonHits).toBe(2);
    expect(result.patientWords).toBe(3);
  });

  it("handles an empty interview without inventing speech", () => {
    const result = measureTranscript(transcript([]));
    expect(result.patientTurns).toBe(0);
    expect(result.words).toEqual([]);
    expect(result.questionWords.none).toEqual([]);
  });

  it.each([
    { role: "unknown", text: "Hello." }, { role: "patient", text: 4 },
    { role: ["patient"], text: "Hello." }, { role: { toString: (): string => "patient" }, text: "Hello." },
    { role: "patient", text: "Hello.", startMs: -1 }, { role: "patient", text: "Hello.", endMs: Infinity },
    { role: "patient", text: "Hello.", startMs: 20, endMs: 10 },
  ])("rejects invalid consumed turn fields %j", (turn) => {
    expect(() => validateBenchTranscript(transcript([turn as never]))).toThrow();
  });

  it.each([["primock57"], { toString: (): string => "primock57" }])("rejects a source that only coerces to a source name: %j", (source) => {
    expect(() => validateBenchTranscript({ ...transcript([]), source })).toThrow(/source/);
  });
});
