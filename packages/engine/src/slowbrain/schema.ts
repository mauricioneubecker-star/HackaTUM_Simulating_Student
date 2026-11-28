/**
 * Slow brain (#105): the strict zod schema of its JSON plan and the parser in front of it. Strict means: unknown keys,
 * out-of-range numbers and over-long strings reject the whole plan (`SlowBrainError` `schema`); a rejected plan is
 * never partly used. Only missing optional lists default to empty.
 */
import { z } from "zod";

/** Affect dimensions the slow brain may steer (the affect model's own dimensions, never rapport). */
export const MOOD_KEYS = ["anxiety", "irritation", "sadness", "pain", "embarrassment"] as const;
/** Max characters of the directing note. */
export const NOTE_MAX_CHARS = 200;
/** Max phrases in `avoidPhrases`. */
export const AVOID_PHRASES_MAX = 8;
/** Max entries in `improvised` per plan. */
export const IMPROVISED_MAX = 8;

const unit = z.number().min(0).max(1);

/** The plan schema. */
export const SlowPlanSchema = z.strictObject({
  /** Partial affect target in [0,1]; the affect model drifts towards it (bounded step). */
  moodTarget: z
    .strictObject({
      anxiety: unit.optional(),
      irritation: unit.optional(),
      sadness: unit.optional(),
      pain: unit.optional(),
      embarrassment: unit.optional(),
    })
    .default({}),
  /** One directing note for the next turns (acting advice, no medical facts). */
  note: z.string().max(NOTE_MAX_CHARS).default(""),
  /** Non-medical details the patient has invented so far (to keep consistent). */
  improvised: z
    .array(z.strictObject({ key: z.string().min(1).max(40), value: z.string().min(1).max(120) }))
    .max(IMPROVISED_MAX)
    .default([]),
  /** Phrases the patient keeps repeating and should avoid. */
  avoidPhrases: z.array(z.string().min(1).max(60)).max(AVOID_PHRASES_MAX).default([]),
});

/** A validated slow-brain plan. */
export type SlowPlan = z.infer<typeof SlowPlanSchema>;

/** Why a slow call produced no plan; logged as `slow_brain_error:<code>`. */
export type SlowBrainErrorCode = "timeout" | "aborted" | "llm_error" | "empty" | "invalid_json" | "schema";

/** A slow call that produced no usable plan. The message never contains model output (it may echo case text). */
export class SlowBrainError extends Error {
  override readonly name = "SlowBrainError";

  /**
   * @param code Machine-readable reason.
   * @param options Standard error options (`cause`).
   */
  constructor(
    readonly code: SlowBrainErrorCode,
    options?: ErrorOptions,
  ) {
    super(`slow brain: ${code}`, options);
  }
}

/**
 * Parse the model's answer into a plan.
 * @param text Raw answer: one JSON object, optionally inside a code fence.
 * @returns The validated plan.
 * @throws {SlowBrainError} `empty`, `invalid_json` or `schema`.
 */
export function parseSlowPlan(text: string): SlowPlan {
  let body = text.trim();
  if (!body) throw new SlowBrainError("empty");
  const fence = /^```(?:json)?\s*([\s\S]*?)\s*```$/i.exec(body);
  if (fence) body = fence[1]!.trim();
  let json: unknown;
  try {
    json = JSON.parse(body);
  } catch (cause) {
    throw new SlowBrainError("invalid_json", { cause });
  }
  const parsed = SlowPlanSchema.safeParse(json);
  if (!parsed.success) throw new SlowBrainError("schema", { cause: parsed.error });
  return parsed.data;
}

/** Plan JSON with nothing to say; what the free `replay` client answers a slow-brain request with. */
export const EMPTY_PLAN_JSON = JSON.stringify({ moodTarget: {}, note: "", improvised: [], avoidPhrases: [] });
