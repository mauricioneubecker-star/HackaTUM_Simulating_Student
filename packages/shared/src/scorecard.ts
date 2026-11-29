/**
 * Score card types (CONTRACTS §2 0.3.11, T-MN9 #119, D-MN4): the end-of-session card the server sends and the web
 * shows. Built by `buildScoreCard` in @vip/engine; types only here so the web does not import the engine.
 */
import type { DiagnosticMethod, FactId, IceId, ImagingRegion, ObjectiveKind, PersonaId } from "./case.js";

/**
 * One checklist item with its result (structural subset of the engine's `DebriefItem`, which is assignable).
 */
export interface ScoreItem {
  id: string;
  /** Student-facing wording. */
  label: string;
  kind: "key_fact" | "fact" | "ice" | "lie_caught" | "pertinent_negative" | "opening" | "closing";
  weight: number;
  factId?: FactId;
  iceId?: IceId;
  status: "covered" | "missed";
  /** First turn that covered it (covered items only). */
  turn?: number;
  studentQuote?: string;
  patientQuote?: string;
  note?: string;
  /** For missed items: what to ask next time. */
  hint?: string;
}

/** One quoted exchange. */
export interface ScoreEvidence {
  turn: number;
  /** What the student said (in `turn`, or in the turn after a cue). */
  student?: string;
  /** What the patient said. */
  patient?: string;
  /** Short role of this quote, e.g. "missed cue", "responded". */
  note?: string;
}

/** One communication item. */
export interface CommunicationItem {
  id: "opening" | "question_style" | "emotional_cues" | "lay_language" | "structure";
  label: string;
  /** 0..max, or null when the item does not apply (e.g. no emotional cue came up). */
  points: number | null;
  max: 2;
  evidence: ScoreEvidence[];
  tip?: string;
}

/** What the card says about the medical history. */
export interface MedicalScore {
  /** 0..100: weighted coverage of the checklist without opening / closing. */
  score: number;
  /** Missed key facts first, then the other missed items. */
  missed: ScoreItem[];
  covered: ScoreItem[];
  /** E.g. "lie caught at turn 9". */
  lieCaught?: string;
}

/**
 * Since §2 0.4.3 (#140, D-CM56): status of one learning objective. `met` = every linked item covered, `partly` = some,
 * `missed` = none; `not_assessable` = a `reasoning` objective, a plain-string objective (no evidence) or no linked item
 * that applies to this session (e.g. only a communication criterion that did not come up).
 */
export type ObjectiveStatus = "met" | "partly" | "missed" | "not_assessable";

/**
 * Since §2 0.4.3 (#140): why a linked item was missed. `asked_not_released` = the log shows this item was asked for
 * (its own `withheld` entry, a deflection on its topic, or a vague answer to a question) but not told;
 * `lie_not_caught` = the patient's untruth was said but never corrected; `not_asked` = nothing points at this item.
 */
export type ObjectiveMissReason = "asked_not_released" | "lie_not_caught" | "not_asked";

/** Since §2 0.4.3 (#140): one missed item of an objective with the reason. */
export interface ObjectiveReason {
  /** Checklist item id (fact id, ICE id, `lie:<factId>`, `pn:<n>`). */
  itemId: string;
  /** Student-facing label of the item. */
  label: string;
  reason: ObjectiveMissReason;
  /** Turn the reason refers to (the question, the untruth or the vague answer), if any. */
  turn?: number;
  /** One plain sentence for the student. */
  detail?: string;
}

/** Since §2 0.4.3 (#140): one learning objective on the score card. Adds no points; both scores are unchanged. */
export interface ObjectiveResult {
  id: string;
  /** Student-facing text; shown after the session only. */
  text: string;
  kind: ObjectiveKind;
  status: ObjectiveStatus;
  /** Linked items that applied to this session: checklist ids, and `comm:<criterion>` for communication links. */
  itemIds: string[];
  /** Turns in which linked items were covered, ascending. */
  turns: number[];
  /** Quotes of the covered items (and of the linked communication criteria). */
  evidence: ScoreEvidence[];
  /** Per missed linked checklist item, why; absent when nothing was missed. */
  reasons?: ObjectiveReason[];
}

/** Since §2 0.4.6 (#196): one diagnostic order of the session, rated by the case. */
export interface OrderScoreItem {
  method: DiagnosticMethod;
  region?: ImagingRegion;
  /** Student-facing name, e.g. "Blood tests", "Chest X-ray". */
  label: string;
  /** The case's rating (`medical.diagnostics.indications`; not listed = not_relevant). */
  level: "must" | "plausible" | "not_relevant";
  /** Points this order gave: +2 must, +1 plausible, -1 not_relevant. */
  points: number;
  /** Turn of the first order of this test. */
  turn: number;
  /** Menu or spoken. */
  source?: "button" | "speech";
}

/**
 * Since §2 0.4.6 (#196): the tests the student ordered. Present only when the case rates orders (`indications`).
 * Points: +2 per essential (`must`) test, +1 per `plausible` one, -1 per test that is not indicated; a test ordered
 * twice counts once; never below 0.
 */
export interface OrdersScore {
  points: number;
  /** All `must` tests x 2 + all `plausible` tests x 1. */
  max: number;
  /** Ordered tests, first order first. */
  ordered: OrderScoreItem[];
  /** Essential tests never ordered (student-facing names). */
  missingEssential: string[];
  /** One plain sentence. */
  summary: string;
}

/** Since §2 0.4.6 (#196): how efficiently the student worked. Adds no points; context like `rapportEnd`. */
export interface EfficiencyScore {
  /** "efficient" | "ok" | "scattered". */
  rating: "efficient" | "ok" | "scattered";
  /** Scored student turns. */
  turns: number;
  /** Minutes from the first to the last student turn (one decimal), when timestamps exist. */
  minutes?: number;
  /** History checklist items found. */
  itemsFound: number;
  /** itemsFound / turns, two decimals. */
  itemsPerTurn: number;
  /** Questions the analyser marked as repeated. */
  repeatedQuestions: number;
  /** Questions that brought no new information and were no communication move (greeting, empathy, summary, ...). */
  emptyTurns: number;
  /** Tests ordered that the case does not indicate. */
  unnecessaryTests: number;
  /** One plain sentence. */
  summary: string;
}

/** The score card of one session. */
export interface ScoreCard {
  caseId: string;
  personaId: PersonaId;
  sessionId?: string;
  /** Scored student turns (turn >= 1, without `unclear`). */
  scoredTurns: number;
  /** False when fewer than MIN_TURNS turns: then `communication` is null (since §2 0.3.12 `medical` is still set). */
  enough: boolean;
  message?: string;
  medical: MedicalScore | null;
  communication: {
    score: number | null;
    items: CommunicationItem[];
    /**
     * Since §2 0.3.12 (#119): short verdict instead of a number on the card: "solid" (score >= 70), "mixed" (>= 40),
     * "needs_work" (below), absent when no item applies.
     */
    rating?: "solid" | "mixed" | "needs_work";
    /** Since §2 0.3.12: one or two plain sentences: what went well, what was partly there, what was missing. */
    summary?: string;
  } | null;
  /**
   * Since §2 0.4.3 (#140): the case's learning objectives with status, reasons and quotes, in case order. Present only
   * when the case has at least one structured objective; absent = the card looks as before. The score route sends it
   * only once the session end line is logged (never mid-session).
   */
  objectives?: ObjectiveResult[];
  /** Since §2 0.4.6 (#196): ordered tests with points and a deduction for unnecessary ones; absent when the case rates no orders. */
  orders?: OrdersScore;
  /** Since §2 0.4.6 (#196): how efficiently the student worked (context, no points). */
  efficiency?: EfficiencyScore;
  /** Context only, never scored: the patient's trust at the end (0..1). */
  rapportEnd?: number;
  note: string;
}
