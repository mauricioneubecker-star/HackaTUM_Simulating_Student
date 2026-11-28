/**
 * T-CM14 (#22): render a DebriefReport as markdown. Missed key facts come first; no overall grade (K13).
 */
import { CHECKLIST_KINDS } from "./types.js";
import type { ChecklistKind, DebriefItem, DebriefReport } from "./types.js";

const KIND_TITLES: Record<ChecklistKind, string> = {
  opening: "Opening",
  key_fact: "Key facts",
  fact: "Other facts",
  ice: "Ideas, concerns, expectations",
  pertinent_negative: "Pertinent negatives",
  lie_caught: "Untruths caught",
  closing: "Closing",
};

/**
 * @param item Evaluated item.
 * @returns Markdown lines for the item (checkbox, quotes, note or hint).
 */
function renderItem(item: DebriefItem): string[] {
  const box = item.status === "covered" ? "[x]" : "[ ]";
  const where = item.turn !== undefined ? ` (turn ${item.turn})` : "";
  const out = [`- ${box} ${item.label}${where}`];
  if (item.studentQuote) out.push(`  - You: "${item.studentQuote}"`);
  if (item.patientQuote) out.push(`  - Patient: "${item.patientQuote}"`);
  if (item.note) out.push(`  - Note: ${item.note}`);
  if (item.status === "missed" && item.hint) out.push(`  - Next time: ${item.hint}`);
  return out;
}

/**
 * Render the report.
 * @param report Report from `buildDebrief`.
 * @returns Markdown text ending in a newline.
 */
export function renderDebriefMarkdown(report: DebriefReport): string {
  const out: string[] = [
    `# Debrief: ${report.caseId} with ${report.personaName}`,
    "",
    `${report.studentTurns} student turns${report.sessionId ? `, session ${report.sessionId}` : ""}. ` +
      "This is feedback on what you covered, not a grade.",
    "",
    "## Missed key facts",
    "",
  ];
  if (report.missedKeyFacts.length === 0) out.push("None. All key facts were covered.");
  else for (const i of report.missedKeyFacts) out.push(...renderItem(i));
  out.push("", "## Coverage by kind", "", "| Kind | Covered | Weighted |", "|---|---|---|");
  for (const kind of CHECKLIST_KINDS) {
    const s = report.byKind[kind];
    if (s) out.push(`| ${KIND_TITLES[kind]} | ${s.covered}/${s.total} | ${Math.round(s.coverage * 100)}% |`);
  }
  out.push("", "## Checklist");
  for (const kind of CHECKLIST_KINDS) {
    const items = report.items.filter((i) => i.kind === kind);
    if (items.length === 0) continue;
    out.push("", `### ${KIND_TITLES[kind]}`, "");
    for (const i of items) out.push(...renderItem(i));
  }
  return `${out.join("\n")}\n`;
}
