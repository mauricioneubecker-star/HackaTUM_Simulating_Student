/**
 * Strict output schema of the fusion/binding drafter (`binding-draft@2`). The LLM picks wording, ids, topics and coarse
 * gates only; every number (rapport thresholds) is mapped by code from an enum, so no number is LLM-chosen (#125 B3).
 * Since @2 (#148, D-CM55) code decides the lie: the `lie` field exists only when code picked one, and it holds only the
 * wording (`stated`, `onCaught`). All fields are required (strict Structured Outputs); optional values are `.nullable()`.
 */
import { z } from "zod";
import { QUESTION_TOPICS } from "../../../../packages/engine/src/cases/schema.js";

/** Version of the drafter prompt; part of the cache key and the lock. */
export const BINDING_PROMPT_VERSION = "binding-draft@2";

/**
 * Coarse rapport gate; code maps it to a threshold. `ice-gates@1` (#128) used these absolute values, which ignore
 * `rapportStart` (a patient starting at 0.61 has its low and medium gates always open, #163). Kept for reference.
 */
export const RAPPORT_GATES = { none: undefined, low: 0.35, medium: 0.55, high: 0.7 } as const;
export type RapportGate = keyof typeof RAPPORT_GATES;

/** Version of the ICE gate mapping; recorded in the lock (`promptVersions["ice-gates"]`, #163). */
export const ICE_GATES_VERSION = "ice-gates@2";

/**
 * `ice-gates@2` (#163): rapport above `rapportStart` per coarse gate, about one, two or three warm turns (the
 * hand-written cases gate ICE at start + 0.2). Same idea as the lie gate (D-CM55).
 */
export const ICE_GATE_MARGINS = { low: 0.1, medium: 0.2, high: 0.3 } as const;
/** Highest ICE rapport gate code sets. */
export const ICE_GATE_MAX = 0.95;

/**
 * Threshold of a coarse ICE gate (`ice-gates@2`): `min(0.95, rapportStart + margin)`, rounded to two places, and only
 * if that is above `rapportStart`; otherwise no gate (it could never be closed).
 * @param gate Coarse gate from the drafter.
 * @param rapportStart The persona's starting rapport.
 * @returns The threshold, or undefined for no gate.
 */
export function iceRapportGate(gate: RapportGate, rapportStart: number): number | undefined {
  if (gate === "none") return undefined;
  const g = Math.round(Math.min(ICE_GATE_MAX, rapportStart + ICE_GATE_MARGINS[gate]) * 100) / 100;
  return g > rapportStart ? g : undefined;
}

/**
 * Topics the case-factory LLM may pick for an ICE unlock. `cold_exposure` (D-CM71, #170) is left out on purpose: it is
 * a symptom-trigger topic, and listing it would change the schema in every cached prompt (the committed replay cache
 * would miss and need a paid regenerate).
 */
const ICE_UNLOCK_TOPICS = QUESTION_TOPICS.filter((t) => t !== "cold_exposure") as [(typeof QUESTION_TOPICS)[number], ...(typeof QUESTION_TOPICS)[number][]];

const IceDraft = z.object({
  type: z.enum(["idea", "concern", "expectation"]),
  text: z.string(),
  reveal: z.enum(["spontaneous", "open_question", "specific_question", "rapport"]),
  unlockTopics: z.array(z.enum(ICE_UNLOCK_TOPICS)),
  unlockByEmpathy: z.boolean(),
  rapportGate: z.enum(["none", "low", "medium", "high"]),
});

/** The drafter's part of a code-decided lie: only the wording. */
const LieWording = z.object({
  /** The false claim the patient makes instead of the truth (no numbers). */
  stated: z.string(),
  /** Short description of the reaction when caught, e.g. "embarrassed admission" (not a spoken line). */
  onCaught: z.string(),
});
export type LieWording = z.infer<typeof LieWording>;

const BaseDraft = z.object({
  opener: z.string(),
  mood: z.string(),
  innerMonologue: z.string(),
  exitLine: z.string(),
  ice: z.array(IceDraft),
  factOverrides: z.array(z.object({ factId: z.string(), lay: z.string().nullable(), vague: z.string().nullable() })),
});

/**
 * Build the schema for one (module, persona) pairing.
 * @param o.overridableFactIds Fact ids whose wording the persona may change.
 * @param o.lie Whether code decided a lie (#148): then the draft carries `lie: {stated, onCaught}`; else it has no lie field.
 * @returns Zod schema of the draft.
 */
export function buildBindingSchema(o: { overridableFactIds: string[]; lie: boolean }): z.ZodType<BindingDraft> {
  const factId = o.overridableFactIds.length ? z.enum(o.overridableFactIds as [string, ...string[]]) : z.string();
  const base = BaseDraft.extend({ factOverrides: z.array(z.object({ factId, lay: z.string().nullable(), vague: z.string().nullable() })) });
  return o.lie ? base.extend({ lie: LieWording }) : base;
}

/** Parsed binding draft (LLM form, before code maps it to a `Binding`); `lie` is present only when code decided one. */
export type BindingDraft = z.infer<typeof BaseDraft> & { lie?: LieWording };
