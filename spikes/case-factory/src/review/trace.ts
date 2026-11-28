/**
 * Objective -> fact -> checklist trace (#161, on top of #140 / D-CM56): for each learning objective, which facts, ICE
 * items and negatives it names and which checklist items they become for a persona. Flags objectives that trace to no
 * checklist item and key facts that no objective covers. Reuses the engine's own normalisation and linking, so the
 * trace shows exactly what the debrief will group.
 */
import type { MvpCaseFile, MvpPersona } from "@vip/shared";
import { linkedItems, normalizeObjectives } from "../../../../packages/engine/src/debrief/objectives.js";
import { deriveReferencePath } from "../../../../packages/engine/src/debrief/referencePath.js";

/** Trace of one objective for one persona. */
export interface ObjectiveTrace {
  id: string;
  text: string;
  kind: string;
  /** False for a plain-string objective (no evidence, never traced or scored). */
  structured: boolean;
  /** Evidence ids named by the objective. */
  facts: string[];
  ice: string[];
  negatives: string[];
  /** Checklist item ids the evidence becomes for this persona. */
  checklist: string[];
  /** Problems: unknown ids, evidence without a checklist item, nothing traced. */
  issues: string[];
}

/** Trace of one persona. */
export interface PersonaTrace {
  personaId: string;
  objectives: ObjectiveTrace[];
  /** Key facts that no structured objective names. */
  uncoveredKeyFacts: string[];
}

/**
 * Trace a case's objectives for one persona.
 * @param c Case file (validated).
 * @param p Persona.
 * @returns The trace.
 */
export function traceObjectives(c: MvpCaseFile, p: MvpPersona): PersonaTrace {
  const items = deriveReferencePath(c, p.id);
  const negativesList = c.medical.pertinentNegatives ?? [];
  const factIds = new Set<string>(c.medical.facts.map((f) => f.id));
  const iceIds = new Set<string>((p.ice ?? []).map((i) => i.id));
  const raw = c.medical.scenario.learningObjectives ?? [];
  const objectives = normalizeObjectives(c).map((o, n): ObjectiveTrace => {
    const structured = typeof raw[n] !== "string";
    const facts = [...(o.evidence.facts ?? [])] as string[];
    const ice = [...(o.evidence.ice ?? [])] as string[];
    const negatives = [...(o.evidence.negatives ?? [])];
    const linked = linkedItems(o, items, negativesList);
    const checklist = linked.map((i) => i.id);
    const issues: string[] = [];
    if (!structured) issues.push("plain-string objective: no evidence, not traced or scored");
    for (const f of facts) {
      if (!factIds.has(f)) issues.push(`unknown fact ${f}`);
      else if (!linked.some((i) => i.factId === f)) issues.push(`${f} has no checklist item for ${p.id} (not key and no lie)`);
    }
    for (const i of ice) {
      if (!iceIds.has(i)) issues.push(`${i} is not an ICE item of ${p.id}`);
      else if (!linked.some((x) => x.iceId === i)) issues.push(`${i} has no checklist item for ${p.id} (spontaneous)`);
    }
    for (const neg of negatives) if (!negativesList.includes(neg)) issues.push(`unknown negative "${neg}"`);
    if (structured && o.kind !== "reasoning" && checklist.length === 0 && !(o.evidence.comm ?? []).length) issues.push("traces to no checklist item");
    return { id: o.id, text: o.text, kind: o.kind, structured, facts, ice, negatives, checklist, issues };
  });
  const named = new Set(objectives.flatMap((o) => o.facts));
  const uncoveredKeyFacts = objectives.some((o) => o.structured)
    ? c.medical.facts.filter((f) => f.relevance === "key" && !named.has(f.id)).map((f) => f.id)
    : [];
  return { personaId: p.id, objectives, uncoveredKeyFacts };
}

/**
 * Render a trace as text lines.
 * @param t Trace.
 * @returns Lines (`objective -> facts -> checklist`, then issues).
 */
export function renderTrace(t: PersonaTrace): string[] {
  const lines = [`  ${t.personaId}:`];
  for (const o of t.objectives) {
    const ev = [...o.facts, ...o.ice, ...o.negatives.map((x) => `"${x}"`)];
    lines.push(`    ${o.id} [${o.kind}] "${o.text}" -> ${ev.length ? ev.join(", ") : "(no evidence)"} -> checklist: ${o.checklist.length ? o.checklist.join(", ") : "none"}`);
    for (const i of o.issues) lines.push(`      ! ${i}`);
  }
  if (t.uncoveredKeyFacts.length) lines.push(`    ! key facts no objective names: ${t.uncoveredKeyFacts.join(", ")}`);
  return lines;
}
