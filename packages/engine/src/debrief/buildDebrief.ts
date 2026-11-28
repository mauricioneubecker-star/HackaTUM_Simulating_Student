/**
 * T-CM14 (#22): evaluate a session's turn log against the derived reference path (K13). Formative: per item
 * covered / missed with quotes, counts and weighted coverage per kind. No overall grade.
 */
import type { MvpCaseFile, PersonaId, TurnLogLine } from "@vip/shared";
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
 * Evaluate one checklist item.
 * @param item Checklist item.
 * @param lines Student turns in order (turn >= 1).
 * @returns The evaluated item.
 */
function evaluate(item: ChecklistItem, lines: TurnLogLine[]): DebriefItem {
  const missed: DebriefItem = { ...item, status: "missed" };
  switch (item.kind) {
    case "opening": {
      const line = lines.find((l) => l.turn <= 2 && (l.acts.includes("greeting") || l.acts.includes("open_question")));
      return line ? { ...item, ...cover(line) } : missed;
    }
    case "closing": {
      const line = lines.find((l) => l.acts.includes("closing"));
      return line ? { ...item, ...cover(line) } : missed;
    }
    case "ice": {
      const line = lines.find((l) => item.iceId !== undefined && l.iceRevealed.includes(item.iceId));
      return line ? { ...item, ...cover(line) } : missed;
    }
    case "pertinent_negative": {
      const line = lines.find((l) => item.topic !== undefined && (l.topics as string[]).includes(item.topic));
      return line ? { ...item, ...cover(line) } : missed;
    }
    case "lie_caught": {
      const line = lines.find((l) => l.revealed.some((r) => r.id === item.factId && r.stage === "corrected"));
      if (line) return { ...item, ...cover(line), note: `lie caught at turn ${line.turn}` };
      const heard = lines.find((l) => l.revealed.some((r) => r.id === item.factId && r.stage === "untruth"));
      return {
        ...missed,
        note: heard
          ? `asked at turn ${heard.turn}, but the patient's untruth held; it was never challenged enough`
          : "never asked about it",
      };
    }
    default: {
      // key_fact / fact: only a full (or corrected) answer counts; vague or untruth alone does not.
      const line = lines.find((l) => l.revealed.some((r) => r.id === item.factId && (r.stage === "full" || r.stage === "corrected")));
      if (line) return { ...item, ...cover(line) };
      const partial = lines.find((l) => l.revealed.some((r) => r.id === item.factId));
      return partial ? { ...missed, note: `only a vague or uncorrected answer at turn ${partial.turn}; follow up` } : missed;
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
 * @param lines Turn log lines of the session (any order; turn 0 is the patient opener and is ignored).
 * @param caseFile The case the session ran on.
 * @param personaId Persona the student talked to.
 * @returns The report; has no overall grade (K13).
 * @throws If the persona is not in the case.
 */
export function buildDebrief(lines: TurnLogLine[], caseFile: MvpCaseFile, personaId: PersonaId): DebriefReport {
  const persona = caseFile.personas.find((p) => p.id === personaId);
  if (!persona) throw new Error(`buildDebrief: persona ${personaId} not in case ${caseFile.caseId}`);
  const turns = lines.filter((l) => l.turn >= 1).sort((a, b) => a.turn - b.turn);
  const items = deriveReferencePath(caseFile, personaId).map((i) => evaluate(i, turns));
  const byKind: Partial<Record<ChecklistKind, KindSummary>> = {};
  for (const kind of CHECKLIST_KINDS) {
    const ofKind = items.filter((i) => i.kind === kind);
    if (ofKind.length > 0) byKind[kind] = summarise(ofKind);
  }
  return {
    caseId: caseFile.caseId,
    personaId,
    personaName: persona.person.name,
    sessionId: lines[0]?.sessionId,
    studentTurns: turns.length,
    items,
    missedKeyFacts: items.filter((i) => i.kind === "key_fact" && i.status === "missed"),
    byKind,
  };
}
