/**
 * Versioned prompt for the LLM drafter that turns guideline excerpts into a DiseaseModule JSON.
 * Bump {@link DISEASE_PROMPT_VERSION} on ANY text change (it is part of the cache key, #128).
 */
import { z } from "zod";
import { DiseaseModule } from "./schema.js";

/** Prompt version; part of the response-cache key and written into `drafter.promptVersion`. */
export const DISEASE_PROMPT_VERSION = "disease-draft/v1";

/** System prompt (English). */
export const DISEASE_SYSTEM_PROMPT = `You draft a structured disease module for a medical-education patient simulator.
You are given short excerpts of a clinical guideline, each with an id (E01, E02, ...). Output ONE JSON object that
conforms exactly to the provided JSON schema. Rules:
1. Use ONLY information in the excerpts. Do not add medical facts from memory. If the excerpts do not support an item, omit it.
2. Every item must cite at least one excerpt id in "cites", and only ids that exist in the input.
3. Numbers: never invent any. Numbers (ages, points, percentages, weights) may only appear in the numeric fields of the schema
   (constraints ageMin/ageMax/weight, differential shareMinPct/shareMaxPct, scoreItems points, scoreBands minPoints/maxPoints/approxPct),
   and must be copied from the excerpts, except "weight" which is an author-judgement sampling multiplier (set weightBasis "author_judgement").
   Free-text fields must contain no digits at all: write numbers as words or leave them out (no doses, durations, lab values, blood pressures).
4. Symptoms: give "truth" (clinical wording), "lay" (what a layperson says, never more than the truth), a disclosure stage
   (spontaneous, open_question, specific_question, follow_up) and what the student must ask to reveal it.
5. Pertinent negatives are findings the patient does NOT have, chosen from the differential; link them with "rulesOut".
6. Red flags are features that would mean the situation is not stable disease; "expectedInThisDisease" must be false for them.
7. Set "llmDrafted": true, "review": "unreviewed". Write all text in English. Do not include any patient identity or persona detail.`;

/**
 * Build the chat messages and JSON schema for the drafter call.
 * @param args.diseaseId - Registry id, e.g. `disease:angina-stable`.
 * @param args.diseaseLabel - Disease label, e.g. `stable angina pectoris (chronic coronary syndrome)`.
 * @param args.excerptsMarkdown - Contents of the excerpts file.
 * @returns `{ promptVersion, system, user, jsonSchema }` for an LLM client with structured outputs.
 */
export function buildDiseaseDraftRequest(args: { diseaseId: string; diseaseLabel: string; excerptsMarkdown: string }): {
  promptVersion: string;
  system: string;
  user: string;
  jsonSchema: unknown;
} {
  return {
    promptVersion: DISEASE_PROMPT_VERSION,
    system: DISEASE_SYSTEM_PROMPT,
    user: `Disease id: ${args.diseaseId}\nDisease: ${args.diseaseLabel}\nSetting: GP (primary care)\n\nGuideline excerpts:\n\n${args.excerptsMarkdown}`,
    jsonSchema: z.toJSONSchema(DiseaseModule),
  };
}
