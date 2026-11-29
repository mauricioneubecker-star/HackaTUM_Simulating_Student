/**
 * Closed-world per-topic non-answer (#84, research 16 §3.1 rec 2): for a topic the student asked about whose fact is
 * gated (`rapport_too_low`) or absent from the case (`not_in_case`), the actor gets an example of the one allowed
 * non-answer, so it neither invents nor denies. A topic whose fact the per-turn cap moved to the next turn (`cap`,
 * #181) gets a "one thing at a time" example instead: no refusal, no denial. The wording is a fixed engine table (the MVP case format has no
 * per-topic deflection text; Level-2 `personas[].deflections[]` is a flat list and type-only). Every line is generic
 * lay speech: no case data goes in, so no hidden fact can leak through it.
 */
import type { QuestionTopic, SpeakerContext } from "@vip/shared";

/**
 * How a topic is answered when the case has nothing on it. `open` = no example: the chief complaint is why the
 * patient came (an example would fight the facts released for "what brings you in?"), and occupation / living
 * situation are answered from the persona's biography ("About you"), not by a non-answer.
 */
export type TopicKind = "open" | "symptom" | "detail" | "history" | "family" | "habit" | "life" | "inner";

/** Kind of every question topic (exhaustive, so a new topic fails the type check until it is placed). */
export const TOPIC_KIND: Readonly<Record<QuestionTopic, TopicKind>> = {
  chief_complaint: "open",
  pain_site: "detail",
  pain_character: "detail",
  pain_radiation: "symptom",
  pain_severity: "detail",
  onset: "detail",
  timing: "detail",
  duration: "detail",
  triggers: "detail",
  cold_exposure: "detail",
  relief: "detail",
  associated_symptoms: "symptom",
  breathing: "symptom",
  cough: "symptom",
  fever: "symptom",
  weight: "symptom",
  appetite: "symptom",
  bowel: "symptom",
  urination: "symptom",
  sleep: "symptom",
  medication: "history",
  allergies: "history",
  past_history: "history",
  surgery: "history",
  family_history: "family",
  smoking: "habit",
  alcohol: "habit",
  drugs: "habit",
  diet: "life",
  exercise: "life",
  occupation: "open",
  living_situation: "open",
  travel: "life",
  sexual_history: "life",
  stress: "life",
  feelings: "inner",
  ideas: "inner",
  concerns: "inner",
  expectations: "inner",
};

/**
 * `not_in_case` example per topic kind: a lay negative where "no" is the closed-world answer (symptom, history,
 * habit), a lay "don't know" where the patient could not be sure (detail, family, inner).
 */
export const NOT_IN_CASE_LINE: Readonly<Record<Exclude<TopicKind, "open">, string>> = {
  symptom: "No, not that I've noticed.",
  detail: "I couldn't really say.",
  history: "No, nothing like that.",
  family: "Not that I know of.",
  habit: "No, I don't.",
  life: "Nothing special, really.",
  inner: "I don't really know, to be honest.",
};

/** Evasive register of the current mood (persona-fitting via the affect dimensions; Linda runs anxious, Frank flat). */
export type EvasiveTone = "flustered" | "curt" | "vague";

/** `rapport_too_low` example per tone: evasive, no content, never a denial (a later reveal must not contradict it). */
export const EVASIVE_LINE: Readonly<Record<EvasiveTone, string>> = {
  flustered: "Oh… can we come back to that later?",
  curt: "I'd rather not get into that right now.",
  vague: "Hard to say, really.",
};

/**
 * `cap` example per tone (#181): the patient has answered the rest and signals that this part comes next, so it
 * reads as "one thing at a time", never as a refusal or a denial (the fact is released on the next turn).
 */
export const CAP_LINE: Readonly<Record<EvasiveTone, string>> = {
  flustered: "Sorry, one thing at a time, I'll come to that.",
  curt: "One thing at a time. I'll get to that.",
  vague: "Let me finish this first, then I'll come to that.",
};

/** A mood dimension at or above this picks its register (the "quite" band of the prompt's intensity words). */
export const EVASIVE_THRESHOLD = 0.4;

/**
 * Evasive tone from the numeric affect dimensions (never from label names, D-CM51 renames them).
 * @param affect This turn's affect; missing dimensions count as 0.
 * @returns `curt` when irritation leads and reaches the threshold, `flustered` when anxiety / sadness / pain /
 *   embarrassment does, else `vague`.
 */
export function evasiveTone(affect: SpeakerContext["affect"]): EvasiveTone {
  const irritation = affect.irritation ?? 0;
  const distress = Math.max(affect.anxiety ?? 0, affect.sadness ?? 0, affect.pain ?? 0, affect.embarrassment ?? 0);
  if (irritation >= EVASIVE_THRESHOLD && irritation >= distress) return "curt";
  if (distress >= EVASIVE_THRESHOLD) return "flustered";
  return "vague";
}

/** Deflection reasons with a per-topic example line (`meta_probe` has its own fixed instruction). */
export type TopicDeflectionReason = "not_in_case" | "rapport_too_low" | "cap";

/**
 * The example non-answer for one deflected topic.
 * @param topic Deflected topic.
 * @param reason `not_in_case`, `rapport_too_low` or `cap` (#181).
 * @param affect This turn's affect (its dimensions pick the evasive register).
 * @returns A short generic lay line, never case wording; undefined for an `open` topic (no example), except for `cap`,
 *   whose line names no content and fits every topic.
 */
export function nonAnswerLine(
  topic: QuestionTopic,
  reason: TopicDeflectionReason,
  affect: SpeakerContext["affect"],
): string | undefined {
  if (reason === "cap") return CAP_LINE[evasiveTone(affect)];
  const kind = TOPIC_KIND[topic];
  if (kind === "open") return undefined;
  return reason === "not_in_case" ? NOT_IN_CASE_LINE[kind] : EVASIVE_LINE[evasiveTone(affect)];
}

/**
 * Speaker instruction tail for one deflected topic: an example to paraphrase, not fixed output text.
 * @param d The deflection (meta_probe has no per-topic line).
 * @param ctx Speaker context (affect dimensions).
 * @returns E.g. `; on this topic say only something like "No, I don't." and never add details`; "" for an `open` topic.
 */
export function nonAnswerInstruction(
  d: { topic: QuestionTopic; reason: TopicDeflectionReason },
  ctx: Pick<SpeakerContext, "affect">,
): string {
  const line = nonAnswerLine(d.topic, d.reason, ctx.affect);
  if (!line) return "";
  if (d.reason === "cap") return `; after the rest, say something like "${line}" and add nothing about this topic yet`;
  return `; on this topic say only something like "${line}" and never add details`;
}
