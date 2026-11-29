/**
 * Which kind of thinking sound a turn gets (#213, D-CM101): a pure rule over what the student said (topics and acts
 * from the engine's rule analyzer, the same lexicon the rules Director uses), the patient's mood after the previous
 * turn, the end-of-turn wait and the case's lie-tell opt-in. No model, no randomness; the sounds themselves live in
 * `fillers.ts`.
 *
 * Rules, first match wins:
 *  1. Greeting, small talk, closing, unclear (no topic, no question): none.
 *  2. Patient strongly stirred (distressed / angry / sad / surprised / concerned at intensity >= 0.6): emotional.
 *  3. Lie topic and the case opts in (`Lie.fillerTell`): hesitant (the "tell").
 *  4. Sensitive topic (alcohol, smoking, drugs, sexual history, medication, feelings, stress, concerns): hesitant,
 *     except on a lie topic without the opt-in, which skips this rule (a lie must not be given away by default).
 *  5. Open question (open_question act, or ideas / expectations / chief_complaint topic): thinking.
 *  6. Closed (yes/no) question: quick. Anything else (plain fact lookups such as "where does it hurt"): none.
 * Slow turn override: when the end-of-turn wait was at least `slowMs`, a filler always plays; where the rules say none
 * it is `thinking`. Classification failure (no transcript): `thinking` under a random gate (the old FILLER_RATE).
 */
import { analyzeSync } from "@vip/engine";
import type { MvpCaseFile, QuestionTopic, StudentAct } from "@vip/shared";
import type { FillerCategory } from "./fillers.js";

/** Default end-of-turn wait (ms) from which a filler always plays; env `FILLER_SLOW_MS`. */
export const FILLER_SLOW_MS_DEFAULT = 800;
/** Affect intensity from which the previous turn's mood counts as "strongly stirred". */
export const STIRRED_INTENSITY = 0.6;
/** Affect labels that count as stirred (neutral and the warm / playful ones never do). */
export const STIRRED_LABELS: ReadonlySet<string> = new Set(["distressed", "angry", "sad", "surprised", "concerned"]);
/** Topics a patient hesitates over (substances, intimate history, medication, mental health). */
export const SENSITIVE_TOPICS: ReadonlySet<QuestionTopic> = new Set<QuestionTopic>([
  "alcohol",
  "smoking",
  "drugs",
  "sexual_history",
  "medication",
  "feelings",
  "stress",
  "concerns",
]);
/** Topics that are open questions even without an open-question phrase. */
const OPEN_TOPICS: ReadonlySet<QuestionTopic> = new Set<QuestionTopic>(["ideas", "expectations", "chief_complaint"]);
/** Acts that make a turn social (nothing to think about) when no topic or question is in it. */
const SOCIAL_ACTS: ReadonlySet<StudentAct> = new Set<StudentAct>(["greeting", "closing", "small_talk", "unclear"]);

/** What the choice needs to know about the turn. */
export interface FillerSignals {
  /** Final student transcript; empty or blank = classification not possible. */
  transcript: string;
  /** The patient's affect label after the previous turn (undefined before the first reply). */
  moodLabel?: string;
  /** The patient's affect intensity after the previous turn, 0..1. */
  moodIntensity?: number;
  /** End-of-turn wait of this turn in ms (LiveKit's `endOfTurnDelay`), if measured. */
  endpointingMs?: number;
  /** Topics of the previous student turn (so an elliptic "and how often?" keeps its topic). */
  previousTopics?: QuestionTopic[];
}

/** The case-side inputs of the choice. */
export interface FillerCaseInfo {
  /** Topics of the persona's lie facts; empty when the persona has no lie. */
  lieTopics: ReadonlySet<QuestionTopic>;
  /** Whether the lie opts in to a hesitant sound (`Lie.fillerTell`). */
  lieTell: boolean;
}

/** The outcome of {@link chooseFiller}. */
export interface FillerChoice {
  /** The category, or undefined = no sound this turn. */
  category: FillerCategory | undefined;
  /** The rule that decided (logged as `filler.reason` when a sound plays). */
  reason: string;
  /** True when classification failed: the caller applies the random gate (`FILLER_RATE`) to a `fallback` choice. */
  gated?: boolean;
  /** The topics found (for tests and the next turn's `previousTopics`). */
  topics: QuestionTopic[];
}

/**
 * Parse the slow-turn threshold.
 * @param env Process env (`FILLER_SLOW_MS`).
 * @returns The threshold in ms (default 800); an invalid value (not a non-negative number) falls back to the default.
 */
export function fillerSlowMs(env: Record<string, string | undefined>): number {
  const raw = env.FILLER_SLOW_MS?.trim();
  if (!raw) return FILLER_SLOW_MS_DEFAULT;
  const n = Number(raw);
  return Number.isFinite(n) && n >= 0 ? n : FILLER_SLOW_MS_DEFAULT;
}

/**
 * Topics of the lie facts of one persona, and whether the case opted in to the tell. A fact counts when the persona's
 * effective untruth (base fact or persona `factOverrides`) is a `lie`; its topics come from its `specific_question:` /
 * `follow_up:` triggers (a trigger such as `asks_medication_list` names no topic).
 * @param caseFile The case.
 * @param personaId The played persona.
 * @returns The lie topics and `lieTell` (true when any lie of the persona sets `fillerTell`).
 */
export function lieTopicsOf(caseFile: MvpCaseFile, personaId: string): FillerCaseInfo {
  const lieTopics = new Set<QuestionTopic>();
  let lieTell = false;
  const persona = caseFile.personas.find((p) => p.id === personaId);
  for (const fact of caseFile.medical.facts) {
    const o = persona?.factOverrides?.[fact.id];
    const untruth = o?.untruth ?? fact.untruth;
    if (untruth?.kind !== "lie") continue;
    if (untruth.fillerTell === true) lieTell = true;
    for (const t of o?.triggers ?? fact.triggers ?? []) {
      const m = /^(?:specific_question|follow_up):(.+)$/.exec(t);
      if (m) lieTopics.add(m[1] as QuestionTopic);
    }
  }
  return { lieTopics, lieTell };
}

/**
 * Choose the filler category of a turn (see the file header for the rules).
 * @param sig What was said, the mood and the end-of-turn wait.
 * @param info Lie topics and the lie-tell opt-in of the case.
 * @param slowMs Slow-turn threshold in ms.
 * @returns The choice; `category` undefined = no sound.
 */
export function chooseFiller(sig: FillerSignals, info: FillerCaseInfo, slowMs: number = FILLER_SLOW_MS_DEFAULT): FillerChoice {
  const slow = sig.endpointingMs !== undefined && sig.endpointingMs >= slowMs;
  const text = sig.transcript.trim();
  let topics: QuestionTopic[] = [];
  let acts: StudentAct[] = [];
  let classified = text.length > 0;
  if (classified) {
    try {
      const a = analyzeSync(text, { previousTopics: sig.previousTopics ?? [], caseLexicon: {} });
      topics = a.topics;
      acts = a.acts;
    } catch {
      classified = false;
    }
  }
  if (!classified) {
    return slow
      ? { category: "thinking", reason: "slow_turn", topics }
      : { category: "thinking", reason: "fallback", gated: true, topics };
  }
  const base = ruleChoice(topics, acts, sig, info);
  if (base.category === undefined && slow) return { category: "thinking", reason: "slow_turn", topics };
  return { ...base, topics };
}

/**
 * The rules 1 to 6 of the file header.
 * @param topics Topics of the utterance.
 * @param acts Acts of the utterance.
 * @param sig Turn signals (mood).
 * @param info Lie topics and opt-in.
 * @returns Category (or none) and the reason, without `topics`.
 */
function ruleChoice(
  topics: QuestionTopic[],
  acts: StudentAct[],
  sig: FillerSignals,
  info: FillerCaseInfo,
): Omit<FillerChoice, "topics"> {
  const open = acts.includes("open_question") || topics.some((t) => OPEN_TOPICS.has(t));
  const closed = acts.includes("closed_question");
  const social = topics.length === 0 && !open && !closed && acts.some((a) => SOCIAL_ACTS.has(a));
  if (social) return { category: undefined, reason: "social" };
  const stirred =
    sig.moodLabel !== undefined && STIRRED_LABELS.has(sig.moodLabel) && (sig.moodIntensity ?? 0) >= STIRRED_INTENSITY;
  if (stirred) return { category: "emotional", reason: "stirred" };
  const onLie = topics.some((t) => info.lieTopics.has(t));
  if (onLie && info.lieTell) return { category: "hesitant", reason: "lie_tell" };
  if (!onLie && topics.some((t) => SENSITIVE_TOPICS.has(t))) return { category: "hesitant", reason: "sensitive" };
  if (open) return { category: "thinking", reason: "open" };
  if (closed) return { category: "quick", reason: "closed" };
  return { category: undefined, reason: "fact" };
}
