/** T-MN9 (#119): score card. Hand-written turn logs on angina-stable-001; calibration good vs poor student. */
import { resolve } from "node:path";
import type { FactId, IceId, MvpCaseFile, PersonaId, QuestionTopic, StudentAct, TurnLogLine } from "@vip/shared";
import { beforeAll, describe, expect, it } from "vitest";
import { buildScoreCard, FileCaseRepository, renderScoreMarkdown } from "../../src/index.js";
import { MIN_TURNS } from "../../src/debrief/score.js";

const CASES_DIR = resolve(import.meta.dirname, "../../../../cases");
const FRANK: PersonaId = "P-downplayer";

type Revealed = TurnLogLine["revealed"][number];
interface Opts {
  topics?: QuestionTopic[];
  acts?: StudentAct[];
  revealed?: Revealed[];
  ice?: IceId[];
}

/** @returns A valid TurnLogLine. */
function line(turn: number, student: string, patient: string, o: Opts = {}): TurnLogLine {
  return {
    v: "0.2",
    ts: "2026-11-28T10:00:00.000Z",
    sessionId: "S-score",
    caseId: "angina-stable-001",
    personaId: FRANK,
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

/** n filler closed-question turns starting at turn `from`. */
const filler = (from: number, n: number, acts: StudentAct[] = ["closed_question"]): TurnLogLine[] =>
  Array.from({ length: n }, (_, i) => line(from + i, `Question ${from + i}?`, "No.", { acts }));

let angina: MvpCaseFile;
beforeAll(async () => {
  const c = await new FileCaseRepository(CASES_DIR).get("angina-stable-001");
  if (!c) throw new Error("angina-stable-001 missing");
  angina = c;
});

const item = (lines: TurnLogLine[], id: string) =>
  buildScoreCard(lines, angina, FRANK).communication?.items.find((i) => i.id === id);

describe("enough conversation", () => {
  it("fewer than MIN_TURNS scored turns: no communication rating, but the history checklist is still there", () => {
    const card = buildScoreCard(filler(1, MIN_TURNS - 1), angina, FRANK);
    expect(card.enough).toBe(false);
    expect(card.medical).not.toBeNull();
    expect(card.communication).toBeNull();
    expect(card.message).toBe("Too short to rate the communication (4 of 5 questions).");
    const md = renderScoreMarkdown(card);
    expect(md).toContain("History taking: 0 of");
    expect(md).toContain("Communication: Too short to rate");
    expect(md).not.toContain("n/a");
  });

  it("unclear turns are left out of the count and denominators", () => {
    const lines = [...filler(1, 4), line(5, "mmm", "Pardon?", { acts: ["unclear"] })];
    expect(buildScoreCard(lines, angina, FRANK).enough).toBe(false);
    const six = [...filler(1, 5), line(6, "mmm", "Pardon?", { acts: ["unclear", "jargon"] })];
    const card = buildScoreCard(six, angina, FRANK);
    expect(card.scoredTurns).toBe(5);
    expect(item(six, "lay_language")?.points).toBe(2);
  });
});

describe("communication items", () => {
  it("opening: greeting in turn 1-2, open question in turn 1-3", () => {
    const a = [line(1, "Hello, I'm Alex.", "Hi.", { acts: ["greeting"] }), line(2, "What brings you in?", "Chest.", { acts: ["open_question"] }), ...filler(3, 4)];
    expect(item(a, "opening")?.points).toBe(2);
    const b = [...filler(1, 3), line(4, "Hello", "Hi.", { acts: ["greeting"] }), line(5, "Tell me more", "Ok.", { acts: ["open_question"] }), ...filler(6, 2)];
    const o = item(b, "opening");
    expect(o?.points).toBe(0);
    expect(o?.tip).toMatch(/Greet/);
  });

  it("question style: ratio thresholds and multi_question penalty", () => {
    const mk = (open: number, closed: number, multi = 0) => [
      ...Array.from({ length: open }, (_, i) => line(1 + i, "Tell me more", "Ok.", { acts: ["open_question"] })),
      ...Array.from({ length: closed }, (_, i) => line(1 + open + i, "Yes?", "No.", { acts: i < multi ? ["closed_question", "multi_question"] : ["closed_question"] })),
    ];
    expect(item(mk(3, 7), "question_style")?.points).toBe(2); // 0.3
    expect(item(mk(2, 8), "question_style")?.points).toBe(1); // 0.2
    expect(item(mk(1, 9), "question_style")?.points).toBe(0);
    const pen = item(mk(3, 7, 3), "question_style");
    expect(pen?.points).toBe(1);
    expect(pen?.tip).toMatch(/several questions/);
    expect(item(filler(1, 5, ["small_talk"]), "question_style")?.points).toBeNull();
  });

  it("emotional cues: null without cues (no free points)", () => {
    expect(item(filler(1, 6), "emotional_cues")?.points).toBeNull();
    const card = buildScoreCard(filler(1, 6), angina, FRANK);
    expect(card.communication?.score).not.toBeNull();
  });

  it("emotional cues: missed cue has both quotes and a tip; a cue at the last line is not counted", () => {
    const lines = [
      ...filler(1, 3),
      line(4, "Any pain?", "I'm scared it's my heart.", { acts: ["closed_question"] }),
      line(5, "Any fever?", "No.", { acts: ["closed_question"] }),
      line(6, "Cough?", "I'm so worried.", { acts: ["closed_question"] }),
    ];
    const it4 = item(lines, "emotional_cues");
    expect(it4?.points).toBe(0);
    expect(it4?.evidence).toHaveLength(1);
    expect(it4?.evidence[0]).toMatchObject({ turn: 4, patient: "I'm scared it's my heart.", student: "Any fever?" });
    expect(it4?.tip).toContain("turn 4");
  });

  it("emotional cues: ICE concern counts as a cue; empathy or reassurance answers it", () => {
    const concern = angina.personas.find((p) => p.id === FRANK)?.ice.find((i) => i.type === "concern");
    expect(concern).toBeDefined();
    const lines = [
      ...filler(1, 2),
      line(3, "Anything else?", "My dad died of it.", { ice: [concern!.id] }),
      line(4, "That sounds frightening.", "Yes.", { acts: ["empathy_statement"] }),
      line(5, "Any pain?", "I'm anxious.", {}),
      line(6, "We will look into it.", "Ok.", { acts: ["reassurance"] }),
    ];
    const e = item(lines, "emotional_cues");
    expect(e?.points).toBe(2);
    expect(e?.evidence.map((x) => x.note)).toEqual(["responded", "responded"]);
  });

  it("emotional cues: 1 of 2 answered gives 1 point", () => {
    const lines = [
      ...filler(1, 2),
      line(3, "x?", "I'm worried.", {}),
      line(4, "That sounds hard.", "Yes.", { acts: ["empathy_statement"] }),
      line(5, "y?", "I'm scared.", {}),
      line(6, "Any fever?", "No.", {}),
    ];
    expect(item(lines, "emotional_cues")?.points).toBe(1);
  });

  it("lay language: 0 / 1 / 2+ jargon turns", () => {
    expect(item(filler(1, 5), "lay_language")?.points).toBe(2);
    const one = [...filler(1, 4), line(5, "Any dyspnoea?", "Pardon?", { acts: ["jargon"] })];
    expect(item(one, "lay_language")?.points).toBe(1);
    expect(item(one, "lay_language")?.evidence[0]?.student).toBe("Any dyspnoea?");
    const two = [...filler(1, 3), line(4, "Dyspnoea?", "?", { acts: ["jargon"] }), line(5, "Syncope?", "?", { acts: ["jargon"] })];
    expect(item(two, "lay_language")?.points).toBe(0);
  });

  it("structure: summary and closing, one point each", () => {
    expect(item(filler(1, 5), "structure")?.points).toBe(0);
    const s = [...filler(1, 4), line(5, "So, to summarise", "Yes.", { acts: ["summary"] })];
    expect(item(s, "structure")?.points).toBe(1);
    const both = [...s, line(6, "Thank you, that's all.", "Bye.", { acts: ["closing"] })];
    expect(item(both, "structure")?.points).toBe(2);
  });

  it("score is round(100 * points / (2 * applicable items))", () => {
    const card = buildScoreCard(filler(1, 5), angina, FRANK);
    // opening 0, style 0 (closed only), cues null, lay 2, structure 0 -> 2 / 8
    expect(card.communication?.score).toBe(25);
  });

  it("rapportEnd is context only", () => {
    const lines = filler(1, 5);
    lines[4] = { ...lines[4]!, rapport: 0.8 };
    expect(buildScoreCard(lines, angina, FRANK).rapportEnd).toBe(0.8);
  });
});

describe("medical history score", () => {
  it("weighted coverage without opening and closing; missed key facts first", () => {
    const lines = [
      line(1, "Hello, what brings you in?", "A tight band.", { acts: ["greeting", "open_question"], revealed: [rev("F-pain", "full")] }),
      ...filler(2, 4),
      line(6, "Thank you, that's all.", "Bye.", { acts: ["closing"] }),
    ];
    const m = buildScoreCard(lines, angina, FRANK).medical!;
    expect(m.score).toBeGreaterThan(0);
    expect(m.score).toBeLessThan(30);
    expect(m.missed[0]?.kind).toBe("key_fact");
    expect(m.missed.some((i) => i.kind === "opening" || i.kind === "closing")).toBe(false);
    expect(m.covered.map((i) => i.id)).toEqual(["F-pain"]);
  });

  it("markdown has no praise words and lists missed key facts before communication", () => {
    const md = renderScoreMarkdown(buildScoreCard(filler(1, 6), angina, FRANK));
    expect(md).not.toMatch(/great|excellent|well done|good job|fantastic/i);
    expect(md).toMatch(/History taking: 0 of \d+ items \(key facts 0 of \d+\)/);
    expect(md).toMatch(/Communication: (Solid|Mixed|Needs work)/);
    expect(md).not.toContain("/100");
    expect(md.indexOf("Missed key facts")).toBeLessThan(md.indexOf("## Communication"));
    expect(md).toContain("not your tone of voice");
  });
});

describe("calibration: good vs poor student on the angina case", () => {
  const good = (): TurnLogLine[] => [
    line(0, "", "Hello doctor.", {}),
    line(1, "Hello, I'm Alex, a medical student. What brings you in today?", "A tight band round my chest.", {
      topics: ["chief_complaint"], acts: ["greeting", "open_question"], revealed: [rev("F-pain", "full")],
    }),
    line(2, "Can you tell me more about where the pain goes?", "Sometimes down my left arm.", {
      topics: ["pain_radiation"], acts: ["open_question"], revealed: [rev("F-radiation", "full")],
    }),
    line(3, "When did this start?", "A few months now, maybe four.", { topics: ["onset"], acts: ["closed_question"], revealed: [rev("F-onset", "full")] }),
    line(4, "What do you notice when you rest?", "It eases off. I'm scared it's my heart.", {
      topics: ["relief"], acts: ["open_question"], revealed: [rev("F-rest", "full")],
    }),
    line(5, "That sounds frightening, and it makes sense to worry. We will find out what is going on.", "Thank you.", {
      acts: ["empathy_statement", "reassurance"],
    }),
    line(6, "Do you get short of breath when you walk?", "Yes, on the stairs.", { topics: ["breathing"], acts: ["closed_question"], revealed: [rev("F-breath", "full")] }),
    line(7, "Do you smoke?", "Twenty a day.", { topics: ["smoking"], acts: ["closed_question"], revealed: [rev("F-smoking", "full")] }),
    line(8, "Tell me about your drinking.", "A glass at the weekend.", { topics: ["alcohol"], acts: ["open_question"] }),
    line(9, "Any fever or cough?", "No.", { topics: ["fever", "cough"], acts: ["closed_question"] }),
    line(10, "So, to summarise: tight chest pain on effort for four months, easing at rest.", "Yes.", { acts: ["summary"] }),
    line(11, "Thank you, that's all for today.", "Thanks.", { acts: ["closing"] }),
  ];
  const poor = (): TurnLogLine[] => [
    line(0, "", "Hello doctor.", {}),
    line(1, "Pain?", "A tight band round my chest.", { topics: ["pain_site"], acts: ["closed_question"] }),
    line(2, "Dyspnoea? Syncope?", "Pardon?", { acts: ["closed_question", "jargon", "multi_question"] }),
    line(3, "Any hypertension, diabetes, hyperlipidaemia?", "Er, no.", { acts: ["closed_question", "jargon", "multi_question"] }),
    line(4, "Smoker?", "Now and then. I'm scared it's my heart.", { topics: ["smoking"], acts: ["closed_question"] }),
    line(5, "Fever?", "No.", { topics: ["fever"], acts: ["closed_question"] }),
    line(6, "Cough? Weight loss? Nausea?", "No.", { acts: ["closed_question", "multi_question"] }),
    line(7, "Allergies?", "No.", { acts: ["closed_question"] }),
  ];

  it("good student scores clearly higher on both scores; poor communication < 40", () => {
    const g = buildScoreCard(good(), angina, FRANK);
    const p = buildScoreCard(poor(), angina, FRANK);
    expect(g.enough && p.enough).toBe(true);
    expect(g.medical!.score).toBeGreaterThan(p.medical!.score + 20);
    expect(g.communication!.score!).toBeGreaterThan(p.communication!.score! + 30);
    expect(g.communication!.score!).toBeGreaterThanOrEqual(80);
    expect(p.communication!.score!).toBeLessThan(40);
    expect(item(poor(), "emotional_cues")?.points).toBe(0);
  });
});

describe("text checks (the analyzer rarely sets greeting / summary / reassurance / jargon)", () => {
  const item = (lines: TurnLogLine[], id: string) =>
    buildScoreCard(lines, angina, FRANK).communication!.items.find((i) => i.id === id)!;

  it("greeting and introduction from the words, summary and closing from the words", () => {
    const lines = [
      line(0, "", "Morning."),
      line(1, "Hi, I'm Alex, one of the medical students. What brings you in today?", "Chest thing.", { acts: ["open_question"] }),
      ...filler(2, 3),
      line(5, "Let me check I've got this right: tight chest on the stairs for four months?", "Yes.", { acts: ["closed_question"] }),
      line(6, "Thank you for coming in, is there anything else?", "No."),
    ];
    expect(item(lines, "opening").points).toBe(2);
    expect(item(lines, "structure").points).toBe(2);
  });

  it("jargon from the student's words costs points even without the analyzer's act", () => {
    const lines = [line(0, "", "Morning."), line(1, "Any dyspnoea on exertion?", "Any what?", { acts: ["closed_question"] }), ...filler(2, 4)];
    const lay = item(lines, "lay_language");
    expect(lay.points).toBe(1);
    expect(lay.evidence[0]?.note).toContain("dyspnoea");
  });

  it("a worried patient: two acknowledged worries earn 2 even when many more are voiced; none earns 0", () => {
    const worried = "I'm so worried it's my heart.";
    const cuesThenReplies = (empathyAt: number[]) => [
      line(0, "", worried),
      ...Array.from({ length: 8 }, (_, i) =>
        line(i + 1, empathyAt.includes(i + 1) ? "That sounds really worrying. When does it come on?" : `Question ${i + 1}?`, worried, {
          acts: ["closed_question"],
        }),
      ),
    ];
    expect(item(cuesThenReplies([2, 5]), "emotional_cues").points).toBe(2);
    expect(item(cuesThenReplies([3]), "emotional_cues").points).toBe(1);
    const none = item(cuesThenReplies([]), "emotional_cues");
    expect(none.points).toBe(0);
    expect(none.tip).toContain("worried");
  });
});

describe("pertinent negatives are checked against the student's words (the debrief topic is coarse)", () => {
  it("'Any fever or cough?' covers fever and cough only, not palpitations or fainting", () => {
    const lines = [
      line(0, "", "Morning."),
      line(1, "Any fever or cough lately?", "No, nothing like that.", { acts: ["closed_question"], topics: ["associated_symptoms"] }),
      ...filler(2, 4),
    ];
    const med = buildScoreCard(lines, angina, FRANK).medical!;
    const label = (re: RegExp) => [...med.covered, ...med.missed].find((i) => re.test(i.label))!;
    expect(label(/fever/).status).toBe("covered");
    expect(label(/cough/).status).toBe("covered");
    expect(label(/palpitations/).status).toBe("missed");
    expect(label(/fainting/).status).toBe("missed");
  });
});

describe("communication verdict instead of a number (#119)", () => {
  it("rates and summarises from the points only", async () => {
    const { communicationVerdict } = await import("../../src/debrief/score.js");
    const item = (id: string, points: number | null) => ({ id, label: id, points, max: 2, evidence: [] }) as never;
    const v = communicationVerdict(50, [
      item("opening", 2),
      item("question_style", 1),
      item("emotional_cues", 0),
      item("lay_language", 2),
      item("structure", 0),
    ]);
    expect(v.rating).toBe("mixed");
    expect(v.summary).toBe(
      "Done: the opening and lay language. Partly: open questions. Missing: responding to the patient's feelings and the wrap-up (summary, closing).",
    );
    expect(communicationVerdict(null, [])).toEqual({});
    expect(communicationVerdict(80, [item("opening", 2)]).rating).toBe("solid");
    expect(communicationVerdict(20, [item("opening", 0)]).rating).toBe("needs_work");
  });
});

describe("closing detection (#182)", () => {
  const structure = (lines: TurnLogLine[]) => item(lines, "structure");

  it("'Thank you for being straight with me' mid-interview is not a closing", () => {
    const lines = [
      line(1, "Hello, I'm Alex. What brings you in?", "Chest.", { acts: ["greeting", "open_question"] }),
      line(2, "Thank you for being straight with me, that's really helpful. When did it start?", "Months.", { acts: ["closed_question"] }),
      ...filler(3, 6),
    ];
    expect(structure(lines)?.evidence.some((e) => e.note === "closing")).toBe(false);
  });

  it("a closing phrase counts in the last three scored turns only; the act counts anywhere", () => {
    const early = [line(1, "Thanks for coming, that's all for now.", "Ok.", {}), ...filler(2, 6)];
    expect(structure(early)?.evidence.some((e) => e.note === "closing")).toBe(false);
    const late = [...filler(1, 6), line(7, "Thanks for coming, that's all for now.", "Ok.", {})];
    expect(structure(late)?.evidence.some((e) => e.note === "closing")).toBe(true);
    const acted = [line(1, "Right.", "Ok.", { acts: ["closing"] }), ...filler(2, 6)];
    expect(structure(acted)?.evidence.some((e) => e.note === "closing")).toBe(true);
  });
});

describe("abbreviations count as jargon on the score card (#184)", () => {
  it("an unexplained 'PMH' is listed under lay language", () => {
    const lines = [line(1, "Hello, I'm Alex. What brings you in?", "Chest.", { acts: ["greeting", "open_question"] }), line(2, "PMH? Any lung problems?", "No.", { acts: ["closed_question"] }), ...filler(3, 5)];
    const lay = item(lines, "lay_language");
    expect(lay?.points).toBe(1);
    expect(lay?.evidence[0]?.note).toContain("PMH");
  });
});

describe("closing phrases, cold review (#182)", () => {
  const closes = (text: string) => item([...filler(1, 6), line(7, text, "Ok.", {})], "structure")?.evidence.some((e) => e.note === "closing");
  it.each(["Thank you very much.", "Thanks for your help.", "Is there anything else I should know?", "Is there anything else you'd like to add?", "Any questions for me?"])("%j closes", (t) => {
    expect(closes(t)).toBe(true);
  });
  it.each(["Any questions about the pain?", "Do you have any questions you want to ask the doctor?"])("%j does not close", (t) => {
    expect(closes(t)).toBe(false);
  });
});
