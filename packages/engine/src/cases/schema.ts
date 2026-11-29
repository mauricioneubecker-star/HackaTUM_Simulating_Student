/**
 * Zod 4 shape schema for `MvpCaseFile` (T-CM2 S1.1a; CONTRACTS §1, normative types in `@vip/shared` case.ts).
 *
 * Unknown keys are kept (`looseObject`): CONTRACTS §1 says a Level-2 `CaseFile` is always a valid `MvpCaseFile`
 * and the runtime "may use Level-2 fields if present", so Level-2 / Level-3 fields (socrates, ocean, meta ...) pass
 * through untouched. Only `innerMonologue` and `examplePhrases` are validated explicitly (RM #29, CONTRACTS §1 0.2.4).
 * `MvpFact.body` (CONTRACTS §1 0.2.7) is an MVP field: region from `BODY_REGIONS`, `felt` a non-blank string.
 * Semantic rules (uniqueness, references, rule 8 ...) live in `validate.ts`.
 */
import { z } from "zod";
import {
  BODY_REGIONS, BUNDESLAENDER, COMM_CRITERIA, DIAGNOSTIC_METHODS, EDUCATION_LEVELS, EMPLOYMENT_STATUSES, HOUSEHOLD_TYPES, HOUSING_TENURES, IMAGING_MODALITIES,
  IMAGING_REGIONS, INDICATION_LEVELS, INDUSTRIES, JOB_POSITIONS, MARITAL_STATUSES, MIGRATION_BACKGROUNDS, OBJECTIVE_KINDS,
} from "@vip/shared";
import type { CommCriterion, CommunicationItem, FactCategory, FactCategoryRoot, MvpCaseFile, QuestionTopic, Trigger } from "@vip/shared";

/** Runtime copy of `QuestionTopic` (case.ts has only the type); a compile-time check below keeps both in sync. */
export const QUESTION_TOPICS = [
  "chief_complaint", "pain_site", "pain_character", "pain_radiation", "pain_severity",
  "onset", "timing", "duration", "triggers", "cold_exposure", "relief", "associated_symptoms",
  "breathing", "cough", "fever", "weight", "appetite", "bowel", "urination", "sleep",
  "medication", "allergies", "past_history", "surgery", "family_history",
  "smoking", "alcohol", "drugs", "diet", "exercise",
  "occupation", "living_situation", "travel", "sexual_history", "stress",
  "feelings", "ideas", "concerns", "expectations",
] as const;

const REVEALS = ["spontaneous", "open_question", "specific_question", "vague_then_full", "rapport"] as const;
const PLAIN_TRIGGERS = [
  "open_question", "empathy_statement", "summary", "closing", "asks_medication_list", "points_out_discrepancy",
] as const;
/** Runtime copy of `FactCategoryRoot`; compile-time checked below. */
export const FACT_CATEGORY_ROOTS = ["symptom", "history", "medication", "allergy", "family_history", "social", "other"] as const;
const TOPIC_SET: ReadonlySet<string> = new Set(QUESTION_TOPICS);
const PLAIN_SET: ReadonlySet<string> = new Set(PLAIN_TRIGGERS);

/**
 * Parse a trigger string (`specific_question:<topic>`, `follow_up:<topic>`, `rapport>=<0..1>`, `exam:X-...`, or a plain act).
 * @param s Candidate trigger.
 * @returns The problem text, or undefined if `s` is a valid trigger.
 */
export function triggerProblem(s: string): string | undefined {
  if (PLAIN_SET.has(s)) return undefined;
  const topic = /^(specific_question|follow_up):(.+)$/.exec(s);
  if (topic) return TOPIC_SET.has(topic[2]!) ? undefined : `unknown topic "${topic[2]}"`;
  const rapport = /^rapport>=(.+)$/.exec(s);
  if (rapport) {
    const n = Number(rapport[1]);
    return rapport[1]!.trim() !== "" && Number.isFinite(n) && n >= 0 && n <= 1 ? undefined : `rapport threshold "${rapport[1]}" must be a number in [0,1]`;
  }
  if (/^exam:X-.+/.test(s)) return undefined;
  return `unknown trigger "${s}"`;
}

const TriggerSchema = z.string().superRefine((s, ctx) => {
  const problem = triggerProblem(s);
  if (problem) ctx.addIssue({ code: "custom", message: problem });
}) as unknown as z.ZodType<Trigger>;

const Unit = z.number().min(0).max(1);
const RevealSchema = z.enum(REVEALS);
const TextList = z.array(z.string());
/**
 * Schema for an id with a fixed prefix.
 * @param prefix e.g. "F-".
 * @returns Zod string schema typed as the template-literal id.
 */
const id = <P extends string>(prefix: P) =>
  z.string().refine((s) => s.startsWith(prefix) && s.length > prefix.length, { message: `id must start with "${prefix}"` }) as unknown as z.ZodType<`${P}${string}`>;

/** Fact / ICE id shape, the same as the brain guard's `SAFE_ID` (director/brainGuard.ts). */
const SAFE_ITEM_ID = /^[FI]-[\w-]{1,40}$/u;

/**
 * Schema for a fact or ICE id: prefix plus the guard's id shape, so no case id is sanitised to `?` by the guard.
 * @param prefix "F-" or "I-".
 * @returns Zod string schema typed as the template-literal id.
 */
const itemId = <P extends "F-" | "I-">(prefix: P) =>
  z.string().refine((s) => s.startsWith(prefix) && SAFE_ITEM_ID.test(s), {
    message: `id must start with "${prefix}" and match ${String(SAFE_ITEM_ID)}`,
  }) as unknown as z.ZodType<`${P}${string}`>;

const UntruthSchema = z.discriminatedUnion("kind", [
  z.looseObject({
    kind: z.literal("lie"),
    stated: z.string().min(1),
    caughtWhen: z.array(TriggerSchema),
    onCaught: z.string().optional(),
    maintainStance: z.string().min(1).optional(),
    doNotAdd: z.array(z.string().min(1)).optional(),
    fillerTell: z.boolean().optional(),
  }),
  z.looseObject({ kind: z.literal("honest_error"), stated: z.string().min(1), clarifiedWhen: z.array(TriggerSchema) }),
  z.looseObject({
    kind: z.literal("contradiction"),
    statements: z.tuple([z.string().min(1), z.string().min(1)], z.string().min(1)),
    resolvedWhen: z.array(TriggerSchema),
  }),
]);

const FactSchema = z.looseObject({
  id: itemId("F-"),
  category: z.string().regex(new RegExp(`^(${FACT_CATEGORY_ROOTS.join("|")})(\\..+)?$`), "unknown fact category") as unknown as z.ZodType<FactCategory>,
  relevance: z.enum(["key", "risk_factor", "background", "red_herring"]),
  volunteer: z.literal("unrelated").optional(),
  truth: z.string(),
  lay: z.string(),
  vague: z.string().optional(),
  reveal: RevealSchema.optional(),
  triggers: z.array(TriggerSchema).optional(),
  keywords: TextList.optional(),
  untruth: UntruthSchema.optional(),
  // Length limit of felt is rule R9 in validate.ts.
  body: z.looseObject({ region: z.enum(BODY_REGIONS), felt: z.string().regex(/\S/, "felt must not be blank") }).optional(),
});

const ConditionSchema = z.looseObject({
  id: id("D-"),
  label: z.string(),
  role: z.enum(["presenting", "comorbidity", "red_herring", "symptom_only", "hidden_primary"]),
});

const ExamSchema = z.looseObject({
  id: id("X-"),
  region: z.string(),
  manoeuvre: z.enum(["inspect", "palpate", "percuss", "auscultate", "blood_pressure", "pulse", "temperature", "oxygen_saturation", "other"]),
  finding: z.string(),
  reaction: z.string(),
});

/**
 * Structured learning objective (CONTRACTS §1 0.3.5, #140). Shape only; ids resolving, uniqueness, no red herring
 * and "evidence required" for history / communication objectives are rule R13 in `validate.ts`.
 */
const LearningObjectiveSchema = z.looseObject({
  id: z.string().regex(/^obj-[\w-]{1,40}$/u, 'objective id must match "obj-<word>"'),
  text: z.string().regex(/\S/, "text must not be blank"),
  kind: z.enum(OBJECTIVE_KINDS),
  evidence: z.looseObject({
    facts: z.array(itemId("F-")).optional(),
    ice: z.array(itemId("I-")).optional(),
    negatives: z.array(z.string()).optional(),
    comm: z.array(z.enum(COMM_CRITERIA)).optional(),
  }),
  cites: z.array(z.string()).optional(),
});

const MedicalSchema = z.looseObject({
  scenario: z.looseObject({
    setting: z.enum(["GP", "ED", "hospital"]),
    task: z.enum(["history_taking", "breaking_bad_news"]),
    doorNote: z.string(),
    chiefComplaint: z.string(),
    // #140: a plain string (legacy, not auto-scored) or a structured objective.
    learningObjectives: z.array(z.union([z.string(), LearningObjectiveSchema])).optional(),
  }),
  constraints: z.looseObject({
    sex: z.array(z.enum(["male", "female", "intersex"])).optional(),
    ageRange: z.tuple([z.number(), z.number()]).optional(),
  }).optional(),
  conditions: z.array(ConditionSchema),
  facts: z.array(FactSchema),
  pertinentNegatives: TextList,
  exam: z.array(ExamSchema),
  diagnostics: z.looseObject({
    labs: z.array(z.looseObject({ name: z.string(), value: z.union([z.number(), z.string()]), unit: z.string(), ref: z.string() })),
    ecg: z.looseObject({ record: z.string(), report: z.string() }).optional(),
    labsPanel: z.string().optional(),
    imaging: z
      .array(
        z.looseObject({
          modality: z.enum(IMAGING_MODALITIES),
          region: z.enum(IMAGING_REGIONS).optional(),
          imageBankId: z.string().optional(),
          report: z.string(),
          impression: z.string().optional(),
        }),
      )
      .optional(),
    indications: z
      .array(z.looseObject({ method: z.enum(DIAGNOSTIC_METHODS), region: z.enum(IMAGING_REGIONS).optional(), level: z.enum(INDICATION_LEVELS) }))
      .optional(),
  }),
  // Deprecated, optional since §1 0.3.5 (#140); nothing reads it.
  referencePathRef: z.string().optional(),
});

const OverrideSchema = z.looseObject({
  lay: z.string().optional(),
  vague: z.string().optional(),
  reveal: RevealSchema.optional(),
  triggers: z.array(TriggerSchema).optional(),
  untruth: UntruthSchema.optional(),
});

/** Optional Nemotron demographics of a person (CONTRACTS §1 0.3.1, #101); value sets from `@vip/shared`. */
const PersonDemographicsShape = {
  maritalStatus: z.enum(MARITAL_STATUSES).optional(),
  migrationBackground: z.enum(MIGRATION_BACKGROUNDS).optional(),
  householdType: z.enum(HOUSEHOLD_TYPES).optional(),
  housingTenure: z.enum(HOUSING_TENURES).optional(),
  education: z.enum(EDUCATION_LEVELS).optional(),
  employmentStatus: z.enum(EMPLOYMENT_STATUSES).optional(),
  jobPosition: z.enum(JOB_POSITIONS).optional(),
  industry: z.enum(INDUSTRIES).optional(),
  occupation: z.string().optional(),
  kreis: z.string().optional(),
  region: z.enum(BUNDESLAENDER).optional(),
  country: z.string().optional(),
  personaSource: z.object({ dataset: z.string(), rowId: z.uuid(), licence: z.string() }).optional(),
};

const PersonaSchema = z.looseObject({
  id: id("P-"),
  person: z.looseObject({ name: z.string(), age: z.number(), sex: z.enum(["male", "female", "intersex"]), biography: z.string(), ...PersonDemographicsShape }),
  personality: z.looseObject({
    // ocean (#86): optional Big Five T-scores; the 20-80 range is checked by validate.ts rule R6.
    ocean: z.object({ O: z.number(), C: z.number(), E: z.number(), A: z.number(), N: z.number() }).optional(),
    behaviour: z.looseObject({
      style: z.enum(["neutral", "anxious", "distrustful", "impatient", "stoic_minimiser", "verbose", "withdrawn"]),
      verbosity: z.enum(["terse", "average", "chatty"]),
      disclosurePolicy: z.enum(["open", "guarded", "minimising", "concealing"]),
      rapportStart: Unit,
    }),
    // examplePhrases: Level-2 field, preserved and validated since 0.2.4 (RM #29).
    rules: z.looseObject({ do: TextList, never: TextList, examplePhrases: TextList.optional() }),
    voice: z.looseObject({ ttsVoiceId: z.string(), allowedTags: TextList }),
  }),
  appearance: z.looseObject({ lookId: z.string().optional() }).optional(),
  opener: z.string(),
  mood: z.string(),
  // innerMonologue: Level-2 field on `Persona`, preserved and validated since 0.2.4 (RM #29).
  innerMonologue: z.string().optional(),
  ice: z.array(z.looseObject({
    id: itemId("I-"),
    type: z.enum(["idea", "concern", "expectation"]),
    text: z.string(),
    reveal: RevealSchema,
    unlock: z.array(TriggerSchema).optional(),
  })),
  factOverrides: z.record(z.string(), OverrideSchema).optional(),
  endTriggers: z.array(z.looseObject({ if: TriggerSchema, exitLine: z.string() })),
  never: TextList.optional(),
});

/** Shape schema of a case file (`MvpCaseFile` plus any Level-2/3 keys, kept as they are). */
export const caseSchema = z.looseObject({
  caseId: z.string().min(1),
  schemaVersion: z.literal("0.2"),
  review: z.enum(["unreviewed", "reviewed"]),
  provenance: z.looseObject({
    source: z.enum(["case-factory", "hand"]),
    llmDrafted: z.boolean(),
    generator: z.string().optional(),
    assembly: z.string().optional(),
  }).optional(),
  medical: MedicalSchema,
  personas: z.tuple([PersonaSchema], PersonaSchema),
});

// ── Compile-time drift checks ──
// Caught: a new `QuestionTopic`, plain `Trigger` literal or `FactCategoryRoot` missing from the runtime lists above
// (would be rejected at runtime, skipping every case that uses it); required keys / key types that differ from
// `MvpCaseFile` in either direction. NOT caught: optional keys (assignability ignores them), and the
// string-pattern triggers / id prefixes (`rapport>=`, `exam:`, `F-`...), which are cast to their template types.
type Same<A, B> = [A] extends [B] ? ([B] extends [A] ? true : false) : false;
type Assert<T extends true> = T;
/** Every `QuestionTopic` is in `QUESTION_TOPICS` and vice versa. */
export type _TopicsInSync = Assert<Same<(typeof QUESTION_TOPICS)[number], QuestionTopic>>;
/** Plain (act) triggers in `PLAIN_TRIGGERS` equal the non-template members of `Trigger`. */
export type _PlainTriggersInSync = Assert<Same<(typeof PLAIN_TRIGGERS)[number], Exclude<Trigger, `${string}:${string}` | `rapport>=${number}`>>>;
/** Category roots in `FACT_CATEGORY_ROOTS` equal `FactCategoryRoot`. */
export type _CategoryRootsInSync = Assert<Same<(typeof FACT_CATEGORY_ROOTS)[number], FactCategoryRoot>>;
/** Objective comm links name exactly the score card's communication items (#140). */
export type _CommCriteriaInSync = Assert<Same<CommCriterion, CommunicationItem["id"]>>;
/** Drops the open index signatures that `looseObject` adds, so the declared keys can be compared exactly. */
type Strip<T> = T extends readonly unknown[]
  ? { [I in keyof T]: Strip<T[I]> }
  : T extends object
    ? { [K in keyof T as string extends K ? never : K]: Strip<T[K]> }
    : T;
/** The inferred schema type (without Loose index signatures) is assignable to `MvpCaseFile` ... */
export type _SchemaToType = Assert<Strip<z.infer<typeof caseSchema>> extends MvpCaseFile ? true : false>;
/** ... and `MvpCaseFile` to it: schema and case.ts cannot drift in either direction. */
export type _TypeToSchema = Assert<MvpCaseFile extends Strip<z.infer<typeof caseSchema>> ? true : false>;
