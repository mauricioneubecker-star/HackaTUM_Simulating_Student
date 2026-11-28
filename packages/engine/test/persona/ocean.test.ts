/**
 * #86: OCEAN traits as behaviour lines (pure mapping, speaker prefix, brain persona line, schema, coverage).
 */
import { describe, expect, it } from "vitest";
import type { MvpCaseFile, PersonaId, SpeakerContext } from "@vip/shared";
import { loadRepoCase } from "@vip/shared/testing/contract";
import { buildBrainMessages } from "../../src/brain/prompt.js";
import { CASE_FIELD_USAGE, CASE_SCHEMA_PATHS } from "../../src/cases/fieldUsage.js";
import { validateCase } from "../../src/cases/validate.js";
import { oceanBrainLine, oceanTraitLines, personaFactory } from "../../src/persona/index.js";
import { personaRuleLines } from "../../src/speaker/prompt.js";
import { brainInput } from "../brain/fixtures.js";

const NEUTRAL = { O: 50, C: 50, E: 50, A: 50, N: 50 };
const ANGINA = loadRepoCase("angina-stable-001");

/**
 * @param c Case.
 * @param id Persona id.
 * @returns The speaker's persona/rule lines for that persona, built from the real factory.
 */
function speakerText(c: MvpCaseFile, id: PersonaId): string {
  const p = c.personas.find((x) => x.id === id)!;
  const prof = personaFactory.build(c, id);
  const ctx = {
    person: p.person, styleRules: prof.styleRules, rules: { do: [], never: [] }, maxSentences: prof.maxSentences,
    mood: p.mood, negatives: [],
  } as unknown as SpeakerContext;
  return personaRuleLines(ctx).join("\n");
}

/**
 * @param c Case.
 * @param id Persona id.
 * @returns Brain system prefix.
 */
function brainPrefix(c: MvpCaseFile, id: PersonaId): string {
  return buildBrainMessages(brainInput(c, id))[0]!.content;
}

describe("oceanTraitLines thresholds", () => {
  it("is silent for neutral, missing and sub-threshold values", () => {
    expect(oceanTraitLines(NEUTRAL)).toEqual([]);
    expect(oceanTraitLines(undefined)).toEqual([]);
    expect(oceanTraitLines({ ...NEUTRAL, N: 61, E: 39 })).toEqual([]);
    expect(oceanBrainLine(NEUTRAL)).toBeUndefined();
  });
  it("emits a line exactly at |T-50| = 12, high and low", () => {
    expect(oceanTraitLines({ ...NEUTRAL, N: 62 })).toEqual(["you worry easily and ask for reassurance"]);
    expect(oceanTraitLines({ ...NEUTRAL, E: 38 })).toEqual(["short answers, you don't volunteer small talk"]);
    expect(oceanTraitLines({ ...NEUTRAL, A: 38 })).toEqual(["you push back on advice and doubt what you are told"]);
    expect(oceanTraitLines({ ...NEUTRAL, C: 62 })).toEqual(["you are precise about times and amounts"]);
  });
  it("only salient traits and at most 3 lines, strongest first", () => {
    const lines = oceanTraitLines({ O: 85, C: 20, E: 25, A: 30, N: 75 });
    expect(lines).toHaveLength(3);
    expect(lines[0]).toContain("how things work"); // O 85 (+35) strongest
    expect(oceanBrainLine({ ...NEUTRAL, E: 30, A: 30 })).toBe("Personality: reserved, sceptical of advice.");
  });
});

describe("prompts", () => {
  it("Frank and Linda differ", () => {
    const frank = oceanTraitLines(ANGINA.personas[0]!.personality.ocean);
    const linda = oceanTraitLines(ANGINA.personas[1]!.personality.ocean);
    expect(frank.length).toBeGreaterThan(0);
    expect(linda.length).toBeGreaterThan(0);
    expect(frank).not.toEqual(linda);
  });
  it("speaker prefix and brain prompt contain the lines for a persona with ocean", () => {
    const id = ANGINA.personas[1]!.id;
    const lines = oceanTraitLines(ANGINA.personas[1]!.personality.ocean);
    const sp = speakerText(ANGINA, id);
    for (const l of lines) expect(sp).toContain(`- ${l}`);
    expect(sp.indexOf(lines[0]!)).toBeGreaterThan(sp.indexOf("Your manner"));
    expect(brainPrefix(ANGINA, id)).toContain(oceanBrainLine(ANGINA.personas[1]!.personality.ocean)!);
  });
  it("nothing is added for a persona without ocean", () => {
    const c = structuredClone(ANGINA);
    const id = c.personas[1]!.id;
    delete c.personas[1]!.personality.ocean;
    const before = speakerText(ANGINA, id);
    expect(speakerText(c, id)).not.toBe(before);
    expect(brainPrefix(c, id)).not.toContain("Personality:");
  });
});

describe("schema and coverage", () => {
  /**
   * @param ocean Value for the first persona's ocean.
   * @returns Validation result.
   */
  const withOcean = (ocean: unknown) => {
    const c = structuredClone(ANGINA) as any; // eslint-disable-line @typescript-eslint/no-explicit-any
    c.personas[0].personality.ocean = ocean;
    return validateCase(c);
  };
  it("accepts a valid ocean and its absence, rejects malformed or out-of-range", () => {
    expect(withOcean({ O: 50, C: 50, E: 50, A: 50, N: 50 }).ok).toBe(true);
    expect(withOcean(undefined).ok).toBe(true);
    expect(withOcean({ O: 50, C: 50, E: 50, A: 50 }).ok).toBe(false);
    expect(withOcean({ O: "high", C: 50, E: 50, A: 50, N: 50 }).ok).toBe(false);
    expect(withOcean({ O: 50, C: 50, E: 50, A: 50, N: 95 }).ok).toBe(false);
  });
  it("declares the ocean consumers in CASE_FIELD_USAGE", () => {
    for (const d of ["O", "C", "E", "A", "N"]) {
      const path = `personas[].personality.ocean.${d}`;
      expect(CASE_SCHEMA_PATHS).toContain(path);
      expect(CASE_FIELD_USAGE[path]).toBeDefined();
    }
  });
});
