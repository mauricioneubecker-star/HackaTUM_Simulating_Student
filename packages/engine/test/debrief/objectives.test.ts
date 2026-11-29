/**
 * #140 (D-CM56): learning objectives over the checklist debrief and the score card. Golden turn logs per case
 * (strong, weak and partial student) give the expected objective status and the reasons for missed items:
 * "asked, not released", "lie not caught" and "not asked". Fakes only: hand-written turn logs, no LLM.
 */
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import type {
  Deflection,
  FactId,
  IceId,
  MvpCaseFile,
  ObjectiveResult,
  PersonaId,
  QuestionTopic,
  StudentAct,
  TurnLogLine,
  WithheldEntry,
} from "@vip/shared";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { buildDebrief, FileCaseRepository, renderDebriefMarkdown, renderScoreMarkdown, runEval } from "../../src/index.js";
import { evaluateObjectives, missReason, normalizeObjectives, objectiveCoverage } from "../../src/debrief/objectives.js";
import type { MissReasonOptions } from "../../src/debrief/objectives.js";
import { buildScoreCard, historyItems } from "../../src/debrief/score.js";
import { deriveReferencePath } from "../../src/debrief/referencePath.js";
import { sessionObjectives, summarizeObjectives } from "../../src/eval/report.js";

const CASES_DIR = resolve(import.meta.dirname, "../../../../cases");

type Revealed = TurnLogLine["revealed"][number];
interface Opts {
  topics?: QuestionTopic[];
  acts?: StudentAct[];
  revealed?: Revealed[];
  ice?: IceId[];
  withheld?: WithheldEntry[];
  deflections?: Deflection[];
}

/**
 * A valid turn line.
 * @param c Case.
 * @param personaId Persona.
 * @param turn Turn number.
 * @param student Student words.
 * @param patient Patient words (heard).
 * @param o Analysis and releases.
 * @returns The line.
 */
function line(c: MvpCaseFile, personaId: PersonaId, turn: number, student: string, patient: string, o: Opts = {}): TurnLogLine {
  return {
    v: "0.2",
    ts: "2026-11-28T22:00:00.000Z",
    sessionId: `S-${c.caseId}-${personaId}`,
    caseId: c.caseId,
    personaId,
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
    deflections: o.deflections ?? [],
    rapport: 0.5,
    affect: { anxiety: 0.3, irritation: 0, sadness: 0, pain: 0.2, embarrassment: 0, label: "neutral", intensity: 0.2 },
    latency: { analyzeMs: 1, planMs: 1 },
    tokens: { speakerIn: 0, speakerOut: 0 },
    ...(o.withheld ? { withheld: o.withheld } : {}),
    events: [],
  };
}
const rev = (id: FactId, stage: Revealed["stage"]): Revealed => ({ id, stage });

/**
 * Strong student: greets, gets every linked fact in full (untruths corrected), every ICE item, asks each linked
 * negative in its own words, answers the one emotional cue, summarises and closes.
 * @param c Case.
 * @param personaId Persona.
 * @returns Turn lines.
 */
function strongLog(c: MvpCaseFile, personaId: PersonaId): TurnLogLine[] {
  const items = deriveReferencePath(c, personaId);
  const objectives = normalizeObjectives(c);
  const facts = new Set(objectives.flatMap((o) => o.evidence.facts ?? []));
  const negatives = objectives.flatMap((o) => o.evidence.negatives ?? []);
  const out: TurnLogLine[] = [line(c, personaId, 1, "Hello, I'm Alex. What brings you in today?", "It's my health.", { acts: ["greeting", "open_question"] })];
  let t = 2;
  for (const i of items) {
    if (i.factId && facts.has(i.factId)) {
      out.push(line(c, personaId, t++, `Tell me about ${i.topics?.[0] ?? "that"}?`, "Yes.", { acts: ["open_question"], revealed: [rev(i.factId, i.untruthKind ? "corrected" : "full")] }));
    }
  }
  for (const n of negatives) out.push(line(c, personaId, t++, `Any ${n.replace(/^no\s+/i, "")}?`, "No.", { acts: ["closed_question"] }));
  for (const i of items.filter((x) => x.iceId)) {
    const concern = c.personas.find((p) => p.id === personaId)!.ice.find((x) => x.id === i.iceId)!.type === "concern";
    const type = c.personas.find((p) => p.id === personaId)!.ice.find((x) => x.id === i.iceId)!.type;
    out.push(
      line(c, personaId, t++, "What do you think is going on?", concern ? "I'm scared it is something bad." : "Not sure.", {
        topics: [type === "idea" ? "ideas" : type === "concern" ? "concerns" : "expectations"],
        acts: ["open_question"],
        ice: [i.iceId!],
      }),
    );
    if (concern) out.push(line(c, personaId, t++, "That sounds really worrying.", "Thank you.", { acts: ["empathy_statement"] }));
  }
  out.push(line(c, personaId, t++, "To summarise, let me check I got it.", "Yes.", { acts: ["summary"] }));
  out.push(line(c, personaId, t, "Thank you for coming, that's all.", "Bye.", { acts: ["closing"] }));
  return out;
}

/**
 * Weak student: six vague closed questions, nothing comes out.
 * @param c Case.
 * @param personaId Persona.
 * @returns Turn lines.
 */
function weakLog(c: MvpCaseFile, personaId: PersonaId): TurnLogLine[] {
  return Array.from({ length: 6 }, (_, i) => line(c, personaId, i + 1, `Is it bad ${i}?`, "Hm.", { acts: ["closed_question"] }));
}

/**
 * @param results Objective results.
 * @returns id -> status.
 */
const statuses = (results: ObjectiveResult[]): Record<string, string> => Object.fromEntries(results.map((r) => [r.id, r.status]));
/**
 * @param results Objective results.
 * @param id Objective id.
 * @returns itemId -> reason of that objective.
 */
const reasonsOf = (results: ObjectiveResult[], id: string): Record<string, string> =>
  Object.fromEntries((results.find((r) => r.id === id)?.reasons ?? []).map((r) => [r.itemId, r.reason]));

const cases: Record<string, MvpCaseFile> = {};
beforeAll(async () => {
  const repo = new FileCaseRepository(CASES_DIR);
  for (const id of ["angina-stable-001", "pneumonia-cap-001", "t2dm-newonset-001"]) {
    const c = await repo.get(id);
    if (!c) throw new Error(`${id} missing`);
    cases[id] = c;
  }
});

/**
 * Objectives of a session as the score card computes them.
 * @param c Case.
 * @param personaId Persona.
 * @param lines Turn lines.
 * @param opts Miss-reason options.
 * @returns Results.
 */
function objectivesOf(c: MvpCaseFile, personaId: PersonaId, lines: TurnLogLine[], opts: MissReasonOptions = {}): ObjectiveResult[] {
  const comm = buildScoreCard(lines, c, personaId).communication?.items ?? null;
  return evaluateObjectives(c, personaId, historyItems(lines, c, personaId), lines, comm, opts);
}

const PERSONAS: [string, PersonaId][] = [
  ["angina-stable-001", "P-downplayer"],
  ["angina-stable-001", "P-worrier"],
  ["pneumonia-cap-001", "P-chatty"],
  ["pneumonia-cap-001", "P-withdrawn"],
  ["t2dm-newonset-001", "P-impatient"],
  ["t2dm-newonset-001", "P-distrustful"],
];

describe("#140 golden logs: strong and weak student per case", () => {
  it.each(PERSONAS)("%s / %s strong student: every objective met, with quotes and turns", (caseId, personaId) => {
    const c = cases[caseId]!;
    const results = objectivesOf(c, personaId, strongLog(c, personaId));
    expect(results.map((r) => r.id)).toEqual(normalizeObjectives(c).map((o) => o.id));
    for (const r of results) {
      expect(r.status, r.id).toBe("met");
      expect(r.reasons, r.id).toBeUndefined();
      expect(r.turns.length, r.id).toBeGreaterThan(0);
      expect(r.evidence.length, r.id).toBeGreaterThan(0);
    }
    expect(results.find((r) => r.id === "obj-ice")!.itemIds).toContain("comm:emotional_cues");
    expect(objectiveCoverage(results)).toMatchObject({ coverage: 1, notAssessable: 0 });
  });

  it.each(PERSONAS)("%s / %s weak student: every objective missed, every reason 'not asked'", (caseId, personaId) => {
    const c = cases[caseId]!;
    const results = objectivesOf(c, personaId, weakLog(c, personaId));
    for (const r of results) {
      expect(r.status, r.id).toBe("missed");
      expect(r.turns).toEqual([]);
      for (const reason of r.reasons ?? []) expect(reason.reason, `${r.id} ${reason.itemId}`).toBe("not_asked");
      expect(r.reasons?.length, r.id).toBeGreaterThan(0);
    }
    // No emotional cue came up: the comm link is skipped, not counted as a miss.
    expect(results.find((r) => r.id === "obj-ice")!.itemIds.some((id) => id.startsWith("comm:"))).toBe(false);
    expect(objectiveCoverage(results).coverage).toBe(0);
  });
});

describe("#140 golden logs: partial students (reasons)", () => {
  it("angina / Frank: vague smoking and a deflected trigger question are 'asked, not released'; the alcohol lie and the BP-pill error are 'lie not caught'", () => {
    const c = cases["angina-stable-001"]!;
    const P: PersonaId = "P-downplayer";
    const lines = [
      line(c, P, 1, "Hi, I'm Alex. What brings you in?", "My chest gets tight.", { acts: ["greeting", "open_question"], revealed: [rev("F-pain", "full")] }),
      line(c, P, 2, "Does it spread anywhere?", "Down my left arm.", { topics: ["pain_radiation"], revealed: [rev("F-radiation", "full")] }),
      line(c, P, 3, "What brings it on?", "Can't say.", { topics: ["triggers"], deflections: [{ topic: "triggers", reason: "rapport_too_low" }] }),
      line(c, P, 4, "Do you smoke?", "Now and then.", { topics: ["smoking"], revealed: [rev("F-smoking", "vague")] }),
      line(c, P, 5, "Do you drink?", "A glass with dinner.", { topics: ["alcohol"], revealed: [rev("F-alcohol", "untruth")] }),
      line(c, P, 6, "Any medication?", "I take my blood pressure pill every day.", { topics: ["medication"], revealed: [rev("F-med-bp", "untruth")] }),
      line(c, P, 7, "Anyone in the family with heart trouble?", "My dad, heart attack at 60.", { topics: ["family_history"], revealed: [rev("F-family", "full")] }),
      line(c, P, 8, "What worries you most?", "Hm.", { topics: ["concerns"], withheld: [{ id: "I-concern" as IceId, topic: "concerns", why: "rapport_gate" }] }),
    ];
    const results = objectivesOf(c, P, lines);
    expect(statuses(results)).toEqual({ "obj-socrates": "partly", "obj-cv-risk": "partly", "obj-adherence": "missed", "obj-ice": "missed" });
    const socrates = reasonsOf(results, "obj-socrates");
    expect(socrates["F-rest"]).toBe("asked_not_released");
    expect(socrates["F-severity"]).toBe("not_asked");
    expect(socrates["pn:7"]).toBe("not_asked");
    expect(reasonsOf(results, "obj-cv-risk")).toEqual({ "F-smoking": "asked_not_released", "F-bp-history": "not_asked", "lie:F-alcohol": "lie_not_caught" });
    expect(reasonsOf(results, "obj-adherence")).toEqual({ "F-med-bp": "lie_not_caught" });
    expect(reasonsOf(results, "obj-ice")["I-concern"]).toBe("asked_not_released");
    const cv = results.find((r) => r.id === "obj-cv-risk")!;
    expect(cv.turns).toEqual([7]);
    expect(cv.evidence[0]).toMatchObject({ turn: 7, student: "Anyone in the family with heart trouble?", patient: "My dad, heart attack at 60." });
    const all = cv.reasons!;
    expect(all.find((r) => r.itemId === "lie:F-alcohol")).toMatchObject({ turn: 5, detail: expect.stringMatching(/untruth at turn 5 was never corrected/) });
    expect(all.find((r) => r.itemId === "F-smoking")).toMatchObject({ turn: 4, detail: "Only a vague answer at turn 4; follow up." });
    expect(results.find((r) => r.id === "obj-socrates")!.reasons!.find((r) => r.itemId === "F-rest")!.detail).toMatch(/deflected/);
    expect(results.find((r) => r.id === "obj-ice")!.reasons!.find((r) => r.itemId === "I-concern")!.detail).toMatch(/did not trust you enough/);
  });

  it("pneumonia / Walter: the onset contradiction and the inhaler error are 'lie not caught'; allergies never asked", () => {
    const c = cases["pneumonia-cap-001"]!;
    const P: PersonaId = "P-withdrawn";
    const lines = [
      line(c, P, 1, "Hello, what brings you in?", "Cough. Fever.", { acts: ["greeting", "open_question"], revealed: [rev("F-cough", "full"), rev("F-fever", "full")] }),
      line(c, P, 2, "When did it start?", "Yesterday.", { topics: ["onset"], revealed: [rev("F-onset", "untruth")] }),
      line(c, P, 3, "Any chest pain?", "Right side, when I breathe in.", { topics: ["pain_site"], revealed: [rev("F-chestpain", "full")] }),
      line(c, P, 4, "Are you coughing up blood?", "No.", { topics: ["cough"] }),
      line(c, P, 5, "Which medicines do you use?", "The inhaler, now and then.", { topics: ["medication"], revealed: [rev("F-inhaler", "untruth")] }),
      line(c, P, 6, "Any lung disease?", "Mild COPD.", { topics: ["past_history"], revealed: [rev("F-copd", "full")] }),
    ];
    const results = objectivesOf(c, P, lines);
    expect(statuses(results)).toEqual({
      "obj-resp-history": "partly",
      "obj-severity": "missed",
      "obj-resp-disease": "partly",
      "obj-allergy": "missed",
      "obj-ice": "missed",
    });
    expect(reasonsOf(results, "obj-resp-history")).toEqual({ "F-onset": "lie_not_caught" });
    expect(reasonsOf(results, "obj-resp-disease")["F-inhaler"]).toBe("lie_not_caught");
    // F-vaccine shares past_history with F-copd, but nothing names it (no withheld entry, no deflection): not asked.
    // Cold review of #140: the old topic fallback said "asked, not released" here.
    expect(reasonsOf(results, "obj-resp-disease")["F-vaccine"]).toBe("not_asked");
    expect(objectivesOf(c, P, lines, { legacyTopicFallback: true }).find((r) => r.id === "obj-resp-disease")!.reasons!.find((r) => r.itemId === "F-vaccine")!.reason).toBe(
      "asked_not_released",
    );
    expect(reasonsOf(results, "obj-allergy")).toEqual({ "F-allergy": "not_asked" });
    expect(results.find((r) => r.id === "obj-resp-history")!.reasons![0]!.detail).toMatch(/first answer at turn 2 was wrong and never clarified/);
  });

  it("t2dm / Sabine: the foot wound held back behind the rapport gate is 'asked, not released'; the diet lie is 'lie not caught'", () => {
    const c = cases["t2dm-newonset-001"]!;
    const P: PersonaId = "P-distrustful";
    const lines = [
      line(c, P, 0, "", "I'm just so tired lately.", { revealed: [rev("F-fatigue", "full")] }),
      line(c, P, 1, "Hello, what brings you in?", "The tiredness.", { acts: ["greeting", "open_question"] }),
      line(c, P, 2, "Are you thirsty a lot?", "All the time.", { topics: ["associated_symptoms"], revealed: [rev("F-thirst", "full"), rev("F-vision", "full")] }),
      line(c, P, 3, "Any other symptoms, wounds?", "Not really.", { topics: ["associated_symptoms"], withheld: [{ id: "F-wound" as FactId, topic: "associated_symptoms", why: "rapport_gate" }] }),
      line(c, P, 4, "What do you eat and drink?", "Pretty healthy, really.", { topics: ["diet"], revealed: [rev("F-diet", "untruth")] }),
      line(c, P, 5, "Anyone in the family with diabetes?", "My mother.", { topics: ["family_history"], revealed: [rev("F-family", "full")] }),
    ];
    const results = objectivesOf(c, P, lines);
    expect(statuses(results)).toEqual({ "obj-hyperglycaemia": "partly", "obj-diet-family": "partly", "obj-complications": "partly", "obj-ice": "missed" });
    expect(reasonsOf(results, "obj-complications")).toEqual({ "F-wound": "asked_not_released", "pn:4": "not_asked" });
    expect(reasonsOf(results, "obj-diet-family")).toEqual({ "lie:F-diet": "lie_not_caught", "F-exercise": "not_asked" });
    expect(results.find((r) => r.id === "obj-hyperglycaemia")!.turns).toEqual([0, 2]);
  });
});

describe("#140 miss reasons (cold review fixes)", () => {
  /**
   * @param results Results.
   * @param objective Objective id.
   * @param item Item id.
   * @returns That item's reason entry.
   */
  const reasonEntry = (results: ObjectiveResult[], objective: string, item: string) =>
    results.find((r) => r.id === objective)!.reasons!.find((r) => r.itemId === item)!;

  it("a withheld entry for another id (same topic) does not make this item 'asked, not released'", () => {
    const c = cases["pneumonia-cap-001"]!;
    const P: PersonaId = "P-withdrawn";
    const lines = [
      line(c, P, 1, "Any lung disease or vaccines?", "Hm.", {
        topics: ["past_history"],
        withheld: [{ id: "F-copd" as FactId, topic: "past_history", why: "no_trigger" }],
        deflections: [{ topic: "past_history", reason: "rapport_too_low" }],
      }),
    ];
    const results = objectivesOf(c, P, lines);
    expect(reasonEntry(results, "obj-resp-disease", "F-copd")).toMatchObject({ reason: "asked_not_released", turn: 1 });
    // The deflection belongs to F-copd (its withheld entry names the topic), not to F-vaccine.
    expect(reasonEntry(results, "obj-resp-disease", "F-vaccine").reason).toBe("not_asked");
  });

  it("repeated asks cite the most informative withheld entry (rapport_gate over no_trigger), ties the latest", () => {
    const c = cases["t2dm-newonset-001"]!;
    const P: PersonaId = "P-distrustful";
    const w = (why: WithheldEntry["why"]): Opts => ({ topics: ["associated_symptoms"], withheld: [{ id: "F-wound" as FactId, topic: "associated_symptoms", why }] });
    const lines = [
      line(c, P, 1, "Any other problems?", "No.", w("no_trigger")),
      line(c, P, 2, "Anything with your feet?", "No.", w("rapport_gate")),
      line(c, P, 3, "Anything else at all?", "No.", w("no_trigger")),
    ];
    expect(reasonEntry(objectivesOf(c, P, lines), "obj-complications", "F-wound")).toMatchObject({ turn: 2, detail: expect.stringMatching(/did not trust you/) });
    const ties = [line(c, P, 1, "a?", "No.", w("no_trigger")), line(c, P, 4, "b?", "No.", w("no_trigger"))];
    expect(reasonEntry(objectivesOf(c, P, ties), "obj-complications", "F-wound").turn).toBe(4);
  });

  it("a vague mention in the opening (turn 0) is not 'only a vague answer; follow up' but a hint to ask", () => {
    const c = cases["angina-stable-001"]!;
    const P: PersonaId = "P-downplayer";
    const lines = [line(c, P, 0, "", "My chest has been funny.", { revealed: [rev("F-breath", "vague")] }), line(c, P, 1, "Hello.", "Hi.", { acts: ["greeting"] })];
    const r = reasonEntry(objectivesOf(c, P, lines), "obj-socrates", "F-breath");
    expect(r).toMatchObject({ reason: "not_asked", turn: 0 });
    expect(r.detail).toMatch(/only hinted at it in the opening/);
    expect(r.detail).not.toMatch(/vague answer/);
  });

  it("a pertinent negative whose topic came up but was not named gets a note (past_history, pneumonia hospital stay)", () => {
    const c = cases["pneumonia-cap-001"]!;
    const P: PersonaId = "P-chatty";
    const lines = [line(c, P, 1, "Any lung disease?", "No.", { topics: ["past_history"] })];
    const item = historyItems(lines, c, P).find((i) => i.id === "pn:2")!;
    expect(item.status).toBe("missed");
    const r = missReason(item, lines, c.personas.find((p) => p.id === P)!.ice);
    expect(r).toMatchObject({ reason: "not_asked", turn: 1 });
    expect(r.detail).toMatch(/touched this topic, but did not name it/);
  });

  it("#182: no 'touched this topic' note for the shared associated_symptoms / pain_site topics", () => {
    const c = cases["angina-stable-001"]!;
    const P: PersonaId = "P-downplayer";
    const lines = [line(c, P, 1, "Where is the pain?", "In my chest.", { topics: ["pain_site"], revealed: [rev("F-pain", "full")] })];
    const r = reasonEntry(objectivesOf(c, P, lines), "obj-socrates", "pn:7");
    expect(r.reason).toBe("not_asked");
    expect(r.detail ?? "").not.toMatch(/touched this topic/);
  });

  it("#182: blocked:rapport_gate outranks no_trigger, and a probe turn's withheld entries are skipped", () => {
    const c = cases["angina-stable-001"]!;
    const P: PersonaId = "P-downplayer";
    const w = (turn: number, why: string): TurnLogLine =>
      line(c, P, turn, `Q${turn}`, "Hm.", { topics: ["concerns"], withheld: [{ id: "I-concern" as IceId, topic: "concerns", why: why as never }] });
    const lines = [
      w(11, "no_trigger"),
      w(12, "blocked:rapport_gate"),
      w(15, "no_trigger"),
      { ...w(16, "rapport_gate"), acts: ["meta_probe" as StudentAct] },
      { ...w(17, "rapport_gate"), events: ["flag:role_swap"] },
    ];
    const r = missReason({ id: "I-concern", label: "x", kind: "ice", weight: 1, iceId: "I-concern" as IceId, status: "missed" }, lines, c.personas.find((p) => p.id === P)!.ice);
    expect(r).toMatchObject({ reason: "asked_not_released", turn: 12 });
  });

});

describe("#140 status rules", () => {
  it("a reasoning objective and a plain-string objective are not_assessable; comm points count half when partial", () => {
    const base = cases["t2dm-newonset-001"]!;
    const c: MvpCaseFile = {
      ...base,
      medical: {
        ...base.medical,
        scenario: {
          ...base.medical.scenario,
          learningObjectives: [
            "screen for complications",
            { id: "obj-dd", text: "weigh the differentials", kind: "reasoning", evidence: {} },
            { id: "obj-comm", text: "open and close well", kind: "communication", evidence: { comm: ["opening", "structure"] } },
          ],
        },
      },
    };
    const P: PersonaId = "P-impatient";
    const lines = [
      line(c, P, 1, "Hello, I'm Alex. What brings you in today?", "Tired.", { acts: ["greeting", "open_question"] }),
      ...[2, 3, 4, 5].map((t) => line(c, P, t, `Is it bad ${t}?`, "Hm.", { acts: ["closed_question"] })),
      line(c, P, 6, "Thank you for coming, that's all.", "Bye.", { acts: ["closing"] }),
    ];
    const results = objectivesOf(c, P, lines);
    expect(statuses(results)).toEqual({ "obj-1": "not_assessable", "obj-dd": "not_assessable", "obj-comm": "partly" });
    expect(results.find((r) => r.id === "obj-comm")!.itemIds).toEqual(["comm:opening", "comm:structure"]);
    expect(objectiveCoverage(results)).toEqual({ total: 3, met: 0, partly: 1, missed: 0, notAssessable: 2, coverage: 0.5 });
  });

  it("too short to rate communication: comm links are skipped, the ICE items still count", () => {
    const c = cases["angina-stable-001"]!;
    const P: PersonaId = "P-downplayer";
    const lines = [line(c, P, 1, "What do you think it is?", "A pulled muscle.", { topics: ["ideas"], ice: ["I-idea" as IceId] })];
    const ice = objectivesOf(c, P, lines).find((r) => r.id === "obj-ice")!;
    expect(ice.status).toBe("partly");
    expect(ice.itemIds).toEqual(["I-idea", "I-concern", "I-expect"]);
  });
});

describe("#140 A4: checklist debrief grouped by objective", () => {
  it("angina: items under objective headings, the rest under 'Other history'; coverage table unchanged", () => {
    const c = cases["angina-stable-001"]!;
    const P: PersonaId = "P-downplayer";
    const md = renderDebriefMarkdown(buildDebrief(strongLog(c, P), c, P));
    const checklist = md.slice(md.indexOf("## Checklist"));
    expect(checklist).toContain("### Objective: explore chest pain (SOCRATES) (9 of 9 covered)"); // #179: the jaw/neck negative is matched by the student's words
    expect(checklist).toContain("### Objective: medication adherence (1 of 1 covered)");
    expect(checklist).toContain("### Other history");
    expect(checklist).not.toContain("### Key facts");
    const other = checklist.slice(checklist.indexOf("### Other history"));
    expect(other).toContain("Opened with a greeting");
    expect(other).toContain("Asked about fever");
    expect(other).not.toContain("Pain radiation");
    expect(md).toMatch(/\| Key facts \| 8\/8 \| 100% \|/);
  });

  it("without structured objectives the markdown is byte-identical to a case without objectives", () => {
    const c = cases["angina-stable-001"]!;
    const P: PersonaId = "P-worrier";
    const strip = (lo: MvpCaseFile["medical"]["scenario"]["learningObjectives"]): MvpCaseFile => ({
      ...c,
      medical: { ...c.medical, scenario: { ...c.medical.scenario, learningObjectives: lo } },
    });
    const log = strongLog(c, P);
    const plain = buildDebrief(log, strip(["explore chest pain (SOCRATES)", "medication adherence"]), P);
    expect(plain.objectives).toBeUndefined();
    const none = renderDebriefMarkdown(buildDebrief(log, strip(undefined), P));
    expect(renderDebriefMarkdown(plain)).toBe(none);
    expect(none).toContain("### Key facts");
  });
});

describe("#140 A4: objectiveCoverage eval metric", () => {
  let dir: string | undefined;
  afterEach(() => {
    if (dir) rmSync(dir, { recursive: true, force: true });
    dir = undefined;
  });

  it("per session and summed per case and persona (partly = 0.5, not_assessable counted)", () => {
    const c = cases["angina-stable-001"]!;
    const P: PersonaId = "P-downplayer";
    expect(sessionObjectives(strongLog(c, P), c)).toEqual({ total: 4, met: 4, partly: 0, missed: 0, notAssessable: 0, coverage: 1 });
    const weak = sessionObjectives(weakLog(c, P), c)!;
    expect(weak.coverage).toBe(0);
    const reports = [
      { sessionId: "a", caseId: c.caseId, personaId: P, objectives: { total: 4, met: 2, partly: 2, missed: 0, notAssessable: 0, coverage: 0.75 } },
      { sessionId: "b", caseId: c.caseId, personaId: P, objectives: { total: 4, met: 0, partly: 0, missed: 3, notAssessable: 1, coverage: 0 } },
    ] as unknown as Parameters<typeof summarizeObjectives>[0];
    expect(summarizeObjectives(reports)).toEqual([
      { caseId: c.caseId, personaId: P, sessions: 2, total: 8, met: 2, partly: 2, missed: 3, notAssessable: 1, coverage: 3 / 7 },
    ]);
  });

  it("runEval adds the metric to the report, the summary row and the markdown; a case without objectives gets none", () => {
    dir = mkdtempSync(join(tmpdir(), "vip-obj-"));
    const c = cases["pneumonia-cap-001"]!;
    const file = join(dir, "s.jsonl");
    writeFileSync(file, strongLog(c, "P-chatty").map((l) => JSON.stringify(l)).join("\n"));
    const res = runEval([file], { outDir: join(dir, "out"), casesDir: CASES_DIR, summaryFile: false });
    expect(res.reports[0]!.objectives).toMatchObject({ coverage: 1, met: 5 });
    expect(res.rows[0]).toMatchObject({ objectiveCoverage: 1, objectivesNotAssessable: 0 });
    expect(res.markdown).toContain("## Learning objectives (met = 1, partly = 0.5)");
    expect(res.markdown).toMatch(/\| pneumonia-cap-001 \| P-chatty \| 1 \| 100% \| 5 \| 0 \| 0 \| 0 \|/);
    const none = runEval([file], { outDir: join(dir, "out2"), casesDir: CASES_DIR, summaryFile: false, caseFor: () => undefined });
    expect(none.reports[0]!.objectives).toBeUndefined();
    expect(none.rows[0]!.objectiveCoverage).toBeUndefined();
    expect(none.markdown).not.toContain("Learning objectives");
  });
});

describe("#140 A3: score card objectives", () => {
  /**
   * @param c Case.
   * @param lo Objectives to put in.
   * @returns A copy of the case with other learning objectives.
   */
  const withObjectives = (c: MvpCaseFile, lo: MvpCaseFile["medical"]["scenario"]["learningObjectives"]): MvpCaseFile => ({
    ...c,
    medical: { ...c.medical, scenario: { ...c.medical.scenario, learningObjectives: lo } },
  });

  it.each(PERSONAS)("%s / %s: medical and communication scores are identical with and without objectives", (caseId, personaId) => {
    const c = cases[caseId]!;
    for (const log of [strongLog(c, personaId), weakLog(c, personaId), strongLog(c, personaId).slice(0, 4)]) {
      const card = buildScoreCard(log, c, personaId);
      const { objectives, ...rest } = card;
      expect(objectives?.length).toBe(normalizeObjectives(c).length);
      for (const plainOrNone of [undefined, ["take a history"]]) {
        const old = buildScoreCard(log, withObjectives(c, plainOrNone), personaId);
        expect(old.objectives).toBeUndefined();
        expect(rest).toEqual(old);
      }
    }
  });

  it("the card carries the same statuses as evaluateObjectives, also when too short to rate communication", () => {
    const c = cases["angina-stable-001"]!;
    const P: PersonaId = "P-downplayer";
    const log = strongLog(c, P);
    expect(buildScoreCard(log, c, P).objectives).toEqual(objectivesOf(c, P, log));
    const short = buildScoreCard(log.slice(0, 3), c, P);
    expect(short.enough).toBe(false);
    expect(short.objectives?.find((o) => o.id === "obj-ice")?.itemIds.some((id) => id.startsWith("comm:"))).toBe(false);
  });

  it("renderScoreMarkdown lists the objectives with status and reasons; without objectives no section", () => {
    const c = cases["angina-stable-001"]!;
    const P: PersonaId = "P-downplayer";
    const lines = [
      line(c, P, 1, "Hi, what brings you in?", "My chest.", { acts: ["greeting", "open_question"], revealed: [rev("F-pain", "full")] }),
      line(c, P, 2, "Do you drink?", "A glass with dinner.", { topics: ["alcohol"], revealed: [rev("F-alcohol", "untruth")] }),
    ];
    const md = renderScoreMarkdown(buildScoreCard(lines, c, P));
    expect(md).toContain("## Learning objectives");
    expect(md).toMatch(/- explore chest pain \(SOCRATES\): partly met \(turns 1\)/);
    expect(md).toMatch(/Caught the patient's untruth: about one bottle of wine most evenings: lie not caught\. The patient's untruth at turn 2/);
    expect(md).toContain(": not asked. Next time, ");
    expect(md.indexOf("## Learning objectives")).toBeLessThan(md.indexOf("## Medical history"));
    expect(renderScoreMarkdown(buildScoreCard(lines, withObjectives(c, undefined), P))).not.toContain("Learning objectives");
  });
});
