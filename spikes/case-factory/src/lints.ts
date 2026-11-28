/**
 * Case-level lints run by the writer on the assembled case file (last line of defence behind the stage checks):
 * B7 persona purity (no medical vocabulary in the persona's biography), B3 (no digits in LLM-written persona text) and
 * the lie-field form (#148, D-CM55: `doNotAdd` holds content items, `maintainStance` is no spoken line, a rapport gate
 * lies above `rapportStart`).
 */
import type { MvpCaseFile } from "@vip/shared";
import { purityLint } from "./persona/purity.js";
import { findNumber } from "./binding/guards.js";
import { lieGateProblems, metaDoNotAdd, spokenStance } from "./binding/lie.js";
import type { CaseLint } from "./writer.js";
import type { AuditFinding } from "./types.js";

/**
 * B7: the persona's own text must be non-medical: biography, family, hobbies, speech style (if present on the persona or
 * person object) and the personality rules. The case file carries only biography and rules (family/hobbies are linted
 * earlier, on the whole enrichment object); the dataset's demographic fields (occupation etc.) are not linted, so a nurse
 * persona stays possible. Opener, mood, ICE and lie text are medical by design and are not covered here (B3 covers numbers).
 * @param c Case file (unknown shape is tolerated).
 * @returns Error findings.
 */
export const purityCaseLint: CaseLint = (c) => {
  const file = c as MvpCaseFile;
  return (file.personas ?? []).flatMap((p, i): AuditFinding[] => {
    const loose = p as unknown as Record<string, unknown> & { person?: Record<string, unknown> };
    const own = {
      biography: p.person?.biography ?? "",
      family: loose.family ?? loose.person?.family,
      hobbies: loose.hobbies ?? loose.person?.hobbies,
      speechStyle: loose.speechStyle ?? loose.person?.speechStyle,
      rules: p.personality?.rules,
    };
    return purityLint(own, `personas[${i}]`).map((f, n) => ({
      id: `B7-${i}-${n}`, source: "lint", severity: "error", path: f.field, message: f.reason,
    }));
  });
};

/**
 * B3: LLM-written persona text (opener, mood, ICE, exit line, lie text) must not contain numbers.
 * @param c Case file.
 * @returns Error findings.
 */
export const numberCaseLint: CaseLint = (c) => {
  const file = c as MvpCaseFile;
  const out: AuditFinding[] = [];
  (file.personas ?? []).forEach((p, i) => {
    const texts: [string, string | undefined][] = [
      ["opener", p.opener], ["mood", p.mood], ["innerMonologue", p.innerMonologue],
      ...(p.ice ?? []).map((x, n): [string, string] => [`ice[${n}].text`, x.text]),
      ...(p.endTriggers ?? []).map((x, n): [string, string] => [`endTriggers[${n}].exitLine`, x.exitLine]),
      ...Object.entries(p.factOverrides ?? {}).flatMap(([id, o]): [string, string | undefined][] => [
        [`factOverrides.${id}.untruth.stated`, o?.untruth && "stated" in o.untruth ? o.untruth.stated : undefined],
      ]),
    ];
    for (const [path, text] of texts) {
      const hit = text ? findNumber(text) : undefined;
      if (hit) out.push({ id: "B3-number", source: "lint", severity: "error", path: `personas[${i}].${path}`, message: `LLM-written text contains the number "${hit}"` });
    }
  });
  return out;
};

/**
 * Lie-field form (#148, D-CM55) on every persona's lies: `doNotAdd` entries are content items, not meta rules such as
 * "digits" or "medical terms"; `maintainStance` is a behaviour description, not a spoken line; every `rapport>=x` in
 * `caughtWhen` is above the persona's `rapportStart` (else the gate is always open). Hand-written cases pass.
 * @param c Case file.
 * @returns Error findings.
 */
export const lieFieldsCaseLint: CaseLint = (c) => {
  const file = c as MvpCaseFile;
  const out: AuditFinding[] = [];
  (file.personas ?? []).forEach((p, i) => {
    const rapportStart = p.personality?.behaviour?.rapportStart;
    for (const [id, o] of Object.entries(p.factOverrides ?? {})) {
      const u = o?.untruth;
      if (!u || u.kind !== "lie") continue;
      const path = `personas[${i}].factOverrides.${id}.untruth`;
      (u.doNotAdd ?? []).forEach((entry, n) => {
        const why = metaDoNotAdd(entry);
        if (why) out.push({ id: "L-lie-doNotAdd", source: "lint", severity: "error", path: `${path}.doNotAdd[${n}]`, message: `doNotAdd must list details of the lie, ${why}` });
      });
      const spoken = u.maintainStance ? spokenStance(u.maintainStance) : undefined;
      if (spoken) out.push({ id: "L-lie-stance", source: "lint", severity: "error", path: `${path}.maintainStance`, message: `maintainStance ${spoken}` });
      if (rapportStart !== undefined) {
        for (const g of lieGateProblems(u.caughtWhen, rapportStart)) {
          out.push({ id: "L-lie-gate", source: "lint", severity: "error", path: `${path}.caughtWhen`, message: `rapport gate ${g} is not above rapportStart ${rapportStart}, so it is always open` });
        }
      }
    }
  });
  return out;
};

/** Lints the CLI passes to the writer. */
export const defaultLints: CaseLint[] = [purityCaseLint, numberCaseLint, lieFieldsCaseLint];
