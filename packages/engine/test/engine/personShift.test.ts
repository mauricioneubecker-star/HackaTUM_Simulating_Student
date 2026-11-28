/**
 * Template speaker person shift (#158): ICE author notes are spoken in the first person, never in the third.
 */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import type { MvpCaseFile, SpeakerContext } from "@vip/shared";
import { toFirstPerson } from "../../src/engine/personShift.js";
import { TemplateSpeaker } from "../../src/engine/stubs.js";

const CASES = join(__dirname, "../../../../cases");
const THIRD = /\b(he|she|his|hers?|him|himself|herself|he'll|she'll|he's|she's)\b/i;

/** @returns Every persona ICE `text` of the repo's case files (cases/ and cases/generated/). */
function allIceTexts(): string[] {
  const out: string[] = [];
  for (const dir of [CASES, join(CASES, "generated")])
    for (const f of readdirSync(dir).filter((n) => n.endsWith(".case.json"))) {
      const c = JSON.parse(readFileSync(join(dir, f), "utf8")) as MvpCaseFile;
      for (const p of c.personas) for (const i of p.ice) out.push(i.text);
    }
  return out;
}

describe("toFirstPerson (#158)", () => {
  it.each([
    ["worried she'll miss the choir's Christmas concert", "I'm worried I'll miss the choir's Christmas concert"],
    ["thinks it's a pulled muscle from heavy lifting at the allotment", "I think it's a pulled muscle from heavy lifting at the allotment"],
    ["scared it's a heart attack like his dad's", "I'm scared it's a heart attack like my dad's"],
    ["wants something for the pain and no hospital stay; his daughter's wedding is coming up", "I want something for the pain and no hospital stay; my daughter's wedding is coming up"],
    ["read online it could be the heart and can't stop thinking about it", "I read online it could be the heart and I can't stop thinking about it"],
    ["hopes for antibiotics and to go home tonight", "I hope for antibiotics and to go home tonight"],
    ["afraid of ending up like her mother, who was diagnosed too late", "I'm afraid of ending up like my mother, who was diagnosed too late"],
    ["I wondered if it could be my heart, to be honest.", "I wondered if it could be my heart, to be honest."],
  ])("%s", (note, say) => expect(toFirstPerson(note)).toBe(say));

  it("no case ICE line spoken by the template speaker refers to the patient in the third person", () => {
    const texts = allIceTexts();
    expect(texts.length).toBeGreaterThan(20);
    for (const text of texts) {
      const ctx = {
        isOpening: false, factsNow: [], iceNow: [{ id: "I-x", text }], deflections: [], orders: [],
      } as unknown as SpeakerContext;
      const line = TemplateSpeaker.compose(ctx);
      expect(THIRD.test(line), `${text} -> ${line}`).toBe(false);
      expect(line).toMatch(/^[A-Z]/);
    }
  });
});
