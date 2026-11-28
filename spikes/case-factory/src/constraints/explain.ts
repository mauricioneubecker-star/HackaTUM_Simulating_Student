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
  const results = evaluateConstraints(m, row, f);
  const who = `row ${row.index}: ${row.age}-year-old ${row.sex === "female" ? "woman" : "man"}`;
  const lines = results.map((r) => {
    const verdict = r.level === "weight" ? "weighted" : r.ok ? "ok" : r.level === "hard" ? "rejected" : "warning";
    return `${who}, ${r.reason} (${r.level}) → ${verdict}`;
  });
  const accepted = !isRejected(results);
  lines.push(`${who}: ${m.label} → ${accepted ? "accepted" : "rejected"}`);
  return { accepted, results, lines };
}
