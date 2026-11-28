/**
 * Strict output schema of the fusion/binding drafter (`binding-draft@1`). The LLM picks wording, ids, topics and coarse
 * gates only; every number (rapport thresholds) is mapped by code from an enum, so no number is LLM-chosen (#125 B3).
 * All fields are required (strict Structured Outputs); optional values are `.nullable()`.
 */
import { z } from "zod";
import { QUESTION_TOPICS } from "../../../../packages/engine/src/cases/schema.js";

/** Version of the drafter prompt; part of the cache key and the lock. */
export const BINDING_PROMPT_VERSION = "binding-draft@1";

/** Coarse rapport gate; code maps it to a threshold. */
export const RAPPORT_GATES = { none: undefined, low: 0.35, medium: 0.55, high: 0.7 } as const;
export type RapportGate = keyof typeof RAPPORT_GATES;

const IceDraft = z.object({
  type: z.enum(["idea", "concern", "expectation"]),
  text: z.string(),
  reveal: z.enum(["spontaneous", "open_question", "specific_question", "rapport"]),
  unlockTopics: z.array(z.enum(QUESTION_TOPICS)),
  unlockByEmpathy: z.boolean(),
  rapportGate: z.enum(["none", "low", "medium", "high"]),
});

/**
 * Build the schema for one (module, persona) pairing.
 * @param o.overridableFactIds Fact ids whose wording the persona may change.
 * @param o.lieFactIds Fact ids the persona may lie about (empty = no lie).
 * @returns Zod schema of the draft.
 */
export function buildBindingSchema(o: { overridableFactIds: string[]; lieFactIds: string[] }) {
  const factId = o.overridableFactIds.length ? z.enum(o.overridableFactIds as [string, ...string[]]) : z.string();
  const lie = o.lieFactIds.length
    ? z.object({
        factId: z.enum(o.lieFactIds as [string, ...string[]]),
        stated: z.string(),
        caughtByEmpathy: z.boolean(),
        rapportGate: z.enum(["none", "low", "medium", "high"]),
        onCaught: z.string(),
        maintainStance: z.string(),
        doNotAdd: z.array(z.string()),
      }).nullable()
    : z.null();
  return z.object({
    opener: z.string(),
    mood: z.string(),
    innerMonologue: z.string(),
    exitLine: z.string(),
    ice: z.array(IceDraft),
    factOverrides: z.array(z.object({ factId, lay: z.string().nullable(), vague: z.string().nullable() })),
    lie,
  });
}

/** Parsed binding draft (LLM form, before code maps it to a `Binding`). */
export type BindingDraft = z.infer<ReturnType<typeof buildBindingSchema>>;
