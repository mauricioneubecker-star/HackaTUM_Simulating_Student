/**
 * Post-checks of an LLM binding draft (#128, #125 B3): numbers (ages, durations, labs, doses) must never come from the
 * LLM, so any digit or spelled-out number in LLM-written text is rejected, plus structural checks the schema cannot
 * express. Returns findings the repair loop feeds back to the drafter.
 */
import type { AuditFinding, DiseaseModule } from "../types.js";
import type { FactView } from "../assembly.js";
import type { BindingDraft } from "./schema.js";

/** Spelled-out numbers (English). "one" is left out on purpose ("no one", "someone"). */
const NUMBER_WORDS = /\b(two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety|hundred|thousand|dozen|half a|couple of|twice|several years|decades?)\b/i;

/**
 * Whether a text contains a number (digit or spelled out).
 * @param text Free text.
 * @returns The offending token, or undefined.
 */
export function findNumber(text: string): string | undefined {
  return /\d/.exec(text)?.[0] ?? NUMBER_WORDS.exec(text)?.[0];
}

/**
 * Collect all LLM-written strings of a draft with their paths.
 * @param d Draft.
 * @returns Path and text pairs.
 */
export function draftStrings(d: BindingDraft): { path: string; text: string }[] {
  const out: { path: string; text: string }[] = [
    { path: "opener", text: d.opener }, { path: "mood", text: d.mood },
    { path: "innerMonologue", text: d.innerMonologue }, { path: "exitLine", text: d.exitLine },
  ];
  d.ice.forEach((i, n) => out.push({ path: `ice[${n}].text`, text: i.text }));
  d.factOverrides.forEach((o, n) => {
    if (o.lay) out.push({ path: `factOverrides[${n}].lay`, text: o.lay });
    if (o.vague) out.push({ path: `factOverrides[${n}].vague`, text: o.vague });
  });
  if (d.lie) {
    out.push({ path: "lie.stated", text: d.lie.stated }, { path: "lie.onCaught", text: d.lie.onCaught });
  }
  return out;
}

/**
 * Check a binding draft.
 * @param d Draft.
 * @param facts Base facts of the case (to check what may be reworded).
 * @param _disease Disease module (reserved for module-specific checks).
 * @param lieFactId The fact code decided the patient lies about (#148), if any.
 * @returns Error findings (empty = the draft passes).
 */
export function checkBindingDraft(d: BindingDraft, facts: FactView[], _disease: DiseaseModule, lieFactId?: string): AuditFinding[] {
  const out: AuditFinding[] = [];
  const err = (id: string, path: string, message: string, suggestion?: string): void => {
    out.push({ id, source: "guard", severity: "error", path, message, ...(suggestion ? { suggestion } : {}) });
  };
  for (const s of draftStrings(d)) {
    const hit = findNumber(s.text);
    if (hit) err("G-number", s.path, `contains the number "${hit}"; numbers (ages, durations, amounts, doses) must not be written by you`, "rephrase without any number");
    if (!s.text.trim()) err("G-empty", s.path, "empty text");
  }
  const types = d.ice.map((i) => i.type).sort().join(",");
  if (types !== "concern,expectation,idea") err("G-ice", "ice", `need exactly one idea, one concern and one expectation, got: ${types || "none"}`);
  const byId = new Map(facts.map((f) => [f.fact.id as string, f]));
  const seen = new Set<string>();
  d.factOverrides.forEach((o, n) => {
    const path = `factOverrides[${n}]`;
    const f = byId.get(o.factId);
    if (!f) return err("G-fact", path, `unknown fact ${o.factId}`);
    if (seen.has(o.factId)) err("G-dup", path, `fact ${o.factId} overridden twice`);
    seen.add(o.factId);
    if (o.lay !== null && (f.fact.body || findNumber(f.fact.lay))) err("G-lay-locked", `${path}.lay`, `the wording of ${o.factId} is fixed (it carries numbers or a body-map label)`, "set lay to null");
    if (o.vague !== null && !f.fact.vague) err("G-vague", `${path}.vague`, `${o.factId} has no vague stage`, "set vague to null");
  });
  if (lieFactId !== undefined) {
    const f = byId.get(lieFactId);
    if (!d.lie) err("G-lie-missing", "lie", `the case rules give this patient a lie about ${lieFactId}; write lie.stated and lie.onCaught`);
    else if (f && d.lie.stated.trim().toLowerCase() === f.fact.lay.trim().toLowerCase()) err("G-lie-same", "lie.stated", "the lie equals the truthful wording");
  }
  return out;
}
