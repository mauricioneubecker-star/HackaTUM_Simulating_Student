import { describe, expect, it } from "vitest";
import { parseTextGrid } from "../../../src/eval/benchmark/textGrid.js";
import { normalizePriMock57 } from "../../../src/eval/benchmark/primock57.js";

type Interval = { start: number; end: number; text: string };
type FixtureTier = { name: string; intervals: Interval[] };

/** Invented fixture dialogue only; no downloaded consultation text belongs in the test suite. */
const quote = (value: string): string => `"${value.replaceAll('"', '""')}"`;

function full(tiers: FixtureTier[], start = 0, end = 10): string {
  return [
    'File type = "ooTextFile"',
    'Object class = "TextGrid"',
    `xmin = ${start}`,
    `xmax = ${end}`,
    "tiers? <exists>",
    `size = ${tiers.length}`,
    "item []:",
    ...tiers.flatMap((tier, tierIndex) => [
      `item [${tierIndex + 70}]:`,
      'class = "IntervalTier"',
      `name = ${quote(tier.name)}`,
      `xmin = ${start}`,
      `xmax = ${end}`,
      `intervals: size = ${tier.intervals.length}`,
      ...tier.intervals.flatMap((interval, index) => [
        `intervals [${index + 90}]:`,
        `xmin = ${interval.start}`,
        `xmax = ${interval.end}`,
        `text = ${quote(interval.text)}`,
      ]),
    ]),
  ].join("\n");
}

function short(tiers: FixtureTier[], start = 0, end = 10): string {
  return [
    '"ooTextFile"',
    '"TextGrid"',
    `${start} ${end}`,
    "<exists>",
    String(tiers.length),
    ...tiers.flatMap((tier) => [
      `"IntervalTier" ${quote(tier.name)}`,
      `${start} ${end}`,
      String(tier.intervals.length),
      ...tier.intervals.map((interval) => `${interval.start} ${interval.end} ${quote(interval.text)}`),
    ]),
  ].join("\n");
}

const utterance = (text = "Let me think."): FixtureTier[] => [
  { name: "Patient", intervals: [{ start: 0, end: 10, text }] },
];

describe("parseTextGrid", () => {
  it("reads equivalent full and short text forms without treating index labels as data", () => {
    const tiers = utterance("A short invented answer.");
    expect(parseTextGrid(full(tiers))).toEqual(parseTextGrid(short(tiers)));
    expect(parseTextGrid(full(tiers))).toMatchObject({
      start: 0,
      end: 10,
      tiers: [{ kind: "interval", name: "Patient", start: 0, end: 10, intervals: tiers[0]!.intervals }],
    });
  });

  it("preserves doubled quotation marks and text spanning several lines", () => {
    const tiers = utterance('I said "hello".\nThen I waited.');
    expect(parseTextGrid(full(tiers)).tiers[0]).toMatchObject({ intervals: tiers[0]!.intervals });
    expect(parseTextGrid(short(tiers))).toEqual(parseTextGrid(full(tiers)));
  });

  it("ignores exclamation comments while retaining exclamation marks inside speech", () => {
    const source = full(utterance("Well! Let me finish."))
      .replace("xmin = 0", "xmin = 0 ! 999 is a comment")
      .replace("tiers? <exists>", "tiers? <exists> ! this flag is data, 123 is not");
    expect(parseTextGrid(source)).toEqual(parseTextGrid(full(utterance("Well! Let me finish."))));
  });

  it("distinguishes point tiers from speech intervals", () => {
    const source = `${full(utterance()).replace("size = 1", "size = 2")}\nitem [700]:
class = "TextTier"
name = "Bell"
xmin = 0
xmax = 10
points: size = 1
points [901]:
number = 4.5
mark = "ding"`;
    expect(parseTextGrid(source).tiers[1]).toEqual({
      kind: "point", name: "Bell", start: 0, end: 10, points: [{ time: 4.5, text: "ding" }],
    });
  });

  it.each([
    ["wrong file type", full(utterance()).replace('"ooTextFile"', '"ooBinaryFile"')],
    ["wrong object", full(utterance()).replace('"TextGrid"', '"Sound"')],
    ["unterminated speech", full(utterance()).slice(0, -1)],
    ["missing interval", full(utterance()).replace("intervals: size = 1", "intervals: size = 2")],
    ["missing tier", full(utterance()).replace("size = 1", "size = 2")],
    ["trailing data", `${full(utterance())}\n123`],
    ["nonfinite time", full(utterance()).replace("xmax = 10", "xmax = Infinity")],
    ["negative tier count", full(utterance()).replace("size = 1", "size = -1")],
    ["fractional interval count", full(utterance()).replace("intervals: size = 1", "intervals: size = 1.5")],
  ])("rejects %s rather than returning partial data", (_label, source) => {
    expect(() => parseTextGrid(source)).toThrow();
  });

  it.each([
    { start: 3, end: 2, text: "Reversed." },
    { start: -1, end: 2, text: "Before the grid." },
    { start: 0, end: 11, text: "After the grid." },
    { start: 2, end: 2, text: "No duration." },
  ])("rejects an invalid interval $start–$end", (interval) => {
    expect(() => parseTextGrid(full([{ name: "Patient", intervals: [interval] }]))).toThrow();
  });
});

describe("normalizePriMock57", () => {
  it("retains uncertain speech and disfluencies, joins same-speaker utterances and preserves cross-speaker overlap", () => {
    const doctor = full([{ name: "Doctor", intervals: [
      { start: 0, end: 1, text: "Good morning." },
      { start: 1, end: 4, text: "" },
      { start: 4, end: 5, text: "Please go on." },
      { start: 5, end: 10, text: "" },
    ] }]);
    const patient = full([{ name: "Patient", intervals: [
      { start: 0, end: 1, text: "" },
      { start: 1, end: 2, text: "Um, <UNSURE>I think</UNSURE> so." },
      { start: 2, end: 3, text: "<UNIN/>" },
      { start: 3, end: 4, text: "I mean, perhaps." },
      { start: 4, end: 4.2, text: "" },
      { start: 4.2, end: 4.8, text: "Also, one thing." },
      { start: 4.8, end: 10, text: "" },
    ] }]);
    expect(normalizePriMock57("day1_consultation01", doctor, patient)).toEqual({
      source: "primock57",
      id: "day1_consultation01",
      licence: "CC BY 4.0",
      turns: [
        { role: "clinician", text: "Good morning.", startMs: 0, endMs: 1000 },
        { role: "patient", text: "Um, I think so. I mean, perhaps.", startMs: 1000, endMs: 4000 },
        { role: "clinician", text: "Please go on.", startMs: 4000, endMs: 5000 },
        { role: "patient", text: "Also, one thing.", startMs: 4200, endMs: 4800 },
      ],
    });
  });

  it("selects the expected role tier case-insensitively without counting unrelated annotations", () => {
    const doctor = full([
      { name: "doctor", intervals: [{ start: 0, end: 10, text: "A question?" }] },
      { name: "Notes", intervals: [{ start: 0, end: 10, text: "Do not count this annotation." }] },
    ]);
    const patient = full([{ name: "PATIENT", intervals: [{ start: 0, end: 10, text: "An answer." }] }]);
    const result = normalizePriMock57("day1_consultation01", doctor, patient);
    expect(result.turns.map((turn) => turn.text)).toEqual(["A question?", "An answer."]);
  });

  it("uses the explicit input-file roles when each file has one generic Speaker interval tier", () => {
    const doctor = full([{ name: "Speaker", intervals: [{ start: 0, end: 10, text: "How are you today?" }] }]);
    const patient = full([{ name: "Speaker", intervals: [{ start: 0, end: 10, text: "Thank you for asking." }] }]);
    expect(normalizePriMock57("day1_consultation02", doctor, patient).turns).toEqual([
      { role: "clinician", text: "How are you today?", startMs: 0, endMs: 10000 },
      { role: "patient", text: "Thank you for asking.", startMs: 0, endMs: 10000 },
    ]);
  });

  it("rejects a generic Speaker tier when additional interval tiers make the role ambiguous", () => {
    for (const name of ["Notes", "Doctor"]) {
      const ambiguous = full([
        { name: "Speaker", intervals: [{ start: 0, end: 10, text: "One track." }] },
        { name, intervals: [{ start: 0, end: 10, text: "Another track." }] },
      ]);
      expect(() => normalizePriMock57("day1_consultation02", ambiguous, full(utterance()))).toThrow();
    }
  });

  it("omits silence and wholly unintelligible intervals without inventing words", () => {
    const doctor = full([{ name: "Doctor", intervals: [
      { start: 0, end: 1, text: "Could you repeat that?" },
      { start: 1, end: 10, text: "   " },
    ] }]);
    const patient = full([{ name: "Patient", intervals: [{ start: 0, end: 10, text: "<UNIN/>" }] }]);
    expect(normalizePriMock57("day1_consultation01", doctor, patient).turns).toEqual([
      { role: "clinician", text: "Could you repeat that?", startMs: 0, endMs: 1000 },
    ]);
  });

  it("rejects a transcript without any intelligible speech", () => {
    const doctor = full([{ name: "Doctor", intervals: [{ start: 0, end: 10, text: "   " }] }]);
    const patient = full([{ name: "Patient", intervals: [{ start: 0, end: 10, text: "<UNIN/>" }] }]);
    expect(() => normalizePriMock57("day1_consultation01", doctor, patient)).toThrow(/no intelligible speech/);
  });

  it("removes the observed INAUDIBLE_SPEECH alias while retaining surrounding speech", () => {
    const doctor = full([{ name: "Speaker", intervals: [{ start: 0, end: 1, text: "Go on." }] }]);
    const patient = full([{ name: "Speaker", intervals: [
      { start: 1, end: 2, text: "<INAUDIBLE_SPEECH/>" },
      { start: 2, end: 4, text: "Um, <UNSURE>perhaps</UNSURE> <INAUDIBLE_SPEECH/> later." },
    ] }]);
    expect(normalizePriMock57("day1_consultation02", doctor, patient).turns).toEqual([
      { role: "clinician", text: "Go on.", startMs: 0, endMs: 1000 },
      { role: "patient", text: "Um, perhaps later.", startMs: 2000, endMs: 4000 },
    ]);
  });

  it("rejects a missing expected speech tier instead of guessing its role", () => {
    const wrong = full([{ name: "Notes", intervals: [{ start: 0, end: 10, text: "An annotation." }] }]);
    expect(() => normalizePriMock57("day1_consultation01", wrong, full(utterance()))).toThrow();
  });

  it("rejects ambiguous duplicate speech tiers", () => {
    const duplicate = full([
      { name: "Doctor", intervals: [{ start: 0, end: 10, text: "First track." }] },
      { name: "doctor", intervals: [{ start: 0, end: 10, text: "Another track." }] },
    ]);
    expect(() => normalizePriMock57("day1_consultation01", duplicate, full(utterance()))).toThrow();
  });
});
