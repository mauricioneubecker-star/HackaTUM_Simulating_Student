/**
 * T-CM11: the zod schema of the brain's JSON output and the parser in front of it.
 * Principle: label lists are repaired (unknown labels dropped), structure is strict (unknown keys, bad enums and
 * wrong types reject). Content rules (evidence found, ids known, stage steps, ranges) belong to the engine guard.
 */
import { z } from "zod";
import { STAGE_NOTE_MAX_CHARS, type BrainDecision, type QuestionTopic } from "@vip/shared";
import { QUESTION_TOPICS, isQuestionTopic } from "../director/caseView.js";
import {
  ADDRESSED_BY,
  APPRAISAL_KEYS,
  DEFLECTION_REASONS,
  LIE_ACTIONS,
  RELEASE_STAGES,
  STAGE_INTENTS,
  STUDENT_ACTS,
} from "./vocab.js";

/**
 * Why a brain call produced no decision; logged by the engine (`brain_error:<code>`). `input`: the input could not
 * be turned into a request (e.g. a persona id that is not in the case).
 */
export type BrainErrorCode =
  | "aborted"
  | "no_model"
  | "input"
  | "llm_error"
  | "empty"
  | "invalid_json"
  | "schema"
  | "replay_miss";

/** A brain call that produced no usable BrainDecision; the engine then runs the rule Director. */
export class BrainError extends Error {
  override readonly name = "BrainError";
  /** Machine-readable reason. */
  readonly code: BrainErrorCode;

  /**
   * @param code Machine-readable reason.
   * @param message Human-readable detail (never contains a key).
   * @param options Standard error options; `cause` keeps the underlying error.
   */
  constructor(code: BrainErrorCode, message: string, options?: ErrorOptions) {
    super(message, options);
    this.code = code;
  }
}

const factId = z.templateLiteral(["F-", z.string()]);
const iceId = z.templateLiteral(["I-", z.string()]);
const topic = z.enum(QUESTION_TOPICS);

const topicItemSchema = z.strictObject({ topic, evidence: z.string() });
const releaseItemSchema = z.strictObject({
  factId,
  toStage: z.enum(RELEASE_STAGES),
  addressedBy: z.enum(ADDRESSED_BY),
  evidence: z.string(),
});
const deflectionItemSchema = z.strictObject({ topic, reason: z.enum(DEFLECTION_REASONS) });
const lieSchema = z.strictObject({ factId, action: z.enum(LIE_ACTIONS) });

/**
 * Strict schema of one BrainDecision. Unknown keys reject at every level. Missing `releases`, `iceReleases`,
 * `deflections` default to `[]`; missing `reason`, `appraisal.reason`, `direction.note` default to `""`.
 * It does not repair: use parseBrainDecision for raw model output.
 */
export const BrainDecisionSchema: z.ZodType<BrainDecision> = z.strictObject({
  analysis: z.strictObject({
    topics: z.array(topicItemSchema),
    acts: z.array(z.enum(STUDENT_ACTS)),
  }),
  releases: z.array(releaseItemSchema).default([]),
  iceReleases: z.array(iceId).default([]),
  deflections: z.array(deflectionItemSchema).default([]),
  lie: lieSchema.optional(),
  appraisal: z
    .strictObject({
      deltas: z.partialRecord(z.enum(APPRAISAL_KEYS), z.number()),
      reason: z.string().default(""),
    })
    .optional(),
  direction: z
    .strictObject({
      intent: z.enum(STAGE_INTENTS),
      note: z.string().default(""),
      refs: z.array(z.union([factId, iceId])).optional(),
    })
    .optional(),
  end: z.boolean().optional(),
  reason: z.string().default(""),
});

/** Optional top-level keys where `null` means absent (strict structured outputs write `null` for unused keys). */
const NULLABLE_KEYS = ["lie", "appraisal", "direction", "end"] as const;

const STUDENT_ACT_SET: ReadonlySet<string> = new Set(STUDENT_ACTS);

/**
 * @param value Any JSON value.
 * @returns True for a non-null, non-array object.
 */
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * @param value Any JSON value.
 * @param prefix Required id prefix (`F-` or `I-`).
 * @returns True for a string without that prefix (such an id cannot be typed and is dropped).
 */
function isUntypeableId(value: unknown, prefix: "F-" | "I-"): boolean {
  return typeof value === "string" && !value.startsWith(prefix);
}

/**
 * Decides whether a list element (or the lie) may be dropped silently: only when its label is its sole defect.
 * @param item The element from JSON.
 * @param key The label key (`topic` or `factId`).
 * @param isBadLabel True when the element's label value is one the repair drops.
 * @param placeholder A valid label value that replaces the bad one for the structure check.
 * @param schema The element's strict item schema.
 * @returns True when the label is bad and the element with the placeholder label passes `schema`; otherwise
 *   false, so the element stays and BrainDecisionSchema rejects any structural error in it.
 */
function onlyLabelBad(
  item: unknown,
  key: "topic" | "factId",
  isBadLabel: (label: unknown) => boolean,
  placeholder: string,
  schema: z.ZodType,
): boolean {
  if (!isRecord(item) || !isBadLabel(item[key])) return false;
  return schema.safeParse({ ...item, [key]: placeholder }).success;
}

/**
 * Removes one surrounding Markdown code fence (```json … ``` or ``` … ```), if the whole text is fenced.
 * @param text Trimmed model output.
 * @returns The text inside the fence, or the text unchanged.
 */
function stripFence(text: string): string {
  const match = /^```[a-zA-Z]*[ \t]*\r?\n?([\s\S]*?)\r?\n?```$/.exec(text);
  return match ? match[1]!.trim() : text;
}

/**
 * Silent repairs on a freshly parsed decision object (mutated in place): `null` optional keys removed, unknown
 * topics / acts / deflection topics dropped, ids without their `F-` / `I-` prefix dropped, `direction.note`
 * truncated to STAGE_NOTE_MAX_CHARS. An object element (topic, release, deflection, lie) is dropped only when its
 * label is its sole defect; with any structural error too (unknown key, bad enum, missing field) it stays, so the
 * schema rejects it and the failure counts as `schema`. Values of an unexpected type are left for the schema.
 * @param obj Top-level object from JSON.parse.
 */
function repair(obj: Record<string, unknown>): void {
  for (const key of NULLABLE_KEYS) if (obj[key] === null) delete obj[key];

  const badTopic = (v: unknown): boolean => typeof v === "string" && !isQuestionTopic(v);
  const badFactId = (v: unknown): boolean => isUntypeableId(v, "F-");
  const validTopic: QuestionTopic = "smoking";

  const analysis = obj.analysis;
  if (isRecord(analysis)) {
    if (Array.isArray(analysis.topics)) {
      analysis.topics = analysis.topics.filter(
        (t) => !onlyLabelBad(t, "topic", badTopic, validTopic, topicItemSchema),
      );
    }
    if (Array.isArray(analysis.acts)) {
      analysis.acts = analysis.acts.filter((a) => !(typeof a === "string" && !STUDENT_ACT_SET.has(a)));
    }
  }

  if (Array.isArray(obj.deflections)) {
    obj.deflections = obj.deflections.filter(
      (d) => !onlyLabelBad(d, "topic", badTopic, validTopic, deflectionItemSchema),
    );
  }
  if (Array.isArray(obj.releases)) {
    obj.releases = obj.releases.filter((r) => !onlyLabelBad(r, "factId", badFactId, "F-x", releaseItemSchema));
  }
  if (Array.isArray(obj.iceReleases)) {
    obj.iceReleases = obj.iceReleases.filter((id) => !isUntypeableId(id, "I-"));
  }
  if (onlyLabelBad(obj.lie, "factId", badFactId, "F-x", lieSchema)) delete obj.lie;

  const direction = obj.direction;
  if (isRecord(direction)) {
    if (direction.refs === null) delete direction.refs;
    if (Array.isArray(direction.refs)) {
      direction.refs = direction.refs.filter(
        (id) => !(typeof id === "string" && !id.startsWith("F-") && !id.startsWith("I-")),
      );
    }
    if (typeof direction.note === "string") {
      const chars = Array.from(direction.note);
      if (chars.length > STAGE_NOTE_MAX_CHARS) direction.note = chars.slice(0, STAGE_NOTE_MAX_CHARS).join("");
    }
  }
}

/**
 * Parses raw brain output into a BrainDecision: trims, strips one code fence, parses JSON, applies the silent
 * repairs, then validates with BrainDecisionSchema (defaults filled). Well-formed but unknown fact / ICE ids,
 * empty evidence, duplicates and out-of-range deltas pass through to the engine guard.
 * @param raw Complete model output text.
 * @returns The validated decision.
 * @throws {BrainError} `invalid_json` when the text is not JSON; `schema` when the JSON does not match the schema.
 */
export function parseBrainDecision(raw: string): BrainDecision {
  const text = stripFence(raw.trim());
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch (err) {
    throw new BrainError("invalid_json", `brain output is not JSON: ${(err as Error).message}`, { cause: err });
  }
  if (isRecord(value)) repair(value);
  const result = BrainDecisionSchema.safeParse(value);
  if (!result.success) {
    throw new BrainError("schema", `brain output does not match the schema:\n${z.prettifyError(result.error)}`, {
      cause: result.error,
    });
  }
  return result.data;
}
