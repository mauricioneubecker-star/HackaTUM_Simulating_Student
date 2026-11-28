import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import type { BehaviourRules, Fact, MvpCaseFile, MvpPersona, MvpPersonality, Persona } from "../src/case.js";

/** MVP cases may carry these optional Level-2 persona fields without needing every Level-2 field. */
type AnchoredPersona = Omit<MvpPersona, "personality"> & Pick<Persona, "innerMonologue"> & {
  personality: Omit<MvpPersonality, "rules"> & { rules: BehaviourRules };
};
type AnchoredCase = Omit<MvpCaseFile, "personas"> & { personas: AnchoredPersona[] };

const casesDir = join(import.meta.dirname, "../../../cases");
const cases = readdirSync(casesDir)
  .filter((name) => name.endsWith(".case.json"))
  .map((name) => JSON.parse(readFileSync(join(casesDir, name), "utf8")) as AnchoredCase);

/** Ignore punctuation/case differences while matching whole words, not accidental token substrings. */
function normalize(text: string): string {
  return text.normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim().replace(/\s+/g, " ");
}

/** Anchors are always visible to the actor, so they cannot carry wording that requires a later release. */
function protectedPhrases(caseFile: AnchoredCase, persona: AnchoredPersona): string[] {
  const phrases = caseFile.medical.conditions.map((condition) => condition.label);
  for (const base of caseFile.medical.facts) {
    const fact = { ...base, ...(persona.factOverrides?.[base.id] ?? {}) };
    phrases.push(base.truth, ...((base as Fact).bannedTerms ?? []));
    if (fact.reveal !== "spontaneous") {
      phrases.push(fact.lay);
      if (fact.vague) phrases.push(fact.vague);
      if (fact.untruth?.kind === "contradiction") phrases.push(...fact.untruth.statements);
      else if (fact.untruth) phrases.push(fact.untruth.stated);
    }
  }
  phrases.push(...persona.ice.filter((item) => item.reveal !== "spontaneous").map((item) => item.text));
  return phrases;
}

describe.each(cases)("$caseId persona anchors", (caseFile) => {
  it.each(caseFile.personas)("$id has short, distinct conversational examples and a mood primer", (persona) => {
    const examples = persona.personality.rules.examplePhrases ?? [];
    // Angina (#124) carries one example per persona; the other cases keep the original minimum of 3.
    expect(examples.length).toBeGreaterThanOrEqual(caseFile.caseId === "angina-stable-001" ? 1 : 3);
    expect(examples.length).toBeLessThanOrEqual(4);
    expect(new Set(examples.map(normalize)).size).toBe(examples.length);
    for (const example of examples) {
      expect(example.trim()).not.toBe("");
      expect(example.length).toBeLessThanOrEqual(100);
    }
    expect(persona.innerMonologue?.trim()).toBeTruthy();
    expect(persona.innerMonologue!.length).toBeLessThanOrEqual(140);
    expect(persona.personality.rules.never.length).toBeGreaterThan(0);
  });

  it.each(caseFile.personas)("$id anchors contain no protected case wording", (persona) => {
    const anchors = [...(persona.personality.rules.examplePhrases ?? []), persona.innerMonologue ?? ""];
    for (const anchor of anchors) {
      const text = ` ${normalize(anchor)} `;
      for (const phrase of protectedPhrases(caseFile, persona)) {
        const protectedText = normalize(phrase);
        if (protectedText) expect(text, `${persona.id}: ${phrase}`).not.toContain(` ${protectedText} `);
      }
    }
  });

  it("does not reuse another persona's example phrases", () => {
    const examples = caseFile.personas.flatMap((persona) => persona.personality.rules.examplePhrases ?? []).map(normalize);
    expect(new Set(examples).size).toBe(examples.length);
  });
});
