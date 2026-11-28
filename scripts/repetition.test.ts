import { describe, expect, it } from "vitest";
import { groupSessions, parseLines, sessionStats, stripMarkup, totals } from "./repetition.js";

const line = (sessionId: string, turn: number, patientHeard: string, extra: Record<string, unknown> = {}) => ({
  sessionId, turn, patientHeard, personaId: "P-x", engine: "e", ...extra,
});

describe("repetition", () => {
  it("strips markup", () => {
    expect(stripMarkup("Hi.{F-a} [sigh] there {I-b}")).toBe("Hi. there");
  });

  it("flags a repeated tic", () => {
    const s = sessionStats({
      sessionId: "s", persona: "p", engine: "e",
      replies: ["Well, I don't know, it hurts.", "Well, I don't know, maybe twenty.", "Well, I don't know, no."],
    });
    expect(s.sameOpeningRate).toBeCloseTo(2 / 3);
    expect(s.repeated4gramRate).toBeCloseTo(2 / 3);
    expect(s.topTics[0]).toEqual({ gram: "well i don't know", count: 3 });
  });

  it("gives 0% for varied replies", () => {
    const s = sessionStats({
      sessionId: "s", persona: "p", engine: "e",
      replies: ["It hurts when I climb stairs.", "Twenty a day for years.", "My father had a heart attack."],
    });
    expect(s.sameOpeningRate).toBe(0);
    expect(s.repeated4gramRate).toBe(0);
    expect(totals([s]).replies).toBe(3);
  });

  it("groups by session, orders by turn, skips turn 0 and duplicates", () => {
    const g = groupSessions([
      line("a", 0, "Hello there."),
      line("a", 2, "Second one."),
      line("a", 1, "First one."),
      line("a", 1, "First one."),
      line("b", 1, "", { patientRaw: "Raw text.{F-x}" }),
    ]);
    expect(g.map((x) => x.sessionId)).toEqual(["a", "b"]);
    expect(g[0]?.replies).toEqual(["First one.", "Second one."]);
    expect(g[1]?.replies).toEqual(["Raw text."]);
  });

  it("skips order lines (kind) as first, middle and last line (#77)", () => {
    const order = JSON.stringify({ v: "0.2", kind: "order", ts: "2026-11-28T10:00:01.000Z", sessionId: "a", caseId: "c", personaId: "P-x", mode: "text", turn: 1, method: "labs", available: true });
    const text = [order, JSON.stringify(line("a", 1, "First one.")), order, JSON.stringify(line("a", 2, "Second one.")), order].join("\n");
    const parsed = parseLines(text);
    expect(parsed).toHaveLength(2);
    const g = groupSessions(parsed);
    expect(g).toEqual([{ sessionId: "a", persona: "P-x", engine: "e", replies: ["First one.", "Second one."] }]);
  });
});

describe("session / order lines (#103)", () => {
  it("ignores lines with a kind", () => {
    const sessions = groupSessions([
      { sessionId: "s", kind: "order", turn: 3, personaId: "P-other", engine: "x" },
      { sessionId: "s", kind: "session", phase: "start", personaId: "P-other", engine: "x" },
      line("s", 1, "Hello there my friend."),
    ]);
    expect(sessions).toHaveLength(1);
    expect(sessions[0]!.persona).toBe("P-x");
    expect(sessions[0]!.replies).toHaveLength(1);
  });
});
