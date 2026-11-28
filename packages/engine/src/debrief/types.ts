/**
 * T-CM14 (#22): types of the checklist debrief (K13). Formative only: per item covered / missed with a quote,
 * counts and weighted coverage per kind, never an overall grade.
 */
import type { FactId, IceId, ObjectiveKind, PersonaId } from "@vip/shared";

/** What a checklist item checks. */
export type ChecklistKind = "key_fact" | "fact" | "ice" | "lie_caught" | "pertinent_negative" | "opening" | "closing";

/** All kinds in display order. */
export const CHECKLIST_KINDS: readonly ChecklistKind[] = [
  "opening",
  "key_fact",
  "fact",
  "ice",
  "pertinent_negative",
  "lie_caught",
  "closing",
];

/** One thing a good interview on this case covers. Derived from the case, never stored in it (v1). */
export interface ChecklistItem {
  /** Unique within one reference path: fact id, ICE id, `lie:<factId>`, `pn:<n>`, `opening`, `closing`. */
  id: string;
  /** Student-facing wording. */
  label: string;
  kind: ChecklistKind;
  /** Relative importance inside the report (key fact 3, ICE 2, rest 1). */
  weight: number;
  /** Fact this item checks, if any. */
  factId?: FactId;
  /** ICE item this item checks, if any. */
  iceId?: IceId;
  /** Question topic whose use covers the item (pertinent negatives only). */
  topic?: string;
  /** Topics that release the fact (fact items): used to tell "asked but not heard" from "never asked". */
  topics?: string[];
  /** Kind of the fact's untruth, if any: such an item is covered only at stage `corrected`. */
  untruthKind?: "lie" | "honest_error" | "contradiction";
  /** For missed items: what to ask next time. */
  hint?: string;
}

/** A checklist item evaluated against one session. */
export interface DebriefItem extends ChecklistItem {
  status: "covered" | "missed";
  /** First turn that covered it (covered items only). */
  turn?: number;
  /** What the student said in that turn. */
  studentQuote?: string;
  /** What the patient answered in that turn. */
  patientQuote?: string;
  /** Short remark, e.g. "lie caught at turn 9" or "only a vague answer at turn 5". */
  note?: string;
}

/** Counts and weighted coverage for one kind. */
export interface KindSummary {
  total: number;
  covered: number;
  weightTotal: number;
  weightCovered: number;
  /** weightCovered / weightTotal, 0..1 (1 when there is nothing to cover). */
  coverage: number;
}

/** #140: one learning objective as a checklist heading (the score card has its status and reasons). */
export interface DebriefObjective {
  id: string;
  text: string;
  kind: ObjectiveKind;
  /** Checklist item ids grouped under it, in checklist order (comm links are score card only). */
  itemIds: string[];
}

/** The debrief of one session. Deliberately has no overall score or grade (K13). */
export interface DebriefReport {
  caseId: string;
  personaId: PersonaId;
  personaName: string;
  sessionId?: string;
  /** Number of student turns in the log (turn 0 excluded). */
  studentTurns: number;
  items: DebriefItem[];
  /** Missed key facts, repeated here so callers can show them first. */
  missedKeyFacts: DebriefItem[];
  /** Per kind that has at least one item. */
  byKind: Partial<Record<ChecklistKind, KindSummary>>;
  /**
   * #140: the case's learning objectives as checklist groups, in case order. Only when the case has a structured
   * objective; absent = the checklist renders by kind as before.
   */
  objectives?: DebriefObjective[];
}
