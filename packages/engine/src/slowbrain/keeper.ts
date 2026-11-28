/**
 * Slow brain (#105): what the engine keeps of the plans. Takes a finished {@link SlowResult}, drops every part that
 * the leak check flags (a note or detail that names a hidden fact, diagnosis or banned term), remembers the newest
 * plan for a bounded number of turns and accumulates the improvised details. Holds no session state and writes none:
 * the engine reads `active()` / `memory()` and decides where each part goes. It can influence only the mood target,
 * the speaker's note and its improvised memory; never lie stance, releases, gates or ICE.
 *
 * #159 (D-CM61): no `avoidPhrases` any more (deterministic anti-repeat covers it); a plan that arrives more than
 * {@link SLOW_PLAN_MAX_LAG} turns after its call started is dropped; memory is first-write-wins and each detail must
 * be grounded in a heard patient line, must not repeat case wording and must not touch medical social history
 * (`memoryChecks.ts`).
 */
import type { TurnLogLine } from "@vip/shared";
import { groundedInPatientLines, overlapsCaseWording, socialHistoryTopic, type CaseStems } from "./memoryChecks.js";
import type { SlowResult } from "./slowBrain.js";
import type { SlowPlan } from "./schema.js";

/** Most improvised details kept over a session (#159: first-write-wins, later ones are dropped once full). */
export const IMPROVISED_KEEP_MAX = 12;

/** #159: a plan taken more than this many turns after its call started is stale and dropped (`slow_brain_dropped:stale`). */
export const SLOW_PLAN_MAX_LAG = 3;

/** Why an improvised detail was not stored (the `<field>` of `slow_brain_dropped:<field>`). */
export type ImprovisedDropReason = "improvised" | "ungrounded" | "case_wording" | "social_history" | "overwrite" | "full";

/** #159: what the keeper checks improvised details and notes against. */
export interface KeeperChecks {
  /** Leak check of one text; returns the monitor events (empty = clean). */
  leaks: (text: string) => string[];
  /** Patient lines as heard so far (grounding). Default: none, so no detail is grounded. */
  patientLines?: () => readonly string[];
  /** Content stems of all case wording of the persona (`caseStems(caseWording(...))`). Default: none. */
  caseStems?: CaseStems;
}

const KIN = "(?:father|mother|dad|mom|mum|brother|sister|sibling|uncle|aunt|grandfather|grandmother|grandpa|grandma|parent|parents|son|daughter|cousin|husband|wife|family)";
const DISEASE = "(?:heart attack|heart disease|stroke|cancer|diabetes|angina|cardiac|infarct|aneurysm|blood pressure|cholesterol|died of|passed away from)";
/** Kinship near a medical term (either order, within 60 characters): invented family medical history is a medical fact. */
const KIN_MEDICAL = new RegExp(`\\b${KIN}\\b[^.]{0,60}\\b${DISEASE}|\\b${DISEASE}\\b[^.]{0,60}\\b${KIN}\\b`, "i");

/**
 * Deny-list for improvised details: a relative together with an illness would let the slow brain invent family history
 * (a medical fact only the case may state).
 * @param text Key and value of one improvised detail.
 * @returns True when the detail must be dropped.
 */
export function inventsFamilyMedicalHistory(text: string): boolean {
  return KIN_MEDICAL.test(text);
}

/** The part of the newest plan that is still in force. */
export interface ActivePlan {
  moodTarget?: NonNullable<SlowPlan["moodTarget"]>;
  note?: string;
}

/** What `ingest` reports for the turn log. */
export interface Ingested {
  /** Events for this turn: `slow_brain_plan:<ms>ms`, `slow_brain_error:<code>`, `slow_brain_dropped:<field>` (#159: also `stale`). */
  events: string[];
}

/** Keeps the newest plan and the improvised details. */
export class SlowPlanKeeper {
  private plan: { clean: SlowPlan; result: Extract<SlowResult, { ok: true }>; applied: boolean } | undefined;
  /** Normalised key → first stored detail (#159: first-write-wins). */
  private readonly improvised = new Map<string, { key: string; value: string }>();
  private lastBlock: NonNullable<NonNullable<TurnLogLine["director"]>["slowBrain"]> | undefined;

  private readonly leaks: (text: string) => string[];
  private readonly patientLines: () => readonly string[];
  private readonly caseStems: CaseStems;

  /**
   * @param every Cadence in turns; a plan stays in force for `2 * every + 2` turns after its call started (one missed cycle).
   * @param checks Leak check, and (#159) the heard patient lines and case wording stems for the memory checks. A bare
   *   function is taken as the leak check alone (no grounding source, so no detail is stored).
   */
  constructor(
    private readonly every: number,
    checks: KeeperChecks | ((text: string) => string[]),
  ) {
    const c: KeeperChecks = typeof checks === "function" ? { leaks: checks } : checks;
    this.leaks = c.leaks;
    this.patientLines = c.patientLines ?? (() => []);
    this.caseStems = c.caseStems ?? [];
  }

  /**
   * Take a finished call.
   * @param r The call's result.
   * @param turn The turn that takes it (#159: a plan taken more than {@link SLOW_PLAN_MAX_LAG} turns after
   *   `r.fromTurn` is dropped as stale). Omitted: no staleness check.
   * @returns Turn events; a plan replaces the previous one (the previous stays if the call failed or was stale).
   */
  ingest(r: SlowResult, turn?: number): Ingested {
    const base = { fromTurn: r.fromTurn, model: r.model, latencyMs: Math.round(r.latencyMs), ...(r.usage ? { usage: r.usage } : {}) };
    if (!r.ok) {
      this.lastBlock = { ...base, error: r.error, applied: false };
      return { events: [`slow_brain_error:${r.error}`] };
    }
    if (turn !== undefined && turn - r.fromTurn > SLOW_PLAN_MAX_LAG) {
      this.lastBlock = { ...base, error: "stale", applied: false };
      return { events: [`slow_brain_plan:${Math.round(r.latencyMs)}ms`, "slow_brain_dropped:stale"] };
    }
    const events = [`slow_brain_plan:${Math.round(r.latencyMs)}ms`];
    const dropped = new Set<string>();
    const p = r.plan;
    const note = p.note && this.leaks(p.note).length === 0 ? p.note : "";
    if (p.note && !note) dropped.add("note");
    const kept: SlowPlan["improvised"] = [];
    for (const i of p.improvised) {
      const reason = this.storeImprovised(i.key, i.value);
      if (reason) dropped.add(reason);
      else kept.push({ key: i.key, value: i.value });
    }
    for (const d of dropped) events.push(`slow_brain_dropped:${d}`);
    const clean: SlowPlan = { moodTarget: { ...p.moodTarget }, note, improvised: kept };
    this.plan = { clean, result: r, applied: false };
    this.lastBlock = { ...base, plan: compact(clean), applied: false };
    return { events };
  }

  /**
   * #159: check one improvised detail and store it first-write-wins.
   * @param key The detail's label.
   * @param value The detail.
   * @returns Undefined when stored (or already stored with the same value), else why it was not.
   */
  private storeImprovised(key: string, value: string): ImprovisedDropReason | undefined {
    const text = `${key} ${value}`;
    if (inventsFamilyMedicalHistory(text) || this.leaks(text).length) return "improvised";
    if (socialHistoryTopic(text)) return "social_history";
    if (overlapsCaseWording(text, this.caseStems)) return "case_wording";
    if (!groundedInPatientLines(value, this.patientLines())) return "ungrounded";
    const k = normKey(key);
    const had = this.improvised.get(k);
    if (had !== undefined) return normValue(had.value) === normValue(value) ? undefined : "overwrite";
    if (this.improvised.size >= IMPROVISED_KEEP_MAX) return "full";
    this.improvised.set(k, { key: key.trim(), value: value.trim() });
    return undefined;
  }

  /**
   * The plan in force at a turn.
   * @param turn Current turn.
   * @returns Mood target and note; undefined with no plan or an expired one.
   */
  active(turn: number): ActivePlan | undefined {
    const p = this.plan;
    if (!p || turn > p.result.fromTurn + 2 * this.every + 2) return undefined;
    const { moodTarget, note } = p.clean;
    return {
      ...(Object.keys(moodTarget).length ? { moodTarget } : {}),
      ...(note ? { note } : {}),
    };
  }

  /**
   * Mark the plan in force as used by a turn.
   * @param turn Current turn.
   * @returns The `director.slowBrain` log block and `slow_brain_applied` event the first time a plan is used; otherwise the
   *   block of a call that finished this turn (if any) without the event; otherwise undefined.
   */
  applied(turn: number): { block?: NonNullable<TurnLogLine["director"]>["slowBrain"]; events: string[] } {
    const p = this.plan;
    let events: string[] = [];
    if (p && !p.applied && this.active(turn)) {
      p.applied = true;
      events = ["slow_brain_applied"];
      // #159: a stale or failed call that finished this turn keeps its own block (its usage must be logged).
      const own = this.lastBlock && this.lastBlock.fromTurn === p.result.fromTurn && !this.lastBlock.error;
      if (!this.lastBlock || own) this.lastBlock = { ...(this.lastBlock ?? blockOf(p.result, p.clean)), applied: true };
    }
    const block = this.lastBlock;
    this.lastBlock = undefined;
    return { ...(block ? { block } : {}), events };
  }

  /** @returns Improvised details as `key: value` lines, first stored first (for `SpeakerContext.memory`). */
  memory(): string[] {
    return [...this.improvised.values()].map((i) => `${i.key}: ${i.value}`);
  }

  /** @returns Improvised details as key/value pairs (for the next slow call's input). */
  improvisedPairs(): { key: string; value: string }[] {
    return [...this.improvised.values()].map((i) => ({ ...i }));
  }

  /** @returns The newest plan (leak-cleaned), for the next call's `previous`. */
  latest(): SlowPlan | undefined {
    return this.plan?.clean;
  }
}

/**
 * Plan as logged (empty parts left out).
 * @param p Plan.
 * @returns Compact plan.
 */
function compact(p: SlowPlan): NonNullable<NonNullable<TurnLogLine["director"]>["slowBrain"]>["plan"] {
  return {
    ...(Object.keys(p.moodTarget).length ? { moodTarget: { ...p.moodTarget } } : {}),
    ...(p.note ? { note: p.note } : {}),
    ...(p.improvised.length ? { improvised: p.improvised.map((i) => ({ ...i })) } : {}),
  };
}

/**
 * Log block of a plan whose finishing turn's block was already written.
 * @param r Result.
 * @param clean Cleaned plan.
 * @returns Block with `applied: false` (the caller sets it).
 */
function blockOf(r: Extract<SlowResult, { ok: true }>, clean: SlowPlan): NonNullable<NonNullable<TurnLogLine["director"]>["slowBrain"]> {
  return { fromTurn: r.fromTurn, model: r.model, latencyMs: Math.round(r.latencyMs), ...(r.usage ? { usage: r.usage } : {}), plan: compact(clean), applied: false };
}

/**
 * #159: key used for first-write-wins (case and spacing ignored).
 * @param key Detail label.
 * @returns Normalised key.
 */
function normKey(key: string): string {
  return key.trim().toLowerCase().replace(/\s+/g, " ");
}

/**
 * #159: value compared when the same key comes again (case, spacing, curly apostrophes and final punctuation ignored).
 * @param value Detail.
 * @returns Normalised value.
 */
function normValue(value: string): string {
  return value.trim().toLowerCase().replace(/[‘’]/g, "'").replace(/\s+/g, " ").replace(/[.!]+$/, "");
}
