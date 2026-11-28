/**
 * Pipeline orchestration (#128): disease -> persona -> constraints -> fusion -> audit -> assemble -> write.
 * Stages are injected (`Stages`), the LLM client is cached, the writer validates.
 */
import { join } from "node:path";
import type { CachedLlm } from "./llm.js";
import type { AuditFinding, Lock, Stages, StageContext, Verdict } from "./types.js";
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
}

/**
 * Build a stage context that collects lock inputs and prompt versions.
 * @param o Run options.
 * @returns Context plus the collected data.
 */
export function makeContext(o: Pick<GenerateOptions, "disease" | "row" | "seed" | "llm" | "auditModel">): {
  ctx: StageContext;
  inputs: Lock["inputs"];
  prompts: Record<string, string>;
  models: Record<string, string>;
  findings: AuditFinding[];
} {
  const inputs: Lock["inputs"] = [];
  const prompts: Record<string, string> = {};
  const models: Record<string, string> = {};
  const findings: AuditFinding[] = [];
  const ctx: StageContext = {
    disease: o.disease,
    row: o.row,
    seed: o.seed,
    llm: o.llm,
    ...(o.auditModel ? { auditModel: o.auditModel } : {}),
    recordModel: (stage, model) => {
      models[stage] = model;
    },
    recordFindings: (f) => {
      findings.push(...f);
    },
    recordInput: (id, content) => {
      inputs.push({ id, sha256: sha256(content) });
    },
    recordPrompt: (stage, version) => {
      prompts[stage] = version;
    },
  };
  return { ctx, inputs, prompts, models, findings };
}

/**
 * Run the whole pipeline and write the case.
 * @param o Options.
 * @returns Written paths and warnings.
 * @throws If a hard constraint fails, a stage is missing, or the writer refuses.
 */
export async function generate(o: GenerateOptions): Promise<ReturnType<typeof writeCase>> {
  const { ctx, inputs, prompts, models, findings } = makeContext(o);
  const disease = await o.stages.disease(ctx);
  const persona = await o.stages.persona(ctx);
  const verdict = await o.stages.constraints(ctx, disease, persona);
  if (!verdict.ok) throw new Error(`hard constraint failed:\n${renderVerdict(verdict)}`);
  const drafted = await o.stages.fusion(ctx, disease, persona);
  const { binding } = await o.stages.audit(ctx, disease, persona, drafted);
  // Constraints run again on the final binding (the repair loops may have changed it).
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
      mode: o.llm.mode,
      promptVersions: prompts,
      models: { ...models, default: o.llm.model },
      findings,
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
 * `explain`: run the disease, persona and constraint stages and render why the pairing is (not) possible.
 * @param o Run options (without output folder and lints).
 * @returns The verdict and its text.
 */
export async function explain(o: Pick<GenerateOptions, "disease" | "row" | "seed" | "llm" | "stages" | "auditModel">): Promise<{ verdict: Verdict; text: string }> {
  const { ctx } = makeContext(o);
  const disease = await o.stages.disease(ctx);
  const persona = await o.stages.persona(ctx);
  const verdict = await o.stages.constraints(ctx, disease, persona);
  return { verdict, text: renderVerdict(verdict) };
}
