import { caseSchema } from "./schema.js";
import type { z } from "zod";

/**
 * Collect every leaf field path of a zod schema (zod 4 `_zod.def` introspection).
 * Arrays add `[]`, records add `*` for the key, optional/nullable wrappers are looked through, unions and
 * discriminated unions contribute the paths of all their options.
 * @param schema Zod schema to walk.
 * @param prefix Path of `schema` itself ("" for the root).
 * @param out Accumulator.
 * @returns Sorted unique leaf paths, e.g. `medical.facts[].reveal`.
 */
export function schemaLeafPaths(schema: z.ZodType, prefix = "", out = new Set<string>()): string[] {
  walk(schema as unknown as ZodLike, prefix, out);
  return [...out].sort();
}

interface ZodLike {
  _zod: { def: { type: string; shape?: Record<string, ZodLike>; element?: ZodLike; items?: ZodLike[]; rest?: ZodLike | null; innerType?: ZodLike; valueType?: ZodLike; options?: ZodLike[]; in?: ZodLike } };
}

/**
 * Recursive worker of `schemaLeafPaths`.
 * @param s Zod schema node.
 * @param path Path so far.
 * @param out Accumulator.
 */
function walk(s: ZodLike, path: string, out: Set<string>): void {
  const d = s._zod.def;
  switch (d.type) {
    case "object":
      for (const [k, v] of Object.entries(d.shape ?? {})) walk(v, path ? `${path}.${k}` : k, out);
      return;
    case "array":
      walk(d.element!, `${path}[]`, out);
      return;
    case "tuple":
      for (const item of [...(d.items ?? []), ...(d.rest ? [d.rest] : [])]) walk(item, `${path}[]`, out);
      return;
    case "record":
      walk(d.valueType!, `${path}.*`, out);
      return;
    case "optional":
    case "nullable":
    case "default":
      walk(d.innerType!, path, out);
      return;
    case "union":
      for (const o of d.options ?? []) walk(o, path, out);
      return;
    case "pipe":
      walk(d.in!, path, out);
      return;
    default:
      out.add(path);
  }
}

/** All leaf paths of the case schema. */
export const CASE_SCHEMA_PATHS: readonly string[] = schemaLeafPaths(caseSchema);

// ─────────────────────────────────────────────────────────────────────────────
// Usage declaration (issue #91): who reads each case field
// ─────────────────────────────────────────────────────────────────────────────

/** Who consumes a case field. */
export type ConsumerKind =
  | "rules-director" // release rules / policy / session state (deterministic Director)
  | "brain-prompt" // LLM brain (analysis) prompt
  | "speaker-prompt" // Speaker / realtime prompt and SpeakerContext
  | "persona-factory" // PersonaProfile derived from the persona (baseline affect, style, caps, voice)
  | "voice" // TTS / realtime voice selection in apps/agent
  | "ui" // web app (case file panel, picker, door note, body figure)
  | "debrief" // debrief and reference path
  | "monitor" // actor monitor / brain guard leak checks
  | "validation"; // schema / semantic validation only (validate.ts)

/** One place that reads a field: `kind` plus `at` = repo-relative `file:function` (under packages/ or apps/). */
export interface FieldConsumer {
  kind: ConsumerKind;
  /** `path/under/repo/from/packages-or-apps.ts:functionOrClassName`. */
  at: string;
}

/** How a field reaches (or does not reach) what the patient says or does. */
export type PatientReach = "yes" | "indirect" | "no";

/** A field that something reads. */
export interface UsedField {
  unused?: false;
  consumers: readonly [FieldConsumer, ...FieldConsumer[]];
  /** yes = shapes the patient's behaviour directly; indirect = only through the brain or director decision; no = UI / validation / debrief only. */
  reachesPatient: PatientReach;
  /** Optional remark (shown in the matrix doc). */
  note?: string;
}

/** A field nothing reads (a GAP). Allowed only with an issue reference. */
export interface UnusedField {
  unused: true;
  consumers: readonly [];
  reachesPatient: "no";
  /** Issue that tracks the gap, e.g. `#91`. */
  issue: `#${number}`;
  /** Why it matters and what to do. */
  note: string;
}

export type FieldUsage = UsedField | UnusedField;

/**
 * Consumer shorthand.
 * @param kind Consumer kind.
 * @param at `file:function` under packages/ or apps/.
 * @returns The consumer entry.
 */
const c = (kind: ConsumerKind, at: string): FieldConsumer => ({ kind, at });
/**
 * Used-field shorthand.
 * @param reachesPatient Reach of the field.
 * @param consumers At least one consumer.
 * @param note Optional remark.
 * @returns The entry.
 */
const used = (reachesPatient: PatientReach, consumers: [FieldConsumer, ...FieldConsumer[]], note?: string): UsedField => ({
  consumers,
  reachesPatient,
  ...(note ? { note } : {}),
});
/**
 * Gap shorthand.
 * @param note Why it matters / suggested fix.
 * @returns The entry (issue #91).
 */
const gap = (note: string): UnusedField => ({ unused: true, consumers: [], reachesPatient: "no", issue: "#91", note });

const VALID = c("validation", "engine/src/cases/validate.ts:semanticIssues");
const OBJ_NORM = c("debrief", "engine/src/debrief/objectives.ts:normalizeObjectives");
const OBJ_LINK = c("debrief", "engine/src/debrief/objectives.ts:linkedItems");
const OBJ_EVAL = c("debrief", "engine/src/debrief/objectives.ts:evaluateObjectives");
const LOOKUP = c("ui", "engine/src/diagnostics/lookup.ts:lookupDiagnostic");
const INDICATION = c("debrief", "engine/src/diagnostics/lookup.ts:indicationFor");
const SCHEMA_ONLY = "Only shape-checked by cases/schema.ts";
const BRAIN_FACT = c("brain-prompt", "engine/src/brain/prompt.ts:factLine");
const BRAIN_ICE = c("brain-prompt", "engine/src/brain/prompt.ts:iceLine");
const OCEAN_USED = used("yes", [c("persona-factory", "engine/src/persona/ocean.ts:oceanTraitLines"), c("brain-prompt", "engine/src/persona/ocean.ts:oceanBrainLine")], "Salient traits (|T-50| >= 12, max 3) become manner lines in the speaker prompt (via personaFactory styleRules) and one Personality line in the brain prompt (#86).");
/** Nemotron demographics (#101): brain prompt only (life context for social-history questions), never the Speaker. */
const DEMOGRAPHIC = used("indirect", [c("brain-prompt", "engine/src/brain/demographics.ts:demographicsLine")], "Nemotron-Personas-Germany feature (#101, sampler #24). Brain prompt only, as a short English life-context line; never in the Speaker prompt, never changes disclosure, rapport or personality.");
/** Nemotron demographics kept out of the prompt line (free text or no value for the brain): shape check only. */
const DEMOGRAPHIC_STORED = used("no", [VALID], "Nemotron-Personas-Germany feature (#101, sampler #24). Stored and validated only: not in any prompt (German free text or no use for the brain; the biography carries the story).");
const BRAIN_PERSONA = c("brain-prompt", "engine/src/brain/prompt.ts:personaLines");
const UI_FACT = c("ui", "engine/src/encounter/caseDebug.ts:factOf");
const RELEASE = c("rules-director", "engine/src/director/releaseAllowed.ts:ReleaseRules");
const VIEW = c("rules-director", "engine/src/director/caseView.ts:effectiveFacts");
const ACTOR = c("monitor", "engine/src/speaker/actorMonitor.ts:buildActorMonitorView");

/**
 * Untruth sub-fields; the same block applies to `medical.facts[]` and (via `factOverrides`) to personas.
 * @param p Path prefix ending in `untruth`.
 * @returns Entries keyed by full path.
 */
function untruthEntries(p: string): Record<string, FieldUsage> {
  return {
    [`${p}.kind`]: used("yes", [c("rules-director", "engine/src/director/releaseAllowed.ts:ReleaseRules"), BRAIN_FACT]),
    [`${p}.stated`]: used("yes", [c("rules-director", "engine/src/director/policy.ts:wordingFor"), c("speaker-prompt", "engine/src/engine/lieStance.ts:lieStanceFor")]),
    [`${p}.statements[]`]: used("yes", [c("rules-director", "engine/src/director/policy.ts:wordingFor"), c("brain-prompt", "engine/src/brain/prompt.ts:untruthText")]),
    [`${p}.caughtWhen[]`]: used("yes", [RELEASE]),
    [`${p}.clarifiedWhen[]`]: used("yes", [RELEASE]),
    [`${p}.resolvedWhen[]`]: used("yes", [RELEASE]),
    [`${p}.onCaught`]: used("yes", [c("rules-director", "engine/src/director/policy.ts:cueFor")]),
    [`${p}.maintainStance`]: used("yes", [c("speaker-prompt", "engine/src/engine/lieStance.ts:lieStanceFor")]),
    [`${p}.fillerTell`]: used("yes", [c("voice", "agent/src/pipelines/cascade/fillerChoice.ts:lieTopicsOf")], "Opt-in hesitant thinking sound on the lie topic (voice only, #213)."),
    [`${p}.doNotAdd[]`]: used("yes", [c("speaker-prompt", "engine/src/engine/lieStance.ts:lieStanceFor"), c("speaker-prompt", "engine/src/speaker/prompt.ts:lieStanceLine")]),
  };
}

/**
 * Declared consumers of every leaf field of the case schema (`CASE_SCHEMA_PATHS`). Adding a case field without
 * adding it here fails `test/cases/fieldCoverage.test.ts`; a field nothing reads must be `gap(...)` with an issue.
 * The matrix doc `docs/build/case-field-coverage.md` is generated from this map (`scripts/case-field-coverage.ts`).
 */
export const CASE_FIELD_USAGE: Readonly<Record<string, FieldUsage>> = {
  caseId: used("no", [c("debrief", "engine/src/debrief/renderMarkdown.ts:renderDebriefMarkdown")], "Identifier only (case lookup, logs, debrief title)."),
  schemaVersion: used("no", [c("validation", "engine/src/cases/schema.ts:caseSchema")], `${SCHEMA_ONLY} (literal "0.2"); no behaviour by design.`),
  review: used("no", [c("ui", "engine/src/cases/summary.ts:toCaseSummary")], 'Picker chip "unreviewed".'),

  "provenance.source": used("no", [VALID], "Origin marker (#150); display only."),
  "provenance.llmDrafted": used("no", [VALID], "Origin marker (#150); display only."),
  "provenance.generator": used("no", [VALID], "Origin marker (#150); display only."),
  "provenance.assembly": used("no", [VALID], "Origin marker (#150): assembly rules version; display only."),

  // medical.scenario
  "medical.scenario.setting": used("no", [c("ui", "engine/src/cases/summary.ts:toCaseSummary")], "Door note / picker only; the patient is not told the setting."),
  "medical.scenario.task": used("no", [c("ui", "engine/src/cases/summary.ts:toCaseSummary")], "Door note only; no code branches on breaking_bad_news vs history_taking."),
  "medical.scenario.doorNote": used("no", [c("ui", "engine/src/cases/summary.ts:toCaseSummary")], "Task card for the student."),
  "medical.scenario.chiefComplaint": used("indirect", [c("brain-prompt", "engine/src/brain/prompt.ts:caseLines"), c("ui", "engine/src/encounter/caseDebug.ts:buildCaseDebug")], "Not in the speaker prompt; the patient's wording comes from the persona opener."),
  "medical.scenario.learningObjectives[]": used("no", [OBJ_NORM, VALID], "Plain-string objective (legacy, #140): normalised to obj-<n>, not auto-scored (not_assessable). Never in the door note, brain or Speaker prompt."),
  "medical.scenario.learningObjectives[].id": used("no", [OBJ_NORM, VALID], "R13: unique per case; ObjectiveResult.id on the score card (#140)."),
  "medical.scenario.learningObjectives[].text": used("no", [OBJ_NORM, c("debrief", "engine/src/debrief/renderMarkdown.ts:renderByObjective"), c("ui", "engine/src/encounter/caseDebug.ts:objectivesOf")], "Checklist heading, score card (end screen) and tutor case file; never in a prompt or the door note (#140)."),
  "medical.scenario.learningObjectives[].kind": used("no", [OBJ_EVAL, VALID], "reasoning => not_assessable; R13: history / communication need evidence (#140)."),
  "medical.scenario.learningObjectives[].evidence.facts[]": used("no", [OBJ_LINK, VALID], "Links checklist fact items; R13: never a red herring; W7: every key fact cited (#140)."),
  "medical.scenario.learningObjectives[].evidence.ice[]": used("no", [OBJ_LINK, VALID], "Links checklist ICE items of the persona (#140)."),
  "medical.scenario.learningObjectives[].evidence.negatives[]": used("no", [OBJ_LINK, VALID], "Links pn:<n> checklist items by exact text (#140)."),
  "medical.scenario.learningObjectives[].evidence.comm[]": used("no", [OBJ_EVAL], "Reads the score card's communication criterion results (#140)."),
  "medical.scenario.learningObjectives[].cites[]": used("no", [c("validation", "engine/src/cases/schema.ts:caseSchema")], `${SCHEMA_ONLY}: guideline excerpt ids (case factory provenance, #140).`),
  "medical.constraints.sex[]": used("no", [VALID], "R5: persona must satisfy it; authoring check only."),
  "medical.constraints.ageRange[]": used("no", [VALID], "R5: persona must satisfy it; authoring check only."),
  "medical.pertinentNegatives[]": used("yes", [c("speaker-prompt", "engine/src/engine/context.ts:buildSpeakerContext"), c("brain-prompt", "engine/src/brain/prompt.ts:caseLines"), c("debrief", "engine/src/debrief/referencePath.ts:deriveReferencePath")]),
  "medical.referencePathRef": gap("Deprecated, optional since §1 0.3.5 (#140): the debrief derives the path from facts (debrief/referencePath.ts); removed at the next breaking §1 bump. Owner: packages/engine/src/debrief/referencePath.ts."),

  // medical.conditions
  "medical.conditions[].id": used("no", [VALID], "Id uniqueness (R1)."),
  "medical.conditions[].label": used("indirect", [ACTOR], "Source of banned diagnosis terms the Speaker must not say; excluded from both prompts on purpose."),
  "medical.conditions[].role": used("no", [VALID], "R3: exactly one presenting/symptom_only; not used at runtime."),

  // medical.facts
  "medical.facts[].id": used("yes", [RELEASE, c("rules-director", "engine/src/engine/session.ts:createSessionState")]),
  "medical.facts[].category": used("indirect", [ACTOR, UI_FACT], "Family-history facts feed the diagnosis-term leak check; not in the speaker prompt."),
  "medical.facts[].relevance": used("yes", [VIEW, c("rules-director", "engine/src/director/policy.ts:RuleDisclosurePolicy"), c("debrief", "engine/src/debrief/referencePath.ts:deriveReferencePath")], "key => teaching point (hard release rule); orders candidates."),
  "medical.facts[].volunteer": used("yes", [BRAIN_FACT, c("rules-director", "engine/src/director/volunteering.ts:canVolunteer")], "D-RM5: explicit disease-unrelated opt-in; one shared 30% turn opportunity, never a teaching-point bypass."),
  "medical.facts[].truth": used("indirect", [BRAIN_FACT, c("monitor", "engine/src/director/brainGuard.ts:leakSource"), c("speaker-prompt", "engine/src/engine/lieStance.ts:lieStanceFor")], "Never spoken as is; leak source and brain context."),
  "medical.facts[].lay": used("yes", [c("speaker-prompt", "engine/src/engine/session.ts:wordingOf"), c("rules-director", "engine/src/director/policy.ts:wordingFor")]),
  "medical.facts[].vague": used("yes", [c("speaker-prompt", "engine/src/engine/session.ts:wordingOf"), c("rules-director", "engine/src/director/policy.ts:wordingFor")]),
  "medical.facts[].reveal": used("yes", [RELEASE, VIEW]),
  "medical.facts[].triggers[]": used("yes", [RELEASE, VIEW]),
  "medical.facts[].keywords[]": used("indirect", [c("rules-director", "engine/src/director/caseView.ts:buildCaseLexicon"), c("speaker-prompt", "engine/src/engine/heard.ts:keywordHits")], "Analyzer fallback lexicon and heard-matching; ambiguous keywords are filtered out."),
  "medical.facts[].body.region": used("no", [c("ui", "engine/src/encounter/bodyPoints.ts:buildBodyPoints")], "Student body figure only."),
  "medical.facts[].body.felt": used("no", [c("ui", "engine/src/encounter/bodyPoints.ts:buildBodyPoints")], "Student body figure only; R9 length check."),
  ...untruthEntries("medical.facts[].untruth"),

  // medical.exam / diagnostics
  "medical.exam[].id": used("no", [VALID], "Id uniqueness and the target of `exam:<id>` triggers (R2); no engine path fires an exam trigger."),
  "medical.exam[].region": gap("Never read. There is no physical-exam interaction, so the patient never reacts to being examined. Fix: exam-lookup in the engine (student action -> finding + reaction) or drop exam from the case schema. Owner: packages/engine/src/director + engine."),
  "medical.exam[].manoeuvre": gap("Never read (see exam[].region)."),
  "medical.exam[].finding": gap("Never read (see exam[].region); the student cannot obtain a finding."),
  "medical.exam[].reaction": gap("Never read (see exam[].region); the patient reaction to an exam is never voiced."),
  // medical.diagnostics: read only by the order lookup (OD-10, #77); never part of a prompt, so an order cannot
  // change what the patient says.
  "medical.diagnostics.labs[].name": used("no", [LOOKUP], "Shown to the student as one row of the ordered lab result (no marker for abnormal values)."),
  "medical.diagnostics.labs[].value": used("no", [LOOKUP]),
  "medical.diagnostics.labs[].unit": used("no", [LOOKUP]),
  "medical.diagnostics.labs[].ref": used("no", [LOOKUP]),
  "medical.diagnostics.labsPanel": used("no", [LOOKUP], "Title of the lab result."),
  "medical.diagnostics.ecg.record": gap("Never read: the ECG is shown as report text only, no trace is rendered (#21)."),
  "medical.diagnostics.ecg.report": used("no", [LOOKUP], "Shown as the ECG result (findings)."),
  "medical.diagnostics.imaging[].modality": used("no", [LOOKUP, VALID], "Lookup key of an X-ray / MRI order; R10 allows one entry per modality and region."),
  "medical.diagnostics.imaging[].region": used("no", [LOOKUP, VALID], "Second lookup key of an X-ray / MRI order (#132); an entry without it answers every region that has no entry of its own."),
  "medical.diagnostics.imaging[].report": used("no", [LOOKUP], "Findings of the written report."),
  "medical.diagnostics.imaging[].impression": used("no", [LOOKUP], "Conclusion of the written report."),
  "medical.diagnostics.indications[].method": used("no", [INDICATION, VALID], "Tutor data (#132): which order is rated; written to the order log line, never sent to the student. R11 checks the list."),
  "medical.diagnostics.indications[].region": used("no", [INDICATION, VALID], "Region of a rated X-ray / MRI order (R11: required there, not allowed on labs / ecg)."),
  "medical.diagnostics.indications[].level": used("no", [INDICATION, VALID], "must / plausible; an order that is not listed is logged as not_relevant."),
  "medical.diagnostics.imaging[].imageBankId": used("no", [LOOKUP, VALID], "Image of the image bank shown with this entry's report (#133); R12: the id exists in the bank, has the entry's modality and region, and the entry's report / impression equal the bank entry's."),

  // personas
  "personas[].id": used("no", [c("rules-director", "engine/src/director/caseView.ts:getPersona"), c("persona-factory", "engine/src/persona/personaFactory.ts:personaFactory")]),
  "personas[].person.name": used("yes", [c("speaker-prompt", "engine/src/speaker/prompt.ts:personaRuleLines"), c("persona-factory", "engine/src/persona/personaFactory.ts:personaFactory")]),
  "personas[].person.age": used("yes", [c("speaker-prompt", "engine/src/speaker/prompt.ts:personaRuleLines"), c("persona-factory", "engine/src/persona/personaFactory.ts:personaFactory")]),
  "personas[].person.sex": used("indirect", [c("persona-factory", "engine/src/persona/personaFactory.ts:personaFactory"), BRAIN_PERSONA], "Voice instructions and brain prompt; deliberately not in the speaker prompt (demographics never drive behaviour)."),
  "personas[].person.biography": used("yes", [c("speaker-prompt", "engine/src/speaker/prompt.ts:personaRuleLines"), BRAIN_PERSONA]),
  "personas[].person.maritalStatus": DEMOGRAPHIC,
  "personas[].person.migrationBackground": DEMOGRAPHIC,
  "personas[].person.householdType": DEMOGRAPHIC,
  "personas[].person.housingTenure": DEMOGRAPHIC,
  "personas[].person.education": DEMOGRAPHIC,
  "personas[].person.employmentStatus": DEMOGRAPHIC,
  "personas[].person.jobPosition": DEMOGRAPHIC,
  "personas[].person.industry": DEMOGRAPHIC_STORED,
  "personas[].person.occupation": DEMOGRAPHIC_STORED,
  "personas[].person.kreis": DEMOGRAPHIC_STORED,
  "personas[].person.region": DEMOGRAPHIC,
  "personas[].person.country": DEMOGRAPHIC_STORED,
  "personas[].person.personaSource.dataset": used("no", [VALID], "Provenance of the demographics (#101); never sent to a prompt."),
  "personas[].person.personaSource.rowId": used("no", [VALID], "Provenance (#101); never sent to a prompt."),
  "personas[].person.personaSource.licence": used("no", [VALID], "Provenance (#101); never sent to a prompt."),
  "personas[].appearance.lookId": used("indirect", [c("ui", "engine/src/appearance/select.ts:resolveAppearance")], "Pins the persona to one catalogue look (#220, T-CM116); absent = derived from age, sex and employment only. Drives live avatar, portrait and voice; never the dialogue."),
  "personas[].opener": used("yes", [c("speaker-prompt", "engine/src/engine/context.ts:buildSpeakerContext")]),
  "personas[].mood": used("yes", [c("speaker-prompt", "engine/src/speaker/prompt.ts:personaRuleLines"), c("persona-factory", "engine/src/persona/personaFactory.ts:personaFactory"), BRAIN_PERSONA], "Also sets baseline pain when it mentions pain/hurt."),
  "personas[].innerMonologue": used("yes", [c("speaker-prompt", "engine/src/engine/context.ts:buildSpeakerContext")]),
  "personas[].never[]": used("yes", [c("speaker-prompt", "engine/src/engine/context.ts:buildSpeakerContext")], "Deprecated (D-CM19), merged into rules.never."),
  "personas[].endTriggers[].if": used("yes", [c("rules-director", "engine/src/director/policy.ts:RuleDisclosurePolicy"), BRAIN_PERSONA]),
  "personas[].endTriggers[].exitLine": used("yes", [c("rules-director", "engine/src/director/policy.ts:RuleDisclosurePolicy")]),

  // personas[].personality
  "personas[].personality.behaviour.style": used("yes", [c("persona-factory", "engine/src/persona/personaFactory.ts:personaFactory"), BRAIN_PERSONA], "Selects the style preset (baseline affect, delivery, speed, timing)."),
  "personas[].personality.behaviour.verbosity": used("yes", [c("persona-factory", "engine/src/persona/personaFactory.ts:personaFactory"), BRAIN_PERSONA], "Max sentences per reply."),
  "personas[].personality.behaviour.disclosurePolicy": used("yes", [RELEASE, c("persona-factory", "engine/src/persona/personaFactory.ts:personaFactory"), BRAIN_PERSONA]),
  "personas[].personality.behaviour.rapportStart": used("yes", [c("persona-factory", "engine/src/persona/personaFactory.ts:personaFactory"), RELEASE]),
  "personas[].personality.ocean.O": OCEAN_USED,
  "personas[].personality.ocean.C": OCEAN_USED,
  "personas[].personality.ocean.E": OCEAN_USED,
  "personas[].personality.ocean.A": OCEAN_USED,
  "personas[].personality.ocean.N": OCEAN_USED,
  "personas[].personality.rules.do[]": used("yes", [c("speaker-prompt", "engine/src/engine/context.ts:buildSpeakerContext")]),
  "personas[].personality.rules.never[]": used("yes", [c("speaker-prompt", "engine/src/engine/context.ts:buildSpeakerContext")], "Not shown to the brain."),
  "personas[].personality.rules.examplePhrases[]": used("yes", [c("speaker-prompt", "engine/src/speaker/prompt.ts:personaRuleLines"), c("speaker-prompt", "engine/src/engine/context.ts:buildSpeakerContext")]),
  "personas[].personality.voice.ttsVoiceId": used("yes", [c("voice", "agent/src/providers/openai.ts:parseOpenAiVoice"), c("voice", "agent/src/pipelines/realtime/voices.ts:realtimeVoiceFor"), c("persona-factory", "engine/src/persona/personaFactory.ts:personaFactory")]),
  "personas[].personality.voice.allowedTags[]": used("yes", [c("persona-factory", "engine/src/persona/personaFactory.ts:personaFactory"), c("speaker-prompt", "engine/src/speaker/markupParser.ts:createMarkupParser")]),

  // personas[].ice
  "personas[].ice[].id": used("yes", [RELEASE, c("rules-director", "engine/src/engine/session.ts:createSessionState")]),
  "personas[].ice[].type": used("indirect", [BRAIN_ICE, c("ui", "engine/src/encounter/caseDebug.ts:buildCaseDebug")], "Label for the brain; no rule branches on it."),
  "personas[].ice[].text": used("yes", [c("speaker-prompt", "engine/src/engine/context.ts:buildSpeakerContext"), BRAIN_ICE]),
  "personas[].ice[].reveal": used("yes", [RELEASE, VIEW]),
  "personas[].ice[].unlock[]": used("yes", [RELEASE, VIEW]),

  // personas[].factOverrides
  "personas[].factOverrides.*.lay": used("yes", [VIEW]),
  "personas[].factOverrides.*.vague": used("yes", [VIEW]),
  "personas[].factOverrides.*.reveal": used("yes", [VIEW]),
  "personas[].factOverrides.*.triggers[]": used("yes", [VIEW]),
  ...untruthEntries("personas[].factOverrides.*.untruth"),
};

/**
 * Level-2/3 fields that `shared/src/case.ts` declares but the runtime schema (`cases/schema.ts`, looseObject) does
 * not know: they pass through untouched and no code reads them, and no case file uses them. Not leaf paths of the
 * schema, so not in `CASE_FIELD_USAGE`; the guard test fails if one is added to the schema without moving it there.
 */
// (`bannedTerms` is the exception: speaker/actorMonitor.ts reads it without a schema entry.)
export const LEVEL2_TYPE_ONLY_FIELDS: readonly string[] = [
  "medical.conditions[].knownToPatient",
  "medical.facts[].condition", "medical.facts[].socrates", "medical.facts[].layAlternatives",
  "medical.exam[].painFact",
  "medical.differential[]",
  "medical.scenario.specialty",
  "personas[].person.tangentTopics", "personas[].person.improvisationScope",
  "personas[].personality.oceanSource", "personas[].personality.preset",
  "personas[].personality.behaviour.tangentRate", "personas[].personality.behaviour.recall", "personas[].personality.behaviour.healthLiteracy",
  "personas[].personality.turnTaking",
  "personas[].deflections[]",
  "meta", "medical.visits[]", "medical.biasLinks[]", "personas[].companion", "personas[].attitudes[]",
];
