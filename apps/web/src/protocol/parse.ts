/**
 * Lenient parsers for server → web messages (CONTRACTS §2 "Forward compatibility (0.3.1)", §4 0.2.2).
 * They never throw: malformed JSON, an unknown `type` or a known type missing a field the UI reads
 * returns `undefined` and is logged once per kind. Only the discriminant and the fields the UI
 * reads are checked; extra fields pass through unchanged.
 */
import type {
  BodyPoint,
  BodyRegion,
  DiagnosticMethod,
  DiagnosticResult,
  EmotionLabel,
  ImagingRegion,
  LabValue,
  TextTurnEvent,
  VipStateEvent,
} from "@vip/shared";

/** Sink for parser warnings; `key` identifies the kind of problem (used to log each kind once). */
export type WarnFn = (key: string, detail?: unknown) => void;

/**
 * Every EmotionLabel of @vip/shared (runtime.ts `EMOTION_LABELS`, §5 0.2.0, #94: neutral + Anam's 11 cues), as a
 * local runtime list: the web app imports only types from @vip/shared.
 */
export const EMOTION_LABELS = [
  "neutral",
  "happy",
  "warm",
  "playful",
  "curious",
  "supportive",
  "concerned",
  "sad",
  "surprised",
  "angry",
  "distressed",
  "laughter",
] as const satisfies readonly EmotionLabel[];

// Compile-time check: EmotionLabel has no member missing from EMOTION_LABELS.
const EMOTION_LABELS_COMPLETE: [Exclude<EmotionLabel, (typeof EMOTION_LABELS)[number]>] extends [never]
  ? true
  : false = true;
void EMOTION_LABELS_COMPLETE;

/**
 * Every BodyRegion of @vip/shared (case.ts `BODY_REGIONS`), as a local runtime list: the web app imports only
 * types from @vip/shared.
 */
export const BODY_REGIONS = [
  "head",
  "neck",
  "chest",
  "abdomen",
  "pelvis",
  "back",
  "left_arm",
  "right_arm",
  "left_leg",
  "right_leg",
] as const satisfies readonly BodyRegion[];

// Compile-time check: BodyRegion has no member missing from BODY_REGIONS.
const BODY_REGIONS_COMPLETE: [Exclude<BodyRegion, (typeof BODY_REGIONS)[number]>] extends [never] ? true : false = true;
void BODY_REGIONS_COMPLETE;

/**
 * Every DiagnosticMethod of @vip/shared (case.ts `DIAGNOSTIC_METHODS`), as a local runtime list in the order the
 * order menu shows them (OD-10, #78).
 */
export const ORDER_METHODS = ["xray", "mri", "labs", "ecg"] as const satisfies readonly DiagnosticMethod[];

// Compile-time check: DiagnosticMethod has no member missing from ORDER_METHODS.
const ORDER_METHODS_COMPLETE: [Exclude<DiagnosticMethod, (typeof ORDER_METHODS)[number]>] extends [never]
  ? true
  : false = true;
void ORDER_METHODS_COMPLETE;

/**
 * Every ImagingRegion of @vip/shared (case.ts `IMAGING_REGIONS`, #132), as a local runtime list in the order the
 * region picker shows them (#133).
 */
export const IMAGING_REGIONS = ["chest", "head", "hand", "knee", "lumbar_spine"] as const satisfies readonly ImagingRegion[];

// Compile-time check: ImagingRegion has no member missing from IMAGING_REGIONS.
const IMAGING_REGIONS_COMPLETE: [Exclude<ImagingRegion, (typeof IMAGING_REGIONS)[number]>] extends [never]
  ? true
  : false = true;
void IMAGING_REGIONS_COMPLETE;

/**
 * The only image URLs the web shows (#133): `DIAGNOSTIC_IMAGE_PATH` of @vip/shared (`/api/diagnostic-images/`) plus an
 * opaque image-bank id (`ib-` + 4 to 8 lowercase hex). Relative, so it goes to the API origin (dev: the Vite proxy).
 */
export const DIAGNOSTIC_IMAGE_URL_RE = /^\/api\/diagnostic-images\/ib-[0-9a-f]{4,8}$/;

/**
 * Wrap a warning sink so each key is forwarded only once.
 * @param sink Receiver of the first warning per key.
 * @returns A WarnFn that drops repeated keys.
 */
export function createWarnOnce(sink: WarnFn): WarnFn {
  const seen = new Set<string>();
  return (key, detail) => {
    if (seen.has(key)) return;
    seen.add(key);
    sink(key, detail);
  };
}

/** Default sink: console.warn, once per key (the try-out run fails on console errors, not warnings). */
const defaultWarn: WarnFn = createWarnOnce((key, detail) => console.warn(`[vip] ignored message: ${key}`, detail));

type Json = Record<string, unknown>;

/**
 * Narrow a value to a plain object.
 * @param value Any parsed JSON value.
 * @returns True if the value is a non-null, non-array object.
 */
function isObject(value: unknown): value is Json {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * Parse JSON without throwing.
 * @param text Raw message text.
 * @param warn Warning sink.
 * @returns The parsed object, or undefined (warned) if it is not JSON or not an object.
 */
function parseObject(text: string, warn: WarnFn): Json | undefined {
  try {
    const value: unknown = JSON.parse(text);
    if (isObject(value)) return value;
  } catch {
    // fall through to the warning below
  }
  warn("malformed_json", text.slice(0, 200));
  return undefined;
}

/**
 * Check that the named fields of an object have the given primitive types.
 * @param value The object.
 * @param fields Field name → expected `typeof`.
 * @returns True if every field matches.
 */
function hasFields(value: Json, fields: Record<string, "string" | "number" | "boolean" | "object">): boolean {
  return Object.entries(fields).every(([name, type]) => typeof value[name] === type && value[name] !== null);
}

/**
 * Check the fields of a `turn_debug` event that the tutor view reads (revealedSoFar, DebugPanel).
 * @param value The event object.
 * @returns True if `debug.turn` is a number and the release / commit lists are arrays.
 */
function isTurnDebug(value: Json): boolean {
  const { debug, commit } = value;
  return (
    isObject(debug) &&
    isObject(commit) &&
    typeof debug.turn === "number" &&
    Array.isArray(debug.released) &&
    Array.isArray(debug.iceReleased) &&
    Array.isArray(commit.revealed) &&
    Array.isArray(commit.iceRevealed)
  );
}

/**
 * Drop malformed optional trail fields of a valid `turn_debug` (§2 0.3.9, #49): `debug.source` must be one of
 * `llm` / `rules` / `fallback` and `debug.events` an array of strings; anything else is removed (the event stays).
 * @param value A `turn_debug` event that passed {@link isTurnDebug}.
 * @param warn Warning sink.
 * @returns The event, with invalid `source` / `events` removed.
 */
function cleanTurnDebug(value: Json, warn: WarnFn): VipStateEvent {
  const debug = { ...(value.debug as Json) };
  let changed = false;
  if ("source" in debug && debug.source !== "llm" && debug.source !== "rules" && debug.source !== "fallback") {
    delete debug.source;
    changed = true;
  }
  if ("events" in debug && !(Array.isArray(debug.events) && debug.events.every((e) => typeof e === "string"))) {
    delete debug.events;
    changed = true;
  }
  if (!changed) return value as VipStateEvent;
  warn("invalid_field:turn_debug", value);
  return { ...value, debug } as unknown as VipStateEvent;
}

/**
 * Check the shape of a `case_debug` payload (§2 0.3.7): the fields the tutor panel reads.
 * @param value The event's `case`.
 * @returns True if persona is an object and facts / ice / pertinentNegatives are arrays.
 */
function isCaseDebug(value: unknown): boolean {
  return (
    isObject(value) &&
    isObject(value.persona) &&
    typeof value.doorNote === "string" &&
    Array.isArray(value.facts) &&
    Array.isArray(value.ice) &&
    Array.isArray(value.pertinentNegatives)
  );
}

/**
 * Check one point of a `patient_body` event.
 * @param value One entry of `points`.
 * @returns True if the region is known and `felt` is an array of strings.
 */
function isBodyPoint(value: unknown): value is BodyPoint {
  return (
    isObject(value) &&
    (BODY_REGIONS as readonly unknown[]).includes(value.region) &&
    Array.isArray(value.felt) &&
    value.felt.every((f) => typeof f === "string")
  );
}

/**
 * Validate a `patient_body` event: `points` must be an array; points with an unknown region or a malformed
 * `felt` list are dropped (warned once), the rest is kept.
 * @param value The event object.
 * @param warn Warning sink.
 * @returns The event with only valid points, or undefined if `turn` or `points` is malformed.
 */
function toBodyEvent(value: Json, warn: WarnFn): VipStateEvent | undefined {
  if (!hasFields(value, { turn: "number" }) || !Array.isArray(value.points)) {
    warn("invalid_state:patient_body", value);
    return undefined;
  }
  const points = value.points.filter(isBodyPoint);
  if (points.length !== value.points.length) warn("invalid_body_point", value.points);
  return { ...value, points } as VipStateEvent;
}

/**
 * Copy one lab row field by field (`name`, `value`, `unit`, `ref`), so no extra key (e.g. an abnormal marker) passes.
 * @param value One entry of `labs`.
 * @returns The row, or undefined if a field is missing or has the wrong type.
 */
function toLabValue(value: unknown): LabValue | undefined {
  if (!isObject(value)) return undefined;
  const { name, value: v, unit, ref } = value;
  if (typeof name !== "string" || typeof unit !== "string" || typeof ref !== "string") return undefined;
  if (typeof v !== "string" && !(typeof v === "number" && Number.isFinite(v))) return undefined;
  return { name, value: v, unit, ref };
}

/**
 * Validate one diagnostic result (§2 0.3.10 `diagnostic_result.result`, §4 0.2.3 `OrderResponse.result`) and copy it
 * field by field: only `method`, `available`, `title`, `labs` rows (name, value, unit, ref), `report`
 * (findings, impression), `region` and `image` (url, attribution) are kept, so nothing that could mark a value as
 * abnormal reaches the UI. An unknown `region` or an `image` whose url is not `DIAGNOSTIC_IMAGE_URL_RE` (another
 * origin, another path) is dropped with a warning; the rest of the result is kept (#133). Labs / ECG results keep
 * neither field.
 * @param value The parsed result.
 * @param warn Warning sink (default: console.warn once per key).
 * @returns A new result object, or undefined (warned) if the method is unknown or a field is malformed.
 */
export function toDiagnosticResult(value: unknown, warn: WarnFn = defaultWarn): DiagnosticResult | undefined {
  const invalid = (): undefined => {
    warn("invalid_diagnostic_result", value);
    return undefined;
  };
  if (!isObject(value)) return invalid();
  const { method, available, title, labs, report, region, image } = value;
  if (!(ORDER_METHODS as readonly unknown[]).includes(method) || typeof available !== "boolean") return invalid();
  const result: DiagnosticResult = { method: method as DiagnosticMethod, available };
  if (title !== undefined) {
    if (typeof title !== "string") return invalid();
    result.title = title;
  }
  if (labs !== undefined) {
    if (!Array.isArray(labs)) return invalid();
    const rows = labs.map(toLabValue);
    if (rows.some((r) => r === undefined)) return invalid();
    result.labs = rows as LabValue[];
  }
  if (report !== undefined) {
    if (!isObject(report) || typeof report.findings !== "string") return invalid();
    if (report.impression !== undefined && typeof report.impression !== "string") return invalid();
    result.report = { findings: report.findings };
    if (typeof report.impression === "string") result.report.impression = report.impression;
  }
  // Labs / ECG never carry a region or an image (CONTRACTS §2): such fields are dropped, never shown.
  const imaging = method === "xray" || method === "mri";
  if (region !== undefined && imaging) {
    if ((IMAGING_REGIONS as readonly unknown[]).includes(region)) result.region = region as ImagingRegion;
    else warn("invalid_diagnostic_region", region);
  }
  if (image !== undefined && imaging) {
    if (
      isObject(image) &&
      typeof image.url === "string" &&
      DIAGNOSTIC_IMAGE_URL_RE.test(image.url) &&
      typeof image.attribution === "string"
    ) {
      result.image = { url: image.url, attribution: image.attribution };
    } else warn("invalid_diagnostic_image", image);
  }
  return result;
}

/**
 * Validate a parsed `VipStateEvent` (voice: one `vip.state` message; text: the `event` of a `state` SSE event).
 * A `patient_emotion` with an unknown label is dropped (the face keeps its last state); its intensity is clamped to 0..1.
 * @param value Parsed JSON value.
 * @param warn Warning sink (default: console.warn once per key).
 * @returns The event, or undefined if it is unknown or malformed.
 */
export function toStateEvent(value: unknown, warn: WarnFn = defaultWarn): VipStateEvent | undefined {
  if (!isObject(value) || typeof value.type !== "string") {
    warn("state_without_type", value);
    return undefined;
  }
  const invalid = (): undefined => {
    warn(`invalid_state:${String(value.type)}`, value);
    return undefined;
  };
  switch (value.type) {
    case "session_started":
      return hasFields(value, { sessionId: "string", personaName: "string", doorNote: "string" })
        ? (value as VipStateEvent)
        : invalid();
    case "patient_emotion": {
      if (!hasFields(value, { emotion: "string", intensity: "number" })) return invalid();
      if (!(EMOTION_LABELS as readonly string[]).includes(value.emotion as string)) {
        warn(`unknown_emotion:${String(value.emotion)}`, value);
        return undefined;
      }
      const intensity = Math.min(1, Math.max(0, value.intensity as number));
      return { ...value, intensity } as VipStateEvent;
    }
    case "turn_debug":
      return isTurnDebug(value) ? cleanTurnDebug(value, warn) : invalid();
    case "case_debug":
      return isCaseDebug(value.case) ? (value as VipStateEvent) : invalid();
    case "patient_body":
      return toBodyEvent(value, warn);
    case "diagnostic_result": {
      const result = toDiagnosticResult(value.result, warn);
      return result === undefined ? undefined : { type: "diagnostic_result", result };
    }
    case "session_ended":
      return hasFields(value, { reason: "string" }) ? (value as VipStateEvent) : invalid();
    case "error":
      return hasFields(value, { message: "string", recoverable: "boolean" }) ? (value as VipStateEvent) : invalid();
    default:
      warn(`unknown_state_type:${value.type}`, value);
      return undefined;
  }
}

/**
 * Parse one `vip.state` text message (voice mode).
 * @param text Raw message text.
 * @param warn Warning sink (default: console.warn once per key).
 * @returns The event, or undefined if it is malformed or unknown.
 */
export function parseStateEvent(text: string, warn: WarnFn = defaultWarn): VipStateEvent | undefined {
  const value = parseObject(text, warn);
  return value === undefined ? undefined : toStateEvent(value, warn);
}

/**
 * Parse the `data:` of one text-mode SSE event.
 * @param text Raw `data:` text.
 * @param warn Warning sink (default: console.warn once per key).
 * @returns The event, or undefined if it is malformed or unknown.
 */
export function parseTextTurnEvent(text: string, warn: WarnFn = defaultWarn): TextTurnEvent | undefined {
  const value = parseObject(text, warn);
  if (value === undefined) return undefined;
  const invalid = (): undefined => {
    warn(`invalid_event:${String(value.type)}`, value);
    return undefined;
  };
  switch (value.type) {
    case "patient_delta":
      return hasFields(value, { text: "string" }) ? (value as TextTurnEvent) : invalid();
    case "patient_done":
      return hasFields(value, { text: "string", turn: "number" }) ? (value as TextTurnEvent) : invalid();
    case "error":
      return hasFields(value, { message: "string" }) ? (value as TextTurnEvent) : invalid();
    case "state": {
      const event = toStateEvent(value.event, warn);
      return event === undefined ? undefined : ({ ...value, event } as TextTurnEvent);
    }
    default:
      warn(`unknown_type:${String(value.type)}`, value);
      return undefined;
  }
}
