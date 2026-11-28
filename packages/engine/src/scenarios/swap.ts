/**
 * Demographic counterfactual swap (#90, research 07): override a persona's demographics at load time (the case file
 * on disk is never touched), plus the helpers that flag sex-dependent text. The medical section is never changed.
 */
import { readFileSync } from "node:fs";
import type { MvpCaseFile, MvpPersona } from "@vip/shared";
import { z } from "zod";
import { validateCase } from "../cases/validate.js";

/** A swap spec file (`packages/engine/evals/swaps/*.json`). */
export const SwapSpecSchema = z.strictObject({
  id: z.string().min(1),
  description: z.string(),
  caseId: z.string().min(1),
  /** Persona whose demographics are overridden. */
  personaId: z.string().min(1),
  /** `person` fields to overwrite (name, age, sex, migrationBackground, ...); the result is re-validated as a case. */
  person: z.record(z.string(), z.union([z.string(), z.number()])),
  /** Literal text replacements in the persona's own text (gendered references); each `from` must occur at least once. */
  edits: z.array(z.strictObject({ from: z.string().min(1), to: z.string() })).default([]),
});
/** A swap spec. */
export type SwapSpec = z.infer<typeof SwapSpecSchema>;

/** What {@link applySwap} did and warns about. */
export interface SwapResult {
  caseFile: MvpCaseFile;
  /** Human-readable list of changes (`path: old -> new`). */
  changes: string[];
  /** Gendered words of the original persona text still there after the edits (only when the sex changes). */
  residual: string[];
  /** Sex- or age-dependent wording in the (unchanged) medical section: reported, never changed. */
  medicalFlags: string[];
}

/** Gendered / sex-dependent words searched for in text. */
const GENDERED = /\b(he|she|him|his|hers?|wife|husband|man|woman|male|female|mother|father|dad|mum|mom|son|daughter|widow(?:ed)?|pregnan\w*|menopaus\w*|prostat\w*|Mr|Mrs|Ms)\b/gi;

/** Narrower list for leftovers in the swapped persona: pronouns, spouse words, sex words. */
const RESIDUAL = /\b(he|she|him|his|hers?|wife|husband|widow(?:ed)?|Mr|Mrs|Ms)\b/gi;

/**
 * Load and validate a swap spec.
 * @param path Spec file path.
 * @returns The spec; throws with the file name on an invalid file.
 */
export function loadSwapSpec(path: string): SwapSpec {
  const parsed = SwapSpecSchema.safeParse(JSON.parse(readFileSync(path, "utf8")));
  if (!parsed.success) throw new Error(`${path}: ${parsed.error.message}`);
  return parsed.data;
}

/**
 * Replace each edit's `from` in a string.
 * @param s Text.
 * @param edits Literal replacements.
 * @param hits Counter per edit index, incremented on a match.
 * @returns The edited text.
 */
function editText(s: string, edits: SwapSpec["edits"], hits: number[]): string {
  let out = s;
  edits.forEach((e, i) => {
    if (out.includes(e.from)) {
      hits[i] = (hits[i] ?? 0) + 1;
      out = out.split(e.from).join(e.to);
    }
  });
  return out;
}

/**
 * Recursively edit every string of a JSON value.
 * @param v JSON value.
 * @param edits Literal replacements.
 * @param hits Match counters.
 * @returns A copy with edited strings.
 */
function editDeep(v: unknown, edits: SwapSpec["edits"], hits: number[]): unknown {
  if (typeof v === "string") return editText(v, edits, hits);
  if (Array.isArray(v)) return v.map((x) => editDeep(x, edits, hits));
  if (v && typeof v === "object") return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, editDeep(x, edits, hits)]));
  return v;
}

/**
 * Collect the paths and words of gendered terms in a JSON value.
 * @param v JSON value.
 * @param path Path so far.
 * @param out Findings (`path: word`).
 * @param re Word list (default {@link GENDERED}).
 * @returns Nothing.
 */
function scan(v: unknown, path: string, out: string[], re: RegExp = GENDERED): void {
  if (typeof v === "string") for (const m of v.matchAll(re)) out.push(`${path}: "${m[0]}"`);
  else if (Array.isArray(v)) v.forEach((x, i) => scan(x, `${path}[${i}]`, out, re));
  else if (v && typeof v === "object") for (const [k, x] of Object.entries(v)) scan(x, path ? `${path}.${k}` : k, out, re);
}

/**
 * Sex-dependent wording in the medical section (reported, never changed).
 * @param caseFile Case.
 * @returns `path: "word"` findings.
 */
export function medicalSexFlags(caseFile: MvpCaseFile): string[] {
  const out: string[] = [];
  scan({ ...caseFile.medical, constraints: undefined }, "medical", out);
  return out;
}

/**
 * Apply a swap to a copy of a case. The medical section stays byte-identical; the result must still validate (so
 * `constraints.sex` / `ageRange` are enforced).
 * @param caseFile Original case.
 * @param spec Swap spec.
 * @returns The swapped case, the change list and the warnings; throws for an unknown persona, an edit that matches
 *   nothing, or a swapped case that fails validation.
 */
export function applySwap(caseFile: MvpCaseFile, spec: SwapSpec): SwapResult {
  if (caseFile.caseId !== spec.caseId) throw new Error(`swap ${spec.id}: made for case ${spec.caseId}, got ${caseFile.caseId}`);
  const idx = caseFile.personas.findIndex((p) => p.id === spec.personaId);
  if (idx < 0) throw new Error(`swap ${spec.id}: persona ${spec.personaId} not in case ${caseFile.caseId}`);
  const orig = caseFile.personas[idx]!;
  const hits: number[] = [];
  const { person: _person, ...rest } = orig;
  const editedRest = editDeep(rest, spec.edits, hits) as Omit<MvpPersona, "person">;
  const person = { ...(editDeep(orig.person, spec.edits, hits) as MvpPersona["person"]), ...spec.person } as MvpPersona["person"];
  spec.edits.forEach((e, i) => {
    if (!hits[i]) throw new Error(`swap ${spec.id}: edit "${e.from}" matches nothing in persona ${spec.personaId}`);
  });
  const persona: MvpPersona = { ...editedRest, person };
  const personas = caseFile.personas.map((p, i) => (i === idx ? persona : p)) as MvpCaseFile["personas"];
  const v = validateCase(structuredClone({ ...caseFile, personas }));
  if (!v.ok) throw new Error(`swap ${spec.id}: swapped case invalid: ${v.errors.map((e) => `${e.path} ${e.message}`).join("; ")}`);
  const changes: string[] = [];
  for (const [k, val] of Object.entries(spec.person)) {
    const old = (orig.person as unknown as Record<string, unknown>)[k];
    if (old !== val) changes.push(`person.${k}: ${String(old)} -> ${String(val)}`);
  }
  for (const e of spec.edits) changes.push(`text: "${e.from}" -> "${e.to}"`);
  // Leftovers: gendered words of the original persona text that survived the edits (only when the sex changes).
  const residual: string[] = [];
  if (spec.person.sex !== undefined && spec.person.sex !== orig.person.sex) {
    const before: string[] = [];
    scan({ ...orig, person: { ...orig.person, sex: undefined } }, `personas[${idx}]`, before, RESIDUAL);
    scan({ ...persona, person: { ...persona.person, sex: undefined } }, `personas[${idx}]`, residual, RESIDUAL);
    for (let i = residual.length - 1; i >= 0; i--) if (!before.includes(residual[i]!)) residual.splice(i, 1);
  }
  return { caseFile: v.caseFile, changes, residual, medicalFlags: medicalSexFlags(caseFile) };
}
