/** #196: diagnostics points (deduction for tests that are not indicated) and efficiency on the score card. */
import { resolve } from "node:path";
import type { MvpCaseFile, OrderLogLine, PersonaId, ScoreItem, StudentAct, TurnLogLine } from "@vip/shared";
import { beforeAll, describe, expect, it } from "vitest";
import { buildScoreCard, FileCaseRepository } from "../../src/index.js";
import { orderLabel, scoreEfficiency, scoreOrders } from "../../src/debrief/ordersScore.js";

const CASES_DIR = resolve(import.meta.dirname, "../../../../cases");
const FRANK: PersonaId = "P-downplayer";

/** @returns One order log line. */
function order(turn: number, method: OrderLogLine["method"], o: Partial<OrderLogLine> = {}): OrderLogLine {
  return { v: "0.2", kind: "order", ts: `2026-11-29T10:00:${String(turn).padStart(2, "0")}.000Z`, sessionId: "S", caseId: "angina-stable-001", personaId: FRANK, mode: "eval", turn, method, available: true, ...o };
}

/** @returns A minimal scored turn line. */
function turn(t: number, o: { acts?: StudentAct[]; released?: number; ice?: number; minute?: number } = {}): TurnLogLine {
  return {
    v: "0.2", ts: `2026-11-29T10:${String(o.minute ?? t).padStart(2, "0")}:00.000Z`, sessionId: "S", caseId: "angina-stable-001", personaId: FRANK, mode: "eval",
    engine: "engine@test", models: { speaker: "fake" }, turn: t, student: `Q${t}?`, patientRaw: "No.", patientHeard: "No.", interrupted: false,
    topics: [], acts: o.acts ?? ["closed_question"], analyzer: "rules",
    released: Array.from({ length: o.released ?? 0 }, () => ({ id: "F-x" as never, toStage: "full" as never, because: "t" })),
    revealed: [], iceRevealed: Array.from({ length: o.ice ?? 0 }, () => "I-x" as never), deflections: [], rapport: 0.4,
    affect: { anxiety: 0.3, irritation: 0, sadness: 0, pain: 0, embarrassment: 0, label: "neutral", intensity: 0.2 },
    latency: { analyzeMs: 1, planMs: 1 }, tokens: { speakerIn: 0, speakerOut: 0 }, events: [],
  };
}
const covered = (n: number): ScoreItem[] => Array.from({ length: n }, (_, i) => ({ id: `i${i}`, label: "x", kind: "fact", weight: 1, status: "covered" }));

let angina: MvpCaseFile;
beforeAll(async () => {
  angina = (await new FileCaseRepository(CASES_DIR).get("angina-stable-001"))!;
});

describe("scoreOrders (#196)", () => {
  it("labels: Blood tests, ECG, Chest X-ray, MRI (lower back)", () => {
    expect(orderLabel("labs")).toBe("Blood tests");
    expect(orderLabel("xray", "chest")).toBe("Chest X-ray");
    expect(orderLabel("mri", "lumbar_spine")).toBe("MRI (lower back)");
  });

  it("+2 per essential, +1 per plausible; max from the case (angina: labs + ECG must, chest X-ray plausible = 5)", () => {
    const s = scoreOrders([order(3, "labs", { indication: "must" }), order(4, "ecg", { indication: "must" }), order(5, "xray", { region: "chest", indication: "plausible" })], angina)!;
    expect(s).toMatchObject({ points: 5, max: 5, missingEssential: [] });
    expect(s.ordered.map((o) => o.label)).toEqual(["Blood tests", "ECG", "Chest X-ray"]);
  });

  it("a test that is not indicated costs a point and is named; a missing essential test is named", () => {
    const s = scoreOrders([order(2, "labs", { indication: "must" }), order(3, "mri", { region: "knee", indication: "not_relevant" })], angina)!;
    expect(s.points).toBe(1);
    expect(s.missingEssential).toEqual(["ECG"]);
    expect(s.summary).toContain("Not indicated (1 point off): MRI (knee)");
  });

  it("the same test twice counts once; points never below 0; the case rating is used when the line has none", () => {
    const s = scoreOrders([order(2, "mri", { region: "head" }), order(3, "mri", { region: "head" }), order(4, "xray", { region: "knee" })], angina)!;
    expect(s.ordered).toHaveLength(2);
    expect(s.points).toBe(0);
    expect(scoreOrders([order(2, "labs")], angina)!.ordered[0]!.level).toBe("must");
  });

  it("no rating without a case indications list", () => {
    const bare = { ...angina, medical: { ...angina.medical, diagnostics: { ...angina.medical.diagnostics, indications: undefined } } } as MvpCaseFile;
    expect(scoreOrders([order(1, "labs")], bare)).toBeUndefined();
  });
});

describe("scoreEfficiency (#196)", () => {
  it("efficient: many items per question, nothing wasted", () => {
    const e = scoreEfficiency([1, 2, 3, 4].map((t) => turn(t, { released: 1 })), covered(3), undefined, new Set());
    expect(e).toMatchObject({ rating: "efficient", turns: 4, itemsFound: 3, itemsPerTurn: 0.75, repeatedQuestions: 0, emptyTurns: 0, minutes: 3 });
  });

  it("scattered: repeated questions, empty turns and unnecessary tests count against it", () => {
    const lines = [turn(1, { acts: ["repeat_question"] }), turn(2, { acts: ["repeat_question"] }), turn(3), turn(4), turn(5, { released: 1 })];
    const orders = scoreOrders([order(3, "mri", { region: "knee", indication: "not_relevant" })], angina);
    const e = scoreEfficiency(lines, covered(1), orders, new Set([3]));
    expect(e.rating).toBe("scattered");
    expect(e).toMatchObject({ repeatedQuestions: 2, unnecessaryTests: 1, emptyTurns: 3 }); // turn 3 ordered a test: not empty
    expect(e.summary).toContain("2 repeated questions");
  });

  it("communication turns (greeting, empathy, summary) are not empty turns", () => {
    const e = scoreEfficiency([turn(1, { acts: ["greeting"] }), turn(2, { acts: ["empathy_statement"] }), turn(3, { acts: ["summary"] })], covered(0), undefined, new Set());
    expect(e.emptyTurns).toBe(0);
  });
});

describe("buildScoreCard with orders (#196)", () => {
  it("adds orders and efficiency, leaves the history score unchanged", () => {
    const lines = [1, 2, 3, 4, 5, 6].map((t) => turn(t, { acts: ["open_question"] }));
    const without = buildScoreCard(lines, angina, FRANK);
    const withOrders = buildScoreCard(lines, angina, FRANK, [order(2, "ecg", { indication: "must" })]);
    expect(withOrders.medical).toEqual(without.medical);
    expect(withOrders.orders).toMatchObject({ points: 2, max: 5, missingEssential: ["Blood tests"] });
    expect(withOrders.efficiency?.turns).toBe(6);
    expect(without.orders).toMatchObject({ points: 0, summary: expect.stringContaining("No tests ordered") });
  });
});
