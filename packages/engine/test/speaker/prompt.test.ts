import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { buildSpeakerMessages } from "../../src/speaker/prompt.js";
import { renderSpeakerPrompt } from "../../src/speaker/renderSpeakerPrompt.js";
import {
  downplayerMidTurn,
  downplayerOpening,
  worrierEnding,
  worrierMidTurn,
  worrierOpening,
} from "../fixtures/contexts.js";

const caseFile = JSON.parse(
  readFileSync(new URL("../../../../cases/angina-stable-001.case.json", import.meta.url), "utf8"),
) as { medical: { facts: { truth: string }[]; conditions: { label: string }[] } };

const all = [downplayerOpening, downplayerMidTurn, worrierOpening, worrierMidTurn, worrierEnding];

describe("buildSpeakerMessages", () => {
  it("has an identical system message across turns of a persona", () => {
    expect(buildSpeakerMessages(downplayerOpening)[0]).toEqual(buildSpeakerMessages(downplayerMidTurn)[0]);
    expect(buildSpeakerMessages(worrierOpening)[0]).toEqual(buildSpeakerMessages(worrierEnding)[0]);
  });

  it("differs between personas", () => {
    expect(buildSpeakerMessages(downplayerOpening)[0]).not.toEqual(buildSpeakerMessages(worrierOpening)[0]);
  });

  it("contains no truth value and no condition label", () => {
    for (const ctx of all) {
      const text = JSON.stringify(buildSpeakerMessages(ctx)) + renderSpeakerPrompt(ctx);
      for (const f of caseFile.medical.facts) expect(text).not.toContain(f.truth);
      for (const c of caseFile.medical.conditions) expect(text.toLowerCase()).not.toContain(c.label.toLowerCase());
    }
  });

  it("shows only the stated wording of an untruth", () => {
    const text = JSON.stringify(buildSpeakerMessages(downplayerMidTurn));
    expect(text).toContain("Just a glass at the weekend.");
    expect(text).not.toContain("bottle");
  });

  it("maps history to alternating roles and ends with the turn message", () => {
    const m = buildSpeakerMessages(downplayerMidTurn);
    expect(m.map((x) => x.role)).toEqual(["system", "assistant", "user", "assistant", "user"]);
    expect(m[m.length - 1]!.content).toContain("The doctor says: And how much do you drink?");
    expect(m[m.length - 1]!.content).toContain("{F-alcohol}");
  });

  it("renders the direction only when present, never in the system message", () => {
    const withDir = buildSpeakerMessages(downplayerMidTurn);
    expect(withDir[withDir.length - 1]!.content).toContain("Play this turn: minimise (shrug it off with a small joke)");
    expect(withDir[0]!.content).not.toContain("shrug it off");
    const without = buildSpeakerMessages({ ...downplayerMidTurn, direction: undefined });
    expect(without[without.length - 1]!.content).not.toContain("Play this turn");
  });

  it("includes the exit line, opener, deflections and affect words", () => {
    expect(buildSpeakerMessages(worrierEnding).at(-1)!.content).toContain("Thank you, really. That helps a bit.");
    expect(buildSpeakerMessages(worrierOpening).at(-1)!.content).toContain("so worried about this chest thing");
    expect(buildSpeakerMessages(worrierMidTurn).at(-1)!.content).toContain("not in the case");
    expect(buildSpeakerMessages(worrierMidTurn).at(-1)!.content).toContain("very anxious");
  });

  it("states the global never-rules in the system message", () => {
    const sys = buildSpeakerMessages(worrierOpening)[0]!.content;
    for (const s of ["never medical terms", "Not that I've noticed", "AI", "no diagnosing"]) {
      expect(sys.toLowerCase()).toContain(s.toLowerCase());
    }
  });
});

describe("renderSpeakerPrompt", () => {
  it("has no id handles and no tag markup", () => {
    for (const ctx of all) {
      const s = renderSpeakerPrompt(ctx);
      expect(s).not.toMatch(/\{[FI]-/);
      expect(s).not.toMatch(/\[[a-z_ ]+\]/);
    }
  });

  it("contains persona, released wording, history and direction", () => {
    const s = renderSpeakerPrompt(downplayerMidTurn);
    expect(s).toContain("Frank Miller");
    expect(s).toContain("Just a glass at the weekend.");
    expect(s).toContain("Doctor: Do you smoke?");
    expect(s).toContain("minimise");
  });
});
