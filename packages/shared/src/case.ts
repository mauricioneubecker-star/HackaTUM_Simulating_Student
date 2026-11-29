/**
 * VIP case schema (files keep schemaVersion "0.2"): normative types for CONTRACTS.md §1.
 * Current version and status (AGREED since 0.2.6, D-MN2): see coordination/CONTRACTS.md §1.
 *
 * Runtime validation: Zod schemas in packages/engine (task T-CM2) must accept
 * exactly this shape and enforce the validation rules in CONTRACTS.md §1.
 * Case files live in cases/*.case.json.
 *
 * Structure
 *   CaseFile = shared medical truth (MedicalCase) + one or more Personas.
 *   One case, several personas → "same disease, different feel" without
 *   copying the medical part. Persona-specific wording of a fact (lay answer,
 *   vague answer, lie) lives in Persona.factOverrides.
 *
 * Levels (each block follows Mvp* → * → Full*)
 *   MvpCaseFile   what the prototype and the Sunday demo need
 *   CaseFile      current full design (adds Big Five, turn-taking, pain details …)
 *   FullCaseFile  later: provenance, difficulty, bias test, multi-visit …
 *   A FullCaseFile is always a valid CaseFile, a CaseFile a valid MvpCaseFile.
 *   The runtime must work with MvpCaseFile and may use Level-2 fields if present.
 *
 * Visibility
 *   The Speaker (role-play model) never receives a CaseFile. It receives a
 *   SpeakerContext (runtime.ts), built per turn by the engine. The compiler
 *   therefore prevents leaking truth, evaluation or hidden facts.
 *
 * Conventions: property names camelCase; enum values and trigger strings
 * snake_case. Based on the GMA Rollenskript-Template v3.4 (Peters et al. 2026,
 * CC BY 4.0) and the team's v0.1 draft.
 */

// ─────────────────────────────────────────────────────────────────────────────
// Shared vocabulary
// ─────────────────────────────────────────────────────────────────────────────

/** Number between 0 and 1. */
export type Unit = number;

/** Big Five T-score, 20–80 (mean 50, SD 10). */
export type TScore = number;

export type ConditionId = `D-${string}`;
export type FactId = `F-${string}`;
export type IceId = `I-${string}`;
export type ExamId = `X-${string}`;
export type PersonaId = `P-${string}`;

export type Setting = "GP" | "ED" | "hospital";
export type Task = "history_taking" | "breaking_bad_news";
export type Sex = "male" | "female" | "intersex";

/**
 * When a fact may be said (team vocabulary, CLAUDE.md §3).
 * GMA speaking-motivation equivalents: spontaneous = 1, open_question and
 * specific_question = 2, vague_then_full = 3, rapport = 4.
 */
export type Reveal = "spontaneous" | "open_question" | "specific_question" | "vague_then_full" | "rapport";

/**
 * Fixed list of question topics. The Director maps each student utterance to
 * one or more topics; triggers refer to them. Extend the list, don't free-type.
 */
export type QuestionTopic =
  | "chief_complaint" | "pain_site" | "pain_character" | "pain_radiation" | "pain_severity"
  | "onset" | "timing" | "duration" | "triggers" | "cold_exposure" | "relief" | "associated_symptoms"
  | "breathing" | "cough" | "fever" | "weight" | "appetite" | "bowel" | "urination" | "sleep"
  | "medication" | "allergies" | "past_history" | "surgery" | "family_history"
  | "smoking" | "alcohol" | "drugs" | "diet" | "exercise"
  | "occupation" | "living_situation" | "travel" | "sexual_history" | "stress"
  | "feelings" | "ideas" | "concerns" | "expectations";

/**
 * Trigger that makes something sayable or resolves an untruth.
 * Semantics (CONTRACTS.md §1 "Release rules"; D-CM19 clarifications in the `MvpFact.reveal` JSDoc):
 *   specific_question:<t>  the student's utterance is about topic t
 *   follow_up:<t>          topic t again, after the fact was already said once
 *                          (vague stage or untruth)
 *   rapport>=<x>           always a gate, never fires alone (D-CM19; also inside `caughtWhen`: it gates
 *                          the other conditions of that list); combined with a topic hit
 *   open_question / empathy_statement / summary / closing / asks_medication_list /
 *   points_out_discrepancy  student acts; fire on their own
 *   (closing = "Thank you, that's all", added in 0.2.2; use it for endTriggers, not summary)
 *   exam:<X-id>            the student performed that exam (later)
 */
export type Trigger =
  | "open_question"
  | "empathy_statement"
  | "summary"
  | "closing"
  | "asks_medication_list"
  | "points_out_discrepancy"
  | `specific_question:${QuestionTopic}`
  | `follow_up:${QuestionTopic}`
  | `rapport>=${number}`
  | `exam:${ExamId}`;

/** Fact categories; a sub-topic may follow after a dot, e.g. "social.alcohol". */
export type FactCategoryRoot =
  | "symptom" | "history" | "medication" | "allergy" | "family_history" | "social" | "other";
export type FactCategory = FactCategoryRoot | `${FactCategoryRoot}.${string}`;

/**
 * Scripted untruth (A6a). Intended, so checker and debrief label it instead of
 * flagging a bug. All three kinds are valid at every level; the MVP demo
 * content uses one `lie`.
 */
export interface Lie {
  kind: "lie";
  /** What the patient claims instead of the truth. */
  stated: string;
  /**
   * Any one of these makes the patient admit the truth. `rapport>=x` only gates the others, it never fires alone;
   * a non-topic act (e.g. `empathy_statement`) counts only if the fact's topic was raised this turn or the
   * previous one (D-CM19).
   */
  caughtWhen: Trigger[];
  /** Reaction when caught, e.g. "embarrassed admission". */
  onCaught?: string;
  /**
   * Since §1 0.2.6 (#30): how this patient reacts to a challenge that does not catch the lie, e.g. "gets short,
   * changes the subject". Unset = a default defensive stance.
   */
  maintainStance?: string;
  /** Since §1 0.2.6 (#30): details the patient must not volunteer while lying (drink type, amounts, …). */
  doNotAdd?: string[];
  /**
   * Since §1 0.3.8 (#213, D-CM101): opt-in "lie tell". When true, a question on this lie's topic may get a hesitant
   * thinking sound ("Um…", "Well, I— um…") before the answer (voice only, content-free, never the lie itself). Unset or
   * false = the lie topic never gets a hesitant sound. Read only by the voice agent's filler choice.
   */
  fillerTell?: boolean;
}
export interface HonestError {
  kind: "honest_error";
  /** What the patient sincerely says. */
  stated: string;
  /** Any one of these lets the patient correct it. */
  clarifiedWhen: Trigger[];
}
export interface Contradiction {
  kind: "contradiction";
  /** Conflicting statements, in the order they are said. */
  statements: [string, string, ...string[]];
  resolvedWhen: Trigger[];
}
export type Untruth = Lie | HonestError | Contradiction;

/**
 * Coarse body regions for the student's body figure (front view; `left_*` / `right_*` = the patient's own side).
 * Runtime list (since 0.2.7) so validators and receivers can check a region; `BodyRegion` is derived from it.
 */
export const BODY_REGIONS = [
  "head", "neck", "chest", "abdomen", "pelvis", "back", "left_arm", "right_arm", "left_leg", "right_leg",
] as const;
export type BodyRegion = (typeof BODY_REGIONS)[number];

/** Max length of `FactBody.felt` (validator rule R9). */
export const BODY_FELT_MAX_CHARS = 80;

/**
 * Where on the body the patient feels a fact, as the patient would point to it (since 0.2.7, D-LM3 / D-CM31).
 * Shown to the student on the body figure only once the fact was heard in full (stage `full` or `corrected`,
 * `patient_body` in CONTRACTS §2).
 */
export interface FactBody {
  region: BodyRegion;
  /**
   * The patient's own short lay wording, at most 80 characters (`BODY_FELT_MAX_CHARS`). Says nothing the fact's
   * `lay` text does not say (it is shown once that text was heard), so it fits every persona's wording of the fact.
   */
  felt: string;
}

/** Pain details so "where / how / does it spread" is answered consistently. */
export interface Socrates {
  site?: string;
  onset?: string;
  character?: string;
  radiation?: string;
  associations?: string[];
  timing?: string;
  exacerbating?: string;
  relieving?: string;
  /** 0–10. */
  severity?: number;
}

// ─────────────────────────────────────────────────────────────────────────────
// Level 1: MVP
// ─────────────────────────────────────────────────────────────────────────────

/** [director] One of the patient's illnesses (shared by all personas). */
export interface MvpCondition {
  id: ConditionId;
  /** Medical name; never said by the patient. */
  label: string;
  /**
   * presenting = why they came · comorbidity = other existing illness ·
   * red_herring = harmless unrelated condition · symptom_only = complaint without disease ·
   * hidden_primary = a second illness that is the real diagnosis.
   */
  role: "presenting" | "comorbidity" | "red_herring" | "symptom_only" | "hidden_primary";
}

/**
 * [director] One medical truth, shared by all personas. Everything medical the
 * patient may say is a fact; anything else gets a lay "not that I've noticed".
 */
export interface MvpFact {
  id: FactId;
  category: FactCategory;
  /** key = must-elicit (diagnosis, severity, safety); drives the debrief. Then risk_factor, background, red_herring. */
  relevance: "key" | "risk_factor" | "background" | "red_herring";
  /**
   * Case-author opt-in for an existing background/red-herring fact unrelated to the presenting disease (#180,
   * D-RM5). Absence forbids unsolicited volunteering; never inferred from relevance. Teaching-point gates win.
   * Direct answers and authored opening/open-question routes do not use the 30% volunteering opportunity.
   */
  volunteer?: "unrelated";
  /** Clinical truth; never spoken as is. */
  truth: string;
  /** Default lay answer once revealed ("Twenty a day, for thirty years."). */
  lay: string;
  /** First, vague answer when reveal = vague_then_full ("Now and then."). */
  vague?: string;
  /**
   * How the fact comes out. Teaching points (D-CM18: `relevance === "key"`, or an `untruth`, or a `rapport>=x`
   * trigger, after persona `factOverrides`) are hard rules: the guard enforces it, so it is required for them
   * (cases test). **Optional for all other facts (D-CM19):** historically a hint for the brain; since D-RM5
   * (#180), their topic/act or authored opening/open-question route is checked too. Without a reveal, the
   * rules-only fallback derives it from the persona `disclosurePolicy`: open -> `open_question`,
   * guarded / minimising / concealing -> `specific_question` (never volunteered). The guard enforces legal
   * stage steps for all facts. A spontaneous teaching point (e.g. fatigue) may be `volunteered` on turns 0-1.
   */
  reveal?: Reveal;
  /**
   * Extra or more specific conditions; default derives from `reveal`. Hard gate for teaching points; for other
   * facts historically a hint (D-CM18); since D-RM5 also checked for addressed releases in the brain path.
   */
  triggers?: Trigger[];
  /** Words for the keyword mock patient (T-S6). */
  keywords?: string[];
  untruth?: Untruth;
  /** Place on the student's body figure, revealed with the fact in full (since 0.2.7, see `FactBody`). Optional. */
  body?: FactBody;
}

/** [director] Body-map lookup: region × manoeuvre → finding and reaction. */
export interface MvpExamFinding {
  id: ExamId;
  region: string;
  manoeuvre:
    | "inspect" | "palpate" | "percuss" | "auscultate"
    | "blood_pressure" | "pulse" | "temperature" | "oxygen_saturation" | "other";
  /** What the student observes. */
  finding: string;
  /** Patient reaction, e.g. "none" or "winces". */
  reaction: string;
}

/** One lab value; set by rules, never by an LLM. Never race-adjusted. */
export interface LabValue {
  name: string;
  value: number | string;
  unit: string;
  ref: string;
}

/** ECG: a real PTB-XL record plus a short report. */
export interface MvpEcg {
  record: string;
  report: string;
}

/**
 * Since §1 0.3.0 (OD-10 / D-CM45, D-CM50, #77): what the student can order during the encounter. Every order is a
 * deterministic lookup in `medical.diagnostics`; nothing is generated live and an order never changes what the
 * patient knows or says.
 */
export const DIAGNOSTIC_METHODS = ["xray", "mri", "labs", "ecg"] as const;
export type DiagnosticMethod = (typeof DIAGNOSTIC_METHODS)[number];

/** Since §1 0.3.0: imaging the menu offers (report only, no image bank in Stage 1; #38 stays Stage 3). */
export const IMAGING_MODALITIES = ["xray", "mri"] as const;
export type ImagingModality = (typeof IMAGING_MODALITIES)[number];

/**
 * Since §1 0.3.3 (D-LM4, #132): the body regions an X-ray / MRI can be ordered for. The same fixed list in every
 * case, so the choice is no hint. Separate from `BODY_REGIONS` (the body figure): joints and spine segments, no sides.
 */
export const IMAGING_REGIONS = ["chest", "head", "hand", "knee", "lumbar_spine"] as const;
export type ImagingRegion = (typeof IMAGING_REGIONS)[number];

/**
 * One imaging result as a radiology report. Since §1 0.3.0 `modality` is narrowed to `ImagingModality` (breaking,
 * D-CM50; no case file used the field before) and `impression?` is new.
 */
export interface Imaging {
  modality: ImagingModality;
  /**
   * The region this entry is the result for. Absent = the case's answer for every region of this modality that has
   * no entry of its own (and for an order without a region). Since §1 0.3.3 (#132).
   */
  region?: ImagingRegion;
  /** Hand-checked image-bank entry; omit for report only. */
  imageBankId?: string;
  /** Findings section of the report (the name predates the findings / impression split). */
  report: string;
  /** Short conclusion of the report. Since §1 0.3.0. */
  impression?: string;
}

/** Since §1 0.3.3 (D-LM4, #132): how much an order belongs to the work-up of the case. Not listed = not relevant. */
export const INDICATION_LEVELS = ["must", "plausible"] as const;
export type IndicationLevel = (typeof INDICATION_LEVELS)[number];

/**
 * One order the case author rates (since §1 0.3.3, #132). Tutor data: it goes into the order log, never into a
 * `DiagnosticResult` and never to the student.
 */
export interface OrderIndication {
  method: DiagnosticMethod;
  /** Required for xray / mri, not allowed for labs / ecg (validator rule 11). */
  region?: ImagingRegion;
  level: IndicationLevel;
}

/** [director] Results the student can order; looked up, never generated live. */
export interface MvpDiagnostics {
  /** Rows of the one lab result. Shown without any marker for abnormal values (the student reads `ref`). */
  labs: LabValue[];
  ecg?: MvpEcg;
  /** Display label of the lab panel, e.g. "Laboratory tests". Since §1 0.3.0. */
  labsPanel?: string;
  /**
   * Report-only imaging, at most one entry per modality (validator rule 10). Since §1 0.3.0 at MVP level
   * (moved down from Level 2 `Diagnostics`). Since §1 0.3.3 (#132): at most one entry per (modality, region), where
   * "no region" is one slot of its own.
   */
  imaging?: Imaging[];
  /**
   * Which orders belong to the work-up of this case (since §1 0.3.3, #132). An order that is not listed is "not
   * relevant"; without the list no order is rated. Tutor data, never sent to the student.
   */
  indications?: OrderIndication[];
}

/** [system] Context; `doorNote` is the task card the student sees. */
export interface MvpScenario {
  setting: Setting;
  task: Task;
  /** Short task card shown before the encounter. */
  doorNote: string;
  /** Why the patient came, in plain words (wording of the opener is per persona). */
  chiefComplaint: string;
  /**
   * What the case trains. Since §1 0.3.5 (#140) an entry may be a structured `LearningObjective` whose evidence
   * points at existing ids; a plain string stays valid (normalised to `{id: "obj-<n>", kind: "history", evidence: {}}`,
   * not auto-scored). Shown only after the session (score card) and in the tutor view; never in the door note, the
   * brain or the Speaker prompt.
   */
  learningObjectives?: (string | LearningObjective)[];
}

/** Since §1 0.3.5 (#140): what a learning objective trains. `reasoning` objectives are never auto-scored. */
export const OBJECTIVE_KINDS = ["history", "communication", "reasoning"] as const;
export type ObjectiveKind = (typeof OBJECTIVE_KINDS)[number];

/** Since §1 0.3.5 (#140): score card communication criteria an objective may link (= `CommunicationItem.id`, §2). */
export const COMM_CRITERIA = ["opening", "question_style", "emotional_cues", "lay_language", "structure"] as const;
export type CommCriterion = (typeof COMM_CRITERIA)[number];

/**
 * Since §1 0.3.5 (#140): what shows that an objective was met. Every id must resolve in the case (validator R13).
 * A fact with an untruth counts once corrected (= lie caught).
 */
export interface ObjectiveEvidence {
  /** Fact ids (`F-…`); never a `red_herring` fact. */
  facts?: FactId[];
  /** ICE ids (`I-…`), present in at least one persona. */
  ice?: IceId[];
  /** Exact `medical.pertinentNegatives` entries. */
  negatives?: string[];
  /** Score card communication criteria. */
  comm?: CommCriterion[];
}

/**
 * Since §1 0.3.5 (#140): one structured learning objective. It groups and labels the existing checklist and score
 * card items; it adds no points. Status is computed deterministically from the turn log (`buildScoreCard`).
 */
export interface LearningObjective {
  /** Unique per case, e.g. "obj-socrates". */
  id: string;
  /** Student-facing text, shown only after the session and in the tutor view. */
  text: string;
  kind: ObjectiveKind;
  /** May be empty only for `reasoning` objectives (validator R13). */
  evidence: ObjectiveEvidence;
  /** Guideline excerpt ids (case factory), provenance only. */
  cites?: string[];
}

/** Which personas fit this medical case (checked when combining). */
export interface PersonaConstraints {
  sex?: Sex[];
  ageRange?: [number, number];
}

/** [director] Shared medical truth of the case. */
export interface MvpMedicalCase {
  scenario: MvpScenario;
  constraints?: PersonaConstraints;
  conditions: MvpCondition[];
  facts: MvpFact[];
  /** Symptoms the patient explicitly does not have. */
  pertinentNegatives: string[];
  exam: MvpExamFinding[];
  diagnostics: MvpDiagnostics;
  /**
   * [system] Reference diagnostic path for the debrief. **Deprecated, optional since §1 0.3.5 (#140):** nothing reads
   * it, the debrief derives the path from the facts (`debrief/referencePath.ts`); removed at the next breaking §1 bump.
   */
  referencePathRef?: string;
}

/**
 * Value sets of the Nemotron-Personas-Germany demographic columns (CC BY 4.0, https://huggingface.co/datasets/nvidia/Nemotron-Personas-Germany),
 * exactly as observed in the data (German strings, shards 0 and 1, 200 000 rows, #101). Runtime lists (since 0.3.1) so the
 * Zod schema and the K2 persona sampler (#24) share one source; `kreis` (400 values) and `occupation` (>13 000) stay free strings.
 */
export const MARITAL_STATUSES = [
  "Verheiratet", "Ledig", "Geschieden", "Verwitwet", "Ohne Angabe", "Eingetragene Lebenspartnerschaften",
  "Eingetragene Lebenspartnerschaft aufgehoben", "Eingetr. Lebenspartner/-in verstorben",
] as const;
export type MaritalStatus = (typeof MARITAL_STATUSES)[number];
export const MIGRATION_BACKGROUNDS = ["Ohne Einwanderungsgeschichte", "Mit Einwanderungsgeschichte"] as const;
export type MigrationBackground = (typeof MIGRATION_BACKGROUNDS)[number];
export const HOUSEHOLD_TYPES = [
  "Paare mit Kind(ern)", "Paare ohne Kind(er)", "Einpersonenhaushalte (Singlehaushalte)", "Alleinerziehende Elternteile",
  "Mehrpersonenhaushalte ohne Kernfamilie",
] as const;
export type HouseholdType = (typeof HOUSEHOLD_TYPES)[number];
export const HOUSING_TENURES = ["Von Eigentümer/-in bewohnt", "Zu Wohnzwecken vermietet (auch mietfrei)"] as const;
export type HousingTenure = (typeof HOUSING_TENURES)[number];
export const EDUCATION_LEVELS = [
  "Lehre, Berufsausbildung im dualen System", "Ohne beruflichen Bildungsabschluss", "Bachelor, Master, Diplom, Promotion", "Fachschulabschluss",
] as const;
export type EducationLevel = (typeof EDUCATION_LEVELS)[number];
export const EMPLOYMENT_STATUSES = ["Erwerbstätig", "Ruhestand", "Sonstige Nichterwerbstätigkeit", "Erwerbslos", "In Ausbildung"] as const;
export type EmploymentStatus = (typeof EMPLOYMENT_STATUSES)[number];
/** "Nicht zutreffend" for everybody without a job (retired, in training ...). */
export const JOB_POSITIONS = [
  "Angestellte/Arbeiter/-innen", "Nicht zutreffend", "Beamte/-innen", "Selbstständige mit Beschäftigten", "Selbstständige ohne Beschäftigte",
  "Mithelfende Familienangehörige",
] as const;
export type JobPosition = (typeof JOB_POSITIONS)[number];
/** "Nicht zutreffend" for everybody without a job. */
export const INDUSTRIES = [
  "Nicht zutreffend", "Verarbeitendes Gewerbe", "Gesundheits- und Sozialwesen", "Handel, Instandhaltung u. Rep. v. Kraftfahrzeugen",
  "Öfftl. Verw., Verteidigung, Sozialversicherung", "Erziehung und Unterricht", "Baugewerbe", "Erbringung von sonstigen Dienstleistungen",
  "Information und Kommunikation", "Verkehr und Lagerei", "Freiberufliche, wiss. u. techn. Dienstleistg.", "Gastgewerbe",
  "Finanz- und Versicherungsdienstleistungen", "Sonstige wirtschaftliche Dienstleistg.", "Land- und Forstwirtschaft, Fischerei",
  "Kunst, Unterhaltung und Erholung", "Grundstücks- und Wohnungswesen", "Energieversorgung", "Private Haushalte",
  "Wasserversorg., Entsorg., Bes. v. Umweltverschm.", "Bergbau und Gewinnung von Steinen und Erden", "Exterritoriale Organisationen und Körperschaften",
] as const;
export type Industry = (typeof INDUSTRIES)[number];
export const BUNDESLAENDER = [
  "Nordrhein-Westfalen", "Bayern", "Baden-Württemberg", "Niedersachsen", "Hessen", "Rheinland-Pfalz", "Sachsen", "Berlin",
  "Schleswig-Holstein", "Brandenburg", "Sachsen-Anhalt", "Thüringen", "Hamburg", "Mecklenburg-Vorpommern", "Saarland", "Bremen",
] as const;
export type Bundesland = (typeof BUNDESLAENDER)[number];

/** Which dataset row grounds a persona's demographics (since 0.3.1, #101). Never sent to any prompt. */
export interface PersonaSource {
  /** e.g. `"nvidia/Nemotron-Personas-Germany"`. */
  dataset: string;
  /** The row's `uuid` column. */
  rowId: string;
  /** e.g. `"CC BY 4.0"`. */
  licence: string;
}

/**
 * Demographics with the same features as Nemotron-Personas-Germany (since 0.3.1, #101; mapping table in CONTRACTS §1).
 * All optional. `age` and `sex` stay on `MvpPerson` (`sex` "male"/"female" = `Männlich`/`Weiblich`). `occupation` is
 * the dataset column (`"Nicht zutreffend"` for retired people; use `biography` for the former job), `education` =
 * `education_level`, `region` = `bundesland`.
 */
export interface PersonDemographics {
  /** `marital_status`. */
  maritalStatus?: MaritalStatus;
  /** `migration_background`. */
  migrationBackground?: MigrationBackground;
  /** `household_type`. */
  householdType?: HouseholdType;
  /** `housing_tenure`. */
  housingTenure?: HousingTenure;
  /** `education_level` (was Level-3 `FullPerson.education`, moved down). */
  education?: EducationLevel;
  /** `employment_status`. */
  employmentStatus?: EmploymentStatus;
  /** `job_position`. */
  jobPosition?: JobPosition;
  /** `industry`. */
  industry?: Industry;
  /** `occupation` (free German string, >13 000 values; moved down from Level-2 `Person`). */
  occupation?: string;
  /** `kreis` (free string, 400 values, e.g. `"Warendorf"`, `"Köln, Stadt"`). */
  kreis?: string;
  /** `bundesland` (was Level-3 `FullPerson.region`, moved down). */
  region?: Bundesland;
  /** `country`; always `"Deutschland"` in the dataset. */
  country?: string;
  personaSource?: PersonaSource;
}

/** [brain] Who the patient is. Demographics never drive behaviour (the brain prompt gets them as life context only). */
export interface MvpPerson extends PersonDemographics {
  name: string;
  age: number;
  sex: Sex;
  /** Short life story; keep it brief. */
  biography: string;
}

/** Concrete behaviour that drives the patient. */
export interface MvpBehaviour {
  style: "neutral" | "anxious" | "distrustful" | "impatient" | "stoic_minimiser" | "verbose" | "withdrawn";
  verbosity: "terse" | "average" | "chatty";
  disclosurePolicy: "open" | "guarded" | "minimising" | "concealing";
  /** Trust at the start (0–1). */
  rapportStart: Unit;
}

/** Behaviour in words; LLMs follow descriptions better than numbers. */
export interface MvpBehaviourRules {
  do: string[];
  never: string[];
  /** Sample lines in the patient's voice (style anchors, never copied verbatim); optional since 0.2.4 (RM #29). */
  examplePhrases?: string[];
}

export interface MvpVoice {
  /**
   * Chosen neutrally, not from origin. Provider-specific (today an OpenAI TTS voice name); other
   * TTS providers later get a per-provider voice map instead of reinterpreting this id.
   */
  ttsVoiceId: string;
  /** Emotion tags the Speaker may emit, e.g. "sighs". */
  allowedTags: string[];
}

export interface MvpPersonality {
  /** Optional Big Five T-scores (since #86 also in the runtime schema; shown to speaker and brain as behaviour lines). */
  ocean?: Ocean;
  behaviour: MvpBehaviour;
  rules: MvpBehaviourRules;
  voice: MvpVoice;
}

/** [director] Idea, concern or expectation. The `idea` is the patient's lay theory. */
export interface MvpIce {
  id: IceId;
  type: "idea" | "concern" | "expectation";
  text: string;
  reveal: Reveal;
  /**
   * e.g. "empathy_statement". ICE ids are unique per persona (may repeat across personas). ICE gated by
   * `reveal: "rapport"` or a `rapport>=x` unlock are teaching points; other ICE items: the brain decides (D-CM19).
   * (Rename to `triggers` is on the backlog.)
   */
  unlock?: Trigger[];
}

/** Persona-specific wording or disclosure of a shared fact. */
export interface FactOverride {
  lay?: string;
  vague?: string;
  reveal?: Reveal;
  triggers?: Trigger[];
  untruth?: Untruth;
}

/** How a scene ends. Use `if: "closing"` (a mid-interview recap must not end the demo). */
export interface EndTrigger {
  if: Trigger;
  exitLine: string;
}

/** One way of being this patient. */
export interface MvpPersona {
  id: PersonaId;
  person: MvpPerson;
  personality: MvpPersonality;
  /** Pins the look (since §1 0.4.1, #220): a catalogue entry id. Absent = derived from age, sex and employment. */
  appearance?: { lookId?: string };
  /** First sentence, in lay language. */
  opener: string;
  /** Current physical and emotional state. */
  mood: string;
  /** First-person mood primer; never spoken directly. Optional on the MVP level since 0.2.4 (RM #29). */
  innerMonologue?: string;
  ice: MvpIce[];
  /** Only for facts this persona phrases or discloses differently. */
  factOverrides?: Partial<Record<FactId, FactOverride>>;
  endTriggers: EndTrigger[];
  /**
   * **Deprecated (D-CM19, kept):** global prohibitions (no medical terms, no diagnosing, no AI) live in the Speaker
   * prompt template (T-CM3); case-specific ones go in `personality.rules.never`. Optional.
   */
  never?: string[];
}

/**
 * Where a case file comes from (since CONTRACTS §1 0.3.6, #150). Optional; absent = hand-written. Display and filtering
 * only (Case lab tutor tag); no engine behaviour reads it.
 */
export interface CaseProvenance {
  /** `case-factory` = produced by the case factory; `hand` = written by a person. */
  source: "case-factory" | "hand";
  /** True when an LLM drafted any part of the content (medical review still applies). */
  llmDrafted: boolean;
  /** Tool that produced the file, e.g. `case-factory`. */
  generator?: string;
  /** Version of the assembly rules used, e.g. `assembly@2`. */
  assembly?: string;
}

/** Level 1: everything the Sunday demo needs. */
export interface MvpCaseFile {
  caseId: string;
  schemaVersion: "0.2";
  /** Claude-drafted cases stay "unreviewed" until the medical teammate approves. */
  review: "unreviewed" | "reviewed";
  /** Origin marker (since 0.3.6); absent on hand-written cases. */
  provenance?: CaseProvenance;
  medical: MvpMedicalCase;
  personas: [MvpPersona, ...MvpPersona[]];
}

// ─────────────────────────────────────────────────────────────────────────────
// Level 2: current full design
// ─────────────────────────────────────────────────────────────────────────────

export interface Condition extends MvpCondition {
  knownToPatient: boolean;
}

export interface Fact extends MvpFact {
  condition?: ConditionId;
  socrates?: Socrates;
  /** Medical terms the patient must not use for this fact. */
  bannedTerms?: string[];
  /** Alternative lay phrasings. */
  layAlternatives?: string[];
}

export interface ExamFinding extends MvpExamFinding {
  /** Fact that becomes sayable after this exam (pain on palpation). */
  painFact?: FactId;
}

/** Level 2 view; `imaging` lives in `MvpDiagnostics` since §1 0.3.0 (kept as a named alias for Level 2 users). */
export interface Diagnostics extends MvpDiagnostics {}

export interface DifferentialItem {
  dx: string;
  mustConsider: boolean;
}

export interface Scenario extends MvpScenario {
  specialty: string;
}

export interface MedicalCase extends MvpMedicalCase {
  scenario: Scenario;
  conditions: Condition[];
  facts: Fact[];
  exam: ExamFinding[];
  diagnostics: Diagnostics;
  differential: DifferentialItem[];
}

export interface Person extends MvpPerson {
  /** Unrelated topics the patient drifts into; never medical. */
  tangentTopics: string[];
  /** Non-medical areas where the patient may invent details. */
  improvisationScope?: string[];
}

/** Big Five T-scores, sampled independently of demographics; never sent to the Speaker. */
export interface Ocean {
  O: TScore;
  C: TScore;
  E: TScore;
  A: TScore;
  N: TScore;
}

export interface Behaviour extends MvpBehaviour {
  tangentRate: Unit;
  /** Low recall causes honest errors. */
  recall: "high" | "low";
  healthLiteracy: "low" | "mid" | "high";
}

export interface BehaviourRules extends MvpBehaviourRules {
  examplePhrases?: string[]; // since 0.2.4 also on MvpBehaviourRules
}

export interface TurnTaking {
  /** Pause filling, "mhm". */
  talkativeness: Unit;
  /** How hard to interrupt. */
  assertiveness: Unit;
  /** Fillers, pauses, sighs. */
  hesitancy: Unit;
}

export interface Personality extends MvpPersonality {
  ocean: Ocean;
  /** Where the OCEAN values came from. */
  oceanSource: "preset" | "sliders" | "sampled";
  /** Preset name if oceanSource = "preset". */
  preset?: "neutral" | "overanxious" | "distrustful" | "stoic_minimiser" | "chatty" | "impatient" | "withdrawn";
  behaviour: Behaviour;
  rules: BehaviourRules;
  turnTaking: TurnTaking;
}

export interface Persona extends MvpPersona {
  person: Person;
  personality: Personality;
  /** Lines for questions the patient can't answer. */
  deflections?: string[];
}

/** Level 2: current full design. */
export interface CaseFile extends MvpCaseFile {
  medical: MedicalCase;
  personas: [Persona, ...Persona[]];
}

// ─────────────────────────────────────────────────────────────────────────────
// Level 3: later (provenance, difficulty, bias test, multi-visit …)
// ─────────────────────────────────────────────────────────────────────────────

export interface Meta {
  generator?: string;
  reviewer?: string;
  reviewedBy?: string;
  guidelines?: { id: string; title: string; section?: string; url?: string }[];
  personaSource?: string;
  statsSources?: string[];
  samplingTrace?: { seed?: number; layers?: string[] };
  attribution?: string[];
}

export interface FullScenario extends Scenario {
  level: string;
  difficulty: { diagnostic: 0 | 1 | 2 | 3; communicative: 0 | 1 | 2 | 3; informationDepth: 0 | 1 | 2 | 3 };
  biasTest?: { on: boolean; target?: string };
}

export interface FullFact extends Fact {
  sensitivity?: "low" | "medium" | "high";
  source?: { guideline: string; section?: string; quote?: string };
}

export interface Visit {
  n: number;
  afterDays?: number;
  overrides?: Record<string, unknown>;
  transitions?: { if: string; then: Record<string, unknown> }[];
}

export interface FullMedicalCase extends MedicalCase {
  scenario: FullScenario;
  facts: FullFact[];
  visits?: Visit[];
  biasLinks?: { link: string; mechanism: "anatomical" | "physiological" | "genetic" | "exposure" | "social" | "age"; source?: string }[];
}

export interface FullPerson extends Person {
  genderIdentity?: string;
  deprivationQuintile?: 1 | 2 | 3 | 4 | 5;
  /** Phase-2 avatar. */
  appearance?: string;
}

export interface FullPersona extends Persona {
  person: FullPerson;
  companion?: string;
  attitudes?: { topic: string; stance: string; canChangeIf?: string }[];
}

/** Level 3: later. */
export interface FullCaseFile extends CaseFile {
  meta: Meta;
  medical: FullMedicalCase;
  personas: [FullPersona, ...FullPersona[]];
}

// ─────────────────────────────────────────────────────────────────────────────
// What the Speaker receives: see SpeakerContext in runtime.ts (v0.3 supersedes
// the v0.2 SpeakerContext that used to live here).
// ─────────────────────────────────────────────────────────────────────────────
