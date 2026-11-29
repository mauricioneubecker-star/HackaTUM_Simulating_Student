/**
 * T-CM14 (#22): render a DebriefReport as markdown. Missed key facts come first; no overall grade (K13). Since #140 the
 * checklist is grouped under the case's learning objectives when it has structured ones ("Other history" for the rest);
 * otherwise by kind, unchanged.
 */
import { nextTimeSentence } from "./labels.js";
import { CHECKLIST_KINDS } from "./types.js";
import type { ChecklistKind, DebriefItem, DebriefObjective, DebriefReport } from "./types.js";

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
  if (item.status === "missed" && item.hint) out.push(`  - ${nextTimeSentence(item.hint)}`);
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
  if (report.objectives) out.push(...renderByObjective(report, report.objectives));
  else {
    for (const kind of CHECKLIST_KINDS) {
      const items = report.items.filter((i) => i.kind === kind);
      if (items.length === 0) continue;
      out.push("", `### ${KIND_TITLES[kind]}`, "");
      for (const i of items) out.push(...renderItem(i));
    }
  }
  return `${out.join("\n")}\n`;
}

/**
 * #140: the checklist grouped under the learning objectives, the rest under "Other history" (by kind order). An item
 * linked to two objectives shows under both.
 * @param report Report from `buildDebrief`.
 * @param objectives Its objective groups.
 * @returns Markdown lines.
 */
function renderByObjective(report: DebriefReport, objectives: readonly DebriefObjective[]): string[] {
  const out: string[] = [];
  const byId = new Map(report.items.map((i) => [i.id, i]));
  const grouped = new Set<string>();
  for (const o of objectives) {
    const items = o.itemIds.map((id) => byId.get(id)).filter((i): i is DebriefItem => i !== undefined);
    const count = items.length > 0 ? ` (${items.filter((i) => i.status === "covered").length} of ${items.length} covered)` : "";
    out.push("", `### Objective: ${o.text}${count}`, "");
    if (items.length === 0) out.push(o.kind === "reasoning" ? "Clinical reasoning: not checked automatically." : "No checklist item for this objective in this session.");
    for (const i of items) {
      out.push(...renderItem(i));
      grouped.add(i.id);
    }
  }
  const rest = CHECKLIST_KINDS.flatMap((kind) => report.items.filter((i) => i.kind === kind && !grouped.has(i.id)));
  if (rest.length > 0) {
    out.push("", "### Other history", "");
    for (const i of rest) out.push(...renderItem(i));
  }
  return out;
}
