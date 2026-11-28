import type { TurnLogLine } from "@vip/shared";
import { describe, expect, it } from "vitest";
import { normalizeVipLines, normalizeVipTurnLog } from "../../../src/eval/benchmark/vip.js";
import { makeLine } from "../fixtures.js";

/** Exercise runtime validation after parseTurnLog's deliberately minimal version check. */
const malformed = (overrides: Record<string, unknown>): TurnLogLine => ({ ...makeLine(), ...overrides }) as unknown as TurnLogLine;

describe("VIP benchmark normalization", () => {
  it("uses heard speech rather than raw output, and omits the empty clinician opener", () => {
    const samples = normalizeVipLines([
      makeLine({ turn: 0, student: "", patientRaw: "UNHEARD RAW OPENER {F-hidden}", patientHeard: "Hello." }),
      makeLine({ turn: 1, student: "Could you say more?", patientRaw: "UNHEARD EXTRA DETAIL {F-secret}", patientHeard: "Not much more." }),
    ], "fake", "synthetic.jsonl");

    expect(samples).toHaveLength(1);
    expect(samples[0]!.transcript).toMatchObject({
      source: "vip", id: "s1", caseId: "angina-stable-001", personaId: "P-downplayer",
      turns: [
        { role: "patient", text: "Hello." },
        { role: "clinician", text: "Could you say more?" },
        { role: "patient", text: "Not much more." },
      ],
    });
    expect(JSON.stringify(samples)).not.toContain("UNHEARD");
    expect(JSON.stringify(samples)).not.toContain("F-hidden");
    expect(JSON.stringify(samples)).not.toContain("F-secret");
  });

  it("keeps an unheard interrupted reply unavailable instead of inventing an answer", () => {
    const [sample] = normalizeVipLines([
      makeLine({ student: "Anything else?", patientRaw: "An answer that never played.", patientHeard: " \n ", interrupted: true }),
    ], "replay");

    expect(sample!.transcript.turns).toEqual([{ role: "clinician", text: "Anything else?" }]);
  });

  it.each(["fake", "replay", "live"] as const)("records caller-declared %s evidence and known model metadata without inferred times", (kind) => {
    const [sample] = normalizeVipLines([
      makeLine({
        mode: "voice", pipeline: "realtime", engine: "engine@synthetic",
        models: { speaker: "speaker-test", analyzer: "analyzer-test", stt: "stt-test", tts: "tts-test" },
        ts: "2026-11-28T10:00:00.000Z",
        latency: { analyzeMs: 0, planMs: 0, firstAudioMs: 125, marks: { playbackStart: 125 } } as TurnLogLine["latency"],
      }),
      makeLine({
        turn: 3, mode: "voice", pipeline: "realtime", engine: "engine@synthetic",
        models: { speaker: "speaker-test", analyzer: "analyzer-test", stt: "stt-test", tts: "tts-test" },
      }),
    ], kind, "synthetic.jsonl");

    expect(sample!.provenance).toMatchObject({
      kind, declaredBy: "caller", sourceFiles: ["synthetic.jsonl"],
      engines: ["engine@synthetic"], modes: ["voice"], pipelines: ["realtime"],
      models: [{ speaker: "speaker-test", analyzer: "analyzer-test", stt: "stt-test", tts: "tts-test" }],
    });
    expect(sample!.provenance).not.toHaveProperty("sourceCommit");
    for (const turn of sample!.transcript.turns) {
      expect(turn).not.toHaveProperty("startMs");
      expect(turn).not.toHaveProperty("endMs");
    }
  });

  it("groups interleaved sessions separately and preserves each session's turn order", () => {
    const samples = normalizeVipLines([
      makeLine({ sessionId: "a", turn: 0, student: "", patientHeard: "First A." }),
      makeLine({ sessionId: "b", personaId: "P-other", turn: 0, student: "", patientHeard: "First B." }),
      makeLine({ sessionId: "a", turn: 4, student: "Continue.", patientHeard: "Second A." }),
    ], "fake");

    expect(samples).toHaveLength(2);
    expect(samples.find((sample) => sample.transcript.id === "a")!.transcript.turns).toEqual([
      { role: "patient", text: "First A." },
      { role: "clinician", text: "Continue." },
      { role: "patient", text: "Second A." },
    ]);
    expect(samples.find((sample) => sample.transcript.id === "b")!.transcript.personaId).toBe("P-other");
  });

  it("accepts Unicode IDs and a later starting turn while retaining the shared persona prefix", () => {
    const [sample] = normalizeVipLines([
      makeLine({ sessionId: "会話-1", caseId: "case_without_prefix", personaId: "P-ä", turn: 8 }),
      makeLine({ sessionId: "会話-1", caseId: "case_without_prefix", personaId: "P-ä", turn: 11 }),
    ], "replay");

    expect(sample!.transcript).toMatchObject({ id: "会話-1", caseId: "case_without_prefix", personaId: "P-ä" });
    expect(sample!.transcript.turns).toHaveLength(4);
  });

  it.each(["sessionId", "caseId", "personaId"])("rejects unusable %s identifiers", (field) => {
    for (const value of ["", " ", " id", "id ", "id\nnext", "id\u0000next"]) {
      expect(() => normalizeVipLines([malformed({ [field]: value })], "fake"), `${field}: ${JSON.stringify(value)}`).toThrow();
    }
  });

  it.each(["person", "P-"])("rejects a persona outside the shared P- identity shape: %s", (personaId) => {
    expect(() => normalizeVipLines([malformed({ personaId })], "fake")).toThrow(/personaId/);
  });

  it("keeps optional undefined model fields unavailable rather than inventing a model name", () => {
    const [sample] = normalizeVipLines([makeLine({ models: { speaker: "template", analyzer: undefined } })], "fake");
    expect(sample!.provenance.models).toEqual([{ speaker: "template" }]);
  });

  it.each(["caseId", "personaId"])("rejects a changed %s inside one session", (field) => {
    expect(() => normalizeVipLines([
      makeLine({ turn: 0 }),
      malformed({ turn: 1, [field]: "changed" }),
    ], "fake")).toThrow();
  });

  it.each([-1, 0.5, Number.NaN, Number.POSITIVE_INFINITY])("rejects invalid turn index %s", (turn) => {
    expect(() => normalizeVipLines([makeLine({ turn })], "fake")).toThrow();
  });

  it.each([{ turns: [1, 1] }, { turns: [2, 1] }])("rejects duplicate or decreasing turn sequence $turns", ({ turns }) => {
    expect(() => normalizeVipLines(turns.map((turn) => makeLine({ turn })), "fake")).toThrow();
  });

  it.each([
    { student: undefined }, { student: 42 }, { patientHeard: null }, { patientHeard: [] },
    { engine: "" }, { engine: 42 }, { mode: "unknown" }, { mode: undefined },
    { models: null }, { models: [] }, { models: {} }, { models: { speaker: "" } },
    { models: { speaker: "template", stt: 5 } }, { models: { speaker: "template", analyzer: " " } },
    { models: { speaker: "template", tts: null } },
  ])("rejects malformed consumed fields %j", (overrides) => {
    expect(() => normalizeVipLines([malformed(overrides)], "fake")).toThrow();
  });

  it.each([undefined, "human", "unknown"])("requires an explicit valid VIP evidence kind %s", (kind) => {
    expect(() => normalizeVipLines([makeLine()], kind as "fake")).toThrow();
  });

  it("parses JSONL with the shared parser, skipping blank lines", () => {
    const line = makeLine();
    expect(normalizeVipTurnLog(`\n${JSON.stringify(line)}\n\n`, "fake", "synthetic.jsonl"))
      .toEqual(normalizeVipLines([line], "fake", "synthetic.jsonl"));
  });

  it.each(["{", JSON.stringify({ v: "old" }), "null"])("rejects malformed JSONL or a wrong version: %s", (text) => {
    expect(() => normalizeVipTurnLog(text, "fake", "bad.jsonl")).toThrow();
  });
});
