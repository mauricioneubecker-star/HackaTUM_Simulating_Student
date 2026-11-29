/** D-CM104 F4 (#214): readable score card labels. */
import { describe, expect, it } from "vitest";
import { negativeLabel, nextTimeSentence, stripPersonaNotes } from "../../src/debrief/labels.js";

describe("score card wording (#214)", () => {
  it.each([
    ["not worse on coughing, sneezing or straining", "Asked whether it gets worse on coughing, sneezing or straining (it doesn't)"],
    ["not pregnant", "Asked whether the patient is pregnant (they are not)"],
    ["no fever", "Asked about fever (the patient has none)"],
  ])("negativeLabel(%j)", (text, label) => {
    expect(negativeLabel(text)).toBe(label);
  });

  it.each([
    ["cough", "Next time, ask about cough."],
    ["associated symptoms", "Next time, ask about associated symptoms."],
    ["ask what they think is going on", "Next time, ask what they think is going on."],
  ])("nextTimeSentence(%j)", (hint, out) => {
    expect(nextTimeSentence(hint)).toBe(out);
  });

  it("strips persona-variant notes", () => {
    expect(stripPersonaNotes("follow short sleep (Nina: deadlines; Lea: night shifts), skipped meals")).toBe("follow short sleep, skipped meals");
    expect(stripPersonaNotes("works full time (Nina: PM; Lea: nurse)")).toBe("works full time");
  });
});
