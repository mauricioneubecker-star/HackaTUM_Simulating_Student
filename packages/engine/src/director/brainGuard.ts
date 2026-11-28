/**
 * Brain guard (T-CM2 S1.2c; D-CM16, D-CM17, D-CM18, D-CM19; brief §4.2 "Guard steps"): turns the brain's
 * `BrainDecision` (a proposal) into the guarded analysis + `TurnPlan` parts. Nothing the brain proposes reaches the
 * actor unchecked; all wording comes from the case, never from the brain. Pure and deterministic.
 *
 * Steps:
 *  1. Analysis: brain topics kept only if their `evidence` occurs in the utterance (normalised, whole words) →
 *     else `topic_dropped_no_evidence:<topic>`; union with the RuleAnalyzer topics. Acts: the RuleAnalyzer's acts,
 *     plus brain acts that are not triggers. Trigger acts (open_question, empathy_statement, summary, closing,
 *     asks_medication_list, points_out_discrepancy) and `meta_probe` count only when the rules detected them
 *     (they have no evidence span; else `act_dropped_unverified:<act>`), so a brain cannot open a gate, catch a lie
 *     or end the encounter by claiming an act. `appraisal` clamped (±APPRAISAL_MAX_DELTA, rapport
 *     ±APPRAISAL_RAPPORT_MAX_DELTA).
 *  2. Releases: teaching points (D-CM18: key / untruth / rapport gate) must pass the hard rules — `addressedBy`
 *     matches the `reveal` kind, `evidence` in the utterance, never `volunteered` (except a spontaneous one on
 *     turns 0–1, D-CM19), and the shared predicate `isReleaseAllowed` with the case trigger firing from the guarded
 *     analysis (gates, `caughtWhen`, steps, meta_probe). Other facts: the brain decides addressing; ids, legal steps
 *     and meta_probe still checked. Then caps. Blocked → `release_blocked:<id>:<rule>`.
 *  3. Deflections (closed world from the guarded analysis + valid brain deflections), end trigger only from the
 *     persona `endTriggers`, `direction` refs only to released items and `note` leak-checked
 *     (`direction_dropped_leak`).
 */
import {
  APPRAISAL_MAX_DELTA,
  APPRAISAL_RAPPORT_MAX_DELTA,
  STAGE_NOTE_MAX_CHARS,
} from "@vip/shared";
import type {
  AddressedBy,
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
import { buildActorMonitorView, checkActorText } from "../speaker/actorMonitor.js";
import type { ActorMonitorView } from "../speaker/actorMonitor.js";
import { isQuestionTopic, isTeachingIce, isTeachingPoint, parseTrigger, topicsOfFact } from "./caseView.js";
import { iceReleaseOf, releaseOf, RuleDisclosurePolicy } from "./policy.js";
import type { BlockRule, EffectiveReveal } from "./releaseAllowed.js";
import { factStateOf, gateRapportOf } from "./releaseAllowed.js";

/** Max ICE items the brain may release per turn (CONTRACTS §1: ≤ 1 ICE item per open question). */
export const MAX_BRAIN_ICE_PER_TURN = 1;

/** Turn-log event names / prefixes the guard emits (CONTRACTS §3 0.2.4; free-form strings). */
export const GUARD_EVENT = {
  TOPIC_DROPPED: "topic_dropped_no_evidence:",
  TOPIC_UNKNOWN: "topic_dropped_unknown:",
  ACT_DROPPED: "act_dropped_unverified:",
  RELEASE_BLOCKED: "release_blocked:",
  DEFLECTION_DROPPED: "deflection_dropped:",
  DIRECTION_LEAK: "direction_dropped_leak",
  DIRECTION_REF_DROPPED: "direction_ref_dropped:",
  END_IGNORED: "end_ignored_no_trigger",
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
const ADDRESSED_BY: ReadonlySet<AddressedBy> = new Set<AddressedBy>(["direct", "follow_up", "open_question", "volunteered"]);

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

/** Acts that are case triggers on their own (CONTRACTS §1); the brain may not add them (no evidence span). */
function isTriggerAct(act: StudentAct): boolean {
  return act === "meta_probe" || parseTrigger(act).kind === "act";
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
 * Clamp the brain's appraisal: mood dimensions ±APPRAISAL_MAX_DELTA, rapport ±APPRAISAL_RAPPORT_MAX_DELTA, unknown
 * keys and non-numbers dropped.
 * @param appraisal Brain appraisal (untrusted).
 * @returns Clamped appraisal, or undefined if none is usable.
 */
export function clampAppraisal(appraisal: unknown): Appraisal | undefined {
  if (!appraisal || typeof appraisal !== "object") return undefined;
  const raw = (appraisal as { deltas?: unknown }).deltas;
  if (!raw || typeof raw !== "object") return undefined;
  const deltas: Appraisal["deltas"] = {};
  for (const key of ["anxiety", "irritation", "sadness", "pain", "embarrassment", "rapport"] as const) {
    const v = clamp((raw as Record<string, unknown>)[key], key === "rapport" ? APPRAISAL_RAPPORT_MAX_DELTA : APPRAISAL_MAX_DELTA);
    if (v !== undefined) deltas[key] = v;
  }
  const reason = (appraisal as { reason?: unknown }).reason;
  return { deltas, reason: typeof reason === "string" ? reason : "" };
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

/**
 * Guard step 1 on its own: the guarded analysis (the engine feeds it to AffectModel.onStudentTurn before the
 * release checks, which need the rapport).
 * @param decision Brain decision (shape-checked with {@link isBrainDecisionShape}).
 * @param ruleAnalysis RuleAnalyzer result for the same utterance (always computed, cheap).
 * @param utterance The student's utterance.
 * @param ms Brain latency to report as `analysis.ms` (default 0).
 * @returns `{analysis, events}`: `source: "llm"`, topics = rule ∪ evidenced brain topics, acts as described in the
 *   module doc, `appraisal` clamped.
 */
export function guardBrainAnalysis(
  decision: BrainDecision,
  ruleAnalysis: TurnAnalysis,
  utterance: string,
  ms = 0,
): { analysis: TurnAnalysis; events: string[] } {
  const events: string[] = [];
  const topics: QuestionTopic[] = [...ruleAnalysis.topics];
  for (const bt of decision.analysis.topics) {
    const topic = (bt as { topic?: unknown } | null)?.topic;
    if (typeof topic !== "string" || !isQuestionTopic(topic)) {
      events.push(`${GUARD_EVENT.TOPIC_UNKNOWN}${String(topic)}`);
      continue;
    }
    if (topics.includes(topic)) continue;
    if (!evidenceInUtterance(bt.evidence, utterance)) {
      events.push(`${GUARD_EVENT.TOPIC_DROPPED}${topic}`);
      continue;
    }
    topics.push(topic);
  }
  const acts: StudentAct[] = [...ruleAnalysis.acts];
  for (const act of decision.analysis.acts) {
    if (!STUDENT_ACTS.has(act) || acts.includes(act)) continue;
    if (isTriggerAct(act)) {
      events.push(`${GUARD_EVENT.ACT_DROPPED}${act}`);
      continue;
    }
    acts.push(act);
  }
  const appraisal = clampAppraisal(decision.appraisal);
  return { analysis: { topics, acts, source: "llm", ms, ...(appraisal ? { appraisal } : {}) }, events };
}

/** Input of {@link BrainGuard.guard}. */
export interface BrainGuardInput {
  /** Session state before this turn's commit, `turn` = this turn (≥ 1). Read-only. */
  state: Readonly<SessionState>;
  /** The brain's proposal (shape-checked). */
  decision: BrainDecision;
  /** RuleAnalyzer result for the same utterance. */
  ruleAnalysis: TurnAnalysis;
  /** The student's utterance this turn. */
  utterance: string;
  /** Rapport after AffectModel.onStudentTurn (gates read `min(rapport, state.gateRapport)`). */
  rapport: Unit;
  /** Brain latency for `analysis.ms`. */
  ms?: number;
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
  /** Turn-log events (`release_blocked:*`, `topic_dropped_no_evidence:*`, …); log / tutor only. */
  events: string[];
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
  /** Phase-1 utterance per decision object (weak: never keeps a decision alive). */
  private readonly utterances = new WeakMap<object, string>();

  /**
   * Build the guard.
   * @param caseFile Validated case.
   * @param personaId Persona to play.
   * @param profile Persona profile (maxSentences caps releases).
   */
  constructor(caseFile: MvpCaseFile, personaId: PersonaId, profile: Pick<PersonaProfile, "maxSentences">) {
    this.policy = new RuleDisclosurePolicy(caseFile, personaId, profile);
    this.monitor = buildActorMonitorView(caseFile, personaId);
    this.iceStems = new Map(this.policy.rules.ice.map((i) => [i.id, contentWords(i.text)]));
  }

  /**
   * Guard one brain decision (all steps). Pure: the same input gives the same result.
   * @param input State, decision, rule analysis, utterance, rapport.
   * @returns Guarded analysis, plan parts, direction, appraisal and events.
   */
  guard(input: BrainGuardInput): BrainGuardResult {
    const step1 = guardBrainAnalysis(input.decision, input.ruleAnalysis, input.utterance, input.ms ?? 0);
    return this.guardPlan(input.state, input.decision, step1.analysis, input.utterance, input.rapport, [...step1.events]);
  }

  /**
   * Engine seam, phase 1 (`BrainGuard.analysis` in `engine/types.ts`): the guarded analysis. Also remembers the
   * utterance for phase 2 (keyed by the decision object), because phase 2's input has none.
   * @param input Decision, rule analysis, utterance, state.
   * @returns Guarded analysis and events.
   */
  analysis(input: {
    decision: BrainDecision;
    ruleAnalysis: TurnAnalysis;
    utterance: string;
    state: Readonly<SessionState>;
  }): { analysis: TurnAnalysis; events: string[] } {
    this.utterances.set(input.decision, input.utterance);
    return guardBrainAnalysis(input.decision, input.ruleAnalysis, input.utterance);
  }

  /**
   * Engine seam, phase 2 (`BrainGuard.plan` in `engine/types.ts`): releases, ICE, deflections, end, direction,
   * checked against the engine rapport after `onStudentTurn`. The utterance for the teaching-point evidence check
   * comes from phase 1 (same decision object), else from the last student line of `state.history` for this turn,
   * else it is empty (fail closed: teaching points need evidence).
   * @param input Decision, guarded analysis of phase 1, state (`turn` = this turn), rapport.
   * @returns Plan parts, `{intent, note}` direction and events (phase 2 only).
   */
  plan(input: {
    decision: BrainDecision;
    analysis: TurnAnalysis;
    state: Readonly<SessionState>;
    rapport: Unit;
  }): {
    plan: Omit<TurnPlan, "affect" | "rapport">;
    direction?: { intent: StageIntent; note: string };
    events: string[];
  } {
    const { decision, analysis, state } = input;
    const fromHistory = [...state.history].reverse().find((t) => t.role === "student" && t.turn === state.turn)?.text;
    const utterance = this.utterances.get(decision) ?? fromHistory ?? "";
    const r = this.guardPlan(state, decision, analysis, utterance, input.rapport, []);
    const plan: Omit<TurnPlan, "affect" | "rapport"> = {
      turn: state.turn,
      analysis,
      releases: r.releases,
      iceReleases: r.iceReleases,
      deflections: r.deflections,
      ...(r.end ? { end: r.end } : {}),
    };
    return { plan, ...(r.direction ? { direction: { intent: r.direction.intent, note: r.direction.note } } : {}), events: r.events };
  }

  /**
   * Steps 2 and 3 on an already guarded analysis.
   * @param state Session state.
   * @param decision Brain decision.
   * @param analysis Guarded analysis (step 1).
   * @param utterance Student utterance (evidence of teaching-point releases).
   * @param rapport Engine rapport after onStudentTurn.
   * @param events Event sink (step-1 events already in it, or empty).
   * @returns Full guard result.
   */
  private guardPlan(
    state: Readonly<SessionState>,
    decision: BrainDecision,
    analysis: TurnAnalysis,
    utterance: string,
    rapport: Unit,
    events: string[],
  ): BrainGuardResult {
    const rules = this.policy.rules;
    const gate = gateRapportOf(state, rapport);
    const blocked = (id: string, rule: BlockRule): void => {
      events.push(`${GUARD_EVENT.RELEASE_BLOCKED}${id}:${rule}`);
    };

    // Step 2: fact releases.
    const releases: FactRelease[] = [];
    const seen = new Set<string>();
    const withheldGatedTopics = new Set<QuestionTopic>();
    for (const proposal of decision.releases) {
      const id = typeof proposal?.factId === "string" ? proposal.factId : "?";
      const fact = rules.fact(id);
      if (!fact) {
        blocked(id, "unknown_id");
        continue;
      }
      if (seen.has(id) || !RELEASE_STAGES.has(proposal.toStage)) {
        blocked(id, "illegal_step");
        continue;
      }
      seen.add(id);
      const verdict = isTeachingPoint(fact)
        ? this.teachingVerdict(state, analysis, gate, fact, proposal, utterance)
        : rules.isReleaseAllowed(state, analysis, gate, id, proposal.toStage, { addressed: true });
      if (!verdict.ok) {
        if (verdict.rule === "rapport_gate") {
          for (const t of topicsOfFact(fact)) if (analysis.topics.includes(t)) withheldGatedTopics.add(t);
        }
        blocked(id, verdict.rule);
        continue;
      }
      if (releases.length >= this.policy.maxReleases) {
        blocked(id, "cap");
        continue;
      }
      releases.push(releaseOf(fact, proposal.toStage, `brain:${String(proposal.addressedBy)}|${verdict.because}`));
    }

    // ICE releases.
    const iceReleases: IceRelease[] = [];
    for (const raw of decision.iceReleases) {
      const id = typeof raw === "string" ? raw : "?";
      const item = rules.iceItem(id);
      if (!item) {
        blocked(id, "unknown_id");
        continue;
      }
      if (iceReleases.some((r) => r.id === item.id)) {
        blocked(id, "illegal_step");
        continue;
      }
      const verdict = isTeachingIce(item)
        ? rules.isIceReleaseAllowed(state, analysis, gate, item.id)
        : rules.isIceReleaseAllowed(state, analysis, gate, item.id, { addressed: true });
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

    // Step 3: deflections, end, direction.
    const deflections = this.policy.deflections(analysis, releases, withheldGatedTopics);
    for (const d of decision.deflections) {
      const topic = d?.topic;
      const valid =
        typeof topic === "string" &&
        isQuestionTopic(topic) &&
        analysis.topics.includes(topic) &&
        (d.reason === "rapport_too_low" ? rules.unknownTopics([topic]).length === 0 : d.reason === "not_in_case" && rules.unknownTopics([topic]).length === 1);
      if (!valid) {
        events.push(`${GUARD_EVENT.DEFLECTION_DROPPED}${String(topic)}:${String(d?.reason)}`);
        continue;
      }
      if (!deflections.some((x) => x.topic === topic)) deflections.push({ topic, reason: d.reason });
    }
    const end = this.policy.endTrigger(analysis);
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
      events,
    };
  }

  /**
   * Hard rules for a teaching-point release (D-CM18/D-CM19): `addressedBy` fits the reveal, evidence in the
   * utterance (unless a legal `volunteered`), then the shared predicate with rule addressing.
   * @param state Session state.
   * @param analysis Guarded analysis.
   * @param gate Gate rapport.
   * @param fact Effective fact (teaching point).
   * @param proposal The brain's release item.
   * @param utterance Student utterance.
   * @returns Verdict.
   */
  private teachingVerdict(
    state: Readonly<SessionState>,
    analysis: TurnAnalysis,
    gate: Unit,
    fact: MvpFact,
    proposal: BrainDecision["releases"][number],
    utterance: string,
  ): ReturnType<RuleDisclosurePolicy["rules"]["isReleaseAllowed"]> {
    const rules = this.policy.rules;
    const verdict = rules.isReleaseAllowed(state, analysis, gate, fact.id, proposal.toStage);
    if (!verdict.ok && verdict.rule === "illegal_step") return verdict;
    const by = proposal.addressedBy;
    if (!ADDRESSED_BY.has(by) || !addressedByFits(rules.revealOf(fact), proposal.toStage, by, state.turn, !!fact.untruth)) {
      return { ok: false, rule: "no_trigger" };
    }
    if (by !== "volunteered" && !evidenceInUtterance(proposal.evidence, utterance)) return { ok: false, rule: "no_trigger" };
    return verdict;
  }

  /**
   * Guard the stage direction: valid intent, note truncated to STAGE_NOTE_MAX_CHARS, refs only to facts / ICE
   * heard before or released this turn, and the whole direction dropped (fail closed) when the note contains a
   * case keyword of a still-hidden fact, matches the actor monitor (leak stems incl. the truth of an unresolved
   * untruth, diagnosis and banned terms) or shares ≥ 2 content words with an unreleased ICE item.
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

    if (note) {
      const normNote = ` ${normaliseText(note)} `;
      const keywordLeak = this.policy.rules.facts.some(
        (f) =>
          stages[f.id] === "hidden" &&
          (f.keywords ?? []).some((k) => {
            const kw = normaliseText(k);
            return kw.length >= 3 && (normNote.includes(` ${kw} `) || normNote.includes(` ${kw}s `));
          }),
      );
      const factLeak =
        keywordLeak || checkActorText(note, this.monitor, { released: stages }).some((e) => !e.startsWith("out_of_role"));
      const words = contentWords(note);
      const iceLeak = [...this.iceStems].some(([id, ice]) => !iceOut(id) && overlap(words, ice) >= 2);
      if (factLeak || iceLeak) {
        events.push(GUARD_EVENT.DIRECTION_LEAK);
        return undefined;
      }
    }
    const refs: Array<FactId | IceId> = [];
    for (const ref of Array.isArray(raw.refs) ? raw.refs : []) {
      const ok =
        typeof ref === "string" &&
        ((this.policy.rules.fact(ref) !== undefined && stages[ref] !== "hidden") ||
          (this.policy.rules.iceItem(ref) !== undefined && iceOut(ref)));
      if (ok) refs.push(ref);
      else events.push(`${GUARD_EVENT.DIRECTION_REF_DROPPED}${String(ref)}`);
    }
    return { intent: raw.intent, note, refs };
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
): BrainGuard {
  return new BrainGuard(caseFile, personaId, profile);
}

/**
 * Does the brain's `addressedBy` fit the fact's reveal kind (D-CM18 / D-CM19, teaching points only)?
 * `volunteered` only for a spontaneous teaching point on turns 0–1; `open_question` only for open_question /
 * spontaneous reveals; a correction needs a real student action (never volunteered).
 * @param reveal Effective reveal.
 * @param toStage Proposed stage.
 * @param by The brain's addressedBy.
 * @param turn Current turn.
 * @param hasUntruth Whether the fact has an untruth.
 * @returns True if it fits.
 */
export function addressedByFits(
  reveal: EffectiveReveal,
  toStage: FactStage,
  by: AddressedBy,
  turn: number,
  hasUntruth: boolean,
): boolean {
  if (by === "volunteered") return reveal === "spontaneous" && !hasUntruth && toStage !== "corrected" && turn <= 1;
  if (by === "open_question") return toStage === "corrected" || reveal === "open_question" || reveal === "spontaneous";
  return true; // direct / follow_up fit every reveal kind
}

/** Everyday words ignored by the ICE overlap check. */
const ICE_STOP = new Set(["that", "this", "with", "from", "like", "about", "thinks", "wants", "would", "could", "it's", "just"]);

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
