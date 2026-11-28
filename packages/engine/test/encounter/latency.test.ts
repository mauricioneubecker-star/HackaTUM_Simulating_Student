/**
 * Unit tests of the per-turn latency assembly (T-CM6 S1.0b; README §9 hop table, CONTRACTS §2 0.3.3).
 */
import { describe, expect, it } from "vitest";
import { assembleTurnLatency, hasCompleteSentence } from "../../src/encounter/latency.js";

const T0 = 1_000_000;

describe("assembleTurnLatency", () => {
  it("shifts engine marks onto t0 and derives the engine and actor hops", () => {
    const l = assembleTurnLatency({
      t0: T0,
      brainStart: T0 + 50,
      result: {
        timings: {
          analyzeMs: 2,
          planMs: 1,
          speakerTotalMs: 900,
          marks: { brainEnd: 100, guardEnd: 110, actorRequest: 120, actorFirstToken: 400 },
        },
      },
      stream: { firstDelta: T0 + 455, firstSentenceReady: T0 + 700, replyEnd: T0 + 1000 },
      mode: "text",
    });
    expect(l.marks).toEqual({
      brainStart: 50,
      brainEnd: 150,
      guardEnd: 160,
      actorRequest: 170,
      actorFirstToken: 450,
      firstSentenceReady: 700,
      replyEnd: 1000,
      firstAudio: 455,
    });
    expect(l).toMatchObject({
      analyzeMs: 2,
      planMs: 1,
      handoffMs: 50,
      brainMs: 100,
      guardMs: 10,
      actorFirstTokenMs: 280,
      llmFirstTokenMs: 280,
      firstSentenceMs: 530,
      firstAudioMs: 455,
      totalMs: 1000,
    });
  });

  it("prefers the engine's measured brainMs / guardMs / speakerFirstTokenMs over mark differences", () => {
    const l = assembleTurnLatency({
      t0: T0,
      brainStart: T0,
      result: {
        timings: {
          analyzeMs: 0,
          planMs: 0,
          speakerTotalMs: 0,
          brainMs: 90,
          guardMs: 7,
          speakerFirstTokenMs: 300,
          marks: { brainEnd: 100, guardEnd: 110 },
        },
      },
      stream: {},
      mode: "text",
    });
    expect(l).toMatchObject({ brainMs: 90, guardMs: 7, llmFirstTokenMs: 300, actorFirstTokenMs: 300 });
  });

  it("voice: merges transport marks, takes firstAudio from the transport, not from the first delta", () => {
    const l = assembleTurnLatency({
      t0: T0,
      brainStart: T0 + 400,
      result: { timings: { analyzeMs: 1, planMs: 1, speakerTotalMs: 0 } },
      stream: { firstDelta: T0 + 800, firstSentenceReady: T0 + 900, replyEnd: T0 + 1500 },
      extra: { marks: { eou: 200, transcriptFinal: 350, ttsRequest: 910, ttsFirstAudio: 1200, firstAudio: 1260 } },
      mode: "voice",
    });
    expect(l).toMatchObject({
      endpointingMs: 200,
      sttMs: 350,
      handoffMs: 400,
      ttsFirstAudioMs: 290,
      firstAudioMs: 1260,
      totalMs: 1500,
    });
    expect(l.marks?.firstAudio).toBe(1260);
  });

  it("explicit transport hop fields win over derived ones", () => {
    const l = assembleTurnLatency({
      t0: T0,
      brainStart: T0,
      stream: {},
      extra: { sttMs: 333, firstAudioMs: 1111, marks: { transcriptFinal: 300, firstAudio: 1000 } },
      mode: "voice",
    });
    expect(l.sttMs).toBe(333);
    expect(l.firstAudioMs).toBe(1111);
  });

  it("leaves a hop absent when one of its marks is missing (never guessed)", () => {
    const l = assembleTurnLatency({
      t0: T0,
      brainStart: T0 + 10,
      result: { timings: { analyzeMs: 0, planMs: 0, speakerTotalMs: 0 } },
      stream: { firstDelta: T0 + 100 },
      extra: { marks: { ttsRequest: 120 } },
      mode: "voice",
    });
    for (const k of ["firstAudioMs", "ttsFirstAudioMs", "firstSentenceMs", "brainMs", "guardMs", "totalMs", "sttMs"])
      expect(l, k).not.toHaveProperty(k);
    expect(JSON.stringify(l)).not.toContain("null");
  });

  it("aborted reply: an engine replyEnd mark yields no replyEnd / totalMs (review finding #5)", () => {
    const l = assembleTurnLatency({
      t0: T0,
      brainStart: T0 + 10,
      result: { aborted: true, timings: { analyzeMs: 0, planMs: 0, speakerTotalMs: 0, marks: { replyEnd: 900 } } },
      stream: { firstDelta: T0 + 100 },
      mode: "text",
    });
    expect(l).not.toHaveProperty("totalMs");
    expect(l.marks).not.toHaveProperty("replyEnd");
  });

  it("works without an engine result (analyzeMs/planMs default 0)", () => {
    const l = assembleTurnLatency({ t0: T0, brainStart: T0, stream: {}, mode: "cli" });
    expect(l).toEqual({ analyzeMs: 0, planMs: 0, handoffMs: 0, marks: { brainStart: 0 } });
  });
});

describe("hasCompleteSentence", () => {
  it.each([
    ["Morning. ", true],
    ["Now and then.", false],
    ["Is it bad? I", true],
    ['He said "fine." Then', true],
    ["Dr. ", true],
    ["no end", false],
  ])("%j → %s", (text, expected) => {
    expect(hasCompleteSentence(text)).toBe(expected);
  });
});
