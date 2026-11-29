/**
 * Brain guard (T-CM2 S1.2c; D-CM16, D-CM17, D-CM19, D-CM30; brief §4.2 "Guard steps"): turns the brain's
 * `BrainDecision` (a proposal) into the guarded analysis + `TurnPlan` parts. All wording comes from the case, never
 * from the brain. Pure and deterministic.
 *
 * D-CM30 ("full power to the brain"): the brain's topics and acts count as it states them; the guard is structural
 * only. Story-layer bypasses (`meta_probe`, `role_swap`, D-CM32) are the TurnFlagger's job (`flags.ts`, #46): the
 * flags are a required input of both phases, and a flagged turn (or a brain `meta_probe` act) releases nothing.
 *
 * Steps:
 *  1. Analysis = the brain's analysis as stated: topics whose `evidence` is a substring of the utterance
 *     (normalised, whole words; else `topic_dropped_no_evidence:<topic>`), valid acts, `appraisal` clamped
 *     (±APPRAISAL_MAX_DELTA; rapport -BRAIN_RAPPORT_MAX_DOWN … +BRAIN_RAPPORT_MAX_UP, up to +BRAIN_RAPPORT_MAX_UP_WARM
 *     on a turn the RuleAnalyzer found warm, #80; reason ≤ APPRAISAL_REASON_MAX_CHARS). Flags applied
 *     ({@link withFlags}). The RuleAnalyzer result is not merged in.
 *  2. Releases: ids exist (sanitised before they go into events), a valid but out-of-order stage is coerced to the
 *     fact's one legal next stage (`stage_coerced:<id>:<proposed>><next>`, #71; done facts stay `illegal_step`), and the shared predicate
 *     `isReleaseAllowed` evaluated on the guarded analysis: teaching points (key / untruth / rapport gate) need
 *     their case trigger to fire from the brain's topics / acts (reveal, rapport gate on `min(rapport,
 *     gateRapport)`, `caughtWhen` with D-CM19). Since D-RM5 all facts need their normal route, with an extra
 *     30% opportunity only for explicitly unrelated, hidden non-teaching facts. Caps: min(3,
 *     maxSentences) facts, ≤ MAX_OPEN_QUESTION_PICKS open-question picks, ≤ 1 ICE. Blocked →
 *     `release_blocked:<id>:<rule>`.
 *  2a. Carry-over (#181): facts the cap dropped on the turn before (`FactState.cappedAtTurn`) go first, at most
 *     `maxReleases - 1` of them, if the predicate still allows them as asked (`addressed: true`; rapport gates
 *     apply), not on a meta_probe / closing turn (`carry_over:<id>`). Every fact the cap drops after the student
 *     asked for it (a brain proposal that is not an open-question pick, a rule-floor teaching point, a carried
 *     fact that did not fit) goes on `TurnPlan.capped`; its asked topics get a `cap` deflection (step 3).
 *  2b. Rule floor (#80): teaching-point facts / ICE items the rule policy releases this turn on the same guarded
 *     analysis and the brain omitted are added within the caps (`rule_floor:<id>`, {@link BrainGuard.applyRuleFloor}).
 *  3. Deflections (closed world + valid brain deflections), end only from the persona `endTriggers` (the brain's
 *     `closing` act may fire a `closing` trigger), `direction` refs only to released items and `note` leak-checked
 *     (`direction_dropped_leak`).
 *  4. Diagnostic orders (#135, helpers in `diagnostics/orderGuard.ts`): `decision.orders` with evidence in the
 *     utterance go onto the plan (`order_dropped_no_evidence:<method>` otherwise); a topic (step 1) or a release
 *     (step 2) whose evidence stands only in an order's words (its evidence in the utterance plus the body / method
 *     words next to it) is dropped (`topic_dropped_order:<topic>`, `release_dropped_order:<id>`), so order words
 *     release nothing, also not through the rule floor; the same words in a real question elsewhere still count.
 */
import {
  APPRAISAL_MAX_DELTA,
  APPRAISAL_RAPPORT_MAX_DELTA,
  STAGE_NOTE_MAX_CHARS,
} from "@vip/shared";
import type {
  Appraisal,
  BrainDecision,
  Deflection,
  FactId,
  FactRelease,
  FactStage,
  IceId,
  IceRelease,
  MvpCaseFile,
  MvpFact,
  PersonaId,
  PersonaProfile,
  QuestionTopic,
  SessionState,
  StageDirection,
  StageIntent,
  StudentAct,
  TurnAnalysis,
  TurnPlan,
  Unit,
} from "@vip/shared";
import { ACTOR_EVENT, buildActorMonitorView, checkActorText } from "../speaker/actorMonitor.js";
import type { ActorMonitorView } from "../speaker/actorMonitor.js";
import {
  isQuestionTopic,
  isTeachingIce,
  isTeachingPoint,
  NON_DISCRIMINATING_KEYWORDS,
  topicsOfFact,
} from "./caseView.js";
import type { TurnFlag } from "./flags.js";
import { withFlags } from "./flags.js";
import { namesOnlyNegatives, pertinentNegativeTerms } from "./pertinentNegatives.js";
import {
  carryAllowed,
  carriedRelease,
  CARRY_OVER_EVENT,
  iceReleaseOf,
  isCarried,
  MAX_OPEN_QUESTION_PICKS,
  releaseOf,
  RELEVANCE_ORDER,
  RuleDisclosurePolicy,
} from "./policy.js";
import type { BlockRule } from "./releaseAllowed.js";
import { factStateOf, gateRapportOf, isRuleWarm } from "./releaseAllowed.js";
import { findAbbreviations } from "../eval/lexicon.js";
import { ACT_LEXICON } from "./lexicon.js";
import { guardOrders, insideOrderEvidence, ORDER_GUARD_EVENT, planOrders } from "../diagnostics/orderGuard.js"; // #135
import { BACKGROUND_VOLUNTEER_PROBABILITY, canVolunteer, volunteerDraw } from "./volunteering.js";

/** Max ICE items the brain may release per turn (CONTRACTS §1: ≤ 1 ICE item per open question). */
export const MAX_BRAIN_ICE_PER_TURN = 1;

/** Max length of the appraisal reason kept in the analysis / turn log. */
export const APPRAISAL_REASON_MAX_CHARS = 200;

/** #80 (T-CM42): max rapport fall per turn from the brain's appraisal (tighter than APPRAISAL_RAPPORT_MAX_DELTA). */
export const BRAIN_RAPPORT_MAX_DOWN = 0.05;
/**
 * #80 (T-CM42): max rapport rise per turn from the brain's appraisal when the RuleAnalyzer saw no warm act. 0: the
 * #71 re-run showed the brain adding +0.02 on most routine questions, which took Frank to 0.96 over the long
 * session (rules: 0.52–0.58). Rapport still rises from the turn's acts (AffectModel) and, on a warm turn, from the
 * appraisal up to {@link BRAIN_RAPPORT_MAX_UP_WARM}.
 */
export const BRAIN_RAPPORT_MAX_UP = 0;
/** #80 (T-CM42): max rapport rise per turn from the brain's appraisal on a turn the RuleAnalyzer found warm (`isRuleWarm`). */
export const BRAIN_RAPPORT_MAX_UP_WARM = APPRAISAL_RAPPORT_MAX_DELTA;

/** Prefix of the rule-floor event (#80): `rule_floor:<id>`, a teaching point the brain omitted, released by the rules. */
export const RULE_FLOOR_EVENT = "rule_floor:";

/** Fact / ICE id shape accepted into events and checks; anything else is shown as `?` (→ `unknown_id`). */
export const SAFE_ID = /^[FI]-[\w-]{1,40}$/u;

/** Turn-log event names / prefixes the guard emits (CONTRACTS §3; free-form strings). */
export const GUARD_EVENT = {
  TOPIC_DROPPED: "topic_dropped_no_evidence:",
  TOPIC_UNKNOWN: "topic_dropped_unknown:",
  RELEASE_BLOCKED: "release_blocked:",
  /** `stage_coerced:<id>:<proposed>><next>` (#71): a valid but out-of-order stage replaced by the one legal next stage. */
  STAGE_COERCED: "stage_coerced:",
  DEFLECTION_DROPPED: "deflection_dropped:",
  /** `deflection_redundant:<topic>:not_in_case` (#116): a `not_in_case` for a real topic the engine already covers (facts, pertinent negatives), not a real miss. */
  DEFLECTION_REDUNDANT: "deflection_redundant:",
  DIRECTION_LEAK: "direction_dropped_leak",
  DIRECTION_REF_DROPPED: "direction_ref_dropped:",
  END_IGNORED: "end_ignored_no_trigger",
  /** The brain tagged `closing` but neither said `end: true` nor did the student use a closing phrase: no end. */
  END_UNCONFIRMED: "end_unconfirmed_closing",
  /** `topic_dropped_jargon:<topic>` (#184): the topic's evidence is only clinical abbreviations the student did not explain. */
  TOPIC_JARGON: "topic_dropped_jargon:",
  /** `release_dropped_jargon:<id>` (#184): a release whose evidence is only unexplained abbreviations. */
  RELEASE_JARGON: "release_dropped_jargon:",
} as const;

const STUDENT_ACTS: ReadonlySet<StudentAct> = new Set<StudentAct>([
  "greeting", "open_question", "closed_question", "empathy_statement", "reassurance", "summary",
  "asks_medication_list", "points_out_discrepancy", "jargon", "repeat_question", "multi_question", "closing",
  "meta_probe", "small_talk", "unclear",
]);
const STAGE_INTENTS: ReadonlySet<StageIntent> = new Set<StageIntent>([
  "open_up", "deflect", "minimise", "worry", "irritated", "joke", "hesitate", "neutral",
]);
const RELEASE_STAGES: ReadonlySet<FactStage> = new Set<FactStage>(["vague", "full", "untruth", "corrected"]);

/** Closing phrases beyond the rule lexicon's (apostrophes dropped, like the lexicon). */
const EXTRA_CLOSING = ["thank you for your time", "thanks for your time", "thank you for coming", "were done", "we are done", "have a nice day", "get well soon"];

/**
 * Does the utterance contain a real closing phrase ("that's all", "goodbye", "thank you for your time", ...)?
 * @param utterance The student's utterance.
 * @returns True when a closing phrase of ACT_LEXICON.closing or EXTRA_CLOSING occurs as whole words.
 */
export function hasClosingPhrase(utterance: string): boolean {
  const text = ` ${normaliseText(utterance.replace(/['‘’ʼ]/g, ""))} `;
  return [...(ACT_LEXICON.closing ?? []), ...EXTRA_CLOSING].some((p) => text.includes(` ${p} `));
}

/**
 * Lower-case, unify apostrophes, turn every non-alphanumeric run into one space.
 * @param text Any text.
 * @returns Normalised text without leading/trailing spaces.
 */
export function normaliseText(text: string): string {
  return text
    .toLowerCase()
    .replace(/[‘’ʼ]/g, "'")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}

/**
 * Does a quoted span occur in the utterance (case-, punctuation- and whitespace-normalised, whole words)?
 * @param evidence Span claimed by the brain.
 * @param utterance The student's utterance this turn.
 * @returns True only for a non-empty span found in the utterance.
 */
export function evidenceInUtterance(evidence: unknown, utterance: string): boolean {
  if (typeof evidence !== "string") return false;
  const ev = normaliseText(evidence);
  if (!ev) return false;
  return ` ${normaliseText(utterance)} `.includes(` ${ev} `);
}

/** #135: this guard's evidence check and normalisation, handed to the order guard (`diagnostics/orderGuard.ts`). */
const ORDER_TEXT = { inUtterance: evidenceInUtterance, normalise: normaliseText };

/**
 * A brain-supplied id made safe for events: kept if it has the fact / ICE id shape, else `?`.
 * @param id Untrusted id.
 * @returns The id, or `?`.
 */
export function safeId(id: unknown): string {
  return typeof id === "string" && SAFE_ID.test(id) ? id : "?";
}

/**
 * A brain-supplied token (topic, reason) made safe for events: lower-case word characters, ≤ 40 chars, else `?`.
 * @param x Untrusted value.
 * @returns The token, or `?`.
 */
function safeToken(x: unknown): string {
  return typeof x === "string" && /^[a-z_]{1,40}$/u.test(x) ? x : "?";
}

/**
 * Stage coercion of the brain guard (#71, T-CM40): a proposed release stage that is valid but not the fact's legal
 * next stage becomes that next stage. A done fact (no next stage) keeps the proposal, so the release predicate still
 * blocks it as `illegal_step`. Only the stage changes: trigger, rapport gate and `caughtWhen` are checked afterwards.
 * @param next The fact's one legal next stage (`ReleaseRules.nextStage`), or undefined when the fact is done.
 * @param proposed The brain's proposed stage (already checked to be a release stage).
 * @returns The stage to check and release.
 */
export function coerceStage(
  next: FactRelease["toStage"] | undefined,
  proposed: FactRelease["toStage"],
): FactRelease["toStage"] {
  return next ?? proposed;
}

/**
 * Clamp a number to ±max; non-finite → undefined.
 * @param v Value.
 * @param max Bound.
 * @returns Clamped value or undefined.
 */
function clamp(v: unknown, max: number): number | undefined {
  return typeof v === "number" && Number.isFinite(v) ? Math.min(max, Math.max(-max, v)) : undefined;
}

/**
 * Clamp the brain's appraisal: mood dimensions ±APPRAISAL_MAX_DELTA; rapport (#80) to [-BRAIN_RAPPORT_MAX_DOWN,
 * +BRAIN_RAPPORT_MAX_UP], or up to +BRAIN_RAPPORT_MAX_UP_WARM when the RuleAnalyzer detected empathy or reassurance
 * this turn; unknown keys and non-numbers dropped, reason cut to APPRAISAL_REASON_MAX_CHARS.
 * @param appraisal Brain appraisal (untrusted).
 * @param ruleWarm The RuleAnalyzer found a warm act this turn (`isRuleWarm`); default false.
 * @returns Clamped appraisal, or undefined if none is usable.
 */
export function clampAppraisal(appraisal: unknown, ruleWarm = false): Appraisal | undefined {
  if (!appraisal || typeof appraisal !== "object") return undefined;
  const raw = (appraisal as { deltas?: unknown }).deltas;
  if (!raw || typeof raw !== "object") return undefined;
  const deltas: Appraisal["deltas"] = {};
  for (const key of ["anxiety", "irritation", "sadness", "pain", "embarrassment"] as const) {
    const v = clamp((raw as Record<string, unknown>)[key], APPRAISAL_MAX_DELTA);
    if (v !== undefined) deltas[key] = v;
  }
  const rapport = clampRapportDelta((raw as Record<string, unknown>).rapport, ruleWarm);
  if (rapport !== undefined) deltas.rapport = rapport;
  const reason = (appraisal as { reason?: unknown }).reason;
  return { deltas, reason: typeof reason === "string" ? reason.slice(0, APPRAISAL_REASON_MAX_CHARS) : "" };
}

/**
 * The brain's per-turn rapport delta after the #80 clamp: [-BRAIN_RAPPORT_MAX_DOWN, +BRAIN_RAPPORT_MAX_UP], or up to
 * +BRAIN_RAPPORT_MAX_UP_WARM on a rule-warm turn. `-0` is normalised to 0.
 * @param v Untrusted delta.
 * @param ruleWarm The RuleAnalyzer found empathy or reassurance this turn.
 * @returns The clamped delta, or undefined for a non-number.
 */
export function clampRapportDelta(v: unknown, ruleWarm: boolean): number | undefined {
  if (typeof v !== "number" || !Number.isFinite(v)) return undefined;
  const up = ruleWarm ? BRAIN_RAPPORT_MAX_UP_WARM : BRAIN_RAPPORT_MAX_UP;
  return Math.min(up, Math.max(-BRAIN_RAPPORT_MAX_DOWN, v)) + 0;
}

/**
 * Minimal structural check of a brain result, so the engine can fall back (`brain_fallback`) instead of crashing on
 * something `parseBrainDecision` should have rejected. Item-level defects are handled by the guard.
 * @param x Value the brain resolved with.
 * @returns True if it has the arrays the guard reads.
 */
export function isBrainDecisionShape(x: unknown): x is BrainDecision {
  if (!x || typeof x !== "object") return false;
  const d = x as Record<string, unknown>;
  const analysis = d.analysis as Record<string, unknown> | undefined;
  return (
    !!analysis &&
    typeof analysis === "object" &&
    Array.isArray(analysis.topics) &&
    Array.isArray(analysis.acts) &&
    Array.isArray(d.releases) &&
    Array.isArray(d.iceReleases) &&
    Array.isArray(d.deflections)
  );
}

/** Words that may sit between abbreviations in an evidence quote without adding meaning ("DH and NKDA"). */
const JOINERS: ReadonlySet<string> = new Set(["and", "or", "the", "any", "your", "a", "of", "what", "about", "is", "are", "do", "you", "have"]);

/**
 * #184 (D-CM81): does the evidence consist only of clinical abbreviations the student did not explain (plus joiner
 * words)? A lay patient would not understand it, so it is no evidence that anything was asked.
 * @param evidence Brain evidence quote (any type: the brain's JSON is untrusted).
 * @param utterance The student's utterance.
 * @returns True when at least one abbreviation is in the evidence and nothing else of substance.
 */
export function onlyUnexplainedAbbreviations(evidence: unknown, utterance: string): boolean {
  if (typeof evidence !== "string") return false;
  const unexplained = new Set(findAbbreviations(utterance));
  if (unexplained.size === 0) return false;
  const words = evidence.match(/[A-Za-z0-9]+/g) ?? [];
  return words.some((w) => unexplained.has(w)) && words.every((w) => unexplained.has(w) || JOINERS.has(w.toLowerCase()));
}

/**
 * Guard step 1 on its own: the guarded analysis (the engine feeds it to AffectModel.onStudentTurn before the
 * release checks, which need the rapport). D-CM30: the brain's topics and acts count as stated.
 * @param decision Brain decision (shape-checked with {@link isBrainDecisionShape}).
 * @param ruleAnalysis RuleAnalyzer result for the same utterance. Not merged since D-CM30; since #80 it only decides
 *   whether the brain's appraisal may raise rapport beyond BRAIN_RAPPORT_MAX_UP (a rule-detected warm act).
 * @param utterance The student's utterance.
 * @param ms Brain latency to report as `analysis.ms` (default 0).
 * @param flags The turn's TurnFlagger flags; a blocking flag adds `meta_probe` ({@link withFlags}).
 * @returns `{analysis, events}`: `source: "llm"`, evidenced brain topics, valid brain acts, `appraisal` clamped
 *   ({@link clampAppraisal}).
 */
export function guardBrainAnalysis(
  decision: BrainDecision,
  ruleAnalysis: TurnAnalysis,
  utterance: string,
  ms = 0,
  flags?: readonly TurnFlag[],
): { analysis: TurnAnalysis; events: string[] } {
  const events: string[] = [];
  const topics: QuestionTopic[] = [];
  const orders = guardOrders(decision.orders, utterance, ORDER_TEXT).orders; // #135: their drop events come in phase 2
  for (const bt of decision.analysis.topics) {
    const topic = (bt as { topic?: unknown } | null)?.topic;
    if (typeof topic !== "string" || !isQuestionTopic(topic)) {
      events.push(`${GUARD_EVENT.TOPIC_UNKNOWN}${safeToken(topic)}`);
      continue;
    }
    if (topics.includes(topic)) continue;
    if (!evidenceInUtterance(bt.evidence, utterance)) {
      events.push(`${GUARD_EVENT.TOPIC_DROPPED}${topic}`);
      continue;
    }
    if (onlyUnexplainedAbbreviations(bt.evidence, utterance)) {
      // #184: a lay patient does not know "NKDA"; the abbreviation alone asks nothing.
      events.push(`${GUARD_EVENT.TOPIC_JARGON}${topic}`);
      continue;
    }
    if (insideOrderEvidence(bt.evidence, orders, utterance, ORDER_TEXT)) {
      // #135: order words are no topic evidence ("order a chest X-ray" asks nothing about the chest).
      events.push(`${ORDER_GUARD_EVENT.TOPIC}${topic}`);
      continue;
    }
    topics.push(topic);
  }
  const acts: StudentAct[] = [];
  for (const act of decision.analysis.acts) if (STUDENT_ACTS.has(act) && !acts.includes(act)) acts.push(act);
  const appraisal = clampAppraisal(decision.appraisal, isRuleWarm(ruleAnalysis));
  const analysis: TurnAnalysis = { topics, acts, source: "llm", ms, ...(appraisal ? { appraisal } : {}) };
  return { analysis: withFlags(analysis, flags), events };
}

/** Input of {@link BrainGuard.guard}. */
export interface BrainGuardInput {
  /** Session state before this turn's commit, `turn` = this turn (≥ 1). Read-only. */
  state: Readonly<SessionState>;
  /** The brain's proposal (shape-checked). */
  decision: BrainDecision;
  /** RuleAnalyzer result for the same utterance (not merged since D-CM30). */
  ruleAnalysis: TurnAnalysis;
  /** The student's utterance this turn. */
  utterance: string;
  /** Rapport after AffectModel.onStudentTurn (gates read `min(rapport, state.gateRapport)`). */
  rapport: Unit;
  /** Brain latency for `analysis.ms`. */
  ms?: number;
  /** The turn's TurnFlagger flags (required, `[]` for a clean turn; a flag → no release this turn). */
  flags: readonly TurnFlag[];
}

/** Output of {@link BrainGuard.guard}: the guarded analysis + plan parts. */
export interface BrainGuardResult {
  /** Guarded analysis (`source: "llm"`): use it for the plan, the turn log and `addressedTurns`. */
  analysis: TurnAnalysis;
  releases: FactRelease[];
  iceReleases: IceRelease[];
  deflections: Deflection[];
  /** Only when a persona end trigger fires from the guarded analysis. */
  end?: { exitLine: string };
  /** Guarded stage direction; map `{intent, note}` onto `SpeakerContext.direction`. */
  direction?: StageDirection;
  /** Clamped appraisal (also on `analysis.appraisal`). */
  appraisal?: Appraisal;
  /** #135: guarded diagnostic orders of this turn (`TurnPlan.orders`); absent when there is none. */
  orders?: TurnPlan["orders"];
  /** #181: facts the per-turn cap dropped after the student asked for them (`TurnPlan.capped`); absent when none. */
  capped?: FactId[];
  /** Turn-log events (`release_blocked:*`, `topic_dropped_no_evidence:*`, …); log / tutor only. */
  events: string[];
}

/** Unsaid wording the direction note must not echo (see `BrainGuard.guardDirection`). */
interface LeakSource {
  /** Fact or ICE id. */
  id: string;
  /** Number values in the wording. */
  numbers: ReadonlySet<string>;
  /** Normalised 3-word sequences of the wording. */
  trigrams: ReadonlySet<string>;
  /** Content-word stem bigrams of the wording (function words removed). */
  bigrams: ReadonlySet<string>;
  /** Content-word stems (synonyms unified, generic words removed); 2 shared → leak. */
  stems: ReadonlySet<string>;
}

/** Options of {@link BrainGuard}. */
export interface BrainGuardOptions {
  /** #180: reproducible volunteering opportunity (EngineConfig.seed), session id is the default seed. */
  seed?: number;
  /**
   * Add the rule floor (#80, {@link BrainGuard.applyRuleFloor}): teaching points the rule policy releases this turn
   * and the brain omitted. Default true (the engine's `createBrainGuard`); false checks the brain's proposals only
   * (tests of the predicate, a brain-only eval).
   */
  ruleFloor?: boolean;
}

/**
 * The brain guard for one persona of one case (build once per session, like the policy). Shares the release
 * predicate, wording, deflection and end-trigger code with {@link RuleDisclosurePolicy}.
 */
export class BrainGuard {
  /** The rule policy whose predicate and helpers the guard reuses (also usable as the fallback). */
  readonly policy: RuleDisclosurePolicy;
  private readonly monitor: ActorMonitorView;
  private readonly iceStems: ReadonlyMap<IceId, ReadonlySet<string>>;
  private readonly factLeaks: readonly LeakSource[];
  private readonly iceLeaks: readonly LeakSource[];
  private readonly factKeywords: ReadonlyMap<FactId, readonly string[]>;
  private readonly gatedTopics: ReadonlyMap<QuestionTopic, number>;
  private readonly ruleFloor: boolean;
  private readonly seed: number | undefined;
  /** Normalised symptom terms of the case's pertinent negatives ("no fever" -> "fever"), #116. */
  private readonly negativeTerms: readonly string[];
  /** Anxious / verbose persona (case `behaviour.style`): an `irritated` direction becomes `worry` (#118). */
  private readonly reExplainsWithWorry: boolean;

  /**
   * Build the guard.
   * @param caseFile Validated case.
   * @param personaId Persona to play.
   * @param profile Persona profile (maxSentences caps releases).
   * @param opts `ruleFloor` (default true, #80).
   */
  constructor(
    caseFile: MvpCaseFile,
    personaId: PersonaId,
    profile: Pick<PersonaProfile, "maxSentences">,
    opts: BrainGuardOptions = {},
  ) {
    this.policy = new RuleDisclosurePolicy(caseFile, personaId, profile);
    this.ruleFloor = opts.ruleFloor ?? true;
    this.seed = opts.seed;
    const style = caseFile.personas.find((p) => p.id === personaId)?.personality.behaviour.style;
    this.reExplainsWithWorry = style === "anxious" || style === "verbose";
    this.monitor = buildActorMonitorView(caseFile, personaId);
    const { facts, ice } = this.policy.rules;
    this.iceStems = new Map(ice.map((i) => [i.id, contentWords(i.text)]));
    this.factLeaks = facts.map((f) => leakSource(f.id, [f.lay, f.vague ?? "", f.truth]));
    this.iceLeaks = ice.map((i) => leakSource(i.id, [i.text]));
    this.factKeywords = new Map(
      facts.map((f) => [
        f.id,
        (f.keywords ?? [])
          .map((k) => normaliseText(k))
          .filter((k) => k.length >= 3 && !NON_DISCRIMINATING_KEYWORDS.has(k) && !NOTE_GENERIC_KEYWORDS.has(k)),
      ]),
    );
    this.negativeTerms = pertinentNegativeTerms(caseFile.medical.pertinentNegatives);
    this.gatedTopics = this.policy.rules.gatedTopics; // shared with the brain prompt's index (#91 R2)
  }

  /**
   * Guard one brain decision (all steps). Pure: the same input gives the same result.
   * @param input State, decision, rule analysis, utterance, rapport, flags.
   * @returns Guarded analysis, plan parts, direction, appraisal and events.
   */
  guard(input: BrainGuardInput): BrainGuardResult {
    const step1 = guardBrainAnalysis(input.decision, input.ruleAnalysis, input.utterance, input.ms ?? 0, input.flags);
    return this.guardPlan(input.state, input.decision, step1.analysis, input.rapport, [...step1.events], input.utterance);
  }

  /**
   * Engine seam, phase 1 (`BrainGuard.analysis` in `engine/types.ts`): the guarded analysis.
   * @param input Decision, rule analysis, utterance, state, and the turn's TurnFlagger flags (required: pass `[]`
   *   for a clean turn, so a caller cannot silently skip the flagger).
   * @returns Guarded analysis and events.
   */
  analysis(input: {
    decision: BrainDecision;
    ruleAnalysis: TurnAnalysis;
    utterance: string;
    state: Readonly<SessionState>;
    flags: readonly TurnFlag[];
  }): { analysis: TurnAnalysis; events: string[] } {
    return guardBrainAnalysis(input.decision, input.ruleAnalysis, input.utterance, 0, input.flags);
  }

  /**
   * Engine seam, phase 2 (`BrainGuard.plan` in `engine/types.ts`): releases, ICE, deflections, end, direction,
   * checked against the engine rapport after `onStudentTurn`. The flags are applied again ({@link withFlags}), so a
   * flagged turn blocks even if the analysis passed in lost the `meta_probe` act.
   * @param input Decision, guarded analysis of phase 1, state (`turn` = this turn), rapport, and the same flags as
   *   phase 1 (required).
   * @returns Plan parts (`plan.analysis` carries the flags), `{intent, note}` direction and events (phase 2 only).
   */
  plan(input: {
    decision: BrainDecision;
    analysis: TurnAnalysis;
    state: Readonly<SessionState>;
    rapport: Unit;
    flags: readonly TurnFlag[];
    /** #135: the student's utterance (checks the orders' evidence); without it no order is kept. */
    utterance?: string;
  }): {
    plan: Omit<TurnPlan, "affect" | "rapport">;
    direction?: { intent: StageIntent; note: string };
    events: string[];
  } {
    const { decision, state } = input;
    const analysis = withFlags(input.analysis, input.flags);
    const r = this.guardPlan(state, decision, analysis, input.rapport, [], input.utterance);
    const plan: Omit<TurnPlan, "affect" | "rapport"> = {
      turn: state.turn,
      analysis,
      releases: r.releases,
      iceReleases: r.iceReleases,
      deflections: r.deflections,
      ...(r.end ? { end: r.end } : {}),
      ...(r.orders ? { orders: r.orders } : {}),
      ...(r.capped ? { capped: r.capped } : {}),
    };
    return { plan, ...(r.direction ? { direction: { intent: r.direction.intent, note: r.direction.note } } : {}), events: r.events };
  }

  /**
   * Steps 2 and 3 on an already guarded analysis.
   * @param state Session state.
   * @param decision Brain decision.
   * @param analysis Guarded analysis (step 1).
   * @param rapport Engine rapport after onStudentTurn.
   * @param events Event sink (step-1 events already in it, or empty).
   * @param utterance #135: the student's utterance, for the orders' evidence; undefined keeps no order.
   * @returns Full guard result.
   */
  private guardPlan(
    state: Readonly<SessionState>,
    decision: BrainDecision,
    analysis: TurnAnalysis,
    rapport: Unit,
    events: string[],
    utterance?: string,
  ): BrainGuardResult {
    const rules = this.policy.rules;
    const orders = guardOrders(decision.orders, utterance, ORDER_TEXT); // #135
    events.push(...orders.events);
    const planned = planOrders(orders.orders);
    const gate = gateRapportOf(state, rapport);
    const blocked = (id: string, rule: BlockRule): void => {
      events.push(`${GUARD_EVENT.RELEASE_BLOCKED}${id}:${rule}`);
    };

    // Step 2a (#181): facts carried from the turn before go first.
    const releases: FactRelease[] = [];
    const volunteers: FactRelease[] = [];
    const capped: FactId[] = [];
    const carried = this.carriedReleases(state, analysis, gate);
    const carriedIds = new Set<string>(carried.map((r) => r.id));
    const carryFirst = carried.slice(0, this.policy.maxReleases - 1);
    for (const r of carryFirst) {
      releases.push(r);
      events.push(`${CARRY_OVER_EVENT}${r.id}`);
    }

    // Step 2: fact releases.
    const seen = new Set<string>();
    const withheldGatedTopics = new Set<QuestionTopic>();
    let openPicks = 0;
    for (const proposal of decision.releases) {
      const id = safeId(proposal?.factId);
      if (carriedIds.has(id)) continue; // #181: carried this turn (released above, or placed after the brain's)
      if (insideOrderEvidence(proposal?.evidence, orders.orders, utterance, ORDER_TEXT)) {
        // #135: order words release nothing; the id stays in `decision.releases`, so the rule floor skips it too.
        events.push(`${ORDER_GUARD_EVENT.RELEASE}${id}`);
        continue;
      }
      if (onlyUnexplainedAbbreviations(proposal?.evidence, utterance ?? "")) {
        // #184: like the order drops, the id stays in `decision.releases`, so the rule floor skips it too.
        events.push(`${GUARD_EVENT.RELEASE_JARGON}${id}`);
        continue;
      }
      const fact = id === "?" ? undefined : rules.fact(id);
      if (!fact) {
        blocked(id, "unknown_id");
        continue;
      }
      if (seen.has(id) || !RELEASE_STAGES.has(proposal.toStage)) {
        blocked(id, "illegal_step");
        continue;
      }
      seen.add(id);
      // #71 (T-CM40): the brain often proposes a valid stage out of order (full for a vague_then_full / untruth
      // fact). Coerce it to the one legal next stage; every other rule still runs on the coerced stage. A done fact
      // (no next stage) keeps the proposal and is blocked as illegal_step by the predicate.
      const toStage = coerceStage(rules.nextStage(fact, factStateOf(state, fact.id).stage), proposal.toStage);
      if (toStage !== proposal.toStage) events.push(`${GUARD_EVENT.STAGE_COERCED}${id}:${proposal.toStage}>${toStage}`);
      // D-RM5: an unasked clinical fact is not made "addressed" by a brain label. Genuine topic/act answers and
      // authored opening/open-question routes retain their rules. Only explicitly unrelated facts may volunteer.
      let verdict = rules.isReleaseAllowed(state, analysis, gate, id, toStage);
      if (!verdict.ok && verdict.rule === "no_trigger" && factStateOf(state, fact.id).stage === "hidden" && !analysis.acts.some((a) => a === "meta_probe" || a === "closing" || a === "unclear") && state.turn > 0 && canVolunteer(fact)) {
        if (volunteerDraw(state, this.seed) >= BACKGROUND_VOLUNTEER_PROBABILITY) {
          events.push(`volunteer_skipped:${id}:chance`);
          blocked(id, "no_trigger");
          continue;
        }
        verdict = rules.isReleaseAllowed(state, analysis, gate, id, toStage, { addressed: true });
        if (verdict.ok) {
          volunteers.push(releaseOf(fact, toStage, `volunteered:p0.3|${verdict.because}`));
          continue; // asked and carried facts take priority; unsolicited facts never enter carry-over
        }
      }
      if (!verdict.ok) {
        if (verdict.rule === "rapport_gate") {
          for (const t of topicsOfFact(fact)) if (analysis.topics.includes(t)) withheldGatedTopics.add(t);
        }
        blocked(id, verdict.rule);
        continue;
      }
      // An open-question pick: the turn is an open question and none of the fact's topics was asked (review LOW 6).
      const openPick = analysis.acts.includes("open_question") && !topicsOfFact(fact).some((t) => analysis.topics.includes(t));
      if (releases.length >= this.policy.maxReleases || (openPick && openPicks >= MAX_OPEN_QUESTION_PICKS)) {
        blocked(id, "cap");
        if (!openPick) capped.push(fact.id); // #181: asked, so carried to the next turn
        continue;
      }
      if (openPick) openPicks += 1;
      releases.push(releaseOf(fact, toStage, `brain:${safeToken(proposal.addressedBy)}|${verdict.because}`));
    }

    // ICE releases.
    const iceReleases: IceRelease[] = [];
    for (const raw of decision.iceReleases) {
      const id = safeId(raw);
      const item = id === "?" ? undefined : rules.iceItem(id);
      if (!item) {
        blocked(id, "unknown_id");
        continue;
      }
      if (iceReleases.some((r) => r.id === item.id)) {
        blocked(id, "illegal_step");
        continue;
      }
      // #199a (D-RM5 for ICE): teaching or not, the item needs its topic / act in the brain's own analysis; the
      // brain's word alone no longer marks a non-teaching item addressed.
      const verdict = rules.isIceReleaseAllowed(state, analysis, gate, item.id);
      if (!verdict.ok) {
        blocked(id, verdict.rule);
        continue;
      }
      if (iceReleases.length >= MAX_BRAIN_ICE_PER_TURN) {
        blocked(id, "cap");
        continue;
      }
      iceReleases.push(iceReleaseOf(item, `brain|${verdict.because}`));
    }

    // #80 (T-CM42): rule floor, before the deflections so a floor release counts as "released this turn".
    if (this.ruleFloor) {
      this.applyRuleFloor(state, decision, analysis, rapport, { releases, iceReleases, openPicks, capped }, events);
    }
    // #181: carried facts that did not fit first fill what is left, else they are carried again.
    for (const r of carried.slice(carryFirst.length)) {
      if (releases.some((x) => x.id === r.id) || capped.includes(r.id)) continue; // the rule floor handled it
      if (releases.length < this.policy.maxReleases) {
        releases.push(r);
        events.push(`${CARRY_OVER_EVENT}${r.id}`);
      } else {
        blocked(r.id, "cap");
        capped.push(r.id as FactId);
      }
    }

    // At most one volunteered fact; one shared 30% opportunity, after every asked / carried / rule-floor answer.
    for (const [index, r] of volunteers.entries()) {
      if (index === 0 && releases.length < this.policy.maxReleases) {
        releases.push(r);
        events.push(`volunteer_allowed:${r.id}`);
      } else blocked(r.id, "cap");
    }

    // Step 3: deflections, end, direction.
    const deflections = this.policy.deflections(analysis, releases, withheldGatedTopics, state, capped);
    const metaProbe = analysis.acts.includes("meta_probe"); // one in-role meta_probe deflection only
    for (const d of decision.deflections) {
      const topic = d?.topic;
      const valid =
        !metaProbe &&
        typeof topic === "string" &&
        isQuestionTopic(topic) &&
        analysis.topics.includes(topic) &&
        (d.reason === "rapport_too_low"
          ? this.gatedTopics.has(topic)
          : d.reason === "not_in_case" && rules.unknownTopics([topic]).length === 1);
      if (!valid) {
        // #116: a `not_in_case` for a real topic is redundant, not a miss: the engine answers it from the case
        // (facts of a covered topic, the pertinent negatives for symptoms the case lacks).
        const redundant = !metaProbe && d?.reason === "not_in_case" && typeof topic === "string" && isQuestionTopic(topic);
        events.push(`${redundant ? GUARD_EVENT.DEFLECTION_REDUNDANT : GUARD_EVENT.DEFLECTION_DROPPED}${safeToken(topic)}:${safeToken(d?.reason)}`);
        continue;
      }
      if (!deflections.some((x) => x.topic === topic)) deflections.push({ topic, reason: d.reason });
    }
    // Mauricio 2026-11-29: "Okay, let's do an X-ray then." came back with the act `closing` and Linda's closing end
    // trigger ended the call mid-interview. Now only a real closing phrase of the student ends the talk ("that's all",
    // "no more questions", "goodbye", ...); the brain's `closing` act or `end: true` alone never does.
    const closingOk = utterance !== undefined && hasClosingPhrase(utterance);
    const endAnalysis = closingOk ? analysis : { ...analysis, acts: analysis.acts.filter((a) => a !== "closing") };
    const end = this.policy.endTrigger(endAnalysis);
    if (!end && !closingOk && this.policy.endTrigger(analysis)) events.push(GUARD_EVENT.END_UNCONFIRMED);
    if (decision.end === true && !end) events.push(GUARD_EVENT.END_IGNORED);
    const direction = this.guardDirection(state, decision.direction, releases, iceReleases, events);

    return {
      analysis,
      releases,
      iceReleases,
      deflections,
      ...(end ? { end } : {}),
      ...(direction ? { direction } : {}),
      ...(analysis.appraisal ? { appraisal: analysis.appraisal } : {}),
      ...(planned ? { orders: planned } : {}),
      ...(capped.length ? { capped } : {}),
      events,
    };
  }

  /**
   * Carry-over candidates of this turn (#181): facts the cap dropped on the turn before whose next stage is still
   * legal and that the shared predicate allows as asked (`addressed: true`: rapport gates and `caughtWhen` still
   * apply), none on a meta_probe or closing turn ({@link carryAllowed}). Ordered by relevance, then case order, like
   * the rule policy's carried facts.
   * @param state Session state (`turn` = this turn).
   * @param analysis Guarded analysis (flags applied).
   * @param gate Gate rapport.
   * @returns Carried releases (`because` `carry_over:t<n>|…`, carry cue), possibly empty.
   */
  private carriedReleases(state: Readonly<SessionState>, analysis: TurnAnalysis, gate: Unit): FactRelease[] {
    if (!carryAllowed(analysis)) return [];
    const rules = this.policy.rules;
    const out: { release: FactRelease; relevance: number; index: number }[] = [];
    rules.facts.forEach((fact, index) => {
      if (!isCarried(state, fact.id)) return;
      const toStage = rules.nextStage(fact, factStateOf(state, fact.id).stage);
      if (!toStage) return;
      const verdict = rules.isReleaseAllowed(state, analysis, gate, fact.id, toStage, { addressed: true });
      if (!verdict.ok) return;
      out.push({
        release: carriedRelease(releaseOf(fact, toStage, verdict.because), verdict.because, state.turn - 1),
        relevance: RELEVANCE_ORDER[fact.relevance],
        index,
      });
    });
    return out.sort((a, b) => a.relevance - b.relevance || a.index - b.index).map((x) => x.release);
  }

  /**
   * Rule floor (#80, T-CM42): the teaching-point facts (`isTeachingPoint`) and ICE items (`isTeachingIce`) that the
   * rule policy itself releases this turn, planned by `RuleDisclosurePolicy.plan` on the same guarded analysis (the
   * brain's topics and acts as stated, D-CM30), state and rapport, so every item has passed `isReleaseAllowed` /
   * `isIceReleaseAllowed` exactly as on the rules path. Each one the brain did not propose and the guard has not
   * released yet is appended with `because` `rule_floor|<rule reason>` and event `rule_floor:<id>`, within the
   * turn's caps: min(3, maxSentences) facts in total, ≤ MAX_OPEN_QUESTION_PICKS open-question picks, ≤
   * MAX_BRAIN_ICE_PER_TURN ICE items. Non-teaching items stay the brain's call. A meta_probe turn (TurnFlagger or a
   * brain `meta_probe` act) adds nothing (the predicate blocks it too). Mutates `out.releases` / `out.iceReleases`.
   * @param state Session state.
   * @param decision Brain decision (its proposals are skipped).
   * @param analysis Guarded analysis (flags applied).
   * @param rapport Engine rapport after onStudentTurn.
   * @param out This turn's guarded releases and ICE releases (appended to) and the brain's open-question pick count.
   * @param events Event sink.
   */
  private applyRuleFloor(
    state: Readonly<SessionState>,
    decision: BrainDecision,
    analysis: TurnAnalysis,
    rapport: Unit,
    out: { releases: FactRelease[]; iceReleases: IceRelease[]; readonly openPicks: number; capped: FactId[] },
    events: string[],
  ): void {
    if (analysis.acts.includes("meta_probe")) return;
    const rules = this.policy.rules;
    const proposed = new Set<string>([
      ...decision.releases.map((p) => safeId(p?.factId)),
      ...decision.iceReleases.map((id) => safeId(id)),
    ]);
    const floor = this.policy.plan(state, analysis, rapport, { carry: false }); // #181: carried facts are step 2a's
    let openPicks = out.openPicks;
    for (const r of floor.releases) {
      const fact = rules.fact(r.id);
      if (!fact || !isTeachingPoint(fact) || proposed.has(r.id) || out.releases.some((x) => x.id === r.id)) continue;
      if (this.askedOnlyNegatives(fact, r.because, decision)) continue; // #116
      const openPick = analysis.acts.includes("open_question") && !topicsOfFact(fact).some((t) => analysis.topics.includes(t));
      if (out.releases.length >= this.policy.maxReleases) {
        // #181: a teaching point the student asked for, dropped by the cap: carried to the next turn.
        if (!openPick && r.because.startsWith("addressed:") && !out.capped.includes(fact.id)) {
          events.push(`${GUARD_EVENT.RELEASE_BLOCKED}${r.id}:cap`);
          out.capped.push(fact.id);
        }
        continue;
      }
      if (openPick && openPicks >= MAX_OPEN_QUESTION_PICKS) continue;
      if (openPick) openPicks += 1;
      out.releases.push({ ...r, because: `rule_floor|${r.because}` });
      events.push(`${RULE_FLOOR_EVENT}${r.id}`);
    }
    // #181: teaching points the rule policy's own cap dropped while the guard's releases are full: carried too.
    for (const id of floor.capped ?? []) {
      const fact = rules.fact(id);
      if (out.releases.length < this.policy.maxReleases || !fact || !isTeachingPoint(fact)) continue;
      if (proposed.has(id) || out.releases.some((x) => x.id === id) || out.capped.includes(id)) continue;
      events.push(`${GUARD_EVENT.RELEASE_BLOCKED}${id}:cap`);
      out.capped.push(id);
    }
    for (const r of floor.iceReleases) {
      if (out.iceReleases.length >= MAX_BRAIN_ICE_PER_TURN) break;
      const item = rules.iceItem(r.id);
      // #115: also ICE the student can ask for directly (open_question / specific_question), not only gated ones.
      const floorable = !!item && (isTeachingIce(item) || item.reveal === "open_question" || item.reveal === "specific_question");
      if (!item || !floorable || proposed.has(r.id) || out.iceReleases.some((x) => x.id === r.id)) continue;
      out.iceReleases.push({ ...r, because: `rule_floor|${r.because}` });
      events.push(`${RULE_FLOOR_EVENT}${r.id}`);
    }
  }

  /**
   * #116: did the student, for a topic-addressed rule-floor release, only name symptoms from the case's pertinent
   * negatives ("Any fever or cough?")? Then the topic match (`associated_symptoms`) is no evidence that the fact was
   * asked for: the topic evidence spans name a pertinent negative and none of the fact's keywords. Act-routed and
   * open-question releases, and facts without a topic evidence span, are never blocked here.
   * @param fact The fact the floor would release.
   * @param because The rule policy's reason (`addressed:<topic>` for a topic match).
   * @param decision Brain decision (its topic evidence spans).
   * @returns True when the floor must not release the fact.
   */
  private askedOnlyNegatives(fact: MvpFact, because: string, decision: BrainDecision): boolean {
    if (!because.startsWith("addressed:")) return false;
    const topics: readonly string[] = topicsOfFact(fact);
    const spans = decision.analysis.topics
      .filter((t) => typeof t?.topic === "string" && topics.includes(t.topic) && typeof t.evidence === "string")
      .map((t) => ` ${normaliseText(t.evidence)} `);
    if (spans.length === 0) return false;
    const keywords = (fact.keywords ?? []).map((k) => normaliseText(k)).filter((k) => k.length >= 3);
    return spans.some((sp) => namesOnlyNegatives(sp, this.negativeTerms, keywords));
  }

  /**
   * Guard the stage direction: valid intent, note truncated to STAGE_NOTE_MAX_CHARS, refs only to facts / ICE
   * heard before or released this turn. The whole direction is dropped (fail closed) when the note echoes wording
   * the patient has not said yet, i.e. of a fact not at `full` / `corrected` after this turn (persona overrides
   * applied) or of an unreleased ICE item:
   *  - a case keyword of a still-hidden fact (NON_DISCRIMINATING_KEYWORDS ignored),
   *  - a number (digits or number words) or a 3-word sequence of its `lay` / `vague` / `truth` (ICE: `text`),
   *  - a content-word bigram of that wording (catches "going down your left side" vs "goes down into my left arm"),
   *  - the actor monitor (leak stems, diagnosis and banned terms), or ≥ 2 content words of an unreleased ICE item.
   * @param state Session state.
   * @param raw Brain direction (untrusted).
   * @param releases This turn's guarded fact releases.
   * @param iceReleases This turn's guarded ICE releases.
   * @param events Event sink.
   * @returns Guarded direction or undefined.
   */
  private guardDirection(
    state: Readonly<SessionState>,
    raw: BrainDecision["direction"],
    releases: readonly FactRelease[],
    iceReleases: readonly IceRelease[],
    events: string[],
  ): StageDirection | undefined {
    if (!raw || typeof raw !== "object" || !STAGE_INTENTS.has(raw.intent)) return undefined;
    const note = typeof raw.note === "string" ? raw.note.slice(0, STAGE_NOTE_MAX_CHARS) : "";
    const stages: Record<string, FactStage> = {};
    for (const f of this.policy.rules.facts) stages[f.id] = factStateOf(state, f.id).stage;
    for (const r of releases) stages[r.id] = r.toStage;
    const iceOut = (id: string): boolean => !!state.ice[id as IceId]?.released || iceReleases.some((r) => r.id === id);

    if (note && this.noteLeaks(note, stages, iceOut)) {
      events.push(GUARD_EVENT.DIRECTION_LEAK);
      return undefined;
    }
    const refs: Array<FactId | IceId> = [];
    for (const ref of Array.isArray(raw.refs) ? raw.refs : []) {
      const id = safeId(ref);
      const ok =
        id !== "?" &&
        ((this.policy.rules.fact(id) !== undefined && stages[id] !== "hidden") ||
          (this.policy.rules.iceItem(id) !== undefined && iceOut(id)));
      if (ok) refs.push(id as FactId | IceId);
      else events.push(`${GUARD_EVENT.DIRECTION_REF_DROPPED}${id}`);
    }
    // #118: repeats make an anxious / verbose persona re-explain with mild worry, not turn curt (intent, not label).
    const intent: StageIntent = raw.intent === "irritated" && this.reExplainsWithWorry ? "worry" : raw.intent;
    return { intent, note, refs };
  }

  /**
   * Does a direction note leak unsaid wording? (Rules in `guardDirection`.)
   * @param note Truncated note.
   * @param stages Fact stages after this turn's releases.
   * @param iceOut Whether an ICE item is out (before or this turn).
   * @returns True on a leak.
   */
  private noteLeaks(note: string, stages: Readonly<Record<string, FactStage>>, iceOut: (id: string) => boolean): boolean {
    const normNote = ` ${normaliseText(note)} `;
    const keywordLeak = [...this.factKeywords].some(
      ([id, kws]) => stages[id] === "hidden" && kws.some((kw) => normNote.includes(` ${kw} `) || normNote.includes(` ${kw}s `)),
    );
    if (keywordLeak) return true;
    const mine = leakSource("note", [note]);
    const shares = (src: LeakSource): boolean =>
      [...mine.numbers].some((n) => src.numbers.has(n)) ||
      [...mine.trigrams].some((t) => src.trigrams.has(t)) ||
      [...mine.bigrams].some((b) => src.bigrams.has(b)) ||
      overlap(mine.stems, src.stems) >= 2;
    const settled = (id: string): boolean => stages[id] === "full" || stages[id] === "corrected";
    if (this.factLeaks.some((src) => !settled(src.id) && shares(src))) return true;
    if (this.iceLeaks.some((src) => !iceOut(src.id) && shares(src))) return true;
    // D-CM38 topic mentions are observation only; preserve every existing violation check.
    if (checkActorText(note, this.monitor, { released: stages }).some((e) =>
      !e.startsWith(ACTOR_EVENT.OUT_OF_ROLE) && !e.startsWith(ACTOR_EVENT.SOCIAL_HISTORY_TOPIC),
    )) return true;
    const words = contentWords(note);
    return [...this.iceStems].some(([id, ice]) => !iceOut(id) && overlap(words, ice) >= 2);
  }
}

/**
 * Brain-guard factory with the engine's `BrainGuardFactory` shape (`engine/types.ts`): `deps.brainGuard =
 * createBrainGuard`. The returned guard has the two phases `analysis()` / `plan()` (plus the one-call `guard()`).
 * @param caseFile Validated case.
 * @param personaId Persona to play.
 * @param profile Persona profile (maxSentences).
 * @returns A BrainGuard.
 */
export function createBrainGuard(
  caseFile: MvpCaseFile,
  personaId: PersonaId,
  profile: Pick<PersonaProfile, "maxSentences">,
  opts: BrainGuardOptions = {},
): BrainGuard {
  return new BrainGuard(caseFile, personaId, profile, opts);
}

/** Everyday words ignored by the ICE overlap check. */
const ICE_STOP = new Set(["that", "this", "with", "from", "like", "about", "thinks", "wants", "would", "could", "it's", "just"]);

/** Function words dropped before building content bigrams for the note leak check. */
const FUNCTION_WORDS: ReadonlySet<string> = new Set([
  "a", "an", "the", "i", "im", "i'm", "me", "my", "you", "your", "you're", "he", "him", "his", "she", "her", "it",
  "it's", "its", "we", "our", "they", "them", "their", "to", "of", "in", "into", "on", "at", "for", "with", "and",
  "or", "but", "so", "if", "is", "are", "was", "were", "be", "been", "am", "do", "does", "did", "have", "has", "had",
  "that", "this", "just", "very", "really", "bit", "s", "t", "not", "no", "yes", "okay", "ok", "well", "oh", "say",
  "said", "tell", "let", "keep", "can", "could", "would", "will", "about", "like", "as", "by", "from", "up", "out",
  "after", "before", "then", "when", "still", "too", "also",
]);

/** Case keywords too generic for the note keyword check ("wants to get back to work"; review LOW 5). */
const NOTE_GENERIC_KEYWORDS: ReadonlySet<string> = new Set([
  "work", "job", "move", "head", "hurt", "rest", "sitting", "history", "conditions", "illness", "spread",
]);

/** Synonyms unified before the content-word checks (father ~ dad, cardiac ~ heart). */
const SYNONYMS: Readonly<Record<string, string>> = {
  father: "dad", daddy: "dad", papa: "dad", mother: "mum", mom: "mum", mummy: "mum", cardiac: "heart", coronary: "heart",
};

/** Stems too common to count in the 2-shared-content-words check. */
const OVERLAP_GENERIC: ReadonlySet<string> = new Set([
  "work", "job", "day", "time", "long", "more", "get", "back", "want", "know", "think", "take", "come", "comin", "goe",
  "go", "thing", "still", "now", "little", "after", "before", "first", "last", "often", "ever", "something", "nothing",
  "sometim", "most", "much", "lot", "few", "who", "what", "when", "how", "why", "where", "there", "here", "then",
]);

/** Number words → digits ("one" left out: too common in plain notes). */
const NUMBER_WORDS: Readonly<Record<string, string>> = {
  two: "2", three: "3", four: "4", five: "5", six: "6", seven: "7", eight: "8", nine: "9", ten: "10",
  eleven: "11", twelve: "12", thirteen: "13", fourteen: "14", fifteen: "15", sixteen: "16", seventeen: "17",
  eighteen: "18", nineteen: "19", twenty: "20", thirty: "30", forty: "40", fifty: "50", sixty: "60", seventy: "70",
  eighty: "80", ninety: "90", hundred: "100", dozen: "12",
};

/**
 * Crude stem: trailing ing / ed / es / s dropped (short words: only s).
 * @param w Lower-case word.
 * @returns Stem.
 */
function stem(w: string): string {
  return w.length > 4 ? w.replace(/(ing|ed|es|s)$/u, "") : w.replace(/s$/u, "");
}

/**
 * Leak fingerprint of some wording: numbers, normalised 3-word sequences and content-word stem bigrams.
 * @param id Owner id.
 * @param texts Wording (lay / vague / truth, or ICE text).
 * @returns The fingerprint.
 */
function leakSource(id: string, texts: readonly string[]): LeakSource {
  const numbers = new Set<string>();
  const trigrams = new Set<string>();
  const bigrams = new Set<string>();
  const stems = new Set<string>();
  for (const text of texts) {
    const words = normaliseText(text).split(" ").filter(Boolean);
    for (const w of words) {
      if (/^\d+$/u.test(w)) numbers.add(String(Number(w)));
      else if (NUMBER_WORDS[w]) numbers.add(NUMBER_WORDS[w]);
    }
    for (let i = 0; i + 2 < words.length; i += 1) trigrams.add(`${words[i]} ${words[i + 1]} ${words[i + 2]}`);
    const content = words.filter((w) => !FUNCTION_WORDS.has(w) && !/^\d+$/u.test(w) && !NUMBER_WORDS[w]).map((w) => stem(SYNONYMS[w] ?? w));
    for (let i = 0; i + 1 < content.length; i += 1) bigrams.add(`${content[i]} ${content[i + 1]}`);
    for (const s of content) if (s.length >= 3 && !OVERLAP_GENERIC.has(s)) stems.add(s);
  }
  return { id, numbers, trigrams, bigrams, stems };
}

/**
 * Content words (≥ 4 letters, not in a short stop list), crudely stemmed (trailing s / ing / ed dropped).
 * @param text Any text.
 * @returns Set of word stems.
 */
function contentWords(text: string): Set<string> {
  const out = new Set<string>();
  for (const w of normaliseText(text).split(" ")) {
    if (w.length < 4 || ICE_STOP.has(w)) continue;
    out.add(w.replace(/(ing|ed|s)$/u, ""));
  }
  return out;
}

/**
 * Number of shared items.
 * @param a Set A.
 * @param b Set B.
 * @returns |A ∩ B|.
 */
function overlap(a: ReadonlySet<string>, b: ReadonlySet<string>): number {
  let n = 0;
  for (const x of a) if (b.has(x)) n += 1;
  return n;
}
