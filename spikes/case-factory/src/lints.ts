/**
 * Case-level lints run by the writer on the assembled case file (last line of defence behind the stage checks):
 * B7 persona purity (no medical vocabulary in the persona's biography) and B3 (no digits in LLM-written persona text).
 */
import type { MvpCaseFile } from "@vip/shared";
import { purityLint } from "./persona/purity.js";
import { findNumber } from "./binding/guards.js";
import type { CaseLint } from "./writer.js";
import type { AuditFinding } from "./types.js";

/**
 * B7: persona biography must be non-medical.
 * @param c Case file (unknown shape is tolerated).
 * @returns Error findings.
 */
export const purityCaseLint: CaseLint = (c) => {
  const file = c as MvpCaseFile;
  return (file.personas ?? []).flatMap((p, i): AuditFinding[] =>
    purityLint(p.person?.biography ?? "", `personas[${i}].person.biography`).map((f, n) => ({
      id: `B7-${i}-${n}`, source: "lint", severity: "error", path: f.field, message: f.reason,
    })));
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

/** Lints the CLI passes to the writer. */
export const defaultLints: CaseLint[] = [purityCaseLint, numberCaseLint];
