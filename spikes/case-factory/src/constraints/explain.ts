/**
 * `explain` (#125 §3.3): plain-English account of every constraint result for (disease, row), for "why not?".
 */
import { evaluateConstraints, isRejected } from "./constraints.js";
import type { ConstraintResult, ConstraintRow, DiseaseModule, PersonaFacts } from "./types.js";

/** Explanation of one (disease, row) combination. */
export interface Explanation { accepted: boolean; results: ConstraintResult[]; lines: string[] }

/**
 * Explain all constraint results.
 * @param m Disease module.
 * @param row Dataset row.
 * @param f Persona/case facts.
 * @returns Verdict plus one line per result, e.g. "row 412: 23-year-old woman, angina module min age 40, person is 23 (hard) → rejected".
 */
export function explain(m: DiseaseModule, row: ConstraintRow, f: PersonaFacts = {}): Explanation {
  return explainResults(m.label, row, evaluateConstraints(m, row, f));
}

/**
 * Explain already evaluated results (lets callers add their own, e.g. module constraints of the registry schema).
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
