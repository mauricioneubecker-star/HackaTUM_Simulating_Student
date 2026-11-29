/** T-MN9 (#119): render a score card as compact markdown. No praise wording: it states evidence only. */
import type { ObjectiveResult } from "@vip/shared";
import { nextTimeSentence } from "./labels.js";
import type { ScoreCard, ScoreEvidence } from "./score.js";

/**
 * @param e One quoted exchange.
 * @returns One markdown bullet line.
 */
function evidenceLine(e: ScoreEvidence): string {
  const parts = [e.student !== undefined && e.student !== "" ? `you: "${e.student}"` : "", e.patient ? `patient: "${e.patient}"` : ""];
  return `  - turn ${e.turn}${e.note ? ` (${e.note})` : ""}: ${parts.filter(Boolean).join(" → ")}`;
}

/** Words per objective status (#140). */
export const OBJECTIVE_STATUS_TEXT: Readonly<Record<ObjectiveResult["status"], string>> = {
  met: "met",
  partly: "partly met",
  missed: "missed",
  not_assessable: "not checked automatically",
};

/** Words per miss reason (#140, CM's Q1 answer). */
export const MISS_REASON_TEXT: Readonly<Record<NonNullable<ObjectiveResult["reasons"]>[number]["reason"], string>> = {
  asked_not_released: "asked, not released",
  lie_not_caught: "lie not caught",
  not_asked: "not asked",
};

/**
 * #140: the learning objectives section of the card.
 * @param objectives The card's objectives.
 * @returns Markdown lines.
 */
function objectiveLines(objectives: readonly ObjectiveResult[]): string[] {
  const out = ["## Learning objectives"];
  for (const o of objectives) {
    out.push(`- ${o.text}: ${OBJECTIVE_STATUS_TEXT[o.status]}${o.turns.length ? ` (turns ${o.turns.join(", ")})` : ""}`);
    for (const r of o.reasons ?? []) out.push(`  - ${r.label}: ${MISS_REASON_TEXT[r.reason]}${r.detail ? `. ${r.detail}` : ""}`);
  }
  return out;
}

/**
 * @param card The score card of one session.
 * @returns Markdown text.
 */
export function renderScoreMarkdown(card: ScoreCard): string {
  const out: string[] = [];
  if (!card.medical) {
    out.push(`**${card.message ?? "Not enough conversation to score."}**`, "", card.note);
    return out.join("\n");
  }
  // #119: a checklist count and a verbal communication rating, no "out of 100".
  const all = [...card.medical.covered, ...card.medical.missed];
  const keyItems = all.filter((i) => i.kind === "key_fact");
  out.push(
    `History taking: ${card.medical.covered.length} of ${all.length} items (key facts ${keyItems.filter((i) => i.status === "covered").length} of ${keyItems.length})`,
  );
  const words: Record<string, string> = { solid: "Solid", mixed: "Mixed", needs_work: "Needs work" };
  const comm = card.communication;
  if (comm?.rating) out.push(`Communication: ${words[comm.rating]}${comm.summary ? `. ${comm.summary}` : ""}`);
  else out.push(`Communication: ${card.message ?? "not rated"}`);
  if (card.rapportEnd !== undefined) out.push(`How the patient felt about you (not scored): ${Math.round(card.rapportEnd * 100)}%`);
  out.push("", card.note, "");
  if (card.objectives) out.push(...objectiveLines(card.objectives), "");
  out.push("## Medical history");
  if (card.medical.lieCaught) out.push(`- ${card.medical.lieCaught}`);
  const keys = card.medical.missed.filter((i) => i.kind === "key_fact");
  const rest = card.medical.missed.filter((i) => i.kind !== "key_fact");
  if (keys.length > 0) {
    out.push("Missed key facts:");
    for (const i of keys) out.push(`- ${i.label}${i.hint ? `. ${nextTimeSentence(i.hint)}` : ""}${i.note ? ` (${i.note})` : ""}`);
  }
  if (rest.length > 0) {
    out.push("Also missed:");
    for (const i of rest) out.push(`- ${i.label}${i.note ? ` (${i.note})` : ""}`);
  }
  if (card.medical.covered.length > 0) {
    out.push("Covered:");
    for (const i of card.medical.covered) {
      out.push(`- ${i.label} (turn ${i.turn})${i.studentQuote ? `: "${i.studentQuote}"` : ""}`);
    }
  }
  if (!comm) return out.join("\n");
  out.push("", "## Communication");
  for (const i of comm.items) {
    out.push(`- ${i.label}: ${i.points === null ? "n/a (no emotional cue came up)" : `${i.points}/${i.max}`}`);
    for (const e of i.evidence) out.push(evidenceLine(e));
    if (i.tip) out.push(`  - Tip: ${i.tip}`);
  }
  return out.join("\n");
}
