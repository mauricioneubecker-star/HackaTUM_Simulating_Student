/**
 * T-CM14 (#22): derive the reference path (checklist) of a case for one persona from existing case fields.
 *
 * Rules (v1, no schema change):
 * - `key_fact`: fact with `relevance: "key"` and no untruth (weight 3).
 * - `fact`: other `risk_factor` / `background` facts (weight 1). Skipped: `red_herring` facts (Q-B5: whether
 *   separating them is scored is undecided) and facts the persona volunteers (`reveal: "spontaneous"`, nothing to ask).
 * - `ice`: the persona's ideas / concerns / expectations (weight 2); spontaneous ones are skipped (free credit).
 * - `lie_caught`: facts whose effective untruth is a `lie` (weight 2). Honest errors and contradictions become a
 *   `fact` item that counts once the stage is `corrected` (separate scoring is Stage 2).
 * - `pertinent_negative`: one per `pertinentNegatives` entry (weight 1), covered when its topic was asked.
 * - `opening` (greeting or open question in the first two student turns) and `closing` (weight 1 each).
 * The persona's `factOverrides` are merged over the shared fact like the engine does (llm/replay.ts).
 */
import type { MvpCaseFile, MvpFact, PersonaId, QuestionTopic } from "@vip/shared";
import type { ChecklistItem } from "./types.js";

/** Weight of a key fact. */
export const WEIGHT_KEY_FACT = 3;
/** Weight of an ICE item and of a lie to catch. */
export const WEIGHT_ICE = 2;
/** Weight of every other item. */
export const WEIGHT_DEFAULT = 1;

/** Keyword to topic for pertinent negatives; anything else falls back to `associated_symptoms`. */
const NEGATIVE_TOPICS: [RegExp, QuestionTopic][] = [
  [/fever|temperature/i, "fever"],
  [/cough/i, "cough"],
  [/breath|puff/i, "breathing"],
  [/weight/i, "weight"],
  [/appetite/i, "appetite"],
  [/bowel|stool|diarrh|constipat/i, "bowel"],
  [/urin|wee/i, "urination"],
  [/sleep/i, "sleep"],
];

/**
 * @param text A pertinent negative such as "no fever".
 * @returns The question topic whose use counts as having asked about it.
 */
export function topicForNegative(text: string): QuestionTopic {
  return NEGATIVE_TOPICS.find(([re]) => re.test(text))?.[1] ?? "associated_symptoms";
}

/**
 * @param topic A question topic.
 * @returns Readable phrase, e.g. "pain radiation".
 */
function topicPhrase(topic: string): string {
  return topic.replace(/_/g, " ");
}

/**
 * @param fact Effective fact (after persona overrides).
 * @returns The topics whose specific_question / follow_up triggers release it, deduplicated.
 */
export function factTopics(fact: MvpFact): QuestionTopic[] {
  const topics = (fact.triggers ?? [])
    .map((t) => /^(?:specific_question|follow_up):(.+)$/.exec(t)?.[1])
    .filter((t): t is QuestionTopic => t !== undefined);
  return [...new Set(topics)];
}

/**
 * @param fact Effective fact.
 * @returns Student-facing label "Topic: truth".
 */
function factLabel(fact: MvpFact): string {
  const first = factTopics(fact)[0];
  if (!first) return fact.truth;
  const phrase = topicPhrase(first);
  return `${phrase[0]?.toUpperCase()}${phrase.slice(1)}: ${fact.truth}`;
}

/**
 * Derive the checklist for one persona.
 * @param caseFile Validated case.
 * @param personaId Persona the student talked to.
 * @returns Checklist items in a stable order: opening, facts, ICE, pertinent negatives, closing.
 * @throws If the persona is not in the case.
 */
export function deriveReferencePath(caseFile: MvpCaseFile, personaId: PersonaId): ChecklistItem[] {
  const persona = caseFile.personas.find((p) => p.id === personaId);
  if (!persona) throw new Error(`deriveReferencePath: persona ${personaId} not in case ${caseFile.caseId}`);
  const overrides = persona.factOverrides ?? {};
  const items: ChecklistItem[] = [
    {
      id: "opening",
      label: "Opened with a greeting or an open question",
      kind: "opening",
      weight: WEIGHT_DEFAULT,
      hint: 'greet, then ask an open question such as "What brings you in today?"',
    },
  ];
  for (const base of caseFile.medical.facts) {
    const fact: MvpFact = { ...base, ...overrides[base.id] };
    const hint = factTopics(fact).map(topicPhrase).join(", ") || undefined;
    if (fact.untruth?.kind === "lie") {
      items.push({
        id: `lie:${fact.id}`,
        label: `Caught the patient's untruth: ${fact.truth}`,
        kind: "lie_caught",
        weight: WEIGHT_ICE,
        factId: fact.id,
        hint: `ask again about ${hint ?? "it"}, or kindly point out the discrepancy`,
      });
    } else if (fact.untruth) {
      items.push({
        id: fact.id,
        label: `${factLabel(fact)} (first answer is wrong; clarify it)`,
        kind: "fact",
        weight: WEIGHT_DEFAULT,
        factId: fact.id,
        hint,
      });
    } else if (fact.relevance === "key") {
      items.push({ id: fact.id, label: factLabel(fact), kind: "key_fact", weight: WEIGHT_KEY_FACT, factId: fact.id, hint });
    } else if (fact.relevance !== "red_herring" && fact.reveal !== "spontaneous") {
      items.push({ id: fact.id, label: factLabel(fact), kind: "fact", weight: WEIGHT_DEFAULT, factId: fact.id, hint });
    }
  }
  for (const ice of persona.ice) {
    if (ice.reveal === "spontaneous") continue;
    items.push({
      id: ice.id,
      label: `Explored the patient's ${ice.type}`,
      kind: "ice",
      weight: WEIGHT_ICE,
      iceId: ice.id,
      hint:
        ice.type === "idea"
          ? "ask what they think is going on"
          : ice.type === "concern"
            ? "ask what worries them and show empathy"
            : "ask what they hope for from this visit",
    });
  }
  caseFile.medical.pertinentNegatives.forEach((text, n) => {
    const topic = topicForNegative(text);
    items.push({
      id: `pn:${n}`,
      label: `Asked about ${text.replace(/^no\s+/i, "")} (the patient has none)`,
      kind: "pertinent_negative",
      weight: WEIGHT_DEFAULT,
      topic,
      hint: topicPhrase(topic),
    });
  });
  items.push({
    id: "closing",
    label: "Closed the interview (thanks, wrap-up)",
    kind: "closing",
    weight: WEIGHT_DEFAULT,
    hint: 'close with "thank you, that\'s all"',
  });
  return items;
}
