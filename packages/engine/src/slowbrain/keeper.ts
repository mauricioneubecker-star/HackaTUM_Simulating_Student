/**
 * Slow brain (#105): what the engine keeps of the plans. Takes a finished {@link SlowResult}, drops every part that
 * the leak check flags (a note or detail that names a hidden fact, diagnosis or banned term), remembers the newest
 * plan for a bounded number of turns and accumulates the improvised details. Holds no session state and writes none:
 * the engine reads `active()` / `memory()` and decides where each part goes. It can influence only the mood target,
 * the speaker's note, its improvised memory and its avoid list; never lie stance, releases, gates or ICE.
 */
import type { TurnLogLine } from "@vip/shared";
import type { SlowResult } from "./slowBrain.js";
import type { SlowPlan } from "./schema.js";

/** Most improvised details kept over a session (oldest dropped first). */
export const IMPROVISED_KEEP_MAX = 12;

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
  avoidPhrases: string[];
}

/** What `ingest` reports for the turn log. */
export interface Ingested {
  /** Events for this turn: `slow_brain_plan:<ms>ms`, `slow_brain_error:<code>`, `slow_brain_dropped:<field>`. */
  events: string[];
}

/** Keeps the newest plan and the improvised details. */
export class SlowPlanKeeper {
  private plan: { clean: SlowPlan; result: Extract<SlowResult, { ok: true }>; applied: boolean } | undefined;
  private readonly improvised = new Map<string, string>();
  private lastBlock: NonNullable<NonNullable<TurnLogLine["director"]>["slowBrain"]> | undefined;

  /**
   * @param every Cadence in turns; a plan stays in force for `2 * every + 2` turns after its call started (one missed cycle).
   * @param leaks Leak check of one text; returns the monitor events (empty = clean).
   */
  constructor(
    private readonly every: number,
    private readonly leaks: (text: string) => string[],
  ) {}

  /**
   * Take a finished call.
   * @param r The call's result.
   * @returns Turn events; a plan replaces the previous one (the previous stays if the call failed).
   */
  ingest(r: SlowResult): Ingested {
    const base = { fromTurn: r.fromTurn, model: r.model, latencyMs: Math.round(r.latencyMs), ...(r.usage ? { usage: r.usage } : {}) };
    if (!r.ok) {
      this.lastBlock = { ...base, error: r.error, applied: false };
      return { events: [`slow_brain_error:${r.error}`] };
    }
    const events = [`slow_brain_plan:${Math.round(r.latencyMs)}ms`];
    const drop = (field: string, text: string): boolean => {
      const hit = this.leaks(text);
      if (hit.length) events.push(`slow_brain_dropped:${field}`);
      return hit.length > 0;
    };
    const p = r.plan;
    const clean: SlowPlan = {
      moodTarget: { ...p.moodTarget },
      note: p.note && !drop("note", p.note) ? p.note : "",
      improvised: p.improvised.filter((i) => {
        const text = `${i.key} ${i.value}`;
        if (inventsFamilyMedicalHistory(text)) {
          events.push("slow_brain_dropped:improvised");
          return false;
        }
        return !drop("improvised", text);
      }),
      avoidPhrases: p.avoidPhrases.filter((a) => !drop("avoid", a)),
    };
    for (const i of clean.improvised) {
      this.improvised.delete(i.key); // re-insert: newest last
      this.improvised.set(i.key, i.value);
      if (this.improvised.size > IMPROVISED_KEEP_MAX) this.improvised.delete(this.improvised.keys().next().value as string);
    }
    this.plan = { clean, result: r, applied: false };
    this.lastBlock = { ...base, plan: compact(clean), applied: false };
    return { events };
  }

  /**
   * The plan in force at a turn.
   * @param turn Current turn.
   * @returns Mood target, note and avoid list; undefined with no plan or an expired one.
   */
  active(turn: number): ActivePlan | undefined {
    const p = this.plan;
    if (!p || turn > p.result.fromTurn + 2 * this.every + 2) return undefined;
    const { moodTarget, note, avoidPhrases } = p.clean;
    return {
      ...(Object.keys(moodTarget).length ? { moodTarget } : {}),
      ...(note ? { note } : {}),
      avoidPhrases: [...avoidPhrases],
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
      this.lastBlock = { ...(this.lastBlock ?? blockOf(p.result, p.clean)), applied: true };
    }
    const block = this.lastBlock;
    this.lastBlock = undefined;
    return { ...(block ? { block } : {}), events };
  }

  /** @returns Improvised details as `key: value` lines, oldest first (for `SpeakerContext.memory`). */
  memory(): string[] {
    return [...this.improvised].map(([k, v]) => `${k}: ${v}`);
  }

  /** @returns Improvised details as key/value pairs (for the next slow call's input). */
  improvisedPairs(): { key: string; value: string }[] {
    return [...this.improvised].map(([key, value]) => ({ key, value }));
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
    ...(p.avoidPhrases.length ? { avoidPhrases: [...p.avoidPhrases] } : {}),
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
