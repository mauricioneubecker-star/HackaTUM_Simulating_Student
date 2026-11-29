/**
 * Checks on the final binding (the "constraints again after fusion" step, #221 task 2): the binding must belong to the
 * persona and disease of the run and may only word facts that exist. Pure; the demographic and timeline checks need
 * nothing from the binding and run before fusion.
 */
import type { Binding } from "../types.js";
import type { ConstraintResult } from "./types.js";

/** What the binding is checked against. */
export interface BindingContext {
  /** Id of the persona draft of this run. */
  personaId: string;
  /** Id of the disease module of this run. */
  diseaseId: string;
  /** Fact ids of the case (module symptoms plus the assembly's extra facts). */
  factIds: readonly string[];
}

/**
 * Constraint results for a final binding.
 * @param ctx Persona id, disease id and known fact ids of the run.
 * @param binding The binding after the audit's repair loop.
 * @returns Three hard results: persona id, disease id, fact ids of the overrides.
 */
export function bindingConstraints(ctx: BindingContext, binding: Binding): ConstraintResult[] {
  const unknown = Object.keys(binding.factOverrides).filter((id) => !ctx.factIds.includes(id));
  return [
    { id: "binding.persona", level: "hard", ok: binding.persona === ctx.personaId, reason: `binding is for ${binding.persona}, the run's persona is ${ctx.personaId}` },
    { id: "binding.disease", level: "hard", ok: binding.disease === ctx.diseaseId, reason: `binding is for ${binding.disease}, the run's disease is ${ctx.diseaseId}` },
    { id: "binding.fact-ids", level: "hard", ok: unknown.length === 0, reason: unknown.length ? `fact overrides for unknown facts: ${unknown.join(", ")}` : "every fact override names a fact of the case" },
  ];
}
