/**
 * Types of the consistency check (T-CM7, #6): findings, check context, session report.
 * Kept local to `@vip/engine` (no shared-contract change).
 */
import type { MvpCaseFile } from "@vip/shared";
import type { BrainUsage } from "./brainUsage.js";
import type { ObjectiveCoverage } from "../debrief/objectives.js";
import type { LieCollapse } from "./lieCollapse.js";
import type { InventedFinding } from "./invented.js";

/** Deterministic checks of T-CM7 v1. */
export const CHECK_KINDS = ["leak", "jargon", "out_of_role", "too_long", "stage_regression", "ref_unknown"] as const;
/** One of {@link CHECK_KINDS}. */
export type CheckKind = (typeof CHECK_KINDS)[number];

/** One problem found in one turn. */
export interface Finding {
  check: CheckKind;
  sessionId: string;
  turn: number;
  /** Human-readable detail (the offending id, term, count). */
  detail: string;
  /** The patient text concerned, when there is one. */
  sentence?: string;
  /** Leak only: `markup` = a `{F-id}` in `patientRaw` not released this turn; `event` = engine `unexpected_ref:` / `leak_suspect:` event. */
  source?: "markup" | "event";
}

/** Everything the checks need that is not in the log line itself. */
export interface CheckContext {
  /**
   * Persona profile lookup: `PersonaProfile.maxSentences` of a persona (engine presets via `MAX_SENTENCES`).
   * Undefined = unknown persona, `too_long` is then skipped.
   */
  maxSentences: (personaId: string) => number | undefined;
  /** Scripted end-trigger exit lines of a persona (from the case); the turn that speaks one may exceed `maxSentences` by its sentences. */
  exitLines?: (personaId: string) => readonly string[] | undefined;
  /** Jargon terms (lower-case words or phrases); default `JARGON_TERMS`. */
  jargon?: readonly string[];
  /** Lay phrases removed from the text before the jargon scan; default `LAY_ALLOW_LIST`. */
  allowList?: readonly string[];
  /** ICE ids of a persona (from the case); undefined = unknown, ICE ids are then not checked against the case. */
  iceIds?: (personaId: string) => ReadonlySet<string> | undefined;
  /** Notes about a degraded context (e.g. case file not found); copied into the report. */
  warnings?: string[];
  /** Fact and ICE ids of the case; undefined = unknown, then no ref counts as `ref_unknown` for being outside the case. */
  knownRefs?: ReadonlySet<string>;
  /** Extra terms the patient must not use (Level-2 `Fact.bannedTerms`, if the case has them). */
  bannedTerms?: readonly string[];
}

/** Metrics of one session (the numbers for the pitch). */
export interface SessionMetrics {
  /** Patient turns (lines). */
  turns: number;
  /** Leak findings from markup refs. */
  leaksMarkup: number;
  /** Leak findings from engine `unexpected_ref:` / `leak_suspect:` events. */
  leaksEvents: number;
  /** All leak findings. */
  leaks: number;
  /** Turns with at least one jargon finding. */
  jargonTurns: number;
  /** `jargonTurns / turns` (0 when no turns). */
  jargonRate: number;
  outOfRole: number;
  tooLong: number;
  stageRegressions: number;
  /** Mean sentence count of `patientHeard`. */
  meanSentences: number;
}

/** Result of `checkSession`. */
export interface SessionReport {
  sessionId: string;
  caseId: string;
  personaId: string;
  /** Turn-log modes seen (`eval`, `text`, ...), to label numbers by origin. */
  modes: string[];
  /** Speaker model labels seen (e.g. `template`): numbers from a template speaker prove the policy, not the LLM. */
  speakers: string[];
  metrics: SessionMetrics;
  findings: Finding[];
  /** Present when the check ran degraded (e.g. case file missing: `too_long`, banned terms, ICE ids not checked). */
  warnings?: string[];
  /** Since #102: counts of the brain's optional parts; only when the session has llm turns. */
  brain?: BrainUsage;
  /** Since #140: learning-objective status counts and coverage; only when the case has structured objectives. */
  objectives?: ObjectiveCoverage;
  /** Since #176: lie collapse per untruth fact of the case (only with the case file). */
  lies?: LieCollapse[];
  /** Since #176: suspected invented medical details (only with the case file). */
  invented?: InventedFinding[];
  /** Since #176: git revision of the case file the two metrics used (`current` = the working tree's). */
  metricsCaseAt?: string;
}

/** Per-persona summary over many session reports (counts are sums). */
export interface PersonaSummary extends SessionMetrics {
  personaId: string;
  sessions: number;
  /** Since #102: summed brain counts; only when some session has llm turns. */
  brain?: BrainUsage;
}

/** The part of a case file the context builder reads. */
export type CaseForContext = Pick<MvpCaseFile, "personas" | "medical">;
