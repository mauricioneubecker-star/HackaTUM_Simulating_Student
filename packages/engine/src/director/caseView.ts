/**
 * One persona's view of a case (T-CM2): the helpers that the Zod rules (S1.1a), the RuleAnalyzer (S1.2), the
 * RuleDisclosurePolicy (S1.3) and the engine (S1.4a) share, so "topics of a fact", "persona overrides", "rapport
 * gate" and "teaching point" have exactly one definition (CONTRACTS §1 release rules, D-CM18, D-CM19). Pure, no I/O.
 * Fail closed: a malformed rapport trigger is a closed gate, never a missing one.
 */
import type {
  ExamId,
  FactId,
  FactOverride,
  MvpCaseFile,
  MvpFact,
  MvpIce,
  MvpPersona,
  PersonaId,
  QuestionTopic,
  Trigger,
} from "@vip/shared";

/** Compile-time complete set of QuestionTopic values (a missing or extra key is a type error). */
const TOPIC_SET: Record<QuestionTopic, true> = {
  chief_complaint: true, pain_site: true, pain_character: true, pain_radiation: true, pain_severity: true,
  onset: true, timing: true, duration: true, triggers: true, cold_exposure: true, relief: true, associated_symptoms: true,
  breathing: true, cough: true, fever: true, weight: true, appetite: true, bowel: true, urination: true, sleep: true,
  medication: true, allergies: true, past_history: true, surgery: true, family_history: true,
  smoking: true, alcohol: true, drugs: true, diet: true, exercise: true,
  occupation: true, living_situation: true, travel: true, sexual_history: true, stress: true,
  feelings: true, ideas: true, concerns: true, expectations: true,
};

/** Every QuestionTopic, in declaration order (frozen). */
export const QUESTION_TOPICS: readonly QuestionTopic[] = Object.freeze(Object.keys(TOPIC_SET) as QuestionTopic[]);

/**
 * @param value Any string.
 * @returns True if it is a QuestionTopic.
 */
export function isQuestionTopic(value: string): value is QuestionTopic {
  return Object.hasOwn(TOPIC_SET, value);
}

/** Student acts that are triggers on their own: every Trigger that is not a prefixed form (CONTRACTS §1). */
export type ActTrigger = Exclude<
  Trigger,
  `specific_question:${string}` | `follow_up:${string}` | `rapport>=${string}` | `exam:${string}`
>;
/** Compile-time complete set of ActTrigger values (a new act in the Trigger type is a type error here). */
const ACT_TRIGGER_SET: Record<ActTrigger, true> = {
  open_question: true,
  empathy_statement: true,
  summary: true,
  closing: true,
  asks_medication_list: true,
  points_out_discrepancy: true,
};

/** Gate threshold for `reveal: "rapport"` without an explicit `rapport>=x` trigger (CONTRACTS §1, brief §4.3). */
export const DEFAULT_RAPPORT_GATE = 0.6;

/** A trigger string, parsed. `invalid` = not a known form (the Zod schema reports it). */
export type ParsedTrigger =
  | { kind: "act"; act: ActTrigger }
  | { kind: "specific_question"; topic: QuestionTopic }
  | { kind: "follow_up"; topic: QuestionTopic }
  | { kind: "rapport"; threshold: number }
  | { kind: "exam"; examId: ExamId }
  | { kind: "invalid"; raw: string };

/**
 * Parse one trigger.
 * @param trigger e.g. "specific_question:smoking", "rapport>=0.6" (also ".5", spaces around the number),
 *   "empathy_statement", "exam:X-chest".
 * @returns Parsed form; `invalid` for unknown acts, unknown topics, a threshold outside 0..1 or a non-`X-` exam id.
 */
export function parseTrigger(trigger: Trigger | string): ParsedTrigger {
  const raw = String(trigger).trim();
  if (Object.hasOwn(ACT_TRIGGER_SET, raw)) return { kind: "act", act: raw as ActTrigger };
  const topicMatch = /^(specific_question|follow_up):(.+)$/.exec(raw);
  if (topicMatch) {
    const [, kind, topic] = topicMatch;
    if (topic && isQuestionTopic(topic)) return { kind: kind as "specific_question" | "follow_up", topic };
    return { kind: "invalid", raw };
  }
  const rapportMatch = /^rapport\s*>=\s*(\d*\.?\d+)$/.exec(raw);
  if (rapportMatch) {
    const threshold = Number(rapportMatch[1]);
    return threshold >= 0 && threshold <= 1 ? { kind: "rapport", threshold } : { kind: "invalid", raw };
  }
  const examMatch = /^exam:(X-\S+)$/.exec(raw);
  if (examMatch?.[1]) return { kind: "exam", examId: examMatch[1] as ExamId };
  return { kind: "invalid", raw };
}

/**
 * @param caseFile Case.
 * @param personaId Persona id.
 * @returns The persona.
 * @throws If the case has no such persona.
 */
export function getPersona(caseFile: MvpCaseFile, personaId: PersonaId): MvpPersona {
  const persona = caseFile.personas.find((p) => p.id === personaId);
  if (!persona) throw new Error(`${caseFile.caseId}: no persona "${personaId}"`);
  return persona;
}

/** Fields a persona's factOverride replaces; compile-time complete (a new FactOverride field is a type error). */
const OVERRIDE_FIELD_SET: Record<keyof FactOverride, true> = {
  lay: true,
  vague: true,
  reveal: true,
  triggers: true,
  untruth: true,
};
const OVERRIDE_FIELDS = Object.keys(OVERRIDE_FIELD_SET) as (keyof FactOverride)[];

/**
 * The case's facts as this persona says them: each `factOverrides[id]` field that is set **replaces** the base
 * field (CONTRACTS §1; an override `untruth` replaces the whole untruth incl. `caughtWhen`).
 * @param caseFile Case (may be deep-frozen).
 * @param personaId Persona id.
 * @returns Deep copies in case-file order; safe to mutate, the case file is never touched.
 * @throws If the persona does not exist.
 */
export function effectiveFacts(caseFile: MvpCaseFile, personaId: PersonaId): MvpFact[] {
  const overrides = getPersona(caseFile, personaId).factOverrides ?? {};
  return caseFile.medical.facts.map((fact) => {
    const merged = structuredClone(fact) as MvpFact;
    const override = overrides[fact.id];
    if (override) {
      for (const field of OVERRIDE_FIELDS) {
        if (override[field] !== undefined) {
          (merged as unknown as Record<string, unknown>)[field] = structuredClone(override[field]);
        }
      }
    }
    return merged;
  });
}

/**
 * @param caseFile Case.
 * @param personaId Persona id.
 * @returns Effective facts (deep copies) by id.
 */
export function effectiveFactMap(caseFile: MvpCaseFile, personaId: PersonaId): Map<FactId, MvpFact> {
  return new Map(effectiveFacts(caseFile, personaId).map((f) => [f.id, f]));
}

/**
 * Topics named by `specific_question:x` and `follow_up:x` triggers (deduplicated, first-seen order).
 * @param triggers Triggers (may be undefined).
 * @returns Topics.
 */
export function topicsOfTriggers(triggers: readonly (Trigger | string)[] | undefined): QuestionTopic[] {
  const topics: QuestionTopic[] = [];
  for (const t of triggers ?? []) {
    const parsed = parseTrigger(t);
    if ((parsed.kind === "specific_question" || parsed.kind === "follow_up") && !topics.includes(parsed.topic)) {
      topics.push(parsed.topic);
    }
  }
  return topics;
}

/**
 * Topics of a fact = topics of its `specific_question:x` / `follow_up:x` triggers (CONTRACTS §1).
 * @param fact Effective fact (after overrides).
 * @returns Topics.
 */
export function topicsOfFact(fact: MvpFact): QuestionTopic[] {
  return topicsOfTriggers(fact.triggers);
}

/** The topic every ICE item of a type answers. */
export const ICE_TYPE_TOPIC: Readonly<Record<MvpIce["type"], QuestionTopic>> = Object.freeze({
  idea: "ideas",
  concern: "concerns",
  expectation: "expectations",
});

/**
 * Topics of an ICE item = topics in its `unlock` triggers ∪ its type topic (CONTRACTS §1).
 * @param item ICE item.
 * @returns Topics.
 */
export function topicsOfIce(item: MvpIce): QuestionTopic[] {
  const topics = topicsOfTriggers(item.unlock);
  const typeTopic = ICE_TYPE_TOPIC[item.type];
  return topics.includes(typeTopic) ? topics : [...topics, typeTopic];
}

/**
 * Explicit rapport gate of a trigger list. Fail closed: a malformed `rapport…` trigger (e.g. "rapport>=1.5",
 * "rapport>=x") is a closed gate (`Infinity`), never silently dropped.
 * @param triggers Triggers.
 * @returns The highest `rapport>=x` threshold, `Infinity` for a malformed one, or undefined if there is none.
 */
export function rapportGateOf(triggers: readonly (Trigger | string)[] | undefined): number | undefined {
  let gate: number | undefined;
  for (const t of triggers ?? []) {
    const parsed = parseTrigger(t);
    let threshold: number | undefined;
    if (parsed.kind === "rapport") threshold = parsed.threshold;
    else if (parsed.kind === "invalid" && /^rapport/i.test(parsed.raw)) threshold = Number.POSITIVE_INFINITY;
    if (threshold !== undefined) gate = gate === undefined ? threshold : Math.max(gate, threshold);
  }
  return gate;
}

/**
 * Rapport gate of a fact: its `rapport>=x` trigger, else DEFAULT_RAPPORT_GATE for `reveal: "rapport"`, else none.
 * @param fact Effective fact.
 * @returns Threshold, or undefined if the fact is not gated.
 */
export function rapportGateOfFact(fact: MvpFact): number | undefined {
  return rapportGateOf(fact.triggers) ?? (fact.reveal === "rapport" ? DEFAULT_RAPPORT_GATE : undefined);
}

/**
 * Rapport gate of an ICE item: its `rapport>=x` unlock, else DEFAULT_RAPPORT_GATE for `reveal: "rapport"`.
 * @param item ICE item.
 * @returns Threshold, or undefined if the item is not gated.
 */
export function rapportGateOfIce(item: MvpIce): number | undefined {
  return rapportGateOf(item.unlock) ?? (item.reveal === "rapport" ? DEFAULT_RAPPORT_GATE : undefined);
}

/**
 * Gated topics (#91 R2): every topic of a rapport-gated fact or ICE item, with the lowest gate among the items that
 * carry it. The one definition the brain guard (a `rapport_too_low` deflection is valid only on these topics) and the
 * brain prompt's "Gated topics" index line share.
 * @param facts Effective facts (persona overrides applied).
 * @param ice The persona's ICE items.
 * @returns Topic → lowest gate threshold (`Infinity` = closed), in first-seen order (facts, then ICE).
 */
export function gatedTopicsOf(facts: readonly MvpFact[], ice: readonly MvpIce[]): Map<QuestionTopic, number> {
  const gated = new Map<QuestionTopic, number>();
  const add = (topics: readonly QuestionTopic[], gate: number | undefined): void => {
    if (gate === undefined) return;
    for (const t of topics) gated.set(t, Math.min(gated.get(t) ?? Number.POSITIVE_INFINITY, gate));
  };
  for (const f of facts) add(topicsOfFact(f), rapportGateOfFact(f));
  for (const i of ice) add(topicsOfIce(i), rapportGateOfIce(i));
  return gated;
}

/**
 * Teaching point (D-CM18): `relevance === "key"`, an `untruth`, or a rapport gate — always on the effective fact
 * (after persona overrides). The gate includes `reveal: "rapport"` without an explicit trigger (default 0.6),
 * which D-CM18 leaves open and D-CM19 already rules for ICE; stricter = safer (reported to CM on #1).
 * @param fact Effective fact.
 * @returns True for a teaching point.
 */
export function isTeachingPoint(fact: MvpFact): boolean {
  return fact.relevance === "key" || fact.untruth !== undefined || rapportGateOfFact(fact) !== undefined;
}

/**
 * Teaching-point ICE (D-CM19): `reveal: "rapport"` or a `rapport>=x` unlock.
 * @param item ICE item.
 * @returns True for a teaching point.
 */
export function isTeachingIce(item: MvpIce): boolean {
  return rapportGateOfIce(item) !== undefined;
}

/**
 * Keywords that don't discriminate a topic in student questions ("when did it start", "at night", "any history"):
 * the case files' `keywords` were written for a keyword mock and contain such words. They are left out of the case
 * lexicon; the built-in topic lexicon of the analyzer covers the real topic words.
 */
export const NON_DISCRIMINATING_KEYWORDS: ReadonlySet<string> = new Set([
  "when", "how", "how long", "long", "what", "where", "why", "start", "started", "begin", "began",
  "ago", "time", "day", "days", "week", "weeks", "month", "months", "year", "years", "night", "morning", "evening",
  "history", "problem", "problems", "anything", "any", "other", "else", "more", "much", "many", "often",
]);

/**
 * Case-specific keywords per topic for `AnalyzerContext.caseLexicon`: each effective fact's `keywords` (lower case)
 * under each of that fact's topics, except
 * (a) NON_DISCRIMINATING_KEYWORDS and
 * (b) ambiguous keywords: a keyword used by two facts that share no topic (e.g. t2dm "drink" in F-alcohol and
 *     F-thirst) is dropped, since it can't tell which fact a question is about.
 * Treat hits as supporting evidence: the analyzer's built-in lexicon is the primary topic source (S1.2).
 * @param caseFile Case.
 * @param personaId Persona id (overrides can change a fact's triggers, hence its topics).
 * @returns Topic → keywords (deduplicated, first-seen order); topics without keywords are absent.
 */
export function buildCaseLexicon(
  caseFile: MvpCaseFile,
  personaId: PersonaId,
): Partial<Record<QuestionTopic, string[]>> {
  const facts = effectiveFacts(caseFile, personaId);
  const topicSetsByKeyword = new Map<string, QuestionTopic[][]>();
  for (const fact of facts) {
    const topics = topicsOfFact(fact);
    if (topics.length === 0) continue;
    for (const raw of fact.keywords ?? []) {
      const k = raw.trim().toLowerCase();
      if (!k || NON_DISCRIMINATING_KEYWORDS.has(k)) continue;
      const sets = topicSetsByKeyword.get(k) ?? [];
      sets.push(topics);
      topicSetsByKeyword.set(k, sets);
    }
  }
  const lexicon: Partial<Record<QuestionTopic, string[]>> = {};
  for (const [keyword, topicSets] of topicSetsByKeyword) {
    const [first, ...rest] = topicSets;
    if (!first) continue;
    const ambiguous = rest.some((other) => !other.some((t) => first.includes(t)));
    if (ambiguous) continue;
    for (const topics of topicSets) {
      for (const topic of topics) {
        const list = (lexicon[topic] ??= []);
        if (!list.includes(keyword)) list.push(keyword);
      }
    }
  }
  return lexicon;
}
