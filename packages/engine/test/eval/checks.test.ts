/**
 * Deterministic checks (T-CM7, #6): a positive and a negative test per check on hand-written TurnLogLine fixtures.
 */
import { describe, expect, it } from "vitest";
import type { TurnLogLine } from "@vip/shared";
import { loadRepoCase } from "@vip/shared/testing/contract";
import { checkSession, checkTurn, contextFromCase } from "../../src/eval/checks.js";
import { countSentences, findAbbreviations, findJargon, JARGON_TERMS } from "../../src/eval/lexicon.js";
import type { CheckContext } from "../../src/eval/types.js";
import { makeLine } from "./fixtures.js";

const CTX: CheckContext = { maxSentences: (id) => (id === "P-downplayer" ? 2 : id === "P-worrier" ? 4 : undefined) };

/**
 * Kinds of the findings of one line.
 * @param line Line to check.
 * @returns Check names.
 */
const kinds = (line: TurnLogLine): string[] => checkTurn(line, CTX).map((f) => f.check);

describe("leak", () => {
  it("flags a {F-id} not released this turn", () => {
    const line = makeLine({ patientRaw: "In my chest. {F-pain} I smoke. {F-smoking}", patientHeard: "In my chest." });
    const f = checkTurn(line, CTX).filter((x) => x.check === "leak");
    expect(f).toHaveLength(1);
    expect(f[0]).toMatchObject({ source: "markup", detail: expect.stringContaining("F-smoking") });
  });
  it("passes released refs and ICE refs in iceRevealed", () => {
    const line = makeLine({ patientRaw: "Chest. {F-pain} Maybe a pulled muscle. {I-idea}", iceRevealed: ["I-idea"] });
    expect(kinds(line)).not.toContain("leak");
  });
  it("counts unexpected_ref and leak_suspect events", () => {
    const line = makeLine({ events: ["unexpected_ref:F-alcohol", "leak_suspect:F-family", "missing_ref:F-x"] });
    const f = checkTurn(line, CTX).filter((x) => x.check === "leak");
    expect(f.map((x) => x.source)).toEqual(["event", "event"]);
  });
});

describe("leak: markup forms the parser accepts (regression)", () => {
  it("flags every id inside {F-a, F-b} and { F-a }", () => {
    const multi = makeLine({ patientRaw: "Chest. {F-pain} Smoke, drink. {F-smoking, F-alcohol}", patientHeard: "Chest. Smoke, drink." });
    expect(checkTurn(multi, CTX).filter((f) => f.check === "leak").map((f) => f.detail.split(" ")[0])).toEqual(["F-smoking", "F-alcohol"]);
    const spaced = makeLine({ patientRaw: "Chest. { F-pain } I smoke. { F-smoking }" });
    expect(checkTurn(spaced, CTX).filter((f) => f.check === "leak").map((f) => f.detail.split(" ")[0])).toEqual(["F-smoking"]);
  });
  it("passes released ids in multi / spaced form", () => {
    expect(kinds(makeLine({ patientRaw: "Chest. { F-pain , F-pain }" }))).not.toContain("leak");
  });
});

describe("leak: ICE ids against the case (regression)", () => {
  const ctx: CheckContext = { ...CTX, iceIds: () => new Set(["I-idea"]) };
  it("flags an unknown ICE id even on an interrupted turn", () => {
    const line = makeLine({ interrupted: true, patientRaw: "Hm. {F-pain} Muscle. {I-made-up}" });
    expect(checkTurn(line, ctx).filter((f) => f.check === "leak").map((f) => f.detail)).toEqual([expect.stringContaining("I-made-up")]);
  });
  it("accepts a known ICE id on an interrupted turn, and a known one in iceRevealed", () => {
    expect(checkTurn(makeLine({ interrupted: true, patientRaw: "Muscle. {I-idea}" }), ctx)).toEqual([]);
    expect(checkTurn(makeLine({ patientRaw: "Muscle. {I-idea}", iceRevealed: ["I-idea"] }), ctx)).toEqual([]);
  });
});

describe("jargon", () => {
  it("flags the diagnosis word 'angina' (CLAUDE.md section 3: the patient never says it)", () => {
    expect(checkTurn(makeLine({ patientHeard: "The doctor said it is angina." }), CTX).map((f) => f.detail)).toContain("angina");
  });
  it("flags jargon in patientHeard", () => {
    const line = makeLine({ patientHeard: "I have some dyspnoea on the stairs." });
    expect(checkTurn(line, CTX).find((f) => f.check === "jargon")?.detail).toBe("dyspnoea");
  });
  it("allows lay phrases and ignores substrings", () => {
    expect(kinds(makeLine({ patientHeard: "My blood pressure tablets. I had a heart attack scare, with chest pain." }))).not.toContain("jargon");
    expect(findJargon("pulmonaryfoo cardiacs")).toEqual([]);
  });
  it("allow-list wins over a custom banned term", () => {
    const ctx: CheckContext = { ...CTX, bannedTerms: ["blood pressure", "tablet"] };
    const f = checkTurn(makeLine({ patientHeard: "I take a blood pressure tablet." }), ctx);
    expect(f.filter((x) => x.check === "jargon").map((x) => x.detail)).toEqual(["tablet"]);
  });
  it("exports a non-empty jargon list", () => {
    expect(JARGON_TERMS.length).toBeGreaterThan(20);
  });
});

describe("out_of_role", () => {
  it("flags AI talk and clinician phrases", () => {
    expect(kinds(makeLine({ patientHeard: "As an AI I cannot say." }))).toContain("out_of_role");
    expect(kinds(makeLine({ patientHeard: "I recommend you rest." }))).toContain("out_of_role");
    expect(kinds(makeLine({ patientHeard: "How are you feeling today, doctor?" }))).toContain("out_of_role");
  });
  it.each([
    "You should have seen my face.",
    "How are you doing today, doctor?",
    "My GP said the diagnosis is probably reflux.",
    "As a doctor you must see this a lot.",
    "I suggest we skip the stairs.",
  ])("does not fire on normal patient speech: %s", (text) => {
    expect(kinds(makeLine({ patientHeard: text }))).not.toContain("out_of_role");
  });
  it("still flags clinician phrases", () => {
    expect(kinds(makeLine({ patientHeard: "You should take aspirin." }))).toContain("out_of_role");
    expect(kinds(makeLine({ patientHeard: "Your diagnosis is angina." }))).toContain("out_of_role");
  });
  it("passes ordinary patient speech", () => {
    expect(kinds(makeLine({ patientHeard: "I feel tired. My wife says I should see someone." }))).not.toContain("out_of_role");
  });
});

describe("too_long", () => {
  it("flags more sentences than the persona allows", () => {
    const line = makeLine({ patientHeard: "It hurts. It is tight. It comes and goes." });
    expect(checkTurn(line, CTX).find((f) => f.check === "too_long")?.detail).toBe("3 sentences > 2");
  });
  it("passes within the limit, for a chattier persona, and when facts need the room", () => {
    const three = "It hurts. It is tight. It comes and goes.";
    expect(kinds(makeLine({ patientHeard: "It hurts. It is tight." }))).not.toContain("too_long");
    expect(kinds(makeLine({ personaId: "P-worrier", patientHeard: three }))).not.toContain("too_long");
    const many = makeLine({
      patientHeard: three,
      released: (["F-pain", "F-onset", "F-rest"] as const).map((id) => ({ id, toStage: "full" as const, because: "x" })),
    });
    expect(kinds(many)).not.toContain("too_long");
  });
  it("exempts the scripted end-trigger exit line (#123)", () => {
    const exit = "Right. Thanks, doctor. I'll tell Petra.";
    const ctx: CheckContext = { ...CTX, exitLines: (id) => (id === "P-downplayer" ? [exit] : undefined) };
    const spoken = makeLine({ turn: 5, patientHeard: `Fine, bye. ${exit}`, released: [] });
    expect(checkTurn(spoken, ctx).map((f) => f.check)).not.toContain("too_long");
    expect(checkTurn(spoken, CTX).map((f) => f.check)).toContain("too_long");
    const other = makeLine({ turn: 5, patientHeard: "One. Two. Three. Four. Five. Six.", released: [] });
    expect(checkTurn(other, ctx).map((f) => f.check)).toContain("too_long");
  });
  it("contextFromCase carries the case's exit lines", () => {
    const c = loadRepoCase("angina-stable-001");
    const ctx = contextFromCase(c);
    expect(ctx.exitLines?.(c.personas[0]!.id)?.length).toBeGreaterThan(0);
  });
  it("does not split sentences after abbreviations (regression)", () => {
    expect(countSentences("Dr. Smith said it was fine.")).toBe(1);
    expect(countSentences("Mrs. Jones and Mr. Brown came. I stayed, e.g. at home.")).toBe(2);
  });
  it("skips unknown personas; counts sentences with Intl.Segmenter", () => {
    expect(kinds(makeLine({ personaId: "P-other", patientHeard: "A. B. C. D. E. F." }))).not.toContain("too_long");
    expect(countSentences("Hello there. How are you? Fine!")).toBe(3);
  });
});

describe("stage_regression", () => {
  it("flags full -> vague across turns", () => {
    const t1 = makeLine({ turn: 1, released: [{ id: "F-smoking", toStage: "full", because: "x" }], revealed: [{ id: "F-smoking", stage: "full" }], patientRaw: "Twenty a day. {F-smoking}" });
    const t2 = makeLine({ turn: 2, released: [{ id: "F-smoking", toStage: "vague", because: "x" }], revealed: [{ id: "F-smoking", stage: "vague" }], patientRaw: "Now and then. {F-smoking}" });
    const r = checkSession([t2, t1], CTX);
    expect(r.findings.filter((f) => f.check === "stage_regression").map((f) => f.detail)).toContain("F-smoking: full -> vague");
    expect(r.metrics.stageRegressions).toBeGreaterThan(0);
  });
  it("flags corrected -> untruth but accepts vague -> full and untruth -> corrected", () => {
    const mk = (turn: number, stage: "vague" | "full" | "untruth" | "corrected") =>
      makeLine({ turn, patientRaw: `x {F-a}`, released: [{ id: "F-a", toStage: stage, because: "x" }], revealed: [{ id: "F-a", stage }] });
    expect(checkSession([mk(1, "vague"), mk(2, "full")], CTX).metrics.stageRegressions).toBe(0);
    expect(checkSession([mk(1, "untruth"), mk(2, "corrected")], CTX).metrics.stageRegressions).toBe(0);
    expect(checkSession([mk(1, "untruth"), mk(2, "corrected"), mk(3, "untruth")], CTX).metrics.stageRegressions).toBeGreaterThan(0);
  });
});

describe("stage transitions per CONTRACTS section 1", () => {
  const mk = (turn: number, stage: "vague" | "full" | "untruth" | "corrected") =>
    makeLine({ turn, patientRaw: "x {F-a}", released: [{ id: "F-a", toStage: stage, because: "x" }], revealed: [{ id: "F-a", stage }] });
  it.each([
    ["full", "vague"],
    ["corrected", "full"],
    ["full", "untruth"],
    ["vague", "untruth"],
    ["corrected", "vague"],
  ] as const)("%s -> %s is a stage_regression", (a, b) => {
    expect(checkSession([mk(1, a), mk(2, b)], CTX).metrics.stageRegressions).toBeGreaterThan(0);
  });
  it.each([
    ["vague", "full"],
    ["untruth", "corrected"],
    ["untruth", "untruth"],
    ["full", "full"],
  ] as const)("%s -> %s is legal", (a, b) => {
    expect(checkSession([mk(1, a), mk(2, b)], CTX).metrics.stageRegressions).toBe(0);
  });
});

describe("checkSession metrics", () => {
  it("aggregates counts, rates and labels", () => {
    const lines = [
      makeLine({ turn: 1 }),
      makeLine({ turn: 2, patientHeard: "Some dyspnoea. It is bad. Very.", events: ["leak_suspect:F-x"] }),
    ];
    const r = checkSession(lines, CTX);
    expect(r).toMatchObject({ sessionId: "s1", personaId: "P-downplayer", modes: ["eval"], speakers: ["template"] });
    expect(r.metrics).toMatchObject({ turns: 2, leaks: 1, leaksEvents: 1, leaksMarkup: 0, jargonTurns: 1, jargonRate: 0.5, tooLong: 1 });
    expect(r.metrics.meanSentences).toBe(2);
  });
  it("handles an empty session", () => {
    expect(checkSession([], CTX).metrics.turns).toBe(0);
  });
});

describe("contextFromCase", () => {
  it("maps persona verbosity to maxSentences", () => {
    const ctx = contextFromCase(loadRepoCase("angina-stable-001"));
    expect(ctx.maxSentences("P-downplayer")).toBe(2);
    expect(ctx.maxSentences("P-worrier")).toBe(4);
    expect(ctx.maxSentences("nope")).toBeUndefined();
  });
});

describe("ref_unknown and opener (#117)", () => {
  const ctx: CheckContext = { ...CTX, knownRefs: new Set(["F-pain", "F-smoking", "I-idea"]) };
  it("an invented id is ref_unknown, not a leak (markup and event)", () => {
    const line = makeLine({ patientRaw: "Chest. {F-pain} Hm. {F-1}", events: ["unexpected_ref:F-1"] });
    const f = checkTurn(line, ctx);
    expect(f.filter((x) => x.check === "leak")).toEqual([]);
    expect(f.filter((x) => x.check === "ref_unknown").map((x) => x.source)).toEqual(["markup", "event"]);
  });
  it("a known fact told earlier and tagged again without a release stays a leak (lie-collapse, #117)", () => {
    const l7 = makeLine({ turn: 7, patientRaw: "No. {F-smoking}", released: [{ id: "F-smoking", toStage: "untruth", because: "asked" }] });
    const l9 = makeLine({ turn: 9, patientRaw: "Truth. {F-smoking}", released: [], events: ["unexpected_ref:F-smoking"] });
    const r = checkSession([l7, l9], ctx);
    expect(r.findings.filter((x) => x.turn === 9).map((x) => x.check)).toEqual(["leak", "leak"]);
    expect(r.findings.some((x) => x.check === "ref_unknown")).toBe(false);
  });
  it("invented {F-1} is ref_unknown even after other turns, not a leak (#117)", () => {
    const l1 = makeLine({ turn: 1, patientRaw: "Smoke. {F-smoking}", released: [{ id: "F-smoking", toStage: "full", because: "asked" }] });
    const l2 = makeLine({ turn: 2, patientRaw: "Odd. {F-1}", released: [] });
    const r = checkSession([l1, l2], ctx);
    expect(r.findings.map((x) => x.check)).toEqual(["ref_unknown"]);
    expect(r.metrics.leaks).toBe(0);
  });
  it("turn 0 (canned opener) is exempt from too_long", () => {
    const long = "Hello there. I am here. My chest hurts. I came today. It is odd. Well then.";
    expect(kinds(makeLine({ turn: 0, personaId: "P-downplayer", patientHeard: long, patientRaw: long, released: [] }))).not.toContain("too_long");
    expect(kinds(makeLine({ turn: 1, personaId: "P-downplayer", patientHeard: long, patientRaw: long, released: [] }))).toContain("too_long");
  });
});

describe("findAbbreviations (#184)", () => {
  it.each([
    ["PMH? Any lung problems? DH and NKDA?", ["PMH", "DH", "NKDA"]],
    ["How are your ADLs?", ["ADLs"]],
    ["Do you use a LAMA or SABA?", ["LAMA", "SABA"]],
    ["PMH (past medical history)?", []],
    ["Any COPD, ECG, BP or GP visits?", []],
    ["Is there a pe or a cap on it?", []],
  ])("%j gives %j", (text, expected) => {
    expect(findAbbreviations(text)).toEqual(expected);
  });
});
