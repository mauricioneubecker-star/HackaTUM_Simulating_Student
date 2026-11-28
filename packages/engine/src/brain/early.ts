/**
 * #83 lever 3 (research 15 T4 / L2): early resolution of the brain decision from the streamed JSON prefix.
 *
 * The brain writes its keys in {@link OUTPUT_KEYS} order, `reason` last (log-only, never used by the guard or the
 * actor). As soon as the top-level key `reason` has started, every key the Director needs (`analysis` …
 * `appraisal`) is complete, so the prefix up to the comma before `reason`, closed with `}`, is a complete decision
 * JSON. It goes through the same {@link parseBrainDecision} (repairs, #80 leniency), so the result equals the full
 * parse except `reason` (default `""`).
 *
 * Conservative by construction: only top-level keys are inspected (a scanner that tracks strings, escapes and
 * nesting), and the prefix is offered only when the keys before `reason` are known keys in strictly increasing
 * {@link OUTPUT_KEYS} order and include `analysis`. Anything else (keys out of order, duplicates, `reason` first, the
 * object already closed) returns undefined and the caller waits for the full text, as before.
 */
import { OUTPUT_KEYS } from "./prompt.js";

/** The top-level key whose start triggers the early resolve. */
export const EARLY_RESOLVE_KEY = "reason";
/** Event appended to `BrainDecision.events` when a decision was resolved early (CONTRACTS §3 0.2.14). */
export const BRAIN_EARLY_EVENT = "brain_early";

/**
 * Legacy keys the brain no longer writes, each with the key it used to stand before (#104, D-CM69: `lie` came after
 * `orders`, before `direction`). They keep their old rank, so a stray or recorded `lie` still resolves early; the
 * parser drops the key itself.
 */
const LEGACY_KEY_BEFORE: Readonly<Record<string, (typeof OUTPUT_KEYS)[number]>> = { lie: "direction" };

/**
 * Rank of each known top-level key: {@link OUTPUT_KEYS} with the legacy keys inserted at their old place.
 * @returns Key → rank.
 */
function keyRanks(): ReadonlyMap<string, number> {
  const order: string[] = [];
  for (const k of OUTPUT_KEYS) {
    for (const [legacy, before] of Object.entries(LEGACY_KEY_BEFORE)) if (before === k) order.push(legacy);
    order.push(k);
  }
  return new Map(order.map((k, i) => [k, i]));
}

const KEY_RANK = keyRanks();

/**
 * Reads `BRAIN_EARLY_RESOLVE`.
 * @param env Environment (usually process.env).
 * @returns False for `0`, `false`, `off`, `no` (any case); true otherwise (default on).
 */
export function earlyResolveFromEnv(env: Record<string, string | undefined>): boolean {
  const raw = env["BRAIN_EARLY_RESOLVE"]?.trim().toLowerCase();
  return !(raw === "0" || raw === "false" || raw === "off" || raw === "no");
}

/**
 * Index of the first `{` of the decision object: skips leading whitespace and one opening code fence line.
 * @param text Streamed text so far.
 * @returns Index of `{`, or -1 when not (yet) found.
 */
function objectStart(text: string): number {
  let i = 0;
  while (i < text.length && /\s/.test(text[i]!)) i += 1;
  if (text.startsWith("```", i)) {
    const nl = text.indexOf("\n", i);
    if (nl < 0) return -1;
    i = nl + 1;
    while (i < text.length && /\s/.test(text[i]!)) i += 1;
  }
  return text[i] === "{" ? i : -1;
}

/**
 * True when the keys are known decision keys in strictly increasing OUTPUT_KEYS order and include `analysis`.
 * @param keys Top-level keys before `reason`, in stream order.
 * @returns Whether the prefix may be resolved early.
 */
function inOrder(keys: readonly string[]): boolean {
  let last = -1;
  for (const k of keys) {
    const rank = KEY_RANK.get(k);
    if (rank === undefined || rank <= last || k === EARLY_RESOLVE_KEY) return false;
    last = rank;
  }
  return keys.includes("analysis");
}

/**
 * The complete decision JSON contained in a streamed prefix, once the top-level `reason` key has started.
 * @param text Streamed brain output so far.
 * @returns `{…all keys before reason}` as JSON text, or undefined when there is none yet, the prefix does not
 *   qualify (see the file header), or the whole object has already arrived (the caller then parses the full text).
 */
export function earlyDecisionText(text: string): string | undefined {
  const start = objectStart(text);
  if (start < 0) return undefined;
  const keys: string[] = [];
  let depth = 0;
  let inString = false;
  let escaped = false;
  let expectKey = false;
  let keyStart = -1;
  let lastTopComma = -1;
  let candidate: string | undefined;
  for (let i = start; i < text.length; i += 1) {
    const ch = text[i]!;
    if (inString) {
      if (escaped) escaped = false;
      else if (ch === "\\") escaped = true;
      else if (ch === '"') {
        inString = false;
        if (keyStart >= 0) {
          let key: unknown;
          try {
            key = JSON.parse(text.slice(keyStart, i + 1));
          } catch {
            return undefined;
          }
          keyStart = -1;
          if (candidate === undefined && key === EARLY_RESOLVE_KEY) {
            if (!(lastTopComma > start && inOrder(keys))) return undefined;
            // Keep scanning: if the whole object is already here, the full parse is as fast and keeps `reason`.
            candidate = `${text.slice(start, lastTopComma)}}`;
          }
          keys.push(String(key));
        }
      }
      continue;
    }
    switch (ch) {
      case '"':
        inString = true;
        if (depth === 1 && expectKey) {
          keyStart = i;
          expectKey = false;
        }
        break;
      case "{":
      case "[":
        depth += 1;
        if (depth === 1) expectKey = true;
        break;
      case "}":
      case "]":
        depth -= 1;
        if (depth <= 0) return undefined; // the object is complete: the full parse handles it (and keeps `reason`)
        break;
      case ",":
        if (depth === 1) {
          lastTopComma = i;
          expectKey = true;
        }
        break;
      default:
        break;
    }
  }
  return candidate;
}

/** Log line prefix when the drained full answer disagrees with an early decision (`brain_early_mismatch:<keys>`). */
export const BRAIN_EARLY_MISMATCH = "brain_early_mismatch:";

/**
 * JSON with object keys sorted, so two decisions compare by content, not key order.
 * @param value Any JSON value.
 * @returns Canonical JSON text.
 */
function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
  if (value !== null && typeof value === "object") {
    const entries = Object.entries(value as Record<string, unknown>)
      .filter(([, v]) => v !== undefined)
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
    return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${canonical(v)}`).join(",")}}`;
  }
  return JSON.stringify(value);
}

/**
 * Top-level keys (except `reason` and `events`) in which an early decision differs from the full parse of the same
 * answer: non-empty only when the model wrote a key after `reason` (out of the prompted order).
 * @param early The decision resolved early.
 * @param full The decision parsed from the complete text.
 * @returns Differing keys, sorted.
 */
export function earlyMismatch(early: object, full: object): string[] {
  const a = early as Record<string, unknown>;
  const b = full as Record<string, unknown>;
  const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
  keys.delete(EARLY_RESOLVE_KEY);
  keys.delete("events");
  keys.delete("raw"); // #120: log-only text, set by createBrain on the early decision only
  return [...keys].filter((k) => canonical(a[k]) !== canonical(b[k])).sort();
}
