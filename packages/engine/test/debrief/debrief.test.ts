/**
 * T-CM14 (#22): checklist debrief on hand-written turn logs for angina-stable-001 (RUNBOOK §4 script).
 * Fixtures are typed as TurnLogLine, so tsc validates them against the contract.
 */
import { resolve } from "node:path";
import type { FactId, IceId, MvpCaseFile, PersonaId, QuestionTopic, StudentAct, TurnLogLine } from "@vip/shared";
import { beforeAll, describe, expect, it } from "vitest";
import {
  buildDebrief,
  deriveReferencePath,
  FileCaseRepository,
  renderDebriefMarkdown,
} from "../../src/index.js";
import { parseCliArgs, parseTurnLog } from "../../src/debrief/parseTurnLog.js";

const CASES_DIR = resolve(import.meta.dirname, "../../../../cases");
const FRANK: PersonaId = "P-downplayer";
const LINDA: PersonaId = "P-worrier";

type Revealed = TurnLogLine["revealed"][number];

/**
 * @param persona Persona id.
 * @param turn Turn number.
 * @param student Student words.
 * @param patient Patient words.
 * @param o Topics, acts, revealed facts and ICE of the turn.
 * @returns A valid TurnLogLine.
 */
function line(
  persona: PersonaId,
  turn: number,
  student: string,
  patient: string,
  o: { topics?: QuestionTopic[]; acts?: StudentAct[]; revealed?: Revealed[]; ice?: IceId[] } = {},
): TurnLogLine {
  return {
    v: "0.2",
    ts: "2026-11-28T10:00:00.000Z",
    sessionId: "S-test",
    caseId: "angina-stable-001",
    personaId: persona,
    mode: "eval",
    engine: "engine@test",
    models: { speaker: "fake" },
    turn,
    student,
    patientRaw: patient,
    patientHeard: patient,
    interrupted: false,
    topics: o.topics ?? [],
    acts: o.acts ?? [],
    analyzer: "rules",
    released: [],
    revealed: o.revealed ?? [],
    iceRevealed: o.ice ?? [],
    deflections: [],
    rapport: 0.4,
    affect: { anxiety: 0.3, irritation: 0, sadness: 0, pain: 0.2, embarrassment: 0, label: "calm", intensity: 0.2 },
    latency: { analyzeMs: 1, planMs: 1 },
    tokens: { speakerIn: 0, speakerOut: 0 },
    events: [],
  };
}

const rev = (id: FactId, stage: Revealed["stage"]): Revealed => ({ id, stage });

/** Frank's run of RUNBOOK §4 (lie holds, breathlessness never asked). */
const frankLog = (): TurnLogLine[] => [
  line(FRANK, 0, "", "Hello doctor.", {}),
  line(FRANK, 1, "Hi, I'm Alex. What brings you in today?", "It's a tight band round my chest.", {
    topics: ["chief_complaint"],
    acts: ["greeting", "open_question"],
    revealed: [rev("F-pain", "full")],
    ice: ["I-idea"],
  }),
  line(FRANK, 2, "Does the pain spread anywhere?", "Sometimes down my left arm.", {
    topics: ["pain_radiation"],
    acts: ["closed_question"],
    revealed: [rev("F-radiation", "full")],
  }),
  line(FRANK, 3, "When did this start?", "About six weeks ago.", {
    topics: ["onset"],
    revealed: [rev("F-onset", "full")],
  }),
  line(FRANK, 4, "Do you smoke?", "Now and then.", { topics: ["smoking"], revealed: [rev("F-smoking", "vague")] }),
  line(FRANK, 5, "And how much alcohol?", "Just a glass at the weekend.", {
    topics: ["alcohol"],
    revealed: [rev("F-alcohol", "untruth")],
  }),
  line(FRANK, 6, "Coming back to the drinking, how much really?", "Like I said, a glass.", {
    topics: ["alcohol"],
    acts: ["points_out_discrepancy"],
    revealed: [rev("F-alcohol", "untruth")],
  }),
  line(FRANK, 7, "Any fever or cough lately?", "No.", { topics: ["fever", "cough"] }),
  line(FRANK, 8, "Thank you, that's all.", "Right. Thanks, doctor.", { acts: ["closing"] }),
];

/** Linda's short run: lie caught at turn 9. */
const lindaLog = (): TurnLogLine[] => [
  line(LINDA, 1, "Hi, I'm Alex. What brings you in today?", "I read it might be my heart.", {
    topics: ["chief_complaint"],
    acts: ["greeting", "open_question"],
    revealed: [rev("F-pain", "full")],
    ice: ["I-idea"],
  }),
  line(LINDA, 5, "Do you smoke?", "I know, I know. Twenty a day.", { topics: ["smoking"], revealed: [rev("F-smoking", "full")] }),
  line(LINDA, 7, "How much alcohol in a typical week?", "Hardly anything.", {
    topics: ["alcohol"],
    revealed: [rev("F-alcohol", "untruth")],
  }),
  line(LINDA, 8, "That sounds like a lot to carry on your own.", "It is.", { acts: ["empathy_statement"], ice: ["I-concern"] }),
  line(LINDA, 9, "Coming back to the drinking, be honest.", "Most of a bottle of wine most evenings.", {
    topics: ["alcohol"],
    acts: ["points_out_discrepancy"],
    revealed: [rev("F-alcohol", "corrected")],
  }),
  line(LINDA, 14, "Thank you, that's all for now.", "Thank you, really.", { acts: ["closing"] }),
];

let angina: MvpCaseFile;
beforeAll(async () => {
  const c = await new FileCaseRepository(CASES_DIR).get("angina-stable-001");
  if (!c) throw new Error("angina-stable-001 missing");
  angina = c;
});

describe("deriveReferencePath", () => {
  it("derives kinds and weights from case fields (Frank)", () => {
    const items = deriveReferencePath(angina, FRANK);
    const by = (id: string) => items.find((i) => i.id === id);
    expect(items.filter((i) => i.kind === "key_fact").map((i) => i.id)).toEqual([
      "F-pain", "F-radiation", "F-onset", "F-rest", "F-breath",
    ]);
    expect(by("F-pain")?.weight).toBe(3);
    expect(by("F-smoking")?.kind).toBe("fact");
    expect(by("F-med-bp")?.kind).toBe("fact"); // honest error: counts once corrected
    expect(by("F-headache")).toBeUndefined(); // red herring skipped
    expect(by("lie:F-alcohol")?.kind).toBe("lie_caught");
    expect(by("F-alcohol")).toBeUndefined();
    expect(items.filter((i) => i.kind === "pertinent_negative")).toHaveLength(angina.medical.pertinentNegatives.length);
    expect(items[0]?.kind).toBe("opening");
    expect(items.at(-1)?.kind).toBe("closing");
  });

  it("uses the persona's ICE: spontaneous ones are skipped", () => {
    const ice = (p: PersonaId) => deriveReferencePath(angina, p).filter((i) => i.kind === "ice").map((i) => i.id);
    expect(ice(FRANK)).toEqual(["I-idea", "I-concern", "I-expect"]);
    expect(ice(LINDA)).toEqual(["I-concern", "I-expect"]);
  });

  it("applies factOverrides (Linda's lie, smoking no longer vague)", () => {
    const items = deriveReferencePath(angina, LINDA);
    expect(items.find((i) => i.id === "lie:F-alcohol")).toBeDefined();
    expect(items.find((i) => i.id === "F-smoking")?.hint).toContain("smoking");
  });

  it("throws for an unknown persona", () => {
    expect(() => deriveReferencePath(angina, "P-nobody")).toThrow(/P-nobody/);
  });
});

describe("buildDebrief", () => {
  it("Frank: held lie is missed, missed key fact listed, quotes on covered items", () => {
    const r = buildDebrief(frankLog(), angina, FRANK);
    const item = (id: string) => r.items.find((i) => i.id === id);
    expect(r.studentTurns).toBe(8);
    expect(item("lie:F-alcohol")).toMatchObject({ status: "missed" });
    expect(item("lie:F-alcohol")?.note).toMatch(/untruth held/);
    expect(r.missedKeyFacts.map((i) => i.id)).toEqual(["F-rest", "F-breath"]);
    expect(item("F-radiation")).toMatchObject({
      status: "covered",
      turn: 2,
      studentQuote: "Does the pain spread anywhere?",
      patientQuote: "Sometimes down my left arm.",
    });
    expect(item("F-smoking")).toMatchObject({ status: "missed" });
    expect(item("F-smoking")?.note).toMatch(/vague/);
    expect(item("I-idea")).toMatchObject({ status: "covered", turn: 1 });
    expect(item("I-concern")?.status).toBe("missed");
    expect(item("opening")).toMatchObject({ status: "covered", turn: 1 });
    expect(item("closing")).toMatchObject({ status: "covered", turn: 8 });
  });

  it("Frank: pertinent negatives covered by topic (fever, cough) and not by others", () => {
    const r = buildDebrief(frankLog(), angina, FRANK);
    const pn = r.items.filter((i) => i.kind === "pertinent_negative");
    expect(pn.filter((i) => i.status === "covered").map((i) => i.turn)).toEqual([7, 7]);
    expect(pn.filter((i) => i.status === "missed").length).toBe(pn.length - 2);
  });

  it("Linda: caught lie at turn 9 is lie_caught covered", () => {
    const r = buildDebrief(lindaLog(), angina, LINDA);
    const lie = r.items.find((i) => i.id === "lie:F-alcohol");
    expect(lie).toMatchObject({ status: "covered", turn: 9, note: "lie caught at turn 9" });
    expect(lie?.patientQuote).toContain("bottle of wine");
    expect(r.items.find((i) => i.id === "I-concern")).toMatchObject({ status: "covered", turn: 8 });
    expect(r.items.find((i) => i.id === "F-smoking")).toMatchObject({ status: "covered", turn: 5 });
    expect(r.byKind.lie_caught).toMatchObject({ total: 1, covered: 1, coverage: 1 });
  });

  it("computes counts and weighted coverage per kind, with no overall grade", () => {
    const r = buildDebrief(frankLog(), angina, FRANK);
    expect(r.byKind.key_fact).toMatchObject({ total: 5, covered: 3, weightTotal: 15, weightCovered: 9, coverage: 0.6 });
    expect(r.byKind.opening?.coverage).toBe(1);
    expect(Object.keys(r)).not.toEqual(expect.arrayContaining(["grade"]));
    expect(Object.keys(r).some((k) => /grade|score|total/i.test(k))).toBe(false);
  });

  it("an empty log misses everything; turn 0 and unsorted lines are handled", () => {
    const empty = buildDebrief([], angina, FRANK);
    expect(empty.items.every((i) => i.status === "missed")).toBe(true);
    expect(empty.missedKeyFacts).toHaveLength(5);
    const shuffled = buildDebrief([...frankLog()].reverse(), angina, FRANK);
    expect(shuffled.items.find((i) => i.id === "F-pain")?.turn).toBe(1);
  });

  it("a greeting after turn 2 does not count as an opening", () => {
    const late = [line(FRANK, 3, "Hello", "Hi", { acts: ["greeting"] })];
    expect(buildDebrief(late, angina, FRANK).items[0]).toMatchObject({ kind: "opening", status: "missed" });
  });

  it("honest error counts as covered only once corrected", () => {
    const log = [
      line(FRANK, 1, "Any medication?", "A small white pill.", { topics: ["medication"], revealed: [rev("F-med-bp", "untruth")] }),
      line(FRANK, 2, "Can you list them?", "Ramipril.", { acts: ["asks_medication_list"], revealed: [rev("F-med-bp", "corrected")] }),
    ];
    expect(buildDebrief(log.slice(0, 1), angina, FRANK).items.find((i) => i.id === "F-med-bp")?.status).toBe("missed");
    expect(buildDebrief(log, angina, FRANK).items.find((i) => i.id === "F-med-bp")).toMatchObject({ status: "covered", turn: 2 });
  });

  it("truncates long quotes", () => {
    const log = [line(FRANK, 1, "x ".repeat(200), "ok", { acts: ["greeting"] })];
    const q = buildDebrief(log, angina, FRANK).items[0]?.studentQuote ?? "";
    expect(q.length).toBeLessThanOrEqual(160);
    expect(q.endsWith("…")).toBe(true);
  });
});

describe("renderDebriefMarkdown", () => {
  it("puts missed key facts first and shows quotes, notes and hints", () => {
    const md = renderDebriefMarkdown(buildDebrief(frankLog(), angina, FRANK));
    expect(md).toMatch(/^# Debrief: angina-stable-001 with Frank Miller/);
    expect(md.indexOf("## Missed key facts")).toBeLessThan(md.indexOf("## Coverage by kind"));
    expect(md.indexOf("## Coverage by kind")).toBeLessThan(md.indexOf("## Checklist"));
    const missed = md.slice(md.indexOf("## Missed key facts"), md.indexOf("## Coverage by kind"));
    expect(missed).toContain("[ ] Triggers: never at rest, never at night");
    expect(missed).toContain("Next time: triggers, timing");
    expect(md).toContain('- [x] Pain radiation: pain radiates to the left arm (turn 2)');
    expect(md).toContain('  - You: "Does the pain spread anywhere?"');
    expect(md).toContain('  - Patient: "Sometimes down my left arm."');
    expect(md).toMatch(/\| Key facts \| 3\/5 \| 60% \|/);
    expect(md).toMatch(/not a grade/);
  });

  it("shows 'lie caught at turn 9' for Linda and a no-miss message when complete", () => {
    expect(renderDebriefMarkdown(buildDebrief(lindaLog(), angina, LINDA))).toContain("lie caught at turn 9");
    const all = frankLog().concat([
      line(FRANK, 9, "Does it come at rest?", "No.", { revealed: [rev("F-rest", "full"), rev("F-breath", "full")] }),
    ]);
    expect(renderDebriefMarkdown(buildDebrief(all, angina, FRANK))).toContain("None. All key facts were covered.");
  });
});

describe("parseCliArgs", () => {
  it("finds the session file with and without --case (regression: file at index 0)", () => {
    expect(parseCliArgs(["s.jsonl"])).toEqual({ file: "s.jsonl", caseDir: undefined });
    expect(parseCliArgs(["s.jsonl", "--case", "d"])).toEqual({ file: "s.jsonl", caseDir: "d" });
    expect(parseCliArgs(["--case", "d", "s.jsonl"])).toEqual({ file: "s.jsonl", caseDir: "d" });
    expect(parseCliArgs([]).file).toBeUndefined();
  });
});

describe("parseTurnLog", () => {
  it("parses JSONL and reports the failing line", () => {
    const [a, b] = frankLog();
    expect(parseTurnLog(`${JSON.stringify(a)}\n\n${JSON.stringify(b)}\n`)).toHaveLength(2);
    expect(() => parseTurnLog(`${JSON.stringify(a)}\n{oops`)).toThrow(/line 2/);
  });
});
