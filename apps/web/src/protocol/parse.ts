/**
 * Lenient parsers for server → web messages (CONTRACTS §2 "Forward compatibility (0.3.1)", §4 0.2.2).
 * They never throw: malformed JSON, an unknown `type` or a known type missing a field the UI reads
 * returns `undefined` and is logged once per kind. Only the discriminant and the fields the UI
 * reads are checked; extra fields pass through unchanged.
 */
import type { EmotionLabel, TextTurnEvent, VipStateEvent } from "@vip/shared";

/** Sink for parser warnings; `key` identifies the kind of problem (used to log each kind once). */
export type WarnFn = (key: string, detail?: unknown) => void;

/** Every EmotionLabel of @vip/shared (runtime.ts), as a runtime list. */
export const EMOTION_LABELS = [
  "calm",
  "anxious",
  "irritated",
  "sad",
  "in_pain",
  "embarrassed",
  "relieved",
  "guarded",
] as const satisfies readonly EmotionLabel[];

// Compile-time check: EmotionLabel has no member missing from EMOTION_LABELS.
const EMOTION_LABELS_COMPLETE: [Exclude<EmotionLabel, (typeof EMOTION_LABELS)[number]>] extends [never]
  ? true
  : false = true;
void EMOTION_LABELS_COMPLETE;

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
      return isTurnDebug(value) ? (value as VipStateEvent) : invalid();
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
