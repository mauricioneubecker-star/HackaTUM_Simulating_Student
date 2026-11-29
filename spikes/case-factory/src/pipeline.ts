/**
 * Pipeline orchestration (#128): disease -> persona -> constraints -> fusion -> audit -> assemble -> write.
 * Stages are injected (`Stages`), the LLM client is cached, the writer validates.
 */
import { join } from "node:path";
import { CacheMissError, type CachedLlm } from "./llm.js";
import type { AuditFinding, AuditRound, Lock, Stages, StageContext, Verdict } from "./types.js";
import { sha256, writeCase, type CaseLint } from "./writer.js";

/** Inputs of one generate run. */
export interface GenerateOptions {
  disease: string;
  row: number;
  seed: number;
  llm: CachedLlm;
  stages: Stages;
  /** Output folder (default `<repoRoot>/cases/generated`). */
  outDir: string;
  lints?: CaseLint[];
  /** Model of the separate consistency auditor (default: same as `llm.model`). */
  auditModel?: string;
  /** Reasoning effort of the auditor (default "medium"). */
  auditReasoning?: "none" | "low" | "medium" | "high";
}

/**
 * Build a stage context that collects lock inputs and prompt versions.
 * @param o Run options.
 * @returns Context plus the collected data.
 */
export function makeContext(o: Pick<GenerateOptions, "disease" | "row" | "seed" | "llm" | "auditModel" | "auditReasoning">): {
  ctx: StageContext;
  inputs: Lock["inputs"];
  prompts: Record<string, string>;
  models: Record<string, string>;
  findings: AuditFinding[];
  auditRounds: AuditRound[];
  lie: () => Lock["lieDecision"];
} {
  const inputs: Lock["inputs"] = [];
  const prompts: Record<string, string> = {};
  const models: Record<string, string> = {};
  const findings: AuditFinding[] = [];
  const auditRounds: AuditRound[] = [];
  let lieDecision: Lock["lieDecision"];
  const ctx: StageContext = {
    disease: o.disease,
    row: o.row,
    seed: o.seed,
    llm: o.llm,
    ...(o.auditModel ? { auditModel: o.auditModel } : {}),
    ...(o.auditReasoning ? { auditReasoning: o.auditReasoning } : {}),
    recordAuditRound: (r) => {
      auditRounds.push(r);
    },
    recordModel: (stage, model) => {
      models[stage] = model;
    },
    recordFindings: (f) => {
      findings.push(...f);
    },
    recordInput: (id, content) => {
      // once per input and run (stages may ask for the same input several times; MN, #142)
      if (!inputs.some((i) => i.id === id)) inputs.push({ id, sha256: sha256(content) });
    },
    recordLie: (d) => {
      lieDecision = { rule: d.rule, p: Math.round(d.p * 100) / 100, ...(d.factId ? { factId: d.factId } : {}) };
    },
    recordPrompt: (stage, version) => {
      prompts[stage] = version;
    },
  };
  return { ctx, inputs, prompts, models, findings, auditRounds, lie: () => lieDecision };
}

/**
 * Run the whole pipeline and write the case.
 * @param o Options.
 * @returns Written paths and warnings.
 * @throws If a hard constraint fails, a stage is missing, or the writer refuses.
 */
export async function generate(o: GenerateOptions): Promise<ReturnType<typeof writeCase>> {
  const { ctx, inputs, prompts, models, findings, auditRounds, lie } = makeContext(o);
  const disease = await o.stages.disease(ctx);
  // Free pre-screen on the raw dataset row first: a row the module rejects never reaches the (paid) persona enrichment.
  const pre = await o.stages.prescreen?.(ctx, disease);
  if (pre && !pre.ok) throw new Error(`hard constraint failed:\n${renderVerdict(pre)}`);
  const persona = await o.stages.persona(ctx);
  const verdict = await o.stages.constraints(ctx, disease, persona);
  if (!verdict.ok) throw new Error(`hard constraint failed:\n${renderVerdict(verdict)}`);
  const drafted = await o.stages.fusion(ctx, disease, persona);
  const { binding } = await o.stages.audit(ctx, disease, persona, drafted);
  // Constraints run again on the final binding (the repair loops may have changed it); the real stage also checks the binding itself (#221).
  const after = await o.stages.constraints(ctx, disease, persona, binding);
  if (!after.ok) throw new Error(`hard constraint failed after fusion:\n${renderVerdict(after)}`);
  ctx.recordFindings(after.findings.filter((f) => !f.passed && f.severity !== "error"));
  const caseFile = await o.stages.assemble(ctx, disease, persona, binding);
  return writeCase(
    caseFile,
    {
      schema: "vip-case-lock/0.1",
      disease: o.disease,
      row: o.row,
      seed: o.seed,
      model: o.llm.model,
      promptVersions: prompts,
      ...(lie() ? { lieDecision: lie() } : {}),
      models: { ...models, default: o.llm.model },
      findings,
      auditRounds,
      inputs,
      cacheKeys: o.llm.keys(),
    },
    o.outDir,
    o.lints,
  );
}

/**
 * Render a verdict as readable lines (the `explain` output).
 * @param v Verdict.
 * @returns Text.
 */
export function renderVerdict(v: Verdict): string {
  return [v.ok ? "OK" : "REJECT", ...v.findings.map((f) => `  ${f.passed ? "pass" : f.severity === "error" ? "FAIL" : "warn"}  ${f.id}: ${f.message}${f.suggestion ? `\n        fix: ${f.suggestion}` : ""}`)].join("\n");
}

/**
 * Default output folder.
 * @param repoRoot Repo root.
 * @returns `<root>/cases/generated`.
 */
export const defaultOutDir = (repoRoot: string): string => join(repoRoot, "cases", "generated");

/**
 * `explain`: why a pairing is (not) possible. Free first: the module/timeline constraints that the raw dataset row alone
 * decides (`stages.prescreen`) run before any persona enrichment. The post-enrichment checks (job tenure, children, household
 * claims) need the enriched persona; if that is not cached (replay) or the pre-screen already rejects, they are skipped and
 * the output says so.
 * @param o Run options (without output folder and lints).
 * @returns The verdict (the post-enrichment one when available, else the pre-screen) and its text.
 */
export async function explain(o: Pick<GenerateOptions, "disease" | "row" | "seed" | "llm" | "stages" | "auditModel" | "auditReasoning">): Promise<{ verdict: Verdict; text: string; enriched: boolean }> {
  const { ctx } = makeContext(o);
  const disease = await o.stages.disease(ctx);
  let pre: Verdict | undefined;
  const parts: string[] = [];
  if (o.stages.prescreen) {
    pre = await o.stages.prescreen(ctx, disease);
    parts.push(`Checks on the dataset row (free, no LLM):\n${renderVerdict(pre)}`);
    if (!pre.ok) return { verdict: pre, text: parts.join("\n"), enriched: false };
  }
  try {
    const persona = await o.stages.persona(ctx);
    const verdict = await o.stages.constraints(ctx, disease, persona);
    parts.push(`Checks after persona enrichment:\n${renderVerdict(verdict)}`);
    return { verdict, text: parts.join("\n"), enriched: true };
  } catch (e) {
    if (!(e instanceof CacheMissError) || !pre) throw e;
    parts.push("Checks after persona enrichment (job tenure, children, household claims): needs persona enrichment (cached? no); run with --live (paid) to enrich first.");
    return { verdict: pre, text: parts.join("\n"), enriched: false };
  }
}
