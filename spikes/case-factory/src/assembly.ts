/**
 * Author-written assembly data of one disease (scenario text, trigger vocabulary per symptom, extra facts with numbers,
 * exam findings, labs). Everything numeric that the module does not carry lives here, so no number of the case file is
 * ever LLM-chosen (#125 B3). Loaded and validated with zod; hashed into the lock.
 */
import { readFileSync } from "node:fs";
import { z } from "zod";
import type { MvpFact } from "@vip/shared";

/** Zod schema of `registry/diseases/<name>.assembly.json`. */
export const AssemblySchema = z.object({
  schema: z.literal("case-factory-assembly/0.1"),
  disease: z.string(),
  note: z.string().optional(),
  scenario: z.object({
    setting: z.enum(["GP", "ED", "hospital"]),
    task: z.enum(["history_taking", "breaking_bad_news"]),
    doorNote: z.string(),
    chiefComplaint: z.string(),
    learningObjectives: z.array(z.string()),
  }),
  referencePathRef: z.string(),
  symptomFacts: z.record(z.string(), z.object({
    triggers: z.array(z.string()),
    keywords: z.array(z.string()).optional(),
    body: z.object({ region: z.string(), felt: z.string() }).optional(),
  })),
  extraFacts: z.array(z.object({
    id: z.string(),
    category: z.string(),
    relevance: z.enum(["key", "risk_factor", "background", "red_herring"]),
    truth: z.string(),
    lay: z.string(),
    vague: z.string().optional(),
    reveal: z.string(),
    triggers: z.array(z.string()),
    keywords: z.array(z.string()).optional(),
    /** The persona may lie about this fact (the lie text comes from the binding drafter). */
    lieAllowed: z.boolean().optional(),
    /** Topic of the fact; the lie is resolved by `follow_up:<lieTopic>`. */
    lieTopic: z.string().optional(),
  })),
  conditions: z.array(z.object({ id: z.string(), label: z.string(), role: z.string() })),
  exam: z.array(z.record(z.string(), z.unknown())),
  diagnostics: z.record(z.string(), z.unknown()),
});

/** Parsed assembly data. */
export type Assembly = z.infer<typeof AssemblySchema>;

/**
 * Load an assembly file.
 * @param path Absolute path of the `.assembly.json` file.
 * @returns The parsed data and the raw text (for the lock hash).
 * @throws On invalid JSON or a schema mismatch.
 */
export function loadAssembly(path: string): { assembly: Assembly; text: string } {
  const text = readFileSync(path, "utf8");
  return { assembly: AssemblySchema.parse(JSON.parse(text)), text };
}

/** A fact the drafter may see, with what the persona may change about it. */
export interface FactView {
  fact: MvpFact;
  /** Topic a lie about this fact is resolved with (`follow_up:<topic>`); undefined = no lie allowed. */
  lieTopic?: string;
}
