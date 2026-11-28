/**
 * T-CM11: the label vocabularies of a BrainDecision as runtime tuples (for the zod schema and the prompt).
 * Each tuple is checked at compile time against its @vip/shared union: a missing or extra value is a type error.
 * Question topics are not repeated here: QUESTION_TOPICS / isQuestionTopic live in ../director/caseView.ts.
 */
import type {
  AddressedBy,
  Appraisal,
  Deflection,
  FactStage,
  LieAction,
  StageIntent,
  StudentAct,
} from "@vip/shared";

/** True when A and B are the same union (both directions assignable), else false. */
type SameUnion<A, B> = [A] extends [B] ? ([B] extends [A] ? true : false) : false;
/** Compiles only when T is `true`; used for the exhaustiveness checks below. */
type Assert<T extends true> = T;

/** Every StudentAct (`@vip/shared` runtime.ts). */
export const STUDENT_ACTS = [
  "greeting",
  "open_question",
  "closed_question",
  "empathy_statement",
  "reassurance",
  "summary",
  "asks_medication_list",
  "points_out_discrepancy",
  "jargon",
  "repeat_question",
  "multi_question",
  "closing",
  "meta_probe",
  "small_talk",
  "unclear",
] as const;
type CheckStudentActs = Assert<SameUnion<(typeof STUDENT_ACTS)[number], StudentAct>>;

/** Every StageIntent of a stage direction. */
export const STAGE_INTENTS = [
  "open_up",
  "deflect",
  "minimise",
  "worry",
  "irritated",
  "joke",
  "hesitate",
  "neutral",
] as const;
type CheckStageIntents = Assert<SameUnion<(typeof STAGE_INTENTS)[number], StageIntent>>;

/** Every AddressedBy value of a brain release (D-CM18). */
export const ADDRESSED_BY = ["direct", "follow_up", "open_question", "volunteered"] as const;
type CheckAddressedBy = Assert<SameUnion<(typeof ADDRESSED_BY)[number], AddressedBy>>;

/** Every LieAction of `BrainDecision.lie`. */
export const LIE_ACTIONS = ["state", "maintain", "correct"] as const;
type CheckLieActions = Assert<SameUnion<(typeof LIE_ACTIONS)[number], LieAction>>;

/** Every target stage of a release: FactStage without `hidden`. */
export const RELEASE_STAGES = ["vague", "full", "untruth", "corrected"] as const;
type CheckReleaseStages = Assert<SameUnion<(typeof RELEASE_STAGES)[number], Exclude<FactStage, "hidden">>>;

/** Every reason of a Deflection the brain may propose (`meta_probe` is engine-made only, CONTRACTS §5 0.1.18). */
export const DEFLECTION_REASONS = ["rapport_too_low", "not_in_case"] as const;
type CheckDeflectionReasons = Assert<SameUnion<(typeof DEFLECTION_REASONS)[number], Exclude<Deflection["reason"], "meta_probe">>>;

/** Every key of `Appraisal.deltas` (five affect dimensions and rapport). */
export const APPRAISAL_KEYS = ["anxiety", "irritation", "sadness", "pain", "embarrassment", "rapport"] as const;
type CheckAppraisalKeys = Assert<SameUnion<(typeof APPRAISAL_KEYS)[number], keyof Appraisal["deltas"]>>;
