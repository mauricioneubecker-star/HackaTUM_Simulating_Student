/**
 * Which kind of thinking sound a turn gets (#213, D-CM101): a pure rule over what the student said (topics and acts
 * from the engine's rule analyzer, the same lexicon the rules Director uses), the patient's mood after the previous
 * turn, the end-of-turn wait and the case's lie-tell opt-in. No model, no randomness; the sounds themselves live in
 * `fillers.ts`.
 *
 * Rules, first match wins:
 *  1. Greeting, small talk, closing, unclear (no topic, no question): none.
 *  2. Patient stirred relative to their own baseline (engine `readZone`: stirred / strongly stirred): emotional.
 *     (D-CM105: the old absolute "concerned >= 0.6" fired on Nina's resting 0.66 from turn 1.)
 *  3. Lie topic and the case opts in (`Lie.fillerTell`): hesitant (the "tell").
 *  4. Sensitive topic (alcohol, smoking, drugs, sexual history, medication, feelings, stress, concerns): hesitant,
 *     except on a lie topic without the opt-in, which skips this rule (a lie must not be given away by default).
 *  5. Open question (open_question act, or ideas / expectations / chief_complaint topic): thinking.
 *  6. Closed (yes/no) question: quick. Anything else (plain fact lookups such as "where does it hurt"): none.
 * Slow turn override: when the end-of-turn wait was at least `slowMs`, a filler plays; where the rules say none it is
 * `thinking`, except on social turns (never a sound before a greeting / closing, D-CM105).
 * At most `MAX_FILLER_STREAK` (2) fillers in a row: the third gets none, unless the patient is emotional (D-CM105).
 * Classification failure (no transcript): `thinking` under a random gate (the old FILLER_RATE).
 */
import { analyzeSync, type Zone } from "@vip/engine";

import type { MvpCaseFile, QuestionTopic, StudentAct } from "@vip/shared";
import type { FillerCategory } from "./fillers.js";

/** Default end-of-turn wait (ms) from which a filler plays on a non-social turn; env `FILLER_SLOW_MS` (D-CM105: 1500). */
export const FILLER_SLOW_MS_DEFAULT = 1500;
/** Most fillers played on consecutive turns; the next one gets none (unless emotional). */
export const MAX_FILLER_STREAK = 2;
/** Zones (engine `readZone`, against the persona baseline) that make the patient "stirred". */
export const STIRRED_ZONES: ReadonlySet<Zone> = new Set<Zone>(["stirred", "strongly_stirred"]);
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
/**
 * Local fallback for sensitive questions the shared lexicon does not know (filler-eval, D-CM105): drug use, low mood,
 * self-harm, pregnancy. Counts as a sensitive topic (hesitant). Kept here so the engine lexicon stays untouched.
 */
export const SENSITIVE_EXTRA =
  /\b(?:(?:use|using|do|doing|take|taking)\s+(?:any\s+)?(?:recreational\s+)?drugs?|feel(?:ing)?\s+(?:so\s+|really\s+)?(?:low|down|hopeless)|low\s+mood|depress\w*|self[- ]?harm\w*|harm(?:ing)?\s+yourself|hurt(?:ing)?\s+yourself|suicid\w*|end(?:ing)?\s+(?:your|it all)|pregnan\w*)/i;
/** Local fallback for open "why / what's been going on" questions the analyzer sees no act or topic in. Counts as open (thinking). */
export const OPEN_EXTRA =
  /(?:^|[.?!]\s*)(?:and\s+)?(?:why\b|what(?:'s| is| has| have)\s+(?:been\s+)?going\s+on|how\s+(?:is|has|are)\s+(?:this|it|that)\s+(?:been\s+)?affecting|what\s+(?:painkillers|tablets|medicines?|medications?)\s+(?:have|do|did)\b)/i;
/** Topics that are open questions even without an open-question phrase. */
const OPEN_TOPICS: ReadonlySet<QuestionTopic> = new Set<QuestionTopic>(["ideas", "expectations", "chief_complaint"]);
/** Acts that make a turn social (nothing to think about) when no topic or question is in it. */
const SOCIAL_ACTS: ReadonlySet<StudentAct> = new Set<StudentAct>(["greeting", "closing", "small_talk", "unclear"]);

/** What the choice needs to know about the turn. */
export interface FillerSignals {
  /** Final student transcript; empty or blank = classification not possible. */
  transcript: string;
  /** The patient's zone after the previous turn, against the persona's baseline (engine `readZone`); undefined before the first reply. */
  zone?: Zone;
  /** How many fillers played on the turns right before this one in a row (default 0). */
  streak?: number;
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
 * @returns The threshold in ms (default 1500); an invalid value (not a non-negative number) falls back to the default.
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
    if ((sig.streak ?? 0) >= MAX_FILLER_STREAK) return { category: undefined, reason: "streak", topics };
    return slow
      ? { category: "thinking", reason: "slow_turn", topics }
      : { category: "thinking", reason: "fallback", gated: true, topics };
  }
  const base = ruleChoice(topics, acts, sig, info, text);
  let out: Omit<FillerChoice, "topics"> = base;
  if (base.category === undefined && slow && base.reason !== "social") out = { category: "thinking", reason: "slow_turn" };
  if (out.category !== undefined && out.category !== "emotional" && (sig.streak ?? 0) >= MAX_FILLER_STREAK) {
    out = { category: undefined, reason: "streak" };
  }
  return { ...out, topics };
}

/**
 * The rules 1 to 6 of the file header.
 * @param topics Topics of the utterance.
 * @param acts Acts of the utterance.
 * @param sig Turn signals (zone).
 * @param info Lie topics and opt-in.
 * @param text The utterance (for the local lexicon fallbacks).
 * @returns Category (or none) and the reason, without `topics`.
 */
function ruleChoice(
  topics: QuestionTopic[],
  acts: StudentAct[],
  sig: FillerSignals,
  info: FillerCaseInfo,
  text: string,
): Omit<FillerChoice, "topics"> {
  const open = acts.includes("open_question") || topics.some((t) => OPEN_TOPICS.has(t)) || OPEN_EXTRA.test(text);
  const closed = acts.includes("closed_question");
  const extraSensitive = SENSITIVE_EXTRA.test(text);
  const social = topics.length === 0 && !open && !closed && !extraSensitive && acts.some((a) => SOCIAL_ACTS.has(a));
  if (social) return { category: undefined, reason: "social" };
  if (sig.zone !== undefined && STIRRED_ZONES.has(sig.zone)) return { category: "emotional", reason: "stirred" };
  const onLie = topics.some((t) => info.lieTopics.has(t));
  if (onLie && info.lieTell) return { category: "hesitant", reason: "lie_tell" };
  if (!onLie && (extraSensitive || topics.some((t) => SENSITIVE_TOPICS.has(t)))) return { category: "hesitant", reason: "sensitive" };
  if (open) return { category: "thinking", reason: "open" };
  if (closed) return { category: "quick", reason: "closed" };
  return { category: undefined, reason: "fact" };
}
