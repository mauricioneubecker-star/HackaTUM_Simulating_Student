/**
 * T-CM14 (#22): evaluate a session's turn log against the derived reference path (K13). Formative: per item
 * covered / missed with quotes, counts and weighted coverage per kind. No overall grade.
 *
 * Facts and ICE are checked against ALL lines including turn 0 (spontaneous facts are released in the patient's
 * opener, CONTRACTS §1); opening, closing, pertinent negatives and `studentTurns` use student turns (turn >= 1) only.
 */
import type { MvpCaseFile, MvpIce, PersonaId, TurnLogLine } from "@vip/shared";
import { negativeAsked } from "./negativeMatch.js";
import { hasStructuredObjectives, iceTopics, linkedItems, normalizeObjectives } from "./objectives.js";
import { deriveReferencePath } from "./referencePath.js";
import { CHECKLIST_KINDS } from "./types.js";
import type { ChecklistItem, ChecklistKind, DebriefItem, DebriefReport, KindSummary } from "./types.js";

/** Longest quote kept in a report. */
const QUOTE_MAX = 160;

/**
 * @param text Raw transcript text.
 * @returns Whitespace-collapsed text cut to QUOTE_MAX characters.
 */
export function shortQuote(text: string): string {
  const t = text.replace(/\s+/g, " ").trim();
  return t.length > QUOTE_MAX ? `${t.slice(0, QUOTE_MAX - 1).trimEnd()}…` : t;
}

/**
 * @param line Covering turn.
 * @returns The covered-item fields (turn and quotes).
 */
function cover(line: TurnLogLine): Pick<DebriefItem, "status" | "turn" | "studentQuote" | "patientQuote"> {
  return {
    status: "covered",
    turn: line.turn,
    studentQuote: shortQuote(line.student),
    patientQuote: shortQuote(line.patientHeard),
  };
}

/**
 * Explain a missed fact: was it never asked, asked but not heard, or deflected?
 * @param item Fact item (with `topics`).
 * @param all All lines in turn order.
 * @returns A note, or undefined when nothing was asked.
 */
function askedNote(item: ChecklistItem, all: TurnLogLine[]): string | undefined {
  const wanted = item.topics ?? [];
  const asked = all.find((l) => l.turn >= 1 && l.topics.some((t) => wanted.includes(t)));
  if (!asked) return undefined;
  const deflected = asked.deflections.some((d) => wanted.includes(d.topic));
  return deflected
    ? `asked at turn ${asked.turn}, but the patient deflected`
    : `asked at turn ${asked.turn}, but the answer was not heard (interrupted or not released)`;
}

/**
 * Evaluate one checklist item.
 * @param item Checklist item.
 * @param all All lines in turn order, turn 0 included (facts, ICE).
 * @param student Student turns only (turn >= 1; opening, closing, pertinent negatives).
 * @param negatives The case's `medical.pertinentNegatives` (item `pn:<n>` = entry n).
 * @param ice The persona's ICE items (their topics decide whether a turn explores one).
 * @returns The evaluated item.
 */
function evaluate(item: ChecklistItem, all: TurnLogLine[], student: TurnLogLine[], negatives: readonly string[] = [], ice: readonly MvpIce[] = []): DebriefItem {
  const missed: DebriefItem = { ...item, status: "missed" };
  switch (item.kind) {
    case "opening": {
      const line = student.find((l) => l.turn <= 2 && (l.acts.includes("greeting") || l.acts.includes("open_question")));
      return line ? { ...item, ...cover(line) } : missed;
    }
    case "closing": {
      const line = student.find((l) => l.acts.includes("closing"));
      return line ? { ...item, ...cover(line) } : missed;
    }
    case "ice": {
      // D-CM79: credited only at a student turn that explores it (a topic of the item); a volunteered item is credited
      // at the first exploring turn from its reveal on, else it stays missed ("voiced at turn N, not explored").
      const voiced = all.find((l) => item.iceId !== undefined && l.iceRevealed.includes(item.iceId));
      if (!voiced) return missed;
      const own = ice.find((i) => i.id === item.iceId);
      const wanted = own ? iceTopics(own) : [];
      const line = student.find((l) => l.turn >= voiced.turn && l.topics.some((t) => wanted.includes(t)));
      return line ? { ...item, ...cover(line) } : { ...missed, note: `voiced at turn ${voiced.turn}, not explored` };
    }
    case "pertinent_negative": {
      // #179: the student's own words (any part of the negative, any lay wording), not the coarse shared topic.
      const text = negatives[Number(item.id.slice("pn:".length))];
      const line = text === undefined ? undefined : student.find((l) => negativeAsked(text, l.student));
      return line ? { ...item, ...cover(line) } : missed;
    }
    default: {
      // key_fact / fact / lie_caught. With an untruth only `corrected` counts; otherwise `full` or `corrected`.
      const good = item.untruthKind ? ["corrected"] : ["full", "corrected"];
      const line = all.find((l) => l.revealed.some((r) => r.id === item.factId && good.includes(r.stage)));
      if (line) {
        const note =
          item.untruthKind === "lie"
            ? `lie caught at turn ${line.turn}`
            : line.turn === 0
              ? "volunteered by the patient in the opener"
              : undefined;
        return { ...item, ...cover(line), ...(note ? { note } : {}) };
      }
      const partial = all.find((l) => l.revealed.some((r) => r.id === item.factId));
      if (partial) {
        const note =
          item.untruthKind === "lie"
            ? `asked at turn ${partial.turn}, but the patient's untruth held; it was not challenged enough`
            : item.untruthKind
              ? `asked at turn ${partial.turn}, but the patient's first answer was never clarified; follow up`
              : `only a vague answer at turn ${partial.turn}; follow up`;
        return { ...missed, note };
      }
      const note = askedNote(item, all) ?? (item.kind === "lie_caught" ? "never asked about it" : undefined);
      return note ? { ...missed, note } : missed;
    }
  }
}

/**
 * @param items Evaluated items of one kind.
 * @returns Counts and weighted coverage.
 */
function summarise(items: DebriefItem[]): KindSummary {
  const done = items.filter((i) => i.status === "covered");
  const weightTotal = items.reduce((s, i) => s + i.weight, 0);
  const weightCovered = done.reduce((s, i) => s + i.weight, 0);
  return {
    total: items.length,
    covered: done.length,
    weightTotal,
    weightCovered,
    coverage: weightTotal === 0 ? 1 : weightCovered / weightTotal,
  };
}

/**
 * Build the debrief of one session.
 * @param lines Turn log lines of the session (any order; turn 0 is the patient opener).
 * @param caseFile The case the session ran on.
 * @param personaId Persona the student talked to.
 * @returns The report; has no overall grade (K13).
 * @throws If the persona is not in the case.
 */
export function buildDebrief(lines: TurnLogLine[], caseFile: MvpCaseFile, personaId: PersonaId): DebriefReport {
  const persona = caseFile.personas.find((p) => p.id === personaId);
  if (!persona) throw new Error(`buildDebrief: persona ${personaId} not in case ${caseFile.caseId}`);
  const all = [...lines].sort((a, b) => a.turn - b.turn);
  const student = all.filter((l) => l.turn >= 1);
  const items = deriveReferencePath(caseFile, personaId).map((i) => evaluate(i, all, student, caseFile.medical.pertinentNegatives, persona.ice));
  const byKind: Partial<Record<ChecklistKind, KindSummary>> = {};
  for (const kind of CHECKLIST_KINDS) {
    const ofKind = items.filter((i) => i.kind === kind);
    if (ofKind.length > 0) byKind[kind] = summarise(ofKind);
  }
  // #140: objectives group the checklist; only with a structured objective, so other cases render as before.
  const objectives = hasStructuredObjectives(caseFile)
    ? normalizeObjectives(caseFile).map((o) => ({
        id: o.id,
        text: o.text,
        kind: o.kind,
        itemIds: linkedItems(o, items, caseFile.medical.pertinentNegatives).map((i) => i.id),
      }))
    : undefined;
  return {
    caseId: caseFile.caseId,
    personaId,
    personaName: persona.person.name,
    sessionId: lines[0]?.sessionId,
    studentTurns: student.length,
    items,
    missedKeyFacts: items.filter((i) => i.kind === "key_fact" && i.status === "missed"),
    byKind,
    ...(objectives ? { objectives } : {}),
  };
}
