/**
 * Score card types (CONTRACTS §2 0.3.11, T-MN9 #119, D-MN4): the end-of-session card the server sends and the web
 * shows. Built by `buildScoreCard` in @vip/engine; types only here so the web does not import the engine.
 */
import type { FactId, IceId, PersonaId } from "./case.js";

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
  /** Context only, never scored: the patient's trust at the end (0..1). */
  rapportEnd?: number;
  note: string;
}
