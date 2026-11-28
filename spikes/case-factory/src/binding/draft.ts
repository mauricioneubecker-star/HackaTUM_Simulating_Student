/**
 * Fusion/binding drafter (#128): one cached LLM call (strict schema) per attempt; guards reject numbers and structural
 * errors; the candidate is assembled and run through `validateCase` so schema/trigger errors also feed the repair loop.
 * The lie is decided by code before the call (`lie.ts`, #148, D-CM55); the drafter only words it.
 */
import type { Trigger } from "@vip/shared";
import { validateCase, formatIssue } from "../../../../packages/engine/src/cases/validate.js";
import { assembleCase, baseFacts, factIdOf } from "../assemble.js";
import type { Assembly } from "../assembly.js";
import type { AuditFinding, Binding, DiseaseModule, PersonaDraft, StageContext } from "../types.js";
import { checkBindingDraft } from "./guards.js";
import { DEFAULT_LIE_RULE, buildLie, decideLie, type LieCandidate, type LieDecision, type LieRuleVersion } from "./lie.js";
import { buildBindingMessages } from "./prompt.js";
import { BINDING_PROMPT_VERSION, ICE_GATES_VERSION, buildBindingSchema, iceRapportGate, type BindingDraft, type RapportGate } from "./schema.js";

/** Thrown when the drafter still fails the guards after its repair rounds. */
export class BindingRejectedError extends Error {
  constructor(readonly findings: AuditFinding[]) {
    super(`binding draft rejected after repair rounds:\n${findings.map((f) => `  ${f.id} ${f.path ?? ""}: ${f.message}`).join("\n")}`);
    this.name = "BindingRejectedError";
  }
}

/**
 * Gate triggers from the LLM's coarse choices (numbers are mapped here, by code; `ice-gates@2`: relative to
 * `rapportStart`, #163).
 * @param topics Topics that unlock (as `specific_question:` or `follow_up:`).
 * @param kind Trigger prefix.
 * @param empathy Whether empathy unlocks.
 * @param gate Coarse rapport gate.
 * @param rapportStart The persona's starting rapport.
 * @returns Triggers.
 */
export function gateTriggers(topics: readonly string[], kind: "specific_question" | "follow_up", empathy: boolean, gate: RapportGate, rapportStart: number): Trigger[] {
  const g = iceRapportGate(gate, rapportStart);
  return [
    ...topics.map((t) => `${kind}:${t}` as Trigger),
    ...(empathy ? (["empathy_statement"] as Trigger[]) : []),
    ...(g !== undefined ? ([`rapport>=${g}`] as Trigger[]) : []),
  ];
}

/**
 * Map an LLM draft to a code-owned binding. The lie comes from code's decision plus the draft's wording; caughtWhen,
 * maintainStance and doNotAdd are built in code (#148).
 * @param d Parsed draft.
 * @param persona Persona.
 * @param disease Disease module.
 * @param lie Code's lie decision.
 * @param model Drafting model (provenance).
 * @returns The binding.
 */
export function bindingFromDraft(d: BindingDraft, persona: PersonaDraft, disease: DiseaseModule, lie: LieDecision, model: string): Binding {
  const factOverrides: Binding["factOverrides"] = {};
  for (const o of d.factOverrides) {
    const entry: Binding["factOverrides"][string] = {};
    if (o.lay !== null) entry.lay = o.lay;
    if (o.vague !== null) entry.vague = o.vague;
    if (Object.keys(entry).length) factOverrides[o.factId] = entry;
  }
  if (lie.factId && d.lie) {
    factOverrides[lie.factId] = { ...factOverrides[lie.factId], untruth: buildLie(lie, d.lie, persona.personality.behaviour) };
  }
  return {
    persona: persona.id,
    disease: disease.id,
    quality: "llm_drafted",
    opener: d.opener,
    mood: d.mood,
    innerMonologue: d.innerMonologue,
    exitLine: d.exitLine,
    ice: d.ice.map((i) => {
      const unlock = gateTriggers(i.unlockTopics, "specific_question", i.unlockByEmpathy, i.rapportGate, persona.personality.behaviour.rapportStart);
      return { type: i.type, text: i.text, reveal: i.reveal, ...(unlock.length ? { unlock } : {}) };
    }),
    factOverrides,
    review: { status: "llm_drafted", scope: "persona", auditor: { model, passed: false } },
  };
}

/**
 * Code's lie decision for a pairing: from the persona's OCEAN and behaviour and the (seed, row) stream, over the case's
 * lie-eligible facts. Never reads demographics.
 * @param persona Persona draft (only `personality` and `rowIndex` are read).
 * @param candidates Lie-eligible facts.
 * @param seed Base seed.
 * @param rule Lie-rule version (default {@link DEFAULT_LIE_RULE}, #163).
 * @returns The decision.
 */
export function lieDecisionFor(persona: Pick<PersonaDraft, "personality" | "rowIndex">, candidates: readonly LieCandidate[], seed: number, rule: LieRuleVersion = DEFAULT_LIE_RULE): LieDecision {
  const ocean = persona.personality.ocean ?? { A: 50 };
  return decideLie({ ocean, behaviour: persona.personality.behaviour, seed, row: persona.rowIndex, candidates, rule });
}

/**
 * Draft (or redraft) the binding for one persona x disease pairing.
 * @param ctx Stage context (cached LLM, lock recording).
 * @param disease Disease module.
 * @param persona Persona draft.
 * @param assembly Assembly data.
 * @param prior Previous binding plus findings to fix (audit repair round), if any.
 * @param maxGuardRepairs Extra attempts after a guard failure (default 2).
 * @param lieRule Lie-rule version (default {@link DEFAULT_LIE_RULE}, #163).
 * @returns A binding that passed the guards and assembles into a valid case.
 * @throws BindingRejectedError after the repair rounds.
 */
export async function draftBinding(
  ctx: StageContext,
  disease: DiseaseModule,
  persona: PersonaDraft,
  assembly: Assembly,
  prior?: { binding: Binding; findings: AuditFinding[] },
  maxGuardRepairs = 2,
  lieRule: LieRuleVersion = DEFAULT_LIE_RULE,
): Promise<Binding> {
  const facts = baseFacts(disease, assembly);
  const overridable = facts.filter((f) => !f.fact.body).map((f) => f.fact.id as string);
  const candidates = facts.filter((f) => f.lieTopic).map((f) => ({ factId: f.fact.id as string, topic: f.lieTopic as string }));
  const lie = lieDecisionFor(persona, candidates, ctx.seed, lieRule);
  ctx.recordPrompt("lie-rule", lie.rule);
  ctx.recordPrompt("ice-gates", ICE_GATES_VERSION);
  ctx.recordLie?.({ rule: lie.rule, p: lie.p, ...(lie.factId ? { factId: lie.factId } : {}) });
  const schema = buildBindingSchema({ overridableFactIds: overridable, lie: lie.factId !== undefined });
  let current = prior;
  let last: AuditFinding[] = [];
  for (let attempt = 0; attempt <= maxGuardRepairs; attempt++) {
    const messages = buildBindingMessages({ disease, persona, facts, chiefComplaint: assembly.scenario.chiefComplaint, lie, ...(current ? { prior: current } : {}) });
    const res = await ctx.llm.call({ stage: "binding", promptVersion: BINDING_PROMPT_VERSION, messages, schema, schemaName: "binding_draft", seed: ctx.seed });
    ctx.recordPrompt("binding", BINDING_PROMPT_VERSION);
    ctx.recordModel("binding", ctx.llm.model);
    const draft = res.output as BindingDraft;
    last = checkBindingDraft(draft, facts, disease, lie.factId);
    const binding = bindingFromDraft(draft, persona, disease, lie, ctx.llm.model);
    if (last.length === 0) {
      const candidate = validateCase(assembleCase({ disease, persona, binding, assembly, row: ctx.row, seed: ctx.seed }));
      if (candidate.ok) return binding;
      last = candidate.errors.filter((e) => e.path.startsWith("personas")).map((e, i) => ({ id: `G-case-${i}`, source: "guard" as const, severity: "error" as const, path: e.path, message: formatIssue(e) }));
      if (last.length === 0) return binding; // errors outside the persona are not the drafter's to fix; the writer reports them
    }
    current = { binding, findings: last };
  }
  throw new BindingRejectedError(last);
}

export { factIdOf };
