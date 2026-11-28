/**
 * `explain` (#125 §3.3): plain-English account of every constraint result for (disease, row), for "why not?".
 */
import type { DiseaseModuleT } from "../disease/schema.js";
import { isRejected } from "./constraints.js";
import { evaluateModule } from "./module.js";
import type { ConstraintResult, ConstraintRow, PersonaFacts } from "./types.js";

/** Explanation of one (disease, row) combination. */
export interface Explanation { accepted: boolean; results: ConstraintResult[]; lines: string[] }

/**
 * Explain all constraint results of a module for a row.
 * @param m Disease module.
 * @param row Dataset row.
 * @param f Persona/case facts (omit to check only what the raw row allows).
 * @returns Verdict plus one line per result, e.g. "row 412: 17-year-old woman, ... person is 17 (hard) → rejected".
 */
export function explain(m: DiseaseModuleT, row: ConstraintRow, f: PersonaFacts = {}): Explanation {
  return explainResults(m.label, row, evaluateModule(m, row, f));
}

/**
 * Explain already evaluated results.
 * @param label Disease label for the closing line.
 * @param row Dataset row.
 * @param results Constraint results.
 * @returns Verdict plus one line per result.
 */
export function explainResults(label: string, row: ConstraintRow, results: ConstraintResult[]): Explanation {
  const who = `row ${row.index}: ${row.age}-year-old ${row.sex === "female" ? "woman" : "man"}`;
  const lines = results.map((r) => {
    const verdict = r.level === "weight" ? "weighted" : r.ok ? "ok" : r.level === "hard" ? "rejected" : "warning";
    return `${who}, ${r.reason} (${r.level}) → ${verdict}`;
  });
  const accepted = !isRejected(results);
  lines.push(`${who}: ${label} → ${accepted ? "accepted" : "rejected"}`);
  return { accepted, results, lines };
}
