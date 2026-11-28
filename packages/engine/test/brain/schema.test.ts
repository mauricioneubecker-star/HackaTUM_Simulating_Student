/**
 * T-CM11 S1.1: BrainDecisionSchema + parseBrainDecision (pre-pass, defaults, silent repairs, rejects, pass-throughs).
 */
import { describe, expect, it } from "vitest";
import { STAGE_NOTE_MAX_CHARS, type BrainDecision } from "@vip/shared";
import { BrainDecisionSchema, BrainError, parseBrainDecision, type BrainErrorCode } from "../../src/brain/schema.js";
import {
  ADDRESSED_BY,
  APPRAISAL_KEYS,
  DEFLECTION_REASONS,
  LIE_ACTIONS,
  RELEASE_STAGES,
  STAGE_INTENTS,
  STUDENT_ACTS,
} from "../../src/brain/vocab.js";
import {
  decisionJsonWithDirection,
  decisionJsonWithRelease,
  fullDecision,
  minimalDecision,
  validDecisionJson,
} from "./fixtures.js";

/**
 * Runs the parser and returns the BrainError it throws.
 * @param raw Raw model output.
 * @returns The thrown BrainError (fails the test if nothing or something else is thrown).
 */
function parseError(raw: string): BrainError {
  try {
    parseBrainDecision(raw);
  } catch (err) {
    expect(err).toBeInstanceOf(BrainError);
    return err as BrainError;
  }
  throw new Error("expected parseBrainDecision to throw");
}

describe("parseBrainDecision: valid input", () => {
  it("accepts the minimal decision", () => {
    expect(parseBrainDecision(JSON.stringify(minimalDecision()))).toEqual(minimalDecision());
  });

  it("accepts the full decision unchanged", () => {
    expect(parseBrainDecision(validDecisionJson())).toEqual(fullDecision());
  });

  it.each([
    ["```json fence", "```json\n" + validDecisionJson() + "\n```"],
    ["bare ``` fence", "```\n" + validDecisionJson() + "\n```"],
    ["fence with surrounding whitespace", "  \n```json\n" + validDecisionJson() + "\n```  \n"],
    ["surrounding whitespace", "\n\t " + validDecisionJson() + " \n"],
  ])("accepts %s", (_label, raw) => {
    expect(parseBrainDecision(raw)).toEqual(fullDecision());
  });

  it("accepts partial appraisal deltas", () => {
    const d = parseBrainDecision(validDecisionJson({ appraisal: { deltas: { anxiety: 0.1 }, reason: "x" } }));
    expect(d.appraisal).toEqual({ deltas: { anxiety: 0.1 }, reason: "x" });
  });

  it("accepts a direction without refs", () => {
    const d = parseBrainDecision(decisionJsonWithDirection({ refs: undefined }));
    expect(d.direction).toEqual({ intent: "minimise", note: "shrug it off" });
  });
});

describe("parseBrainDecision: rejects", () => {
  it.each<[string, string, BrainErrorCode]>([
    ["prose", "Sure, here is the decision.", "invalid_json"],
    ["empty string", "", "invalid_json"],
    ["truncated JSON", validDecisionJson().slice(0, 40), "invalid_json"],
    ["array JSON", "[]", "schema"],
    ["string JSON", '"hello"', "schema"],
    ["null JSON", "null", "schema"],
    ["unknown top-level key", validDecisionJson({ mood: "sad" }), "schema"],
    ["unknown nested key", validDecisionJson({ analysis: { topics: [], acts: [], extra: 1 } }), "schema"],
    ["unknown key in a release", decisionJsonWithRelease({ confidence: 0.9 }), "schema"],
    ["toStage hidden", decisionJsonWithRelease({ toStage: "hidden" }), "schema"],
    ["toStage known", decisionJsonWithRelease({ toStage: "known" }), "schema"],
    ["addressedBy asked", decisionJsonWithRelease({ addressedBy: "asked" }), "schema"],
    ["release without evidence", decisionJsonWithRelease({ evidence: undefined }), "schema"],
    ["release without factId", decisionJsonWithRelease({ factId: undefined }), "schema"],
    ["intent angry", decisionJsonWithDirection({ intent: "angry" }), "schema"],
    ["direction without intent", decisionJsonWithDirection({ intent: undefined }), "schema"],
    ["lie action deny", validDecisionJson({ lie: { factId: "F-smoking", action: "deny" } }), "schema"],
    ["deflection reason unknown", validDecisionJson({ deflections: [{ topic: "alcohol", reason: "shy" }] }), "schema"],
    ["deltas with an unknown key", validDecisionJson({ appraisal: { deltas: { joy: 1 }, reason: "" } }), "schema"],
    ["deltas with a string value", validDecisionJson({ appraisal: { deltas: { anxiety: "high" }, reason: "" } }), "schema"],
    ["missing analysis", validDecisionJson({ analysis: undefined }), "schema"],
    ["missing analysis.acts", validDecisionJson({ analysis: { topics: [] } }), "schema"],
    ["topic without evidence", validDecisionJson({ analysis: { topics: [{ topic: "smoking" }], acts: [] } }), "schema"],
    ["releases not an array", validDecisionJson({ releases: {} }), "schema"],
    ["end as a string", validDecisionJson({ end: "yes" }), "schema"],
    ["reason as a number", validDecisionJson({ reason: 3 }), "schema"],
    ["non-string act", validDecisionJson({ analysis: { topics: [], acts: [1] } }), "schema"],
    [
      "release with an unknown id and an extra key",
      decisionJsonWithRelease({ factId: "smoking", junk: 1 }),
      "schema",
    ],
    ["release with an unknown id and a bad enum", decisionJsonWithRelease({ factId: "smoking", toStage: "known" }), "schema"],
    ["lie with an unknown id and a bad enum", validDecisionJson({ lie: { factId: "smoking", action: "deny" } }), "schema"],
    ["lie with an unknown id and an extra key", validDecisionJson({ lie: { factId: "smoking", action: "maintain", x: 1 } }), "schema"],
    [
      "deflection with an unknown topic and a bad enum",
      validDecisionJson({ deflections: [{ topic: "astrology", reason: "shy" }] }),
      "schema",
    ],
    [
      "topic with an unknown label, no evidence and an extra key",
      validDecisionJson({ analysis: { topics: [{ topic: "hobbies", junk: 1 }], acts: [] } }),
      "schema",
    ],
  ])("%s → %s", (_label, raw, code) => {
    const err = parseError(raw);
    expect(err.code).toBe(code);
    expect(err.name).toBe("BrainError");
    expect(err.message.length).toBeGreaterThan(0);
  });

  it("keeps the cause and names the failing path", () => {
    const err = parseError(decisionJsonWithRelease({ toStage: "known" }));
    expect(err.cause).toBeDefined();
    expect(err.message).toContain("toStage");
    const json = parseError("not json");
    expect(json.cause).toBeInstanceOf(SyntaxError);
  });
});

describe("parseBrainDecision: defaults", () => {
  it("fills missing releases / iceReleases / deflections with []", () => {
    const d = parseBrainDecision(
      validDecisionJson({ releases: undefined, iceReleases: undefined, deflections: undefined }),
    );
    expect(d.releases).toEqual([]);
    expect(d.iceReleases).toEqual([]);
    expect(d.deflections).toEqual([]);
  });

  it("fills missing reason, appraisal.reason and direction.note with an empty string", () => {
    const d = parseBrainDecision(
      validDecisionJson({
        reason: undefined,
        appraisal: { deltas: { anxiety: 0.1 } },
        direction: { intent: "worry" },
      }),
    );
    expect(d.reason).toBe("");
    expect(d.appraisal).toEqual({ deltas: { anxiety: 0.1 }, reason: "" });
    expect(d.direction).toEqual({ intent: "worry", note: "" });
  });

  it.each(["lie", "appraisal", "direction", "end"])("treats %s: null as absent", (key) => {
    const d = parseBrainDecision(validDecisionJson({ [key]: null }));
    expect(d).not.toHaveProperty(key);
  });

  it("treats direction.refs: null as absent", () => {
    const d = parseBrainDecision(decisionJsonWithDirection({ refs: null }));
    expect(d.direction).toEqual({ intent: "minimise", note: "shrug it off" });
  });
});

describe("parseBrainDecision: silent repairs", () => {
  it(`truncates direction.note to ${STAGE_NOTE_MAX_CHARS} characters`, () => {
    const d = parseBrainDecision(decisionJsonWithDirection({ note: "a".repeat(200) }));
    expect(d.direction?.note).toBe("a".repeat(STAGE_NOTE_MAX_CHARS));
  });

  it("keeps a note of exactly the limit", () => {
    const note = "b".repeat(STAGE_NOTE_MAX_CHARS);
    expect(parseBrainDecision(decisionJsonWithDirection({ note })).direction?.note).toBe(note);
  });

  it("drops unknown topics, acts and deflection topics", () => {
    const d = parseBrainDecision(
      validDecisionJson({
        analysis: {
          topics: [
            { topic: "smoking", evidence: "smoke" },
            { topic: "hobbies", evidence: "free time" },
          ],
          acts: ["closed_question", "flirting"],
        },
        deflections: [
          { topic: "astrology", reason: "not_in_case" },
          { topic: "alcohol", reason: "not_in_case" },
        ],
      }),
    );
    expect(d.analysis).toEqual({ topics: [{ topic: "smoking", evidence: "smoke" }], acts: ["closed_question"] });
    expect(d.deflections).toEqual([{ topic: "alcohol", reason: "not_in_case" }]);
  });

  it("drops ids without the F- / I- prefix", () => {
    const d = parseBrainDecision(
      validDecisionJson({
        releases: [
          { factId: "smoking", toStage: "full", addressedBy: "direct", evidence: "smoke" },
          { factId: "F-smoking", toStage: "full", addressedBy: "direct", evidence: "smoke" },
        ],
        iceReleases: ["concern", "F-pain", "I-concern"],
        direction: { intent: "neutral", note: "", refs: ["smoking", "F-pain", "I-idea"] },
      }),
    );
    expect(d.releases.map((r) => r.factId)).toEqual(["F-smoking"]);
    expect(d.iceReleases).toEqual(["I-concern"]);
    expect(d.direction?.refs).toEqual(["F-pain", "I-idea"]);
  });

  it("drops a lie whose factId has no F- prefix", () => {
    const d = parseBrainDecision(validDecisionJson({ lie: { factId: "smoking", action: "maintain" } }));
    expect(d).not.toHaveProperty("lie");
  });
});

describe("parseBrainDecision: passed through to the guard", () => {
  it("keeps well-formed unknown fact and ICE ids", () => {
    const d = parseBrainDecision(
      validDecisionJson({
        releases: [{ factId: "F-nope", toStage: "full", addressedBy: "direct", evidence: "x" }],
        iceReleases: ["I-nope"],
        lie: { factId: "F-nope", action: "correct" },
      }),
    );
    expect(d.releases[0]?.factId).toBe("F-nope");
    expect(d.iceReleases).toEqual(["I-nope"]);
    expect(d.lie).toEqual({ factId: "F-nope", action: "correct" });
  });

  it("keeps empty and long evidence", () => {
    const long = "word ".repeat(40).trim();
    const d = parseBrainDecision(
      validDecisionJson({
        analysis: { topics: [{ topic: "smoking", evidence: "" }, { topic: "alcohol", evidence: long }], acts: [] },
        releases: [{ factId: "F-smoking", toStage: "full", addressedBy: "direct", evidence: "" }],
      }),
    );
    expect(d.analysis.topics.map((t) => t.evidence)).toEqual(["", long]);
    expect(d.releases[0]?.evidence).toBe("");
  });

  it("keeps duplicates, out-of-range appraisal deltas and a meta_probe act", () => {
    const d = parseBrainDecision(
      validDecisionJson({
        analysis: { topics: [], acts: ["meta_probe", "meta_probe"] },
        iceReleases: ["I-idea", "I-idea"],
        appraisal: { deltas: { anxiety: 5, rapport: -3 }, reason: "" },
      }),
    );
    expect(d.analysis.acts).toEqual(["meta_probe", "meta_probe"]);
    expect(d.iceReleases).toEqual(["I-idea", "I-idea"]);
    expect(d.appraisal?.deltas).toEqual({ anxiety: 5, rapport: -3 });
  });
});

describe("BrainDecisionSchema", () => {
  it("is strict on its own (no repairs outside the parser)", () => {
    const bad = { ...fullDecision(), analysis: { topics: [{ topic: "hobbies", evidence: "x" }], acts: [] } };
    expect(BrainDecisionSchema.safeParse(bad).success).toBe(false);
  });

  it("parses the full decision to an equal value", () => {
    const parsed: BrainDecision = BrainDecisionSchema.parse(fullDecision());
    expect(parsed).toEqual(fullDecision());
  });
});

describe("vocab", () => {
  it.each([
    ["STUDENT_ACTS", STUDENT_ACTS],
    ["STAGE_INTENTS", STAGE_INTENTS],
    ["ADDRESSED_BY", ADDRESSED_BY],
    ["LIE_ACTIONS", LIE_ACTIONS],
    ["RELEASE_STAGES", RELEASE_STAGES],
    ["DEFLECTION_REASONS", DEFLECTION_REASONS],
    ["APPRAISAL_KEYS", APPRAISAL_KEYS],
  ])("%s has no duplicates", (_name, values) => {
    expect(new Set(values).size).toBe(values.length);
  });

  it("RELEASE_STAGES never contains hidden", () => {
    expect(RELEASE_STAGES).not.toContain("hidden");
  });
});

describe("BrainError", () => {
  it("carries code, name and cause", () => {
    const cause = new Error("boom");
    const err = new BrainError("llm_error", "request failed", { cause });
    expect(err).toBeInstanceOf(Error);
    expect(err.name).toBe("BrainError");
    expect(err.code).toBe("llm_error");
    expect(err.cause).toBe(cause);
  });
});
