/**
 * Semantic checks for a DiseaseModule beyond the zod shape: cited excerpt ids must exist, and numbers
 * may only appear in the allowed numeric fields (spike #128, guardrail "numbers never from the LLM").
 */
import { ALLOWED_NUMBER_PATHS, DIGIT_EXEMPT_KEYS, DiseaseModule, type DiseaseModuleT } from "./schema.js";

/**
 * Extract excerpt ids (`E01`...) from an excerpts markdown file (headings `## E01 topic`).
 * @param markdown - Contents of a `*.excerpts.md` file.
 * @returns The ids in file order.
 */
export function parseExcerptIds(markdown: string): string[] {
  return [...markdown.matchAll(/^## (E\d{2})\b/gm)].map((m) => m[1] as string);
}

/**
 * Collect every `cites` entry in a module, with the path of the owning item.
 * @param value - Any JSON value (the module).
 * @param path - Current path (internal).
 * @returns List of `{path, id}` pairs.
 */
export function collectCites(value: unknown, path = ""): { path: string; id: string }[] {
  const out: { path: string; id: string }[] = [];
  if (Array.isArray(value)) {
    value.forEach((v, i) => out.push(...collectCites(v, `${path}[${i}]`)));
  } else if (value && typeof value === "object") {
    for (const [k, v] of Object.entries(value)) {
      if (k === "cites" && Array.isArray(v)) v.forEach((id) => out.push({ path, id: String(id) }));
      else out.push(...collectCites(v, path ? `${path}.${k}` : k));
    }
  }
  return out;
}

/**
 * List cited excerpt ids that do not exist.
 * @param mod - The module.
 * @param knownIds - Ids present in the excerpt file.
 * @returns Human-readable problems (empty when fine).
 */
export function findBadCites(mod: DiseaseModuleT, knownIds: readonly string[]): string[] {
  const known = new Set(knownIds);
  return collectCites(mod)
    .filter((c) => !known.has(c.id))
    .map((c) => `${c.path}: cites unknown excerpt ${c.id}`);
}

/**
 * Find numbers outside the allowed numeric fields, and digits inside clinical free text.
 * @param value - Any JSON value (the module).
 * @param path - Current path with `[i]` indices (internal).
 * @param exempt - True while inside a digit-exempt key (internal).
 * @returns Problems (empty when fine).
 */
export function findNumberViolations(value: unknown, path = "", exempt = false): string[] {
  if (typeof value === "number") {
    const norm = path.replace(/\[\d+\]/g, ".*");
    return ALLOWED_NUMBER_PATHS.includes(norm) ? [] : [`${path}: number not allowed here`];
  }
  if (typeof value === "string") {
    return !exempt && /\d/.test(value) ? [`${path}: digits in free text ("${value}")`] : [];
  }
  const out: string[] = [];
  if (Array.isArray(value)) {
    value.forEach((v, i) => out.push(...findNumberViolations(v, `${path}[${i}]`, exempt)));
  } else if (value && typeof value === "object") {
    for (const [k, v] of Object.entries(value)) {
      out.push(...findNumberViolations(v, path ? `${path}.${k}` : k, exempt || DIGIT_EXEMPT_KEYS.includes(k)));
    }
  }
  return out;
}

/**
 * Full check: zod shape, citations, numbers.
 * @param raw - Parsed JSON.
 * @param knownIds - Excerpt ids available.
 * @returns `{module}` when valid, else `{problems}`.
 */
export function checkDiseaseModule(
  raw: unknown,
  knownIds: readonly string[],
): { module: DiseaseModuleT; problems: [] } | { module: null; problems: string[] } {
  const parsed = DiseaseModule.safeParse(raw);
  if (!parsed.success) {
    return { module: null, problems: parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`) };
  }
  const problems = [...findBadCites(parsed.data, knownIds), ...findNumberViolations(parsed.data)];
  return problems.length ? { module: null, problems } : { module: parsed.data, problems: [] };
}
