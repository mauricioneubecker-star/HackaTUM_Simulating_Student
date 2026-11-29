/**
 * Guideline excerpts (#128): parse `guidelines/*.excerpts.md` into sections by id and pick the ones a disease module
 * cites, so the auditor can check the case against the guideline text and the lock can hash the file.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { collectCites } from "./disease/validate.js";

/**
 * Every excerpt id cited anywhere inside a module (reuses `collectCites`).
 * @param value Module (or any JSON value).
 * @returns Sorted unique ids such as `E04`.
 */
export function citedIds(value: unknown): string[] {
  return [...new Set(collectCites(value).map((c) => c.id))].sort();
}

/**
 * Split an excerpts file into its `## <id> <topic>` sections.
 * @param text File content.
 * @returns Map from id (e.g. `E04`) to the section text (heading line included).
 */
export function parseExcerpts(text: string): Map<string, string> {
  const out = new Map<string, string>();
  for (const part of text.split(/^(?=## )/m)) {
    const m = /^## (\S+)/.exec(part);
    if (m?.[1]) out.set(m[1], part.trim());
  }
  return out;
}

/**
 * Render the cited excerpts for a prompt (quote and gloss, no licence header).
 * @param text Excerpts file content.
 * @param ids Excerpt ids to include.
 * @returns Text with one section per id found, in id order; unknown ids are skipped.
 */
export function renderExcerpts(text: string, ids: readonly string[]): string {
  const all = parseExcerpts(text);
  return [...new Set(ids)].sort().flatMap((id) => (all.has(id) ? [all.get(id) as string] : [])).join("\n\n");
}

/**
 * Read the module's excerpt file (path relative to the spike folder, as in `source.excerptFile`).
 * @param spikeDir Spike root folder.
 * @param excerptFile Relative path from the module.
 * @returns File content.
 */
export function readExcerptFile(spikeDir: string, excerptFile: string): string {
  return readFileSync(join(spikeDir, excerptFile), "utf8");
}

/**
 * Ids of the "age scope" sections of an excerpts file (heading `## E07 Age scope ...`, D-CM102). They hold the medical basis
 * of a module's widened age band; they go into the auditor's age-scope note only, never into the plain excerpt list, so the
 * audit prompts of already cached cases stay byte-identical.
 * @param text Excerpts file content.
 * @returns Ids such as `E07`.
 */
export function ageScopeIds(text: string): string[] {
  return [...parseExcerpts(text)].filter(([, body]) => /^## \S+ Age scope\b/.test(body)).map(([id]) => id);
}
