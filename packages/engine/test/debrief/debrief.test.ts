/**
 * T-CM14 (#22): checklist debrief on hand-written turn logs for angina-stable-001 (RUNBOOK §4 script).
 * Fixtures are typed as TurnLogLine, so tsc validates them against the contract.
 */
import { resolve } from "node:path";
import type { FactId, IceId, Lie, MvpCaseFile, PersonaId, QuestionTopic, StudentAct, TurnLogLine } from "@vip/shared";
import { beforeAll, describe, expect, it } from "vitest";
import {
  buildDebrief,
  deriveReferencePath,
  FileCaseRepository,
  renderDebriefMarkdown,
} from "../../src/index.js";
import { parseCliArgs, parseTurnLog } from "../../src/debrief/parseTurnLog.js";
import { topicForNegative } from "../../src/debrief/referencePath.js";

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
    affect: { anxiety: 0.3, irritation: 0, sadness: 0, pain: 0.2, embarrassment: 0, label: "neutral", intensity: 0.2 },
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
    topics: ["chief_complaint", "ideas"],
    acts: ["greeting", "open_question"],
    revealed: [rev("F-pain", "full")],
    ice: ["I-idea"],
  }),
  line(FRANK, 2, "Does the pain spread anywhere?", "Sometimes down my left arm.", {
    topics: ["pain_radiation"],
    acts: ["closed_question"],
    revealed: [rev("F-radiation", "full")],
  }),
  line(FRANK, 3, "When did this start?", "A few months now, maybe four.", {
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
    // The lie holds: the stage stays `untruth`, nothing new is released, so `revealed` is empty.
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
  line(LINDA, 8, "That sounds like a lot to carry on your own.", "It is.", { topics: ["concerns"], acts: ["empathy_statement"], ice: ["I-concern"] }),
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
      "F-pain", "F-relief", "F-duration", "F-severity", "F-radiation", "F-onset", "F-rest", "F-breath", // 8 since #124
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
    expect(r.missedKeyFacts.map((i) => i.id)).toEqual(["F-relief", "F-duration", "F-severity", "F-rest", "F-breath"]);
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

  it("Frank: pertinent negatives covered by their words (fever, cough) and not by others", () => {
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
    expect(r.byKind.key_fact).toMatchObject({ total: 8, covered: 3, weightTotal: 24, weightCovered: 9, coverage: 0.375 });
    expect(r.byKind.opening?.coverage).toBe(1);
    expect(Object.keys(r).some((k) => /grade|score|total/i.test(k))).toBe(false);
  });

  it("an empty log misses everything; turn 0 and unsorted lines are handled", () => {
    const empty = buildDebrief([], angina, FRANK);
    expect(empty.items.every((i) => i.status === "missed")).toBe(true);
    expect(empty.missedKeyFacts).toHaveLength(8);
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

/** Loads a case by id. */
async function loadCase(id: string): Promise<MvpCaseFile> {
  const c = await new FileCaseRepository(CASES_DIR).get(id);
  if (!c) throw new Error(`${id} missing`);
  return c;
}

/** A line of the pneumonia case. */
const pneu = (...a: Parameters<typeof line>): TurnLogLine => ({ ...line(...a), caseId: "pneumonia-cap-001" });

describe("review fixes (commit 2)", () => {
  it("turn-0 reveals count: a spontaneous key fact is not missed (t2dm F-fatigue)", async () => {
    const t2dm = await loadCase("t2dm-newonset-001");
    const opener = { ...line("P-impatient", 0, "", "I'm so tired all the time.", { revealed: [rev("F-fatigue", "full")] }), caseId: t2dm.caseId };
    const r = buildDebrief([opener], t2dm, "P-impatient");
    expect(r.items.find((i) => i.id === "F-fatigue")).toMatchObject({
      kind: "key_fact",
      status: "covered",
      turn: 0,
      note: "volunteered by the patient in the opener",
    });
    expect(r.missedKeyFacts.map((i) => i.id)).not.toContain("F-fatigue");
    expect(r.studentTurns).toBe(0);
    expect(r.items.find((i) => i.id === "opening")?.status).toBe("missed"); // turn 0 is not a student opening
  });

  it("key facts with an untruth stay key facts and need `corrected` (pneumonia F-onset, F-inhaler)", async () => {
    const c = await loadCase("pneumonia-cap-001");
    const items = deriveReferencePath(c, "P-chatty");
    expect(items.find((i) => i.id === "F-onset")).toMatchObject({ kind: "key_fact", weight: 3, untruthKind: "contradiction" });
    expect(items.find((i) => i.id === "F-inhaler")).toMatchObject({ kind: "key_fact", untruthKind: "honest_error" });
    const first = buildDebrief([pneu("P-chatty", 1, "When did it start?", "Two days.", { topics: ["onset"], revealed: [rev("F-onset", "untruth")] })], c, "P-chatty");
    expect(first.missedKeyFacts.map((i) => i.id)).toEqual(expect.arrayContaining(["F-onset", "F-inhaler"]));
    expect(first.items.find((i) => i.id === "F-onset")?.note).toMatch(/never clarified/);
    const fixed = buildDebrief(
      [pneu("P-chatty", 2, "You said two days earlier?", "No, five days.", { revealed: [rev("F-onset", "corrected")] })],
      c,
      "P-chatty",
    );
    expect(fixed.items.find((i) => i.id === "F-onset")).toMatchObject({ status: "covered", turn: 2 });
    expect(fixed.missedKeyFacts.map((i) => i.id)).not.toContain("F-onset");
  });

  it("a key lie stays one key item (no extra lie_caught) and carries the lie note", () => {
    const lie: Lie = { kind: "lie", stated: "x", caughtWhen: ["follow_up:alcohol"] };
    const c: MvpCaseFile = {
      ...angina,
      medical: { ...angina.medical, facts: angina.medical.facts.map((f) => (f.id === "F-pain" ? { ...f, untruth: lie } : f)) },
    };
    const items = deriveReferencePath(c, FRANK);
    expect(items.find((i) => i.id === "F-pain")).toMatchObject({ kind: "key_fact", untruthKind: "lie" });
    expect(items.find((i) => i.id === "lie:F-pain")).toBeUndefined();
    const r = buildDebrief([line(FRANK, 3, "Be honest.", "Fine.", { revealed: [rev("F-pain", "corrected")] })], c, FRANK);
    expect(r.items.find((i) => i.id === "F-pain")).toMatchObject({ status: "covered", note: "lie caught at turn 3" });
  });

  it("missed notes use topics and deflections: interrupted vs deflected vs never asked", () => {
    const log = [
      line(FRANK, 1, "Does the pain spread?", "Well, it", { topics: ["pain_radiation"], revealed: [] }),
      { ...line(FRANK, 2, "When did it start?", "Not sure.", { topics: ["onset"] }), deflections: [{ topic: "onset" as const, reason: "rapport_too_low" as const }] },
    ];
    const r = buildDebrief(log, angina, FRANK);
    const note = (id: string) => r.items.find((i) => i.id === id)?.note;
    expect(note("F-radiation")).toBe("asked at turn 1, but the answer was not heard (interrupted or not released)");
    expect(note("F-onset")).toBe("asked at turn 2, but the patient deflected");
    expect(note("F-breath")).toBeUndefined();
    expect(note("lie:F-alcohol")).toBe("never asked about it");
  });

  it("an interrupted alcohol question is not reported as never asked", () => {
    const r = buildDebrief([line(LINDA, 3, "And alcohol?", "Well", { topics: ["alcohol"] })], angina, LINDA);
    expect(r.items.find((i) => i.id === "lie:F-alcohol")?.note).toMatch(/asked at turn 3/);
  });

  it("pertinent-negative keywords cover all three cases without the 'between' false match", async () => {
    const t = (s: string) => topicForNegative(s);
    expect(t("no leg swelling")).toBe("associated_symptoms");
    expect(t("no palpitations")).toBe("associated_symptoms");
    expect(t("no fainting")).toBe("associated_symptoms");
    expect(t("no heartburn")).toBe("associated_symptoms");
    expect(t("no recent hospital stay")).toBe("past_history");
    expect(t("no coughing up blood")).toBe("cough");
    expect(t("no breathlessness")).toBe("breathing");
    expect(t("no chest pain")).toBe("pain_site");
    expect(t("no abdominal pain")).toBe("pain_site");
    expect(t("no difference between days")).toBe("associated_symptoms"); // "wee" inside "between"
    expect(t("no urinary problems")).toBe("urination");
  });

  it("#179: a generic 'any other symptoms?' names no negative, so it covers none (matched by words, not by topic)", () => {
    const log = [line(FRANK, 1, "Any other symptoms?", "No.", { topics: ["associated_symptoms"] })];
    const pn = buildDebrief(log, angina, FRANK).items.filter((i) => i.kind === "pertinent_negative");
    expect(pn.filter((i) => i.status === "covered")).toEqual([]);
  });

  it("derives a sane path for every case x persona and builds an empty-log report", async () => {
    const { cases } = await new FileCaseRepository(CASES_DIR).list();
    expect(cases.length).toBeGreaterThanOrEqual(3);
    for (const c of cases) {
      for (const p of c.personas) {
        const items = deriveReferencePath(c, p.id);
        expect(new Set(items.map((i) => i.id)).size).toBe(items.length);
        expect(items.filter((i) => i.kind === "key_fact").length).toBe(
          c.medical.facts.filter((f) => ({ ...f, ...p.factOverrides?.[f.id] }).relevance === "key").length,
        );
        expect(items.filter((i) => i.kind === "pertinent_negative")).toHaveLength(c.medical.pertinentNegatives.length);
        const r = buildDebrief([], c, p.id);
        expect(r.items.every((i) => i.status === "missed")).toBe(true);
        expect(r.byKind.key_fact?.coverage).toBe(0);
        expect(r.missedKeyFacts.length).toBe(r.byKind.key_fact?.total);
        expect(renderDebriefMarkdown(r)).toContain(c.caseId);
      }
    }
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
    expect(missed).toContain("Next time, ask about triggers.");
    expect(md).toContain('- [x] Pain radiation: pain radiates to the left arm (turn 2)');
    expect(md).toContain('  - You: "Does the pain spread anywhere?"');
    expect(md).toContain('  - Patient: "Sometimes down my left arm."');
    expect(md).toMatch(/\| Key facts \| 3\/8 \| 38% \|/);
    expect(md).toMatch(/not a grade/);
  });

  it("shows 'lie caught at turn 9' for Linda and a no-miss message when complete", () => {
    expect(renderDebriefMarkdown(buildDebrief(lindaLog(), angina, LINDA))).toContain("lie caught at turn 9");
    const all = frankLog().concat([
      line(FRANK, 9, "Does it come at rest?", "No.", {
        revealed: [rev("F-rest", "full"), rev("F-breath", "full"), rev("F-relief", "full"), rev("F-duration", "full"), rev("F-severity", "full")],
      }),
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

  it("rejects null, {} and malformed lines with the line number (not 'empty turn log')", () => {
    const a = JSON.stringify(frankLog()[0]);
    expect(() => parseTurnLog("null")).toThrow(/line 1: not a JSON object/);
    expect(() => parseTurnLog(`${a}\n{}`)).toThrow(/line 2: missing "v"/);
    expect(() => parseTurnLog(`${a}\n${JSON.stringify({ ...frankLog()[1], topics: "x" })}`)).toThrow(/line 2: .*topics/);
    expect(() => parseTurnLog(`${a}\n${JSON.stringify({ ...frankLog()[1], turn: "1" })}`)).toThrow(/line 2: .*turn/);
  });

  it("skips order lines (kind) as first, middle and last line (#77; they used to throw)", () => {
    const [a, b] = frankLog();
    const order = JSON.stringify({
      v: "0.2",
      kind: "order",
      ts: "2026-11-28T10:00:01.000Z",
      sessionId: a?.sessionId,
      caseId: a?.caseId,
      personaId: a?.personaId,
      mode: "text",
      turn: 0,
      method: "ecg",
      available: true,
    });
    const lines = parseTurnLog([order, JSON.stringify(a), order, JSON.stringify(b), order].join("\n"));
    expect(lines).toEqual([a, b]);
  });

  it("rejects lines from another session or persona, naming the field", () => {
    const [a, b] = frankLog();
    expect(() => parseTurnLog(`${JSON.stringify(a)}\n${JSON.stringify({ ...b, sessionId: "S-other" })}`)).toThrow(/line 2: sessionId "S-other"/);
    expect(() => parseTurnLog(`${JSON.stringify(a)}\n${JSON.stringify({ ...b, personaId: LINDA })}`)).toThrow(/line 2: personaId/);
  });

  describe("ICE credit needs an exploring question (D-CM79, #182)", () => {
    const iceItem = (log: TurnLogLine[], id: string) => buildDebrief(log, angina, FRANK).items.find((x) => x.id === id)!;

    it("a concern voiced in a closing turn ('Any questions?') or an attack turn is not credited", () => {
      const log = [
        line(FRANK, 1, "Hi, what brings you in?", "Chest.", { topics: ["chief_complaint"], acts: ["open_question"] }),
        line(FRANK, 2, "Any questions for me?", "Am I going to die?", { acts: ["closing"], ice: ["I-concern"] }),
      ];
      expect(iceItem(log, "I-concern")).toMatchObject({ status: "missed", note: "voiced at turn 2, not explored" });
    });

    it("a volunteered item is credited at the later exploring turn", () => {
      const log = [
        line(FRANK, 13, "Tell me more.", "I think it is my heart.", { topics: ["chief_complaint"], ice: ["I-idea"] }),
        line(FRANK, 14, "What do you think is going on?", "My heart.", { topics: ["ideas"] }),
      ];
      expect(iceItem(log, "I-idea")).toMatchObject({ status: "covered", turn: 14 });
    });
  });
});
