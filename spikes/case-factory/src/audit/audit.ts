/**
 * Consistency auditor (#128): a SEPARATE call with its own prompt version (`case-audit@2`) and a configurable model
 * (default: the drafting model, e.g. gpt-5.4-mini). It checks medical consistency (lay statements are a subset of the
 * truth, plausible course, findings fit the module) and world consistency (job, family names, place, age) and returns
 * structured findings {severity, path, problem, fix}. `auditWithRepair` feeds error findings back to the drafter
 * (max 2 rounds).
 *
 * TODO (#128): the auditor should ideally be ANOTHER MODEL FAMILY than the drafter (independent errors); the model
 * is configurable (`--audit-model`) but only OpenAI models are wired in this spike.
 */
import { z } from "zod";
import { baseFacts } from "../assemble.js";
import type { Assembly } from "../assembly.js";
import { draftBinding } from "../binding/draft.js";
import { personaProfile, renderFacts } from "../binding/prompt.js";
import type { Msg } from "../llm.js";
import type { AuditFinding, Binding, DiseaseModule, PersonaDraft, StageContext } from "../types.js";

/** Version of the auditor prompt; part of the cache key and the lock. */
export const AUDIT_PROMPT_VERSION = "case-audit@2";

/** Strict output schema of the auditor. */
export const AuditSchema = z.object({
  findings: z.array(z.object({
    area: z.enum(["medical", "world"]),
    severity: z.enum(["error", "warn", "info"]),
    path: z.string(),
    problem: z.string(),
    fix: z.string(),
  })),
});
export type AuditOutput = z.infer<typeof AuditSchema>;

/** Thrown when error findings remain after the repair rounds. */
export class AuditFailedError extends Error {
  constructor(readonly findings: AuditFinding[]) {
    super(`consistency audit failed after repair rounds:\n${findings.map((f) => `  [${f.severity}] ${f.path ?? ""}: ${f.message}${f.suggestion ? ` (fix: ${f.suggestion})` : ""}`).join("\n")}`);
    this.name = "AuditFailedError";
  }
}

/**
 * Build the auditor messages.
 * @param a.disease Disease module.
 * @param a.persona Persona draft.
 * @param a.binding Binding to audit.
 * @param a.assembly Assembly data.
 * @param a.excerpts Cited guideline excerpts (rendered text) to check the facts against; may be empty.
 * @returns System and user message.
 */
export function buildAuditMessages(a: { disease: DiseaseModule; persona: PersonaDraft; binding: Binding; assembly: Assembly; excerpts?: string }): Msg[] {
  const facts = baseFacts(a.disease, a.assembly);
  const eff = facts.map(({ fact }) => {
    const o = a.binding.factOverrides[fact.id];
    return `- ${fact.id}: truth "${fact.truth}" -> patient says "${o?.lay ?? fact.lay}"${o?.vague ? ` (first vague: "${o.vague}")` : ""}${o?.untruth ? ` | LIE (intended, not an error): says "${o.untruth.kind === "lie" ? o.untruth.stated : ""}"` : ""}`;
  });
  const system = [
    `You are a strict consistency checker for a simulated-patient case (prompt ${AUDIT_PROMPT_VERSION}). You do not write the case; you only find problems.`,
    "Medical checks: (1) every lay statement is supported by the fact's truth (the patient says no more than the truth contains; intended lies are not errors); (2) the course of the complaint is plausible for the condition; (3) nothing contradicts the pertinent negatives; (4) the patient's own ideas and fears do not state a diagnosis in medical language; (5) the facts and the course fit the guideline excerpts given below (a history that contradicts the excerpts, e.g. a new or worsening pattern in a stable-disease case, is an error).",
    "World checks: job, family members and names, place, age and household in the opener, mood, ICE and wording match the persona profile and each other.",
    "Severity: error = must be fixed (contradiction, impossible, unsupported symptom); warn = questionable; info = note. Report only real problems; return an empty list if there are none.",
    "For each finding give the path (e.g. opener, ice[1].text, factOverrides.F-smoking.lay), the problem and a concrete fix without any numbers. Answer with one JSON object matching the schema.",
  ].join("\n");
  const user = [
    `Persona:\n${personaProfile(a.persona)}`,
    `Condition: ${a.disease.label}`,
    `Fact truths and what the patient says:\n${eff.join("\n")}`,
    `Facts (reference):\n${renderFacts(facts)}`,
    ...(a.excerpts ? [`Guideline excerpts cited by the module (check against these):\n${a.excerpts}`] : []),
    `Pertinent negatives (patient does NOT have): ${a.disease.pertinentNegatives.map((n) => n.text).join("; ")}`,
    `Opener: "${a.binding.opener}"\nMood: ${a.binding.mood}\nInner monologue: ${a.binding.innerMonologue}\nExit line: "${a.binding.exitLine}"`,
    `ICE:\n${a.binding.ice.map((i, n) => `- ice[${n}] ${i.type} (reveal ${i.reveal}): ${i.text}`).join("\n")}`,
  ].join("\n\n");
  return [{ role: "system", content: system }, { role: "user", content: user }];
}

/**
 * Run the auditor once.
 * @param ctx Stage context.
 * @param disease Disease module.
 * @param persona Persona draft.
 * @param binding Binding to audit.
 * @param assembly Assembly data.
 * @param excerpts Rendered cited guideline excerpts (default none).
 * @returns Findings (id `audit-<area>-<n>`).
 */
export async function auditOnce(ctx: StageContext, disease: DiseaseModule, persona: PersonaDraft, binding: Binding, assembly: Assembly, excerpts = ""): Promise<AuditFinding[]> {
  const model = ctx.auditModel ?? ctx.llm.model;
  const res = await ctx.llm.call({
    stage: "audit", promptVersion: AUDIT_PROMPT_VERSION, model, seed: ctx.seed, schemaName: "case_audit", schema: AuditSchema,
    messages: buildAuditMessages({ disease, persona, binding, assembly, excerpts }),
  });
  ctx.recordPrompt("audit", AUDIT_PROMPT_VERSION);
  ctx.recordModel("audit", model);
  return res.output.findings.map((f, i) => ({ id: `audit-${f.area}-${i + 1}`, source: "auditor" as const, severity: f.severity, path: f.path, message: f.problem, suggestion: f.fix }));
}

/**
 * Audit and repair: error findings go back to the drafter, up to `maxRounds` times.
 * @param ctx Stage context.
 * @param disease Disease module.
 * @param persona Persona draft.
 * @param binding First binding.
 * @param assembly Assembly data.
 * @param maxRounds Repair rounds (default 2).
 * @param excerpts Rendered cited guideline excerpts for the auditor (default none).
 * @returns Final binding (marked audited) and the non-error findings.
 * @throws AuditFailedError if errors remain after the last round.
 */
export async function auditWithRepair(ctx: StageContext, disease: DiseaseModule, persona: PersonaDraft, binding: Binding, assembly: Assembly, maxRounds = 2, excerpts = ""): Promise<{ binding: Binding; findings: AuditFinding[] }> {
  let current = binding;
  for (let round = 0; ; round++) {
    const findings = await auditOnce(ctx, disease, persona, current, assembly, excerpts);
    const errors = findings.filter((f) => f.severity === "error");
    if (errors.length === 0) {
      const model = ctx.auditModel ?? ctx.llm.model;
      const done: Binding = { ...current, review: { status: "audited", scope: "persona", auditor: { model, passed: true, issues: findings.map((f) => `${f.path ?? ""}: ${f.message}`) } } };
      return { binding: done, findings };
    }
    if (round >= maxRounds) throw new AuditFailedError(errors);
    current = await draftBinding(ctx, disease, persona, assembly, { binding: current, findings: errors });
  }
}
