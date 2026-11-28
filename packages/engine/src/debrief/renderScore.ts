/** T-MN9 (#119): render a score card as compact markdown. No praise wording: it states evidence only. */
import type { ScoreCard, ScoreEvidence } from "./score.js";

/**
 * @param e One quoted exchange.
 * @returns One markdown bullet line.
 */
function evidenceLine(e: ScoreEvidence): string {
  const parts = [e.student !== undefined && e.student !== "" ? `you: "${e.student}"` : "", e.patient ? `patient: "${e.patient}"` : ""];
  return `  - turn ${e.turn}${e.note ? ` (${e.note})` : ""}: ${parts.filter(Boolean).join(" → ")}`;
}

/**
 * @param card The score card of one session.
 * @returns Markdown text.
 */
export function renderScoreMarkdown(card: ScoreCard): string {
  const out: string[] = [];
  if (!card.enough || !card.medical || !card.communication) {
    out.push(`**${card.message ?? "Not enough conversation to score."}**`, "", card.note);
    return out.join("\n");
  }
  out.push(`Medical history: ${card.medical.score}/100`);
  out.push(`Communication: ${card.communication.score === null ? "n/a" : `${card.communication.score}/100`}`);
  if (card.rapportEnd !== undefined) out.push(`How the patient felt about you (not scored): ${Math.round(card.rapportEnd * 100)}/100`);
  out.push("", card.note, "");
  out.push("## Medical history");
  if (card.medical.lieCaught) out.push(`- ${card.medical.lieCaught}`);
  const keys = card.medical.missed.filter((i) => i.kind === "key_fact");
  const rest = card.medical.missed.filter((i) => i.kind !== "key_fact");
  if (keys.length > 0) {
    out.push("Missed key facts:");
    for (const i of keys) out.push(`- ${i.label}${i.hint ? `. Next time: ${i.hint}` : ""}${i.note ? ` (${i.note})` : ""}`);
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
  out.push("", "## Communication");
  for (const i of card.communication.items) {
    out.push(`- ${i.label}: ${i.points === null ? "n/a (no emotional cue came up)" : `${i.points}/${i.max}`}`);
    for (const e of i.evidence) out.push(evidenceLine(e));
    if (i.tip) out.push(`  - Tip: ${i.tip}`);
  }
  return out.join("\n");
}
