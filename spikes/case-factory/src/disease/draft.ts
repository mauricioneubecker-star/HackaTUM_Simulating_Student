/**
 * Drafts a DiseaseModule from excerpts through an injected LLM function (fake in tests, cached real
 * client in the integrated factory). Enforces provenance fields in code, then validates.
 */
import { buildDiseaseDraftRequest } from "./prompt.js";
import { checkDiseaseModule, parseExcerptIds } from "./validate.js";
import type { DiseaseModuleT } from "./schema.js";

/** Injected LLM: receives the request and returns the raw JSON text of the answer. */
export type DraftLlm = (req: ReturnType<typeof buildDiseaseDraftRequest>) => Promise<string>;

/**
 * Draft and validate a disease module.
 * @param args.llm - LLM function (no network in tests).
 * @param args.model - Model name recorded in `drafter.model`.
 * @param args.diseaseId - Registry id.
 * @param args.diseaseLabel - Label for the prompt.
 * @param args.excerptsMarkdown - Excerpts file contents.
 * @returns The validated module, or the list of problems.
 */
export async function draftDiseaseModule(args: {
  llm: DraftLlm;
  model: string;
  diseaseId: string;
  diseaseLabel: string;
  excerptsMarkdown: string;
}): Promise<{ module: DiseaseModuleT; problems: [] } | { module: null; problems: string[] }> {
  const req = buildDiseaseDraftRequest(args);
  let raw: unknown;
  try {
    raw = JSON.parse(await args.llm(req));
  } catch (e) {
    return { module: null, problems: [`LLM output is not valid JSON: ${(e as Error).message}`] };
  }
  if (raw && typeof raw === "object") {
    // Provenance is decided by code, never by the model.
    Object.assign(raw, { llmDrafted: true, review: "unreviewed", drafter: { model: args.model, promptVersion: req.promptVersion } });
  }
  return checkDiseaseModule(raw, parseExcerptIds(args.excerptsMarkdown));
}
