/**
 * #140 (D-CM56): learning objectives over the checklist debrief (#22) and the score card (#119). An objective groups
 * and labels existing checklist items and communication criteria; it adds no points. Its status is computed
 * deterministically from the evaluated items:
 * - `met`: every linked item covered (a communication criterion at full points), `missed`: none, `partly`: the rest
 *   (a criterion with some points counts half);
 * - `not_assessable`: `reasoning` objectives, plain-string objectives (no evidence), or no linked item applies to this
 *   persona and session (a spontaneous ICE item has no checklist item; a criterion that did not come up is skipped).
 * Per missed linked checklist item the reason is reported (D-CM56 (2), instead of forcing releases):
 * `lie_not_caught` (the untruth was said, never corrected), `asked_not_released` (the item's own `withheld` entry, a
 * deflection on its topic, or a vague answer to a question), else `not_asked` (see `missReason`).
 * Objectives never reach the brain or the Speaker (guard: test/brain/prompt.test.ts, test/speaker/engineAnchors.test.ts).
 */
import type {
  CommunicationItem,
  LearningObjective,
  MvpCaseFile,
  MvpIce,
  ObjectiveReason,
  ObjectiveResult,
  ObjectiveStatus,
  PersonaId,
  ScoreEvidence,
  TurnLogLine,
  WithheldEntry,
} from "@vip/shared";
import type { ChecklistItem, DebriefItem } from "./types.js";
import { nextTimeSentence } from "./labels.js";

/**
 * All objectives of a case in case order; a plain string becomes `{id: "obj-<n>", kind: "history", evidence: {}}`
 * (n = 1-based position, the same id validator R13 reserves for it).
 * @param caseFile The case.
 * @returns Structured objectives (fresh objects).
 */
export function normalizeObjectives(caseFile: MvpCaseFile): LearningObjective[] {
  return (caseFile.medical.scenario.learningObjectives ?? []).map((o, i) =>
    typeof o === "string" ? { id: `obj-${i + 1}`, text: o, kind: "history", evidence: {} } : o,
  );
}

/**
 * Whether objectives change the debrief and the score card: only when at least one is structured, so cases with plain
 * strings (or none) keep the old output byte for byte.
 * @param caseFile The case.
 * @returns True when some objective is an object.
 */
export function hasStructuredObjectives(caseFile: MvpCaseFile): boolean {
  return (caseFile.medical.scenario.learningObjectives ?? []).some((o) => typeof o !== "string");
}

/**
 * Checklist items an objective links (facts, ICE items, pertinent negatives), in checklist order. Items the persona
 * has no checklist entry for (spontaneous ICE, spontaneous non-key facts) are simply absent.
 * @param objective The objective.
 * @param items Checklist of one persona (derived or evaluated).
 * @param pertinentNegatives The case's `medical.pertinentNegatives` (negative item `pn:<n>` = entry n).
 * @returns The linked items.
 */
export function linkedItems<T extends ChecklistItem>(objective: LearningObjective, items: readonly T[], pertinentNegatives: readonly string[]): T[] {
  const facts = new Set<string>(objective.evidence.facts ?? []);
  const ice = new Set<string>(objective.evidence.ice ?? []);
  const negatives = new Set<string>(objective.evidence.negatives ?? []);
  return items.filter((i) => {
    if (i.kind === "opening" || i.kind === "closing") return false;
    if (i.kind === "pertinent_negative") {
      const n = Number(i.id.slice("pn:".length));
      return negatives.has(pertinentNegatives[n] ?? "\u0000");
    }
    if (i.iceId !== undefined) return ice.has(i.iceId);
    return i.factId !== undefined && facts.has(i.factId);
  });
}

/** ICE type -> the question topic of that type (CONTRACTS §1 release rules). */
const ICE_TYPE_TOPIC: Readonly<Record<MvpIce["type"], string>> = { idea: "ideas", concern: "concerns", expectation: "expectations" };

/**
 * @param ice ICE item of the persona.
 * @returns Topics that ask for it: its type topic plus the topics of its `unlock` triggers.
 */
export function iceTopics(ice: MvpIce): string[] {
  const fromUnlock = (ice.unlock ?? []).map((t) => /^(?:specific_question|follow_up):(.+)$/.exec(t)?.[1]).filter((t): t is string => t !== undefined);
  return [ICE_TYPE_TOPIC[ice.type], ...fromUnlock];
}

/**
 * Student-facing wording of a `withheld` entry (#103).
 * @param w The entry.
 * @returns A short clause.
 */
function withheldWords(w: WithheldEntry): string {
  if (w.why === "rapport_gate") return "the patient did not trust you enough yet to tell you";
  if (w.why === "no_trigger") return "the question did not reach it; ask more specifically or follow up";
  return "the patient held it back";
}

/**
 * How much a `withheld` reason tells the student; the most informative entry is cited (ties: the latest turn).
 * @param w The entry.
 * @returns rapport_gate (also as `blocked:rapport_gate`) 3, other blocked:* 2, no_trigger 1, else 0.
 */
function withheldRank(w: WithheldEntry): number {
  // `blocked:<rule>` ranks by its inner rule (#182): blocked:rapport_gate is as informative as rapport_gate.
  const why = w.why.startsWith("blocked:") ? w.why.slice("blocked:".length) : w.why;
  if (why === "rapport_gate") return 3;
  if (why === "no_trigger") return 1;
  return w.why.startsWith("blocked:") ? 2 : 0;
}

/** Options of {@link missReason} / {@link evaluateObjectives}. */
export interface MissReasonOptions {
  /**
   * Legacy logs only (before CONTRACTS §3 0.2.17, no `withheld`): count "the item's topic was asked" as asked, not
   * released. Off by default, because topics are shared (a lung-disease question would mark the vaccine as asked).
   */
  legacyTopicFallback?: boolean;
}

/**
 * Why a linked checklist item was missed. "Asked, not released" needs evidence for this item: its own `withheld`
 * entry (#103), a deflection on one of its topics in a turn whose `withheld` names no item of that topic, or a vague
 * answer to a student question. Everything else is "not asked".
 * @param item Missed checklist item.
 * @param all All lines of the session, turn order (turn 0 = opener).
 * @param ice ICE items of the persona (topics of an ICE item, for deflections and the legacy fallback).
 * @param opts See {@link MissReasonOptions}.
 * @returns The reason with its turn and one plain sentence.
 */
export function missReason(item: DebriefItem, all: readonly TurnLogLine[], ice: readonly MvpIce[], opts: MissReasonOptions = {}): ObjectiveReason {
  const base = { itemId: item.id, label: item.label };
  const student = all.filter((l) => l.turn >= 1);
  if (item.factId !== undefined) {
    const stated = all.find((l) => l.revealed.some((r) => r.id === item.factId && r.stage === "untruth"));
    if (item.untruthKind && stated) {
      const detail =
        item.untruthKind === "lie"
          ? `The patient's untruth at turn ${stated.turn} was never corrected; ask again or kindly point out the discrepancy.`
          : `The patient's first answer at turn ${stated.turn} was wrong and never clarified; follow up.`;
      return { ...base, reason: "lie_not_caught", turn: stated.turn, detail };
    }
    const vague = student.find((l) => l.revealed.some((r) => r.id === item.factId && r.stage === "vague"));
    if (vague) return { ...base, reason: "asked_not_released", turn: vague.turn, detail: `Only a vague answer at turn ${vague.turn}; follow up.` };
  }
  const id = item.factId ?? item.iceId;
  let held: { line: TurnLogLine; w: WithheldEntry } | undefined;
  for (const line of student) {
    // #182: a probe or role-swap turn withholds everything; its entries say nothing about this item.
    if (line.acts.includes("meta_probe") || line.events.some((e) => e.startsWith("flag:"))) continue;
    for (const w of line.withheld ?? []) {
      if (w.id === id && (!held || withheldRank(w) >= withheldRank(held.w))) held = { line, w };
    }
  }
  if (held) {
    return { ...base, reason: "asked_not_released", turn: held.line.turn, detail: `Asked at turn ${held.line.turn}, but ${withheldWords(held.w)}.` };
  }
  const own = item.iceId !== undefined ? ice.find((i) => i.id === item.iceId) : undefined;
  if (item.iceId !== undefined) {
    // D-CM79: voiced by the patient or released by a turn that did not explore it (closing, attack): not credited.
    const voiced = all.find((l) => l.iceRevealed.includes(item.iceId!));
    if (voiced) {
      return { ...base, reason: "not_asked", turn: voiced.turn, detail: `Voiced at turn ${voiced.turn}, not explored; ask about it yourself.` };
    }
  }
  const topics: string[] = own ? iceTopics(own) : (item.topics ?? []);
  if (item.kind !== "pertinent_negative") {
    // A deflection names a topic, not an item: it counts only when the turn's `withheld` names no item of that topic
    // (then the deflection is about another item); not_in_case / meta_probe deflections are never about a case item.
    const deflected = student.find((l) =>
      l.deflections.some(
        (d) => topics.includes(d.topic) && d.reason !== "not_in_case" && d.reason !== "meta_probe" && !(l.withheld ?? []).some((w) => w.topic === d.topic),
      ),
    );
    if (deflected) return { ...base, reason: "asked_not_released", turn: deflected.turn, detail: `Asked at turn ${deflected.turn}, but the patient deflected.` };
    if (opts.legacyTopicFallback) {
      const asked = student.find((l) => l.topics.some((t) => topics.includes(t)));
      if (asked) {
        return { ...base, reason: "asked_not_released", turn: asked.turn, detail: `Asked at turn ${asked.turn}, but the patient did not tell it (not released or not heard).` };
      }
    }
  }
  const hint = item.hint ? ` ${nextTimeSentence(item.hint)}` : "";
  if (item.factId !== undefined && all.some((l) => l.turn === 0 && l.revealed.some((r) => r.id === item.factId && r.stage === "vague"))) {
    return { ...base, reason: "not_asked", turn: 0, detail: `The patient only hinted at it in the opening; ask about it.${hint}` };
  }
  if (item.kind === "pertinent_negative" && item.topic !== undefined && item.topic !== "associated_symptoms" && item.topic !== "pain_site") {
    const near = student.find((l) => (l.topics as string[]).includes(item.topic!));
    if (near) {
      return { ...base, reason: "not_asked", turn: near.turn, detail: `Turn ${near.turn} touched this topic, but did not name it; ask about it directly.` };
    }
  }
  return { ...base, reason: "not_asked", ...(hint ? { detail: hint.trim() } : {}) };
}

/**
 * Score of one communication criterion for an objective: full points 1, none 0, some 0.5.
 * @param c The criterion result.
 * @returns The score, or undefined when it did not come up (points null).
 */
function commScore(c: CommunicationItem): number | undefined {
  if (c.points === null) return undefined;
  return c.points >= c.max ? 1 : c.points <= 0 ? 0 : 0.5;
}

/**
 * Status from per-link scores (1 covered, 0 missed, 0.5 partly).
 * @param scores Scores of the links that applied.
 * @returns met / partly / missed, or not_assessable without any link.
 */
function statusOf(scores: readonly number[]): ObjectiveStatus {
  if (scores.length === 0) return "not_assessable";
  if (scores.every((s) => s >= 1)) return "met";
  if (scores.every((s) => s <= 0)) return "missed";
  return "partly";
}

/**
 * Evaluate every objective of the case for one session.
 * @param caseFile The case.
 * @param personaId Persona the student talked to.
 * @param items Evaluated checklist items (the score card passes its history items with the re-checked negatives).
 * @param lines Turn lines of the session (any order).
 * @param communication The score card's communication items, or null when communication was not rated (too short);
 *   comm links are then skipped.
 * @param opts Miss-reason options (legacy topic fallback, off by default).
 * @returns One result per objective, in case order.
 * @throws If the persona is not in the case.
 */
export function evaluateObjectives(
  caseFile: MvpCaseFile,
  personaId: PersonaId,
  items: readonly DebriefItem[],
  lines: readonly TurnLogLine[],
  communication: readonly CommunicationItem[] | null,
  opts: MissReasonOptions = {},
): ObjectiveResult[] {
  const persona = caseFile.personas.find((p) => p.id === personaId);
  if (!persona) throw new Error(`evaluateObjectives: persona ${personaId} not in case ${caseFile.caseId}`);
  const all = [...lines].sort((a, b) => a.turn - b.turn);
  return normalizeObjectives(caseFile).map((o): ObjectiveResult => {
    const head = { id: o.id, text: o.text, kind: o.kind };
    if (o.kind === "reasoning") return { ...head, status: "not_assessable", itemIds: [], turns: [], evidence: [] };
    const linked = linkedItems(o, items, caseFile.medical.pertinentNegatives);
    const comm = (o.evidence.comm ?? [])
      .map((id) => communication?.find((c) => c.id === id))
      .filter((c): c is CommunicationItem => c !== undefined && commScore(c) !== undefined);
    const scores = [...linked.map((i) => (i.status === "covered" ? 1 : 0)), ...comm.map((c) => commScore(c)!)];
    const covered = linked.filter((i) => i.status === "covered");
    const evidence: ScoreEvidence[] = [
      ...covered.map((i): ScoreEvidence => ({
        turn: i.turn ?? 0,
        ...(i.studentQuote ? { student: i.studentQuote } : {}),
        ...(i.patientQuote ? { patient: i.patientQuote } : {}),
        note: i.label,
      })),
      ...comm.filter((c) => (c.points ?? 0) > 0).flatMap((c) => c.evidence.slice(0, 2).map((e) => ({ ...e, note: e.note ? `${c.label}: ${e.note}` : c.label }))),
    ].sort((a, b) => a.turn - b.turn);
    const reasons = linked.filter((i) => i.status === "missed").map((i) => missReason(i, all, persona.ice, opts));
    return {
      ...head,
      status: statusOf(scores),
      itemIds: [...linked.map((i) => i.id), ...comm.map((c) => `comm:${c.id}`)],
      turns: [...new Set(covered.map((i) => i.turn).filter((t): t is number => t !== undefined))].sort((a, b) => a - b),
      evidence,
      ...(reasons.length > 0 ? { reasons } : {}),
    };
  });
}

/**
 * Objective coverage of one session for the eval (#140): met 1, partly 0.5, missed 0, over the assessable objectives.
 * @param results Results of `evaluateObjectives` (or `ScoreCard.objectives`).
 * @returns Counts and coverage (null when nothing is assessable).
 */
export function objectiveCoverage(results: readonly ObjectiveResult[]): ObjectiveCoverage {
  const count = (s: ObjectiveStatus): number => results.filter((r) => r.status === s).length;
  const met = count("met");
  const partly = count("partly");
  const missed = count("missed");
  const assessable = met + partly + missed;
  return { total: results.length, met, partly, missed, notAssessable: count("not_assessable"), coverage: assessable === 0 ? null : (met + 0.5 * partly) / assessable };
}

/** Objective counts of one session or summed over sessions (#140 eval metric). */
export interface ObjectiveCoverage {
  /** All objectives (assessable or not). */
  total: number;
  met: number;
  partly: number;
  missed: number;
  notAssessable: number;
  /** (met + 0.5 * partly) / (met + partly + missed), 0..1; null when no objective is assessable. */
  coverage: number | null;
}
