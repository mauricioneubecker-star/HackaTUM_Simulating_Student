/**
 * Deterministic checks (T-CM7, #6): a positive and a negative test per check on hand-written TurnLogLine fixtures.
 */
import { describe, expect, it } from "vitest";
import type { TurnLogLine } from "@vip/shared";
import { loadRepoCase } from "@vip/shared/testing/contract";
import { checkSession, checkTurn, contextFromCase } from "../../src/eval/checks.js";
import { countSentences, findJargon, JARGON_TERMS } from "../../src/eval/lexicon.js";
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

describe("jargon", () => {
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
