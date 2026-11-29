/**
 * T-MN9 (#119, D-MN4): end-of-session score card from a session's turn log. Two separate scores, no combined grade.
 * Deterministic and evidence-only: missing evidence earns 0 points, never a free point. Judged from the transcript
 * words (the analyzer's acts, plus the text checks below: the analyzer rarely sets `greeting`, `summary`,
 * `reassurance` or `jargon`, which would turn those items into free points or into a zero the student did not earn),
 * not from the tone of voice. Reuses `buildDebrief` for the medical history score.
 */
import type { CommunicationItem, MedicalScore, MvpCaseFile, OrderLogLine, PersonaId, ScoreCard, ScoreEvidence, StudentAct, TurnLogLine } from "@vip/shared";
import { scoreEfficiency, scoreOrders } from "./ordersScore.js";
import { buildDebrief, shortQuote } from "./buildDebrief.js";
import { evaluateObjectives, hasStructuredObjectives } from "./objectives.js";
import type { DebriefItem } from "./types.js";
import { negativeAsked } from "./negativeMatch.js";
import { findAbbreviations, findJargon } from "../eval/lexicon.js";

/** Fewest scored student turns for a score card with numbers. */
export const MIN_TURNS = 5;

/** Note shown on every card. */
export const SCORE_NOTE = "Judged from the words in the transcript, not your tone of voice.";

/** Words in the patient's reply that mark an emotional cue. */
const EMOTION_RE = /\b(worried|worry|worrying|scared|afraid|frightened|nervous|anxious|upset|terrified)\b|can'?t stop thinking/i;

/** Greeting / introduction in the student's words ("Hi, I'm Alex, one of the medical students"). */
const GREETING_RE = /\b(hi|hello|hey|good (morning|afternoon|evening)|my name is|nice to meet you)\b/i;
/** "I'm Alex" (case-sensitive: a capitalised name after "I'm"). */
const INTRO_RE = /\b(I'?m|I am) [A-Z][a-z]+/;
/** Acknowledging a feeling or reassuring (in addition to the analyzer's `empathy_statement` / `reassurance`). */
const EMPATHY_RE =
  /\b(that (sounds|must be)|sounds (really |very |quite )?(worrying|scary|frightening|difficult|hard|stressful|tough)|i (can )?(understand|see) (that|why|how)|i'?m sorry (to hear|that|you)|understandabl[ey]|must (be|have been) (hard|difficult|scary|frightening|worrying)|we'?ll (find out|look into|take (good )?care|figure)|you'?re in the right place|you did the right thing)\b/i;
/** Summarising back to the patient. */
const SUMMARY_RE = /\b(to summari[sz]e|let me summari[sz]e|in summary|to recap|just to recap|let me (check|make sure) (that )?i('?ve)? (got|understood)|if i understand (you )?correctly)\b/i;
/**
 * Closing the conversation (#182): anchored to closing phrases, so "Thank you for being straight with me" in the middle
 * of the interview is not one. A text match counts only in the last {@link CLOSING_WINDOW} scored turns.
 */
const CLOSING_RE =
  /\b(thank(s| you) (very much|for (coming|your time|your help|talking|seeing me|today))|that'?s (all|everything)( for (now|today))?|anything else (you'?d like|to ask|i should)|any (other )?questions for me|take care|goodbye)\b/i;
/** Scored turns at the end of the session in which a closing phrase counts. */
const CLOSING_WINDOW = 3;

export type { CommunicationItem, MedicalScore, ScoreCard, ScoreEvidence } from "@vip/shared";

/**
 * @param points Points per item.
 * @returns round(100 * sum / (2 * applicable)), or null when no item applies.
 */
function communicationScore(points: (number | null)[]): number | null {
  const ok = points.filter((p): p is number => p !== null);
  if (ok.length === 0) return null;
  return Math.round((100 * ok.reduce((s, p) => s + p, 0)) / (2 * ok.length));
}

/** Lower-case item name for the summary sentence. */
const ITEM_PHRASE: Readonly<Record<CommunicationItem["id"], string>> = {
  opening: "the opening",
  question_style: "open questions",
  emotional_cues: "responding to the patient's feelings",
  lay_language: "lay language",
  structure: "the wrap-up (summary, closing)",
};

/**
 * @param list Phrases.
 * @returns "a", "a and b", "a, b and c".
 */
function joinList(list: string[]): string {
  return list.length <= 1 ? (list[0] ?? "") : `${list.slice(0, -1).join(", ")} and ${list.at(-1)}`;
}

/**
 * Short verbal verdict (#119: a number out of 100 says little about communication). Deterministic, from the points
 * only; plain wording, no praise words.
 * @param score Communication score or null.
 * @param items The items.
 * @returns rating + summary, or {} when no item applies.
 */
export function communicationVerdict(
  score: number | null,
  items: CommunicationItem[],
): { rating?: "solid" | "mixed" | "needs_work"; summary?: string } {
  if (score === null) return {};
  const rating = score >= 70 ? "solid" : score >= 40 ? "mixed" : "needs_work";
  const by = (p: number) => items.filter((i) => i.points === p).map((i) => ITEM_PHRASE[i.id]);
  const parts: string[] = [];
  if (by(2).length) parts.push(`Done: ${joinList(by(2))}.`);
  if (by(1).length) parts.push(`Partly: ${joinList(by(1))}.`);
  if (by(0).length) parts.push(`Missing: ${joinList(by(0))}.`);
  return { rating, summary: parts.join(" ") };
}

/**
 * @param l A turn line.
 * @returns Whether it is a scored student turn (turn >= 1, not `unclear`).
 */
function isScored(l: TurnLogLine): boolean {
  return l.turn >= 1 && !l.acts.includes("unclear");
}

/**
 * The medical-history items of the card: the debrief checklist without opening / closing, with every pertinent
 * negative re-checked against the student's own words (the debrief's topic mapping is coarse, see negativeMatch.ts).
 * Shared by the card's medical score and the objectives (#140), so both read the same items.
 * @param lines Turn log lines of one session.
 * @param caseFile The case the session ran on.
 * @param personaId Persona the student talked to.
 * @returns Evaluated items in checklist order.
 */
export function historyItems(lines: TurnLogLine[], caseFile: MvpCaseFile, personaId: PersonaId): DebriefItem[] {
  const turns = [...lines].sort((a, b) => a.turn - b.turn).filter(isScored);
  return buildDebrief(lines, caseFile, personaId)
    .items.filter((i) => i.kind !== "opening" && i.kind !== "closing")
    .map((i): DebriefItem => {
      if (i.kind !== "pertinent_negative") return i;
      const negative = caseFile.medical.pertinentNegatives[Number(i.id.slice("pn:".length))];
      const hit = negative === undefined ? undefined : turns.find((l) => negativeAsked(negative, l.student));
      const { turn: _t, studentQuote: _s, patientQuote: _p, note: _n, ...rest } = i;
      return hit
        ? { ...rest, status: "covered", turn: hit.turn, studentQuote: shortQuote(hit.student), patientQuote: shortQuote(hit.patientHeard) }
        : { ...rest, status: "missed" };
    });
}

/**
 * @param lines Turn log lines of one session.
 * @param caseFile The case the session ran on.
 * @param personaId Persona the student talked to.
 * @param orderLines The session's order log lines (#196: diagnostics points and efficiency); default none.
 * @returns The score card; both scores are null when there is not enough conversation.
 */
export function buildScoreCard(
  lines: TurnLogLine[],
  caseFile: MvpCaseFile,
  personaId: PersonaId,
  orderLines: readonly OrderLogLine[] = [],
): ScoreCard {
  const all = [...lines].sort((a, b) => a.turn - b.turn);
  const has = (l: TurnLogLine, a: StudentAct): boolean => l.acts.includes(a);
  const greets = (l: TurnLogLine): boolean => has(l, "greeting") || GREETING_RE.test(l.student) || INTRO_RE.test(l.student);
  const empathic = (l: TurnLogLine): boolean => has(l, "empathy_statement") || has(l, "reassurance") || EMPATHY_RE.test(l.student);
  const summarises = (l: TurnLogLine): boolean => has(l, "summary") || SUMMARY_RE.test(l.student);
  const jargonIn = (l: TurnLogLine): string[] => (has(l, "jargon") ? ["medical term"] : []).concat(findJargon(l.student), findAbbreviations(l.student));
  const turns = all.filter(isScored);
  const base = {
    caseId: caseFile.caseId,
    personaId,
    sessionId: lines[0]?.sessionId,
    scoredTurns: turns.length,
    note: SCORE_NOTE,
  };
  const last = all.at(-1);
  const rapportEnd = last ? { rapportEnd: last.rapport } : {};
  // Medical history: weighted coverage without opening / closing.
  const medItems = historyItems(lines, caseFile, personaId);
  // #196: the tests ordered (rated by the case, deduction for unnecessary ones) and how efficiently the student worked.
  const orders = scoreOrders(orderLines, caseFile);
  const efficiency = scoreEfficiency(turns, medItems, orders, new Set(orderLines.map((o) => o.turn)));
  const extras = { ...(orders ? { orders } : {}), efficiency };
  /**
   * #140: the learning objectives (only with a structured one, else the card is unchanged). They read the same items
   * and criteria as the two scores and change neither.
   * @param comm The communication items, or null when communication is not rated.
   * @returns `{objectives}` or `{}`.
   */
  const objectivesFor = (comm: CommunicationItem[] | null): Pick<ScoreCard, "objectives"> =>
    hasStructuredObjectives(caseFile) ? { objectives: evaluateObjectives(caseFile, personaId, medItems, all, comm) } : {};
  const total = medItems.reduce((s, i) => s + i.weight, 0);
  const got = medItems.filter((i) => i.status === "covered").reduce((s, i) => s + i.weight, 0);
  const missedKey = medItems.filter((i) => i.status === "missed" && i.kind === "key_fact");
  const covered = medItems.filter((i) => i.status === "covered");
  const lie = covered.find((i) => i.note?.startsWith("lie caught"));
  const medical: MedicalScore = {
    score: total === 0 ? 0 : Math.round((100 * got) / total),
    missed: [...missedKey, ...medItems.filter((i) => i.status === "missed" && i.kind !== "key_fact")],
    covered,
    ...(lie?.note ? { lieCaught: lie.note } : {}),
  };

  // Too short to rate the communication; the history checklist is still shown (it is evidence-only anyway).
  if (turns.length < MIN_TURNS) {
    return {
      ...base,
      enough: false,
      message: `Too short to rate the communication (${turns.length} of ${MIN_TURNS} questions).`,
      medical,
      communication: null,
      ...objectivesFor(null),
      ...extras,
      ...rapportEnd,
    };
  }

  const ev = (l: TurnLogLine, note?: string): ScoreEvidence => ({
    turn: l.turn,
    student: shortQuote(l.student),
    patient: shortQuote(l.patientHeard),
    ...(note ? { note } : {}),
  });

  // a. opening
  const greet = turns.find((l) => l.turn <= 2 && greets(l));
  const openQ = turns.find((l) => l.turn <= 3 && has(l, "open_question"));
  const opening: CommunicationItem = {
    id: "opening",
    label: "Opening",
    points: (greet ? 1 : 0) + (openQ ? 1 : 0),
    max: 2,
    evidence: [...(greet ? [ev(greet, "greeting")] : []), ...(openQ && openQ !== greet ? [ev(openQ, "open question")] : [])],
    ...(greet && openQ
      ? {}
      : { tip: `${greet ? "" : "Greet and introduce yourself in your first sentence. "}${openQ ? "" : "Start with an open question such as \"What brings you in today?\"."}`.trim() }),
  };

  // b. question style
  const open = turns.filter((l) => has(l, "open_question"));
  const closed = turns.filter((l) => has(l, "closed_question"));
  const multi = turns.filter((l) => has(l, "multi_question"));
  let style: number | null = null;
  let styleTip: string | undefined;
  if (open.length + closed.length > 0) {
    const ratio = open.length / (open.length + closed.length);
    style = ratio >= 0.3 ? 2 : ratio >= 0.15 ? 1 : 0;
    if (style < 2) styleTip = `Only ${open.length} of ${open.length + closed.length} questions were open. Ask more "tell me about..." questions.`;
    if (multi.length >= 3) {
      style = Math.max(0, style - 1);
      styleTip = `${styleTip ? `${styleTip} ` : ""}${multi.length} turns packed several questions into one (1 point off). Ask one question at a time.`;
    }
  }
  const questionStyle: CommunicationItem = {
    id: "question_style",
    label: "Question style",
    points: style,
    max: 2,
    // The web score card colours "several questions at once", "missed cue" and all lay_language notes red by these exact
    // strings (apps/web ScoreCardPanel NEGATIVE_NOTES, T-LM16 #211): rename there too.
    evidence: [...open.slice(0, 2).map((l) => ev(l, "open question")), ...multi.slice(0, 2).map((l) => ev(l, "several questions at once"))],
    ...(styleTip ? { tip: styleTip } : {}),
  };

  // c. emotional cues
  const iceConcerns = new Set(
    (caseFile.personas.find((p) => p.id === personaId)?.ice ?? []).filter((i) => i.type === "concern").map((i) => i.id),
  );
  const isCue = (l: TurnLogLine): boolean => EMOTION_RE.test(l.patientHeard) || l.iceRevealed.some((id) => iceConcerns.has(id));
  const missedCues: ScoreEvidence[] = [];
  const answeredCues: ScoreEvidence[] = [];
  all.forEach((l, i) => {
    const next = all[i + 1];
    if (!next || !isCue(l) || has(next, "unclear")) return;
    const quote: ScoreEvidence = { turn: l.turn, patient: shortQuote(l.patientHeard), student: shortQuote(next.student) };
    if (empathic(next)) answeredCues.push({ ...quote, note: "responded" });
    else missedCues.push({ ...quote, note: "missed cue" });
  });
  const cueTotal = missedCues.length + answeredCues.length;
  // Counted by responses, not by ratio: a worried persona voices fear in nearly every reply, and one acknowledgement
  // per worry is not expected. 2 = responded to two cues (or to the only one), 1 = to one, 0 = none (evidence-only).
  const answered = answeredCues.length;
  const cuePoints = cueTotal === 0 ? null : answered >= 2 || (cueTotal === 1 && answered === 1) ? 2 : answered === 1 ? 1 : 0;
  const cues: CommunicationItem = {
    id: "emotional_cues",
    label: "Responding to emotional cues",
    points: cuePoints,
    max: 2,
    evidence: [...missedCues, ...answeredCues],
    ...(missedCues[0]
      ? { tip: `At turn ${missedCues[0].turn} the patient said "${missedCues[0].patient}". Acknowledge the feeling first ("That sounds worrying") before the next question.` }
      : {}),
  };

  // d. lay language
  const jargon = turns.filter((l) => jargonIn(l).length > 0);
  const lay: CommunicationItem = {
    id: "lay_language",
    label: "Lay language",
    points: jargon.length === 0 ? 2 : jargon.length === 1 ? 1 : 0,
    max: 2,
    evidence: jargon.map((l) => ({ turn: l.turn, student: shortQuote(l.student), note: jargonIn(l).join(", ") })),
    ...(jargon.length > 0 ? { tip: "Use everyday words the patient would use, not medical terms." } : {}),
  };

  // e. structure
  const summary = turns.find(summarises);
  const lastScored = turns.slice(-CLOSING_WINDOW);
  const closing = turns.find((l) => has(l, "closing") || (lastScored.includes(l) && CLOSING_RE.test(l.student)));
  const structure: CommunicationItem = {
    id: "structure",
    label: "Structure",
    points: (summary ? 1 : 0) + (closing ? 1 : 0),
    max: 2,
    evidence: [...(summary ? [ev(summary, "summary")] : []), ...(closing ? [ev(closing, "closing")] : [])],
    ...(summary && closing
      ? {}
      : { tip: `${summary ? "" : "Summarise what you heard before you finish. "}${closing ? "" : "Close the conversation and thank the patient."}`.trim() }),
  };

  const items = [opening, questionStyle, cues, lay, structure];
  const commScore = communicationScore(items.map((i) => i.points));
  return {
    ...base,
    enough: true,
    medical,
    communication: { score: commScore, items, ...communicationVerdict(commScore, items) },
    ...objectivesFor(items),
    ...extras,
    ...rapportEnd,
  };
}
