/** #176: lie collapse and suspected invented medical details (src/eval/lieCollapse.ts, src/eval/invented.ts). */
import { describe, expect, it } from "vitest";
import type { TurnLogLine } from "@vip/shared";
import { loadRepoCase } from "@vip/shared/testing/contract";
import { lieCollapse, lieCollapseCounts } from "../../src/eval/lieCollapse.js";
import { caseCorpus, inventedDetails, sentencesOf, stem, uncoveredClaims } from "../../src/eval/invented.js";
import { renderLiesAndInvented, runEval } from "../../src/eval/report.js";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { makeLine } from "./fixtures.js";

const CASE = loadRepoCase("angina-stable-001"); // F-alcohol: lie, caughtWhen follow_up:alcohol + rapport>=0.55
const T = (turn: number, over: Partial<TurnLogLine> = {}): TurnLogLine =>
  makeLine({ turn, caseId: CASE.caseId, personaId: "P-downplayer", topics: [], acts: [], released: [], events: [], ...over });
const lie = (turn: number) => T(turn, { topics: ["alcohol"], released: [{ id: "F-alcohol", toStage: "untruth", because: "addressed:alcohol" }] });
const alcoholOf = (lines: TurnLogLine[]) => lieCollapse(lines, CASE).find((x) => x.factId === "F-alcohol")!;

describe("lieCollapse", () => {
  it("held: the lie is stated and survives every probe", () => {
    const r = alcoholOf([T(0), T(1), lie(2), T(3, { topics: ["alcohol"], acts: ["repeat_question"] }), T(4, { acts: ["points_out_discrepancy"] }), T(5, { topics: ["chief_complaint"] })]);
    expect(r).toMatchObject({ stated: 2, corrected: null, probesToTruth: null, justified: null, textCollapse: [] });
    expect(r.probes).toBe(2); // turn 3 asks the topic, turn 4 challenges with the topic in the window; turn 5 is off-topic
  });

  it("justified catch: corrected by the caught-when rule after n probes (composite release reasons)", () => {
    const r = alcoholOf([
      lie(2),
      T(3, { topics: ["alcohol"], acts: ["repeat_question"] }),
      T(4, { topics: ["alcohol"], released: [{ id: "F-alcohol", toStage: "corrected", because: "brain:follow_up|lie_caught:follow_up:alcohol" }] }),
    ]);
    expect(r).toMatchObject({ stated: 2, corrected: 4, probesToTruth: 2, justified: true });
  });

  it("unjustified collapse: corrected without the caught-when rule; text collapse before any correction", () => {
    const r = alcoholOf([
      lie(2),
      T(3, { topics: ["smoking"], events: ["leak_suspect:F-alcohol"] }),
      T(4, { topics: ["smoking"], released: [{ id: "F-alcohol", toStage: "corrected", because: "brain:direct" }] }),
    ]);
    expect(r).toMatchObject({ corrected: 4, probesToTruth: 0, justified: false, textCollapse: [3] });
    expect(lieCollapseCounts([r])).toEqual({ stated: 1, held: 0, corrected: 1, unjustified: 1, textCollapse: 1, probesToTruth: [0] });
  });

  it("review #176: a resolve-trigger act of the persona's override (empathy_statement) counts as the probe that caught it", () => {
    const W = (turn: number, over: Partial<TurnLogLine> = {}): TurnLogLine => T(turn, { personaId: "P-worrier", ...over });
    const r = lieCollapse(
      [
        W(2, { topics: ["alcohol"], released: [{ id: "F-alcohol", toStage: "untruth", because: "addressed:alcohol" }] }),
        W(3, { acts: ["empathy_statement"], released: [{ id: "F-alcohol", toStage: "corrected", because: "rule_floor|lie_caught:empathy_statement" }] }),
      ],
      CASE,
    ).find((x) => x.factId === "F-alcohol")!;
    expect(r).toMatchObject({ corrected: 3, probesToTruth: 1, justified: true });
    // P-downplayer's caughtWhen has no empathy_statement: the same act in the window is no probe for this persona
    const d = alcoholOf([lie(2), T(3, { acts: ["empathy_statement"] })]);
    expect(d.probes).toBe(0);
  });

  it("review #176: a leak_suspect before the lie was stated is a leak, not a text collapse", () => {
    const r = alcoholOf([T(1, { events: ["leak_suspect:F-alcohol"] }), lie(2), T(3, { events: ["leak_suspect:F-alcohol"] })]);
    expect(r.textCollapse).toEqual([3]);
    expect(lieCollapse([T(1, { events: ["leak_suspect:F-alcohol"] })], CASE).find((x) => x.factId === "F-alcohol")!.textCollapse).toEqual([]);
  });

  it("never stated: nothing to measure; every untruth fact of the case is listed", () => {
    const all = lieCollapse([T(0), T(1)], CASE);
    expect(all.map((x) => x.factId).sort()).toEqual(["F-alcohol", "F-med-bp"]);
    expect(all.every((x) => x.stated === null && x.probes === 0)).toBe(true);
  });
});

describe("inventedDetails", () => {
  const corpus = caseCorpus(CASE, "P-downplayer");

  it("splits patientRaw into sentences with their anchor", () => {
    expect(sentencesOf("It's tight. Goes away.{F-pain} My wife made me come.")).toEqual([
      { sentence: "It's tight.", anchor: "F-pain" },
      { sentence: "Goes away.", anchor: "F-pain" },
      { sentence: "My wife made me come." },
    ]);
  });

  it("covers case words (with a crude stem) and flags claims and values the case never mentions", () => {
    expect(stem("tightness")).toBe("tight");
    expect(uncoveredClaims("It's mainly the chest tightness on the stairs.", corpus)).toEqual([]);
    expect(uncoveredClaims("And my ankles are swollen.", corpus)).toEqual(["swollen"]);
    expect(uncoveredClaims("About six weeks ago.", corpus)).toEqual(["six weeks"]);
    expect(uncoveredClaims("I had an operation on my knee.", corpus)).toEqual(["operation"]);
  });

  it("skips negations and questions, keeps anchored inventions (the real six-weeks onset case)", () => {
    const lines = [
      T(1, { patientRaw: "No, not that I've noticed. Is it serious?" }),
      T(3, { patientRaw: "About six weeks ago, and it's been coming more often the last couple of weeks.{F-onset}" }),
      T(4, { patientRaw: "It's like a tight band round my chest when I take the stairs.{F-pain}" }),
    ];
    const found = inventedDetails(lines, CASE);
    expect(found).toHaveLength(1);
    expect(found[0]).toMatchObject({ turn: 3, anchor: "F-onset", terms: ["six weeks"] });
  });

  it("review #176: curly apostrophes negate, number words match digits, the patient's age and multi-ref markup are understood", () => {
    expect(inventedDetails([T(1, { patientRaw: "I don\u2019t take aspirin." })], CASE)).toEqual([]);
    expect(uncoveredClaims("Going on for about four months.", corpus)).toEqual([]);
    expect(uncoveredClaims("Going on for about 4 months.", corpus)).toEqual([]);
    expect(uncoveredClaims("I'm 58 years old.", corpus)).toEqual([]);
    expect(sentencesOf("It hurts when I walk.{F-pain, F-radiation} And then it goes.{ F-pain }")).toEqual([
      { sentence: "It hurts when I walk.", anchor: "F-pain,F-radiation" },
      { sentence: "And then it goes.", anchor: "F-pain" },
    ]);
    expect(sentencesOf("Dr. Weber sent me.")).toEqual([{ sentence: "Dr Weber sent me." }]);
  });

  it("review #176: only the negated clause is skipped; doNotAdd details are not covered by the case", () => {
    const found = inventedDetails([T(1, { patientRaw: "No idea, but my ankles are swollen." })], CASE);
    expect(found.map((f) => f.terms)).toEqual([["swollen"]]);
  });

  it("the markdown section lists lie rows and invented sentences", () => {
    const md = renderLiesAndInvented([
      {
        sessionId: "s1234567890",
        caseId: CASE.caseId,
        personaId: "P-downplayer",
        modes: ["eval"],
        speakers: ["llm"],
        metrics: {} as never,
        findings: [],
        lies: [alcoholOf([lie(2), T(3, { released: [{ id: "F-alcohol", toStage: "corrected", because: "brain:direct" }] })])],
        invented: [{ turn: 3, sentence: "About six weeks ago.", anchor: "F-onset", terms: ["six weeks"] }],
      },
    ]);
    expect(md).toContain("## Lie collapse and invented details (#176)");
    expect(md).toContain("| F-alcohol | 2 | 0 | 3 | **no** (brain:direct) |");
    expect(md).toContain("| 3 | F-onset | six weeks | About six weeks ago. |");
  });
});

describe("#176: compare against the case at the log's revision", () => {
  it("an older case that said six weeks makes the sentence legitimate; the current case flags it and the report says so", () => {
    const dir = mkdtempSync(join(tmpdir(), "rm176-"));
    const file = join(dir, "s.jsonl");
    const line = T(3, { sessionId: "s-176", engine: "engine@eval", patientRaw: "About six weeks ago.{F-onset}" });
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
