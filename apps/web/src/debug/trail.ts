/**
 * Turn-trail helpers for the tutor view (#49): per turn what the student did, what the Director released and from
 * which source, what the guards blocked or flagged, what was deflected and what was actually heard; plus the rapport
 * gate thresholds of the case, the ICE meter and the affect bars. Pure functions over `turn_debug` / `case_debug`
 * data; every label is derived from that data (no case ids or hidden wording in this module), so the student bundle
 * stays clean. Malformed optional fields are read as empty.
 */
import type { AffectState, CaseDebug, TurnLatency } from "@vip/shared";
import type { TurnDebugEvent } from "../state/session.js";

/** Where a release came from (#49): the guarded brain, the #80 rule floor, or the rule policy. */
export type ReleaseSource = "brain" | "rule_floor" | "rules";

/** Who produced a turn's plan (`TurnDebug.source`, §2 0.3.9). */
export type PlanSource = "llm" | "rules" | "fallback";

/** Tone of an event chip: `warn` = something went wrong or was caught, `info` = a guard adjusted the plan. */
export type EventTone = "warn" | "info";

/** One release of a turn (fact or ICE item). */
export interface TrailRelease {
  id: string;
  /** Target stage for facts; absent for ICE items. */
  stage?: string;
  /** ICE type for ICE items. */
  iceType?: string;
  source: ReleaseSource;
}

/** One notable log event of a turn. */
export interface TrailEvent {
  text: string;
  tone: EventTone;
}

/** One row of the turn trail. */
export interface TrailRow {
  turn: number;
  acts: string[];
  topics: string[];
  source?: PlanSource;
  /** Brain (or rule Director) wall time, ms. */
  brainMs?: number;
  releases: TrailRelease[];
  blocked: { factId: string; rule: string }[];
  flags: { kind: string; evidence: string }[];
  deflections: { topic: string; reason: string }[];
  /** Heard after the commit: facts with their new stage, ICE items without. */
  heard: { id: string; stage?: string }[];
  /** Released but cut off (not heard). */
  unheard: string[];
  /** Commit-time engine events (`missing_ref:…`, `leak_suspect:…`). */
  commitEvents: string[];
  /** Notable Director / guard / actor events of the turn (not repeated from `commitEvents` or `blocked`). */
  events: TrailEvent[];
}

/** One horizontal rapport gate line: a threshold and what it opens. */
export interface GateLine {
  value: number;
  labels: string[];
}

/** One rapport point per turn. */
export interface RapportPoint {
  turn: number;
  rapport: number;
}

/** ICE meter: per type whether an item of it was heard. */
export interface IceMeter {
  items: { type: "idea" | "concern" | "expectation"; heard: boolean }[];
  heard: number;
  total: number;
}

/** One affect bar. */
export interface AffectBar {
  key: "anxiety" | "irritation" | "sadness" | "pain" | "embarrassment";
  label: string;
  value: number;
}

/** The affect dimensions shown per turn, in display order. */
export const AFFECT_KEYS = [
  { key: "anxiety", label: "Anxiety" },
  { key: "irritation", label: "Irritation" },
  { key: "sadness", label: "Sadness" },
  { key: "pain", label: "Pain" },
  { key: "embarrassment", label: "Embarrassment" },
] as const;

/** ICE types in display order. */
export const ICE_TYPES = ["idea", "concern", "expectation"] as const;

/** Event prefixes shown as chips (#49 view 3); `release_blocked:` is shown as the blocked chips instead. */
const EVENT_TONES: readonly [prefix: string, tone: EventTone][] = [
  ["brain_fallback", "warn"],
  ["brain_error:", "warn"],
  ["canary_leak", "warn"],
  ["out_of_role", "warn"],
  ["leak_suspect", "warn"],
  ["rule_floor:", "info"],
  ["brain_lenient:", "info"],
  ["stage_coerced:", "info"],
];

/**
 * Source of a release from its `because` (#49; brainGuard.ts): `brain:<addressedBy>|…` or `brain|…` = guarded brain,
 * `rule_floor|…` = #80 rule floor, anything else = rule policy.
 * @param because The release's `because` text.
 * @returns The release source.
 */
export function releaseSource(because: unknown): ReleaseSource {
  if (typeof because !== "string") return "rules";
  if (because.startsWith("rule_floor|") || because === "rule_floor") return "rule_floor";
  if (because.startsWith("brain:") || because.startsWith("brain|") || because === "brain") return "brain";
  return "rules";
}

/**
 * Tone of a notable turn event (#49 view 3).
 * @param event A turn-log event.
 * @returns The chip tone, or undefined for events the trail does not show as chips.
 */
export function eventTone(event: string): EventTone | undefined {
  for (const [prefix, tone] of EVENT_TONES) if (event === prefix || event.startsWith(prefix)) return tone;
  return undefined;
}

/**
 * @param value Any value.
 * @returns The value if it is an array, else an empty array.
 */
function arr(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

/**
 * @param value Any value.
 * @returns The value if it is a non-null object, else an empty object.
 */
function obj(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" ? (value as Record<string, unknown>) : {};
}

/**
 * @param value Any value.
 * @returns The string items of an array (others dropped).
 */
function strings(value: unknown): string[] {
  return arr(value).filter((x): x is string => typeof x === "string");
}

/**
 * @param value Any value.
 * @returns String form for a label (non-strings become "?").
 */
function str(value: unknown): string {
  return typeof value === "string" ? value : "?";
}

/**
 * @param source A `TurnDebug.source` value.
 * @returns The plan source, or undefined when absent or unknown.
 */
function planSource(source: unknown): PlanSource | undefined {
  return source === "llm" || source === "rules" || source === "fallback" ? source : undefined;
}

/**
 * @param latency A turn's latency.
 * @returns `brainMs` if it is a finite number.
 */
function brainMsOf(latency: TurnLatency | undefined): number | undefined {
  const v = latency?.brainMs;
  return typeof v === "number" && Number.isFinite(v) ? v : undefined;
}

/**
 * Build one trail row from a `turn_debug` event.
 * @param event The event.
 * @returns The row.
 */
function trailRow(event: TurnDebugEvent): TrailRow {
  const d = obj(event.debug);
  const c = obj(event.commit);
  const commitEvents = strings(c.events);
  const brainMs = brainMsOf(event.latency);
  const source = planSource(d.source);
  const fromCommit = new Set(commitEvents);
  const events: TrailEvent[] = [];
  for (const e of strings(d.events)) {
    const tone = eventTone(e);
    if (tone && !fromCommit.has(e) && !events.some((x) => x.text === e)) events.push({ text: e, tone });
  }
  return {
    turn: typeof d.turn === "number" ? d.turn : 0,
    acts: strings(d.acts),
    topics: strings(d.topics),
    ...(source ? { source } : {}),
    ...(brainMs !== undefined ? { brainMs } : {}),
    releases: [
      ...arr(d.released).map((r) => {
        const o = obj(r);
        return { id: str(o.id), stage: str(o.toStage), source: releaseSource(o.because) };
      }),
      ...arr(d.iceReleased).map((r) => {
        const o = obj(r);
        return { id: str(o.id), iceType: str(o.type), source: releaseSource(o.because) };
      }),
    ],
    blocked: arr(d.blocked).map((b) => ({ factId: str(obj(b).factId), rule: str(obj(b).rule) })),
    flags: arr(d.flags).map((f) => ({ kind: str(obj(f).kind), evidence: str(obj(f).evidence) })),
    deflections: arr(d.deflections).map((x) => ({ topic: str(obj(x).topic), reason: str(obj(x).reason) })),
    heard: [
      ...arr(c.revealed).map((r) => ({ id: str(obj(r).id), stage: str(obj(r).stage) })),
      ...strings(c.iceRevealed).map((id) => ({ id })),
    ],
    unheard: strings(c.unheard),
    commitEvents,
    events,
  };
}

/**
 * The turn trail, newest turn first (#49).
 * @param events The session's `turn_debug` events, oldest first.
 * @returns One row per event, newest first.
 */
export function trailRows(events: readonly TurnDebugEvent[]): TrailRow[] {
  return events.map(trailRow).reverse();
}

/**
 * Parse a `rapport>=x` trigger.
 * @param trigger A case trigger.
 * @returns The threshold in 0..1, or undefined for any other trigger.
 */
export function rapportThreshold(trigger: unknown): number | undefined {
  if (typeof trigger !== "string") return undefined;
  const m = /^rapport>=(\d*\.?\d+)$/.exec(trigger.replace(/\s+/g, ""));
  if (!m) return undefined;
  const v = Number(m[1]);
  return Number.isFinite(v) && v >= 0 && v <= 1 ? v : undefined;
}

/**
 * Every `rapport>=x` gate of the case (#49 view 2): fact triggers, untruth resolve triggers (`caughtWhen` for lies)
 * and ICE unlocks, one line per threshold (ascending) with what it opens.
 * @param caseDebug The `case_debug` payload, or null.
 * @returns The gate lines (empty without case data).
 */
export function gateThresholds(caseDebug: CaseDebug | null): GateLine[] {
  if (!caseDebug) return [];
  const byValue = new Map<number, string[]>();
  const add = (triggers: unknown, label: string): void => {
    for (const t of arr(triggers)) {
      const v = rapportThreshold(t);
      if (v === undefined) continue;
      const labels = byValue.get(v) ?? [];
      if (!labels.includes(label)) labels.push(label);
      byValue.set(v, labels);
    }
  };
  for (const f of arr(caseDebug.facts)) {
    const fact = obj(f);
    add(fact.triggers, str(fact.id));
    const u = obj(fact.untruth);
    add(u.resolveTriggers, `${str(fact.id)} ${u.kind === "lie" ? "caught" : "resolved"}`);
  }
  for (const i of arr(caseDebug.ice)) add(obj(i).unlock, `${str(obj(i).id)} unlock`);
  return [...byValue.entries()].sort((a, b) => a[0] - b[0]).map(([value, labels]) => ({ value, labels }));
}

/**
 * Rapport after each turn, oldest first.
 * @param events The session's `turn_debug` events, oldest first.
 * @returns One point per event with a finite rapport.
 */
export function rapportSeries(events: readonly TurnDebugEvent[]): RapportPoint[] {
  return events.flatMap((e) =>
    typeof e.rapport === "number" && Number.isFinite(e.rapport) ? [{ turn: e.debug.turn, rapport: e.rapport }] : [],
  );
}

/**
 * ICE meter (#49 view 5): which of idea / concern / expectation the student has heard. An ICE item counts when the
 * latest snapshot marks it released or a commit heard it; its type comes from `case_debug` or from the turn's ICE
 * release.
 * @param events The session's `turn_debug` events, oldest first.
 * @param caseDebug The `case_debug` payload, or null.
 * @returns Per type heard or not, and the count of 3.
 */
export function iceMeter(events: readonly TurnDebugEvent[], caseDebug: CaseDebug | null): IceMeter {
  const typeOf = new Map<string, string>();
  for (const i of arr(caseDebug?.ice)) typeOf.set(str(obj(i).id), str(obj(i).type));
  for (const e of events) for (const r of arr(obj(e.debug).iceReleased)) typeOf.set(str(obj(r).id), str(obj(r).type));
  const heardIds = new Set<string>();
  for (const e of events) for (const id of strings(obj(e.commit).iceRevealed)) heardIds.add(id);
  const last = events.at(-1);
  for (const [id, s] of Object.entries(obj(obj(last?.snapshot).ice))) if (obj(s).released === true) heardIds.add(id);
  const heardTypes = new Set([...heardIds].map((id) => typeOf.get(id)));
  const items = ICE_TYPES.map((type) => ({ type, heard: heardTypes.has(type) }));
  return { items, heard: items.filter((i) => i.heard).length, total: ICE_TYPES.length };
}

/**
 * The affect bars of one turn (#49 view 4), values clamped to 0..1 (missing = 0).
 * @param affect The turn's affect state.
 * @returns One bar per dimension of {@link AFFECT_KEYS}.
 */
export function affectBars(affect: AffectState | undefined): AffectBar[] {
  return AFFECT_KEYS.map(({ key, label }) => {
    const v = affect?.[key];
    return { key, label, value: typeof v === "number" && Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : 0 };
  });
}
