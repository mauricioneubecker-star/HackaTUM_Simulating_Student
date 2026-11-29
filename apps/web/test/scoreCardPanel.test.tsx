// @vitest-environment jsdom-web
/** #119: score card panel (fake client). */
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ScoreCard, ScoreCardResponse } from "@vip/shared";
import { ScoreCardPanel } from "../src/components/ScoreCardPanel.js";

afterEach(cleanup);

const CARD: ScoreCard = {
  caseId: "c", personaId: "P-x", scoredTurns: 8, enough: true, rapportEnd: 0.62,
  note: "Judged from the words in the transcript, not your tone of voice.",
  medical: {
    score: 64,
    missed: [{ id: "F-a", label: "Smoking history", kind: "key_fact", weight: 3, status: "missed", hint: "Ask about smoking." }],
    covered: [{ id: "F-b", label: "Chest pain", kind: "fact", weight: 1, status: "covered", turn: 2, studentQuote: "Any pain?", patientQuote: "A bit." }],
  },
  communication: {
    score: 75,
    rating: "solid",
    summary: "Done: the opening. Partly: lay language.",
    items: [
      { id: "opening", label: "Opening", points: 2, max: 2, evidence: [{ turn: 1, student: "Hi, I'm Alex" }] },
      { id: "emotional_cues", label: "Emotional cues", points: null, max: 2, evidence: [] },
      { id: "lay_language", label: "Lay language", points: 1, max: 2, evidence: [{ turn: 4, student: "Any dyspnoea?", patient: "Pardon?", note: "jargon" }], tip: "Say shortness of breath." },
    ],
  },
};

/** @returns A client answering the given responses in order (the last repeats). */
function client(...res: ScoreCardResponse[]) {
  let i = 0;
  return { getScore: vi.fn(async () => res[Math.min(i++, res.length - 1)] as ScoreCardResponse) };
}

describe("ScoreCardPanel", () => {
  it("renders the card", async () => {
    render(<ScoreCardPanel api={client({ card: CARD })} sessionId="s" />);
    expect(await screen.findByText("0 of 1 key facts")).toBeTruthy();
    expect(screen.getByText("1 of 2 checklist items")).toBeTruthy();
    expect(screen.getByText("Solid")).toBeTruthy();
    expect(screen.getByText("Done: the opening. Partly: lay language.")).toBeTruthy();
    expect(screen.queryByText(/\/100/)).toBeNull();
    expect(screen.getByText(/not scored\): 62%/)).toBeTruthy();
    expect(screen.getByText("Ask about smoking.")).toBeTruthy();
    expect(screen.getByText("key fact")).toBeTruthy();
    expect(screen.getByLabelText("missed")).toBeTruthy();
    expect(screen.getByLabelText("covered")).toBeTruthy();
    expect(screen.getByText("(did not come up)")).toBeTruthy();
    // T-LM16 (#211): the feedback label is a pill in front of the quote; lay-language labels are mistakes (red)
    const jargon = screen.getByText("jargon");
    expect(jargon.className).toContain("score__tag--bad");
    expect(jargon.parentElement?.textContent).toBe('jargon turn 4: you: "Any dyspnoea?" → patient: "Pardon?"');
    expect(screen.getByText("Say shortness of breath.")).toBeTruthy();
    expect(screen.getByText(/Judged from the words/)).toBeTruthy();
  });

  it("#196: tests ordered with points and the deduction, efficiency line, details list", async () => {
    const card: ScoreCard = {
      ...CARD,
      orders: {
        points: 1,
        max: 5,
        ordered: [
          { method: "labs", label: "Blood tests", level: "must", points: 2, turn: 3, source: "button" },
          { method: "mri", region: "knee", label: "MRI (knee)", level: "not_relevant", points: -1, turn: 5, source: "speech" },
        ],
        missingEssential: ["ECG"],
        summary: "Essential: Blood tests. Missing: ECG. Not indicated (1 point off): MRI (knee).",
      },
      efficiency: { rating: "ok", turns: 8, minutes: 4.5, itemsFound: 4, itemsPerTurn: 0.5, repeatedQuestions: 1, emptyTurns: 2, unnecessaryTests: 1, summary: "8 questions in 4.5 min, 4 history items found (0.50 per question)." },
    };
    render(<ScoreCardPanel api={client({ card })} sessionId="s" />);
    expect(await screen.findByText("1 of 5 points")).toBeTruthy();
    expect(screen.getByText(/Not indicated \(1 point off\): MRI \(knee\)/)).toBeTruthy();
    expect(screen.getByText("Efficiency (not scored)")).toBeTruthy();
    // #214 F5: facts, neutral colour, no rating word
    const eff = screen.getByText("4 items in 8 turns (about 5 min)");
    expect(eff.parentElement?.className).toContain("score--na");
    expect(screen.queryByText("OK")).toBeNull();
    expect(screen.getByText("1 repeated question")).toBeTruthy();
    expect(screen.getByText("Tests (2 ordered)")).toBeTruthy();
    expect(screen.getByText(/not indicated, -1 \(turn 5\)/)).toBeTruthy();
    expect(screen.getByText(/essential, not ordered/)).toBeTruthy();
  });

  it("without orders / efficiency the card looks as before", async () => {
    render(<ScoreCardPanel api={client({ card: CARD })} sessionId="s" />);
    await screen.findByText("0 of 1 key facts");
    expect(screen.queryByText("Tests ordered")).toBeNull();
    expect(screen.queryByText(/Efficiency/)).toBeNull();
  });

  it("polls while pending, then shows the card", async () => {
    const api = client({ pending: true }, { pending: true }, { card: CARD });
    render(<ScoreCardPanel api={api} sessionId="s" pollMs={5} />);
    expect(await screen.findByText("0 of 1 key facts")).toBeTruthy();
    expect(api.getScore).toHaveBeenCalledTimes(3);
  });

  it("shows a spinner with a status line while the score is computed", async () => {
    render(<ScoreCardPanel api={client({ pending: true })} sessionId="s" pollMs={10_000} />);
    const status = await screen.findByRole("status");
    expect(status.textContent).toContain("Evaluating your interview");
    expect(status.querySelector(".score__spinner")).toBeTruthy();
  });

  it("gives up after maxTries", async () => {
    const api = client({ pending: true });
    render(<ScoreCardPanel api={api} sessionId="s" pollMs={5} maxTries={3} />);
    expect(await screen.findByText("Score not available")).toBeTruthy();
    expect(api.getScore).toHaveBeenCalledTimes(3);
  });

  it("too short: no n/a, the history checklist stays", async () => {
    const card: ScoreCard = { ...CARD, enough: false, message: "Too short to rate the communication (2 of 5 questions).", communication: null };
    render(<ScoreCardPanel api={client({ card })} sessionId="s" />);
    expect(await screen.findByText("Too short to rate")).toBeTruthy();
    expect(screen.getByText(/2 of 5 questions/)).toBeTruthy();
    expect(screen.getByText("0 of 1 key facts")).toBeTruthy(); // the checklist is still there
    expect(screen.queryByText("n/a")).toBeNull();
  });

  it("#140: lists the learning objectives with status, reasons and quotes", async () => {
    const card: ScoreCard = {
      ...CARD,
      objectives: [
        {
          id: "obj-socrates", text: "explore chest pain (SOCRATES)", kind: "history", status: "partly", itemIds: ["F-b", "F-a"], turns: [2],
          evidence: [{ turn: 2, student: "Any pain?", patient: "A bit.", note: "Chest pain" }],
          reasons: [{ itemId: "F-a", label: "Smoking history", reason: "asked_not_released", turn: 3, detail: "Only a vague answer at turn 3; follow up." }],
        },
        {
          id: "obj-cv", text: "cardiovascular risk factors", kind: "history", status: "missed", itemIds: ["lie:F-c"], turns: [], evidence: [],
          reasons: [{ itemId: "lie:F-c", label: "Alcohol", reason: "lie_not_caught", turn: 4 }],
        },
        { id: "obj-dd", text: "weigh the differentials", kind: "reasoning", status: "not_assessable", itemIds: [], turns: [], evidence: [] },
      ],
    };
    render(<ScoreCardPanel api={client({ card })} sessionId="s" />);
    expect(await screen.findByText("Learning objectives")).toBeTruthy();
    const socrates = screen.getByTestId("objective-obj-socrates");
    expect(socrates.textContent).toContain("Explore chest pain (SOCRATES)");
    expect(socrates.textContent).toContain("partly met");
    // T-LM16 (#211): miss reasons are red pills in front of the item, evidence labels neutral pills in front of the quote
    const reason = screen.getByText("asked, not released");
    expect(reason.className).toContain("score__tag--bad");
    expect(reason.parentElement?.textContent).toBe("asked, not released Smoking history. Only a vague answer at turn 3; follow up.");
    const label = screen.getByText("Chest pain", { selector: ".score__tag" });
    expect(label.className).toContain("score__tag--good");
    expect(label.parentElement?.textContent).toBe('Chest pain turn 2: you: "Any pain?" → patient: "A bit."');
    expect(screen.getByTestId("objective-obj-cv").textContent).toContain("lie not caught Alcohol");
    expect(screen.getByTestId("objective-obj-dd").textContent).toContain("not checked automatically");
    expect(screen.getByText("0 of 1 key facts")).toBeTruthy(); // the history numbers are unchanged
  });

  it("T-LM16 (#211): known mistake labels are red pills, others neutral, also with the item prefix of objectives", async () => {
    const card: ScoreCard = {
      ...CARD,
      communication: {
        ...CARD.communication!,
        items: [
          {
            id: "question_style", label: "Question style", points: 1, max: 2,
            evidence: [
              { turn: 1, student: "What brings you in?", note: "open question" },
              { turn: 3, student: "Pain? Fever? Cough?", note: "several questions at once" },
            ],
          },
          {
            id: "emotional_cues", label: "Responding to emotional cues", points: 1, max: 2,
            evidence: [
              { turn: 5, patient: "I'm scared.", note: "missed cue" },
              { turn: 6, patient: "It's my heart, isn't it?", note: "responded" },
            ],
          },
          { id: "lay_language", label: "Lay language", points: 1, max: 2, evidence: [{ turn: 7, student: "Any syncope?", note: "medical term" }] },
        ],
      },
      objectives: [
        {
          id: "obj-comm", text: "communicate well", kind: "communication", status: "partly", itemIds: [], turns: [3],
          evidence: [
            { turn: 3, student: "Pain? Fever? Cough?", note: "Question style: several questions at once" },
            { turn: 4, student: "Any dyspnoea?", note: "Lay language: dyspnoea" },
            { turn: 1, student: "What brings you in?", note: "Question style: open question" },
            { turn: 2, student: "Any pain?", note: "Chest pain" },
          ],
        },
      ],
    };
    render(<ScoreCardPanel api={client({ card })} sessionId="s" />);
    expect(await screen.findByText("Learning objectives")).toBeTruthy();
    const tone = (text: string) => screen.getByText(text, { selector: ".score__tag" }).className;
    expect(tone("open question")).toContain("score__tag--good");
    expect(tone("several questions at once")).toContain("score__tag--bad");
    expect(tone("missed cue")).toContain("score__tag--bad");
    expect(tone("responded")).toContain("score__tag--good");
    expect(tone("medical term")).toContain("score__tag--bad");
    expect(tone("Chest pain")).toContain("score__tag--good");
    expect(tone("Question style: several questions at once")).toContain("score__tag--bad");
    expect(tone("Lay language: dyspnoea")).toContain("score__tag--bad");
    expect(tone("Question style: open question")).toContain("score__tag--good");
  });

  it("#140: without objectives the card shows no objectives block (old view)", async () => {
    render(<ScoreCardPanel api={client({ card: CARD })} sessionId="s" />);
    expect(await screen.findByText("0 of 1 key facts")).toBeTruthy();
    expect(screen.queryByText("Learning objectives")).toBeNull();
    expect(screen.queryByTestId(/^objective-/)).toBeNull();
  });

  it("#214 F1: headline is the key-fact ratio and coloured by it, not by the checklist count", async () => {
    const mk = (id: string, status: "covered" | "missed") => ({ id, label: id, kind: "key_fact" as const, weight: 3, status });
    const fact = (id: string) => ({ id, label: id, kind: "fact" as const, weight: 1, status: "missed" as const });
    const card: ScoreCard = {
      ...CARD,
      medical: { score: 70, covered: [mk("k1", "covered"), mk("k2", "covered"), mk("k3", "covered")], missed: [mk("k4", "missed"), fact("f1"), fact("f2"), fact("f3"), fact("f4"), fact("f5")] },
    };
    render(<ScoreCardPanel api={client({ card })} sessionId="s" />);
    const v = await screen.findByText("3 of 4 key facts");
    expect(v.parentElement?.className).toContain("score--good");
    expect(screen.getByText("3 of 9 checklist items")).toBeTruthy();
  });

  it("#214 F2: lie caught / not caught pill, none without a lie", async () => {
    const caught: ScoreCard = { ...CARD, medical: { score: 50, missed: [], covered: [{ id: "F-l", label: "Alcohol", kind: "key_fact", weight: 3, status: "covered", turn: 7, note: "lie caught at turn 7" }] } };
    const { unmount } = render(<ScoreCardPanel api={client({ card: caught })} sessionId="s" />);
    expect((await screen.findByTestId("lie-pill")).textContent).toBe("Untruth caught at turn 7");
    unmount();
    const missed: ScoreCard = { ...CARD, medical: { score: 50, covered: [], missed: [{ id: "lie:F-l", label: "Alcohol", kind: "lie_caught", weight: 2, status: "missed", note: "never asked about it" }] } };
    const r2 = render(<ScoreCardPanel api={client({ card: missed })} sessionId="s" />);
    expect((await screen.findByTestId("lie-pill")).textContent).toBe("Untruth not caught");
    r2.unmount();
    render(<ScoreCardPanel api={client({ card: CARD })} sessionId="s" />);
    await screen.findByText("0 of 1 key facts");
    expect(screen.queryByTestId("lie-pill")).toBeNull();
  });

  it("#214 F3: objective text capitalised, miss reasons capped at 2 plus a +n more fold", async () => {
    const reasons = ["a", "b", "c", "d"].map((x) => ({ itemId: x, label: `item ${x}`, reason: "not_asked" as const }));
    const card: ScoreCard = { ...CARD, objectives: [{ id: "o1", text: "recognise the red flags", kind: "history", status: "missed", itemIds: [], turns: [], evidence: [], reasons }] as ScoreCard["objectives"] };
    render(<ScoreCardPanel api={client({ card })} sessionId="s" />);
    await screen.findByText("Recognise the red flags");
    const o = screen.getByTestId("objective-o1");
    expect(o.querySelectorAll(":scope > .score__comm-body > ul > li").length).toBe(2);
    expect(screen.getByText("+2 more")).toBeTruthy();
    expect(o.querySelectorAll("li").length).toBe(4);
  });
});
