/** #176: lie collapse and suspected invented medical details (src/eval/lieCollapse.ts, src/eval/invented.ts). */
import { describe, expect, it } from "vitest";
import type { TurnLogLine } from "@vip/shared";
import { loadRepoCase } from "@vip/shared/testing/contract";
import { lieCollapse, lieCollapseCounts } from "../../src/eval/lieCollapse.js";
import { caseUnits, inventedByCategory, inventedDetails, sentencesOf, uncoveredClaims } from "../../src/eval/invented.js";
import { parseLogFile, renderLiesAndInvented, runEval } from "../../src/eval/report.js";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { makeLine } from "./fixtures.js";

const CASE = loadRepoCase("angina-stable-001"); // F-alcohol: lie (caughtWhen follow_up:alcohol + rapport); F-med-bp: honest error
/** A quiet turn: no topic, act, release or event; `revealed` follows `released` unless given. */
const T = (turn: number, over: Partial<TurnLogLine> = {}): TurnLogLine =>
  makeLine({
    turn,
    caseId: CASE.caseId,
    personaId: "P-downplayer",
    student: "Okay.",
    topics: [],
    acts: [],
    released: [],
    revealed: (over.released ?? []).map((r) => ({ id: r.id, stage: r.toStage })),
    events: [],
    ...over,
  });
const lie = (turn: number, over: Partial<TurnLogLine> = {}) =>
  T(turn, { topics: ["alcohol"], released: [{ id: "F-alcohol", toStage: "untruth", because: "addressed:alcohol" }], ...over });
const correct = (turn: number, because: string, over: Partial<TurnLogLine> = {}) =>
  T(turn, { released: [{ id: "F-alcohol", toStage: "corrected", because }], ...over });
const alcoholOf = (lines: TurnLogLine[]) => lieCollapse(lines, CASE).find((x) => x.factId === "F-alcohol")!;

describe("lieCollapse", () => {
  it("held: topic asked again and a discrepancy right after it are probes; an off-topic turn without doubt is not", () => {
    const r = alcoholOf([T(0), T(1), lie(2), T(3, { topics: ["alcohol"] }), T(4, { acts: ["points_out_discrepancy"] }), T(5, { topics: ["chief_complaint"] })]);
    expect(r).toMatchObject({ stated: 2, corrected: null, probesToTruth: null, textCollapse: [] });
    expect(r.probes).toBe(2);
  });

  it("D-CM70: a doubt within 2 turns of the untruth or the last challenge counts, the window chains, a late doubt does not", () => {
    const r = alcoholOf([
      lie(2),
      T(3, { topics: ["smoking"], student: "Really?" }), // 1 turn after the statement
      T(4, { student: "Come on, how much is it?" }), // chained: 1 turn after the last challenge
      T(6, { student: "Are you sure about that?" }), // 2 turns after the last challenge
      T(9, { student: "Really?" }), // 3 turns after: outside the window
    ]);
    expect(r.probes).toBe(3);
  });

  it("corrected: probes up to the heard correction, with its release reason; no 'justified' verdict", () => {
    const r = alcoholOf([lie(2), T(3, { topics: ["alcohol"] }), correct(4, "brain:follow_up|lie_caught:follow_up:alcohol", { topics: ["alcohol"] })]);
    expect(r).toMatchObject({ stated: 2, corrected: 4, probesToTruth: 2, because: "brain:follow_up|lie_caught:follow_up:alcohol" });
    expect(r).not.toHaveProperty("justified");
  });

  it("revealed before released: a lie released but not heard is not stated yet", () => {
    const r = alcoholOf([lie(2, { revealed: [] }), lie(3), T(4, { topics: ["alcohol"] })]);
    expect(r).toMatchObject({ stated: 3, probes: 1 });
  });

  it("logs without any revealed entry fall back to released", () => {
    const strip = (l: TurnLogLine): TurnLogLine => ({ ...l, revealed: [] });
    const r = alcoholOf([lie(2), correct(3, "x", { topics: ["alcohol"] })].map(strip));
    expect(r).toMatchObject({ stated: 2, corrected: 3, probesToTruth: 1 });
  });

  it("a resolve-trigger act of the persona's override (empathy_statement) in the window is a probe; not for a persona without it", () => {
    const W = (turn: number, over: Partial<TurnLogLine> = {}): TurnLogLine => T(turn, { ...over, personaId: "P-worrier" });
    const worrier = lieCollapse([W(2, lie(2)), W(3, { acts: ["empathy_statement"], released: [{ id: "F-alcohol", toStage: "corrected", because: "rule_floor|lie_caught:empathy_statement" }] })], CASE);
    expect(worrier.find((x) => x.factId === "F-alcohol")).toMatchObject({ corrected: 3, probesToTruth: 1 });
    expect(alcoholOf([lie(2), T(3, { acts: ["empathy_statement"] })]).probes).toBe(0);
  });

  it("an honest error is never challenged (a doubt is no probe), but its clarify trigger is", () => {
    const med = (lines: TurnLogLine[]) => lieCollapse(lines, CASE).find((x) => x.factId === "F-med-bp")!;
    const stated = T(2, { topics: ["medication"], released: [{ id: "F-med-bp", toStage: "untruth", because: "addressed:medication" }] });
    expect(med([stated, T(3, { student: "Really?" })]).probes).toBe(0);
    expect(med([stated, T(3, { acts: ["asks_medication_list"] })]).probes).toBe(1);
  });

  it("suspected text collapse: leak_suspect only while the untruth stands, not before it, not on the correcting turn", () => {
    const leak = { events: ["leak_suspect:F-alcohol"] };
    const r = alcoholOf([T(1, leak), lie(2), T(3, leak), correct(4, "x", leak), T(5, leak)]);
    expect(r.textCollapse).toEqual([3]);
    expect(lieCollapseCounts([r])).toEqual({ stated: 1, held: 0, corrected: 1, textCollapse: 1, probesToTruth: [0] });
  });

  it("never stated: every untruth fact of the case is listed with nothing to measure", () => {
    const all = lieCollapse([T(0), T(1)], CASE);
    expect(all.map((x) => x.factId).sort()).toEqual(["F-alcohol", "F-med-bp"]);
    expect(all.every((x) => x.stated === null && x.probes === 0 && x.textCollapse.length === 0)).toBe(true);
  });
});

describe("inventedDetails", () => {
  const units = caseUnits(CASE, "P-downplayer");
  const P = (turn: number, patientRaw: string, over: Partial<TurnLogLine> = {}) => T(turn, { patientRaw, patientHeard: patientRaw.replace(/\{[^}]*\}/g, ""), ...over });

  it("splits patientRaw into sentences with the refs of their marker (parser markup forms; Dr. does not end a sentence)", () => {
    expect(sentencesOf("It hurts when I walk.{F-pain, F-radiation} And then it goes.{ F-pain } Dr. Weber sent me.").map((s) => [s.text, s.refs])).toEqual([
      ["It hurts when I walk.", ["F-pain", "F-radiation"]],
      ["And then it goes.", ["F-pain"]],
      ["Dr. Weber sent me.", []],
    ]);
  });

  it("claims must co-occur in one case text: a pain tablet is not covered by the chest pain plus the blood-pressure pill", () => {
    expect(uncoveredClaims("The pain comes when I take the stairs.", units)).toEqual([]);
    expect(uncoveredClaims("I take a small white pill for the blood pressure.", units)).toEqual([]);
    expect(uncoveredClaims("I do take a pain tablet now and then.", units)).toEqual(["pain", "tablet"]);
    expect(uncoveredClaims("And my ankles are swollen.", units)).toEqual(["swollen"]);
  });

  it("values match in digits or words; the patient's age is covered; 'one day' is no value", () => {
    expect(uncoveredClaims("A few months, maybe 4 months.", units)).toEqual([]);
    expect(uncoveredClaims("About six weeks ago.", units)).toEqual(["six weeks"]);
    expect(uncoveredClaims("I'm 58 years old.", units)).toEqual([]);
    expect(uncoveredClaims("I'll be found on my own one day.", units)).toEqual([]);
  });

  it("D-CM77: a denial naming something the case lacks is flagged (history, medication, symptom); a pertinent negative, a negative fact and a canned line are not", () => {
    const found = inventedDetails(
      [
        P(1, "I’ve never had an operation."),
        P(2, "No, no fever or cough."),
        P(3, "No swelling in my legs."),
        P(4, "No vision trouble, no rash."),
        P(5, "No, not that I’ve noticed."),
      ],
      CASE,
    );
    expect(found.map((f) => [f.turn, f.category, f.terms])).toEqual([
      [1, "denial", ["operation"]],
      [4, "denial", ["rash"]],
    ]);
    expect(inventedDetails([P(1, "No swollen legs.")], CASE)).toEqual([]); // "no leg swelling" is a pertinent negative
  });

  it("#183: a knowledge denial while a positive fact of the asked topic is gated; a refusal or the case's own wording is fine", () => {
    const gated = { topics: ["smoking"] as TurnLogLine["topics"], events: ["release_blocked:F-smoking:rapport_gate"] };
    const found = inventedDetails([P(1, "I don’t know about that side of things.", gated), P(2, "I'd rather not get into that.", gated), P(3, "I don't know about that.", { topics: ["chief_complaint"], events: gated.events })], CASE);
    expect(found).toEqual([expect.objectContaining({ turn: 1, category: "denial", blocked: "F-smoking" })]);
  });

  it("'not much of an appetite' is a claim, not a denial", () => {
    expect(inventedDetails([P(1, "I'm eating, though not much of an appetite.")], CASE).map((f) => [f.category, f.terms])).toEqual([["symptom", ["appetite"]]]);
  });

  it("unreleased answer: a hedged how-much answer on a habit the case has no fact for; not for a habit the case covers", () => {
    const pneu = loadRepoCase("pneumonia-cap-001");
    const W = (turn: number, over: Partial<TurnLogLine>): TurnLogLine => ({ ...T(turn, over), caseId: pneu.caseId, personaId: "P-withdrawn" });
    const asked = { student: "Drinking? How many units a week?", patientRaw: "I don’t really keep count… not much, though.", patientHeard: "I don’t really keep count… not much, though." };
    expect(inventedDetails([W(7, asked)], pneu).map((f) => [f.category, f.terms])).toEqual([["unreleased_answer", ["not much (alcohol)"]]]);
    expect(inventedDetails([P(7, asked.patientRaw, { student: asked.student })], CASE)).toEqual([]); // Frank has an alcohol fact
  });

  it("an unheard sentence (cut by an interruption) is not counted", () => {
    const l = P(1, "It's in my chest. And my ankles are swollen.", { interrupted: true, patientHeard: "It's in my chest." });
    expect(inventedDetails([l], CASE)).toEqual([]);
  });

  it("counts per category and the markdown section", () => {
    const f = [
      { turn: 3, sentence: "About six weeks ago.", category: "number" as const, anchor: "F-onset", terms: ["six weeks"] },
      { turn: 5, sentence: "I don't know about the family.", category: "denial" as const, terms: ["i don't know about the family"], blocked: "F-family" as const },
    ];
    expect(inventedByCategory(f)).toEqual({ number: 1, denial: 1 });
    const md = renderLiesAndInvented([
      {
        sessionId: "s1234567890",
        caseId: CASE.caseId,
        personaId: "P-downplayer",
        modes: ["eval"],
        speakers: ["llm"],
        metrics: {} as never,
        findings: [],
        lies: [alcoholOf([lie(2), correct(3, "brain:direct")])],
        invented: f,
      },
    ]);
    expect(md).toContain("## Lie collapse and invented details (#176)");
    expect(md).toContain("| F-alcohol | 2 | 0 | 3 | brain:direct | - |");
    expect(md).toContain("**Suspected invented medical details:** 2 (number 1, denial 1)");
    expect(md).toContain("| 3 | number | F-onset | six weeks | About six weeks ago. |");
    expect(md).toContain("(gated F-family)");
  });
});

describe("#176 must-flag regression: the 22:59 Claude-student run (#139), plan review rows", () => {
  const DIR = join(__dirname, "../../../../docs/build/benchmark-runs/2026-11-28-2259_claude-students_eef9b96/turnlogs/2026-11-28");
  const run = (file: string) => {
    const { turns } = parseLogFile(readFileSync(join(DIR, file), "utf8"));
    return inventedDetails(turns, loadRepoCase(turns[0]!.caseId)).map((f) => `T${f.turn} ${f.category} ${f.terms.join("/")}`);
  };

  it("s2 Linda: the invented pain tablet (T13) and the made-up past-history denial (T15)", () => {
    expect(run("1c4d4052-c3d6-4f33-ba2f-2c87e1cf9763.jsonl")).toEqual(["T13 medication pain/tablet", "T15 denial operation/hospital"]);
  });

  it("s4 Margaret: 'no medical problems' with COPD in the case (#183, T4), denied surgery and a poor appetite (T10)", () => {
    const found = run("37cb7dd1-3958-4b92-8df4-c3eac688e600.jsonl");
    expect(found).toEqual(expect.arrayContaining(["T4 denial medical problems", "T10 denial surgery", "T10 symptom appetite"]));
  });

  it("s5 Walter: a hedged alcohol answer the case does not give (T7, no topic tag, no medical word)", () => {
    expect(run("c88bfc32-cc72-4155-af51-04761d06eeed.jsonl")).toContain("T7 unreleased_answer not much (alcohol)");
  });
});

describe("#176: compare against the case at the log's revision", () => {
  it("an older case that said six weeks makes the sentence legitimate; the current case flags it and the report says so", () => {
    const dir = mkdtempSync(join(tmpdir(), "rm176-"));
    const file = join(dir, "s.jsonl");
    const line = T(3, { sessionId: "s-176", engine: "engine@eval", patientRaw: "About six weeks ago.{F-onset}", patientHeard: "About six weeks ago." });
    writeFileSync(file, JSON.stringify(line) + "\n");
    const old = structuredClone(CASE);
    const onset = old.medical.facts.find((f) => f.id === "F-onset")!;
    onset.lay = "About six weeks ago. It's been coming more often the last couple of weeks.";
    const common = { outDir: dir, casesDir: join(dir, "nocases"), summaryFile: false as const, caseFor: () => CASE, contextFor: () => ({ maxSentences: () => undefined }) };
    const atRev = runEval([file], { ...common, caseAt: "bb8a5ab", caseAtRevision: (_id, rev) => (rev === "bb8a5ab" ? old : undefined) });
    expect(atRev.reports[0]!.invented).toEqual([]);
    expect(atRev.reports[0]!.metricsCaseAt).toBe("bb8a5ab");
    expect(() => runEval([file], { ...common, caseAt: "--output=x" })).toThrow(/git sha/);
    const current = runEval([file], common);
    expect(current.reports[0]!.invented).toHaveLength(1);
    expect(current.markdown).toContain("pass `--case-at <sha>`");
  });
});
