/**
 * T-CM11: the zod schema of the brain's JSON output and the parser in front of it.
 * Principle: label lists are repaired (unknown labels dropped), structure is strict (unknown keys, bad enums and
 * wrong types reject). Content rules (evidence found, ids known, stage steps, ranges) belong to the engine guard.
 * Since #80 (T-CM42) the parser is lenient where that is safe: unknown keys are stripped and an invalid optional
 * part (`appraisal` or one of its deltas, `direction` or its `refs`, `end`, `reason`, one analysis topic or
 * act, one deflection) is dropped, each with a `brain_lenient:<path>` event on `BrainDecision.events`. Since #91 (R4)
 * an invalid single `releases[i]` / `iceReleases[i]` is dropped too, with event `brain_lenient:<issue path>=<bad
 * value>` (value sanitised to `[a-z_]{1,12}`, left out when it is not a string or missing), e.g.
 * `brain_lenient:releases.0.toStage=done`. Since #215 an invalid / missing `addressedBy` alone keeps the release with
 * the field defaulted to `direct` (event `brain_lenient:releases.0.addressedBy=<bad value>`; it only labels the log line). The analysis structure, the release lists themselves and the root stay
 * strict: any other defect rejects the decision (`schema`, with the first such issue's path on `BrainError.path`).
 * Since #104 (D-CM69) the brain no longer writes `lie`; a stray or recorded `lie` key is a legacy key, removed silently
 * (no event, no error), so old recordings replay unchanged.
 * Since the #135 follow-up (T-LM13) `analysis.acts` itself is lenient too (live log: `brain_error:schema:analysis.acts`
 * rejected a whole order turn): a missing / `null` / non-list value becomes a list (a string is split into labels on
 * `, ; |` and line breaks, anything else gives `[]`), an object item `{act|label|type|name: "<act>"}` becomes its label, and labels are
 * lower-cased with spaces / hyphens as `_`; each such coercion adds `brain_lenient:analysis.acts`. Unknown labels are
 * dropped as before. An act releases nothing on its own, so a lost act never reveals anything.
 */
import { z } from "zod";
import { STAGE_NOTE_MAX_CHARS, type BrainDecision, type QuestionTopic } from "@vip/shared";
import { QUESTION_TOPICS, isQuestionTopic } from "../director/caseView.js";
import {
  ADDRESSED_BY,
  APPRAISAL_KEYS,
  DEFLECTION_REASONS,
  RELEASE_STAGES,
  STAGE_INTENTS,
  STUDENT_ACTS,
} from "./vocab.js";
import { orderDropTarget, orderItemSchema, repairOrders } from "./orders.js"; // #135: the optional `orders` key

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
   * `schema` only (#80): the sanitised path of the first issue that rejected the decision ({@link issuePath}, e.g.
   * `releases.0.toStage`, `root`); the engine logs it as `brain_error:schema:<path>`.
   */
  readonly path?: string;

  /**
   * @param code Machine-readable reason.
   * @param message Human-readable detail (never contains a key).
   * @param options Standard error options; `cause` keeps the underlying error; `path` (schema only) see above.
   */
  constructor(code: BrainErrorCode, message: string, options?: ErrorOptions & { path?: string }) {
    super(message, options);
    this.code = code;
    if (options?.path !== undefined) this.path = options.path;
  }
}

/** Prefix of the leniency event (#80): an invalid optional part or an unknown key was dropped. */
export const BRAIN_LENIENT_EVENT = "brain_lenient:";
/** Max length of a sanitised issue path in an event. */
export const ISSUE_PATH_MAX_CHARS = 80;
/** Max characters of a bad value in a release leniency event (#91 R4). */
export const BAD_VALUE_MAX_CHARS = 12;
/** Max lenient repair passes before the parser gives up (each pass fixes every droppable issue zod reported). */
const MAX_LENIENT_PASSES = 4;

/**
 * Sanitises a zod issue path for a turn-log event (#80): segments joined with `.`, array indices as digits, keys kept
 * only when they are short word characters (model-written keys can hold anything), else `?`; `root` for the empty
 * path; cut to ISSUE_PATH_MAX_CHARS.
 * @param path The issue path (possibly with an extra trailing key, e.g. an unrecognised one).
 * @returns The safe path string.
 */
export function issuePath(path: readonly PropertyKey[]): string {
  if (path.length === 0) return "root";
  const parts = path.map((seg) =>
    typeof seg === "number" ? String(seg) : typeof seg === "string" && /^[A-Za-z0-9_]{1,40}$/u.test(seg) ? seg : "?",
  );
  return parts.join(".").slice(0, ISSUE_PATH_MAX_CHARS);
}

/**
 * Sanitises a model-written bad value for a release leniency event (#91 R4): lower case, only `a-z` and `_` kept,
 * cut to BAD_VALUE_MAX_CHARS. Never echoes ids, digits or free text beyond that.
 * @param value The value at the failing path.
 * @returns The safe value, or undefined when the value is not a string or nothing is left.
 */
export function badValueText(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const safe = value.toLowerCase().replace(/[^a-z_]/g, "").slice(0, BAD_VALUE_MAX_CHARS);
  return safe.length ? safe : undefined;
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

/**
 * Strict schema of one BrainDecision, keys in the prompt's order (`OUTPUT_KEYS`: `appraisal`, `reason` last, #83).
 * Unknown keys reject at every level. Missing `releases`, `iceReleases`,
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
  orders: z.array(orderItemSchema).optional(), // #135: no default, absent when nothing is ordered
  direction: z
    .strictObject({
      intent: z.enum(STAGE_INTENTS),
      note: z.string().default(""),
      refs: z.array(z.union([factId, iceId])).optional(),
    })
    .optional(),
  end: z.boolean().optional(),
  appraisal: z
    .strictObject({
      deltas: z.partialRecord(z.enum(APPRAISAL_KEYS), z.number()),
      reason: z.string().default(""),
    })
    .optional(),
  reason: z.string().default(""),
});

/** Optional top-level keys where `null` means absent (strict structured outputs write `null` for unused keys). */
const NULLABLE_KEYS = ["appraisal", "direction", "end"] as const;

/**
 * Top-level keys the brain no longer writes (#104, D-CM69: `lie`), removed silently by the repair, whatever their
 * value: model output that still sends one, and recorded or replayed answers from before, parse as before minus it.
 */
export const LEGACY_DECISION_KEYS = ["lie"] as const;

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
 * Decides whether a list element may be dropped silently: only when its label is its sole defect.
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

/** Keys of an object act item whose string value is taken as the act label (`{"act":"greeting"}`). */
const ACT_ITEM_KEYS = ["act", "label", "type", "name"] as const;

/**
 * Lower-cases an act label and writes spaces / hyphens as `_` ("Open question" -> `open_question`).
 * @param label Model-written label.
 * @returns The normalised label.
 */
function normaliseActLabel(label: string): string {
  return label.trim().toLowerCase().replace(/[\s-]+/g, "_");
}

/**
 * T-LM13: makes `analysis.acts` a list of label strings where the model wrote something else (mutates `analysis`).
 * Missing / `null` / not a list -> a list (a string is split on commas, semicolons, bars or line breaks, never on
 * spaces, so "open question" stays one label; anything else `[]`); an object item with a string `act` / `label` / `type` / `name` -> that string; string items normalised
 * ({@link normaliseActLabel}). Other bad items stay for the lenient pass (`brain_lenient:analysis.acts.<n>`).
 * @param analysis The decision's `analysis` object.
 * @returns True when the value or an item had to be coerced (the caller adds `brain_lenient:analysis.acts`); the mere
 *   case / spacing normalisation of a string label is silent.
 */
function coerceActs(analysis: Record<string, unknown>): boolean {
  const raw = analysis.acts;
  if (!Array.isArray(raw)) {
    analysis.acts =
      typeof raw === "string"
        ? raw
            .split(/[,;|\r\n]+/)
            .map((piece) => piece.trim())
            .filter(Boolean)
            .map(normaliseActLabel)
        : [];
    return true;
  }
  let coerced = false;
  analysis.acts = raw.map((item) => {
    if (typeof item === "string") return normaliseActLabel(item);
    if (isRecord(item)) {
      const key = ACT_ITEM_KEYS.find((k) => typeof item[k] === "string");
      if (key) {
        coerced = true;
        return normaliseActLabel(item[key] as string);
      }
    }
    return item;
  });
  return coerced;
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
 * Silent repairs on a freshly parsed decision object (mutated in place): legacy keys ({@link LEGACY_DECISION_KEYS})
 * and `null` optional keys removed, unknown
 * topics / acts / deflection topics dropped, ids without their `F-` / `I-` prefix dropped, `direction.note`
 * truncated to STAGE_NOTE_MAX_CHARS. An object element (topic, release, deflection) is dropped only when its
 * label is its sole defect; with any structural error too (unknown key, bad enum, missing field) it stays, so the
 * schema rejects it and the failure counts as `schema`. Values of an unexpected type are left for the schema.
 * @param obj Top-level object from JSON.parse.
 * @param events Sink for the `brain_lenient:analysis.acts` event of {@link coerceActs}.
 */
function repair(obj: Record<string, unknown>, events: string[]): void {
  for (const key of LEGACY_DECISION_KEYS) delete obj[key];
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
    if (coerceActs(analysis)) events.push(`${BRAIN_LENIENT_EVENT}analysis.acts`);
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
  repairOrders(obj); // #135: `orders: null` / `[]` and `region: null` removed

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
 * empty evidence, duplicates and out-of-range deltas pass through to the engine guard. On a failed validation the
 * lenient pass (#80, {@link applyLeniency}) strips unknown keys and drops invalid optional parts, then validates
 * again; each fix adds a `brain_lenient:<path>` event to `BrainDecision.events` (absent when nothing was fixed).
 * @param raw Complete model output text.
 * @returns The validated decision.
 * @throws {BrainError} `invalid_json` when the text is not JSON; `schema` when the JSON does not match the schema
 *   in a strict part (the release lists themselves, analysis structure, root), with `path` = the sanitised issue
 *   path.
 */
export function parseBrainDecision(raw: string): BrainDecision {
  const text = stripFence(raw.trim());
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch (err) {
    throw new BrainError("invalid_json", `brain output is not JSON: ${(err as Error).message}`, { cause: err });
  }
  const events: string[] = [];
  for (let pass = 0; ; pass += 1) {
    if (isRecord(value)) repair(value, events);
    const result = BrainDecisionSchema.safeParse(value);
    if (result.success) {
      return events.length ? { ...result.data, events: [...new Set(events)] } : result.data;
    }
    const fatal = isRecord(value) && pass < MAX_LENIENT_PASSES ? applyLeniency(value, result.error.issues, events) : result.error.issues[0];
    if (fatal) {
      throw new BrainError("schema", `brain output does not match the schema:\n${z.prettifyError(result.error)}`, {
        cause: result.error,
        path: issuePath(fatal.path),
      });
    }
  }
}

/** One zod issue as the leniency pass reads it. */
type Issue = z.core.$ZodIssue;

/**
 * Lenient pass (#80) over one failed parse: strips unknown keys and drops invalid optional parts (see the file
 * header), recording `brain_lenient:<path>` events. Mutates `obj` only when every issue is droppable.
 * @param obj The decision object (already repaired).
 * @param issues The zod issues of the failed parse.
 * @param events Event sink.
 * @returns The first issue that cannot be dropped (the decision is rejected; `obj` is left unchanged), or undefined
 *   when all issues were handled and the caller should parse again.
 */
function applyLeniency(obj: Record<string, unknown>, issues: readonly Issue[], events: string[]): Issue | undefined {
  const fatal = issues.find((i) => i.code !== "unrecognized_keys" && !isAddressedByIssue(i) && dropTarget(i.path) === undefined);
  if (fatal) return fatal;
  const targets = issues.filter((i) => i.code !== "unrecognized_keys" && !isAddressedByIssue(i)).map((i) => dropTarget(i.path)!);
  const insideDropped = (path: readonly PropertyKey[]): boolean =>
    targets.some((t) => t.length <= path.length && t.every((seg, k) => seg === path[k]));
  const removals = new Map<unknown[], Set<number>>();
  for (const issue of issues) {
    if (issue.code === "unrecognized_keys") {
      if (insideDropped(issue.path)) continue; // the whole part goes; one event for it is enough
      const holder = at(obj, issue.path);
      for (const key of issue.keys) {
        if (isRecord(holder)) delete holder[key];
        events.push(`${BRAIN_LENIENT_EVENT}${issuePath([...issue.path, key])}`);
      }
      continue;
    }
    if (isAddressedByIssue(issue)) {
      // #215: the field is only a label in the guard's log line; keep the release and default it.
      const bad = badValueText(at(obj, issue.path));
      const holder = at(obj, issue.path.slice(0, -1));
      if (isRecord(holder)) holder.addressedBy = DEFAULT_ADDRESSED_BY;
      events.push(`${BRAIN_LENIENT_EVENT}${issuePath(issue.path)}${bad ? `=${bad}` : ""}`);
      continue;
    }
    const target = dropTarget(issue.path)!;
    const releaseItem = target[0] === "releases" || target[0] === "iceReleases";
    const bad = releaseItem ? badValueText(at(obj, issue.path)) : undefined;
    const parent = at(obj, target.slice(0, -1));
    const last = target[target.length - 1]!;
    if (Array.isArray(parent) && typeof last === "number") {
      const set = removals.get(parent) ?? new Set<number>();
      set.add(last);
      removals.set(parent, set);
    } else if (isRecord(parent) && typeof last === "string") {
      delete parent[last];
    }
    // #91 R4: a release item names the failing field and its bad value; other parts name the dropped part.
    events.push(`${BRAIN_LENIENT_EVENT}${releaseItem ? issuePath(issue.path) : issuePath(target)}${bad ? `=${bad}` : ""}`);
  }
  for (const [arr, idx] of removals) for (const i of [...idx].sort((a, b) => b - a)) arr.splice(i, 1);
  return undefined;
}

/** Value a release's invalid `addressedBy` is replaced with (#215). */
const DEFAULT_ADDRESSED_BY: BrainDecision["releases"][number]["addressedBy"] = "direct";

/**
 * Whether an issue is the invalid `addressedBy` of one release item (#215): such a release is kept, the field defaulted.
 * @param issue A zod issue.
 * @returns True for a non-structural issue at `releases.<n>.addressedBy`.
 */
function isAddressedByIssue(issue: Issue): boolean {
  const [head, index, field] = issue.path;
  return issue.code !== "unrecognized_keys" && issue.path.length === 3 && head === "releases" && typeof index === "number" && field === "addressedBy";
}

/**
 * The optional part to drop for an issue at `path` (#80; release and ICE release items since #91 R4), or undefined
 * when the issue is in a strict part (the release lists themselves, the analysis structure, the root) and must reject
 * the decision.
 * @param path The issue path.
 * @returns Path of the part to delete (object key or array element).
 */
function dropTarget(path: readonly PropertyKey[]): PropertyKey[] | undefined {
  const [head, second, third] = path;
  if (head === "end") return [head];
  if (head === "reason" && path.length === 1) return ["reason"];
  if (head === "appraisal") {
    return second === "deltas" && typeof third === "string" && path.length === 3 ? ["appraisal", "deltas", third] : ["appraisal"];
  }
  if (head === "direction") return second === "refs" ? ["direction", "refs"] : ["direction"];
  if (head === "analysis" && (second === "topics" || second === "acts") && typeof third === "number") {
    return ["analysis", second, third];
  }
  if (head === "deflections" && typeof second === "number") return ["deflections", second];
  // #91 R4: one bad release / ICE release item is dropped, the others are kept.
  if ((head === "releases" || head === "iceReleases") && typeof second === "number") return [head, second];
  // #135: one bad order item is dropped (`brain_lenient:orders.<n>`), the others are kept.
  if (head === "orders") return orderDropTarget(path);
  return undefined;
}

/**
 * Value at a path inside a parsed JSON value.
 * @param root The value.
 * @param path Keys / indices.
 * @returns The nested value, or undefined.
 */
function at(root: unknown, path: readonly PropertyKey[]): unknown {
  let cur: unknown = root;
  for (const seg of path) {
    if (cur === null || typeof cur !== "object") return undefined;
    cur = (cur as Record<PropertyKey, unknown>)[seg];
  }
  return cur;
}
