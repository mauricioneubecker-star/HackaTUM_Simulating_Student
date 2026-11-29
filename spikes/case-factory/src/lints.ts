/**
 * Case-level lints run by the writer on the assembled case file (last line of defence behind the stage checks):
 * B7 persona purity (no medical vocabulary in the persona's biography), B3 (no digits in LLM-written persona text) and
 * the lie-field form (#148, D-CM55: `doNotAdd` holds content items, `maintainStance` is no spoken line, a rapport gate
 * lies above `rapportStart`), ICE rapport gates above `rapportStart` (#163) and flat or over-cooperative patients
 * (#161, warnings only).
 */
import type { MvpCaseFile } from "@vip/shared";
import { purityLint } from "./persona/purity.js";
import { findNumber } from "./binding/guards.js";
import { lieGateProblems, metaDoNotAdd, spokenStance } from "./binding/lie.js";
import { FORMER_OCCUPATIONS, OCCUPATION_EN, stripInvisible } from "./persona/occupation.js";
import type { CaseLint } from "./writer.js";
import type { AuthoredPersonaInput } from "./persona/authored.js";
import type { AuditFinding } from "./types.js";
import { hasLie, isGatedFact, personaFacts } from "./review/difficulty.js";

/** Soft hyphen and zero-width characters (non-global: `.test` is stateless). */
const INVISIBLE_RE = /[\u00ad\u200b\u200c\u200d\u2060\ufeff]/;

/**
 * B7 factory: the persona's own text must be non-medical: biography, family, hobbies, speech style (if present on the persona or
 * person object) and the personality rules. The case file carries only biography and rules (family/hobbies are linted
 * earlier, on the whole enrichment object); the dataset's demographic fields (occupation etc.) are not linted, so a nurse
 * persona stays possible. Opener, mood, ICE and lie text are medical by design and are not covered here (B3 covers numbers).
 *
 * Keep-person cases (#208, D-CM93): the authored persona text is carried over verbatim from an AI-reviewed case, so a field
 * that is IDENTICAL to the authored persona's field is exempt (authored text may say "doctor" or "cough"). The exemption needs
 * the authored persona passed in (only the keep-person routes do that, dataset-row runs never), matches by persona id and by
 * exact text, so any LLM-written or changed text is still linted.
 * @param authored The authored persona the case was built from (keep-person only).
 * @returns The case lint.
 */
export function makePurityCaseLint(authored?: Pick<AuthoredPersonaInput, "persona">): CaseLint {
  return (c) => {
    const file = c as MvpCaseFile;
    return (file.personas ?? []).flatMap((p, i): AuditFinding[] => {
      const loose = p as unknown as Record<string, unknown> & { person?: Record<string, unknown> };
      const orig = authored && authored.persona.id === p.id ? authored.persona : undefined;
      const same = (a: unknown, b: unknown): boolean => orig !== undefined && JSON.stringify(a) === JSON.stringify(b);
      const biography = p.person?.biography ?? "";
      const own = {
        biography: same(biography, orig?.person?.biography) ? "" : biography,
        family: loose.family ?? loose.person?.family,
        hobbies: loose.hobbies ?? loose.person?.hobbies,
        speechStyle: loose.speechStyle ?? loose.person?.speechStyle,
        rules: same(p.personality?.rules, orig?.personality?.rules) ? undefined : p.personality?.rules,
      };
      return purityLint(own, `personas[${i}]`).map((f, n) => ({
        id: `B7-${i}-${n}`, source: "lint", severity: "error", path: f.field, message: f.reason,
      }));
    });
  };
}

/** B7 for dataset-row cases: no exemption. */
export const purityCaseLint: CaseLint = makePurityCaseLint();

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

/** English occupation values persona-enrich@3 writes (#149); they are not German dataset terms. */
const ENGLISH_OCCUPATIONS = new Set<string>(["retired", ...Object.values(OCCUPATION_EN), ...FORMER_OCCUPATIONS]);

/** German dataset placeholders that must not appear in English case text. */
const GERMAN_PLACEHOLDERS = ["Nicht zutreffend"];

/**
 * German dataset values and invisible characters (#149): the LLM-written English persona text must contain neither the
 * persona's German dataset terms (occupation, job position, industry), nor the placeholder "Nicht zutreffend", nor soft
 * hyphens / zero-width characters (they come from the dataset and survive copy-paste, e.g. "Waren\u00addisponent").
 * Also flags the dataset fields themselves when they carry the placeholder or an invisible character. Severity "warn" so the
 * committed cases of persona-enrich@2 (German occupation inside the biography) keep passing; persona-enrich@3 avoids them.
 * @param c Case file.
 * @returns Warning findings.
 */
export const germanLeakCaseLint: CaseLint = (c) => {
  const file = c as MvpCaseFile;
  const out: AuditFinding[] = [];
  (file.personas ?? []).forEach((p, i) => {
    const loose = p as unknown as Record<string, unknown> & { person?: Record<string, unknown> };
    const person = p.person as unknown as Record<string, unknown> | undefined;
    const terms = ["occupation", "jobPosition", "industry"]
      .map((k) => stripInvisible(String(person?.[k] ?? "")).trim())
      .filter((t) => t.length >= 4 && !GERMAN_PLACEHOLDERS.includes(t) && !ENGLISH_OCCUPATIONS.has(t));
    const texts: [string, unknown][] = [
      ["person.biography", p.person?.biography], ["family", loose.family ?? loose.person?.family], ["hobbies", loose.hobbies ?? loose.person?.hobbies],
      ["speechStyle", loose.speechStyle ?? loose.person?.speechStyle], ["opener", p.opener], ["mood", p.mood], ["innerMonologue", p.innerMonologue],
      ...(p.ice ?? []).map((x, n): [string, unknown] => [`ice[${n}].text`, x.text]),
      ...(p.endTriggers ?? []).map((x, n): [string, unknown] => [`endTriggers[${n}].exitLine`, x.exitLine]),
      ...(p.personality?.rules?.do ?? []).map((x, n): [string, unknown] => [`personality.rules.do[${n}]`, x]),
    ];
    for (const [path, value] of texts) {
      const text = Array.isArray(value) ? value.join(" ") : typeof value === "string" ? value : "";
      if (!text) continue;
      const full = `personas[${i}].${path}`;
      if (INVISIBLE_RE.test(text)) out.push({ id: "G-invisible", source: "lint", severity: "warn", path: full, message: "LLM-written text contains a soft hyphen or zero-width character" });
      const clean = stripInvisible(text).toLowerCase();
      for (const t of [...terms, ...GERMAN_PLACEHOLDERS]) {
        if (clean.includes(t.toLowerCase())) out.push({ id: "G-german", source: "lint", severity: "warn", path: full, message: `LLM-written English text contains the German dataset value "${t}"` });
      }
    }
    // Only `occupation` is shown to the LLM and the student as an English job; jobPosition / industry stay raw dataset
    // metadata (like maritalStatus), so a placeholder there is not a leak.
    for (const k of ["occupation"]) {
      const v = String(person?.[k] ?? "");
      if (INVISIBLE_RE.test(v)) out.push({ id: "G-invisible", source: "lint", severity: "warn", path: `personas[${i}].person.${k}`, message: `dataset value "${stripInvisible(v)}" contains a soft hyphen or zero-width character` });
      if (GERMAN_PLACEHOLDERS.includes(stripInvisible(v).trim())) out.push({ id: "G-german", source: "lint", severity: "warn", path: `personas[${i}].person.${k}`, message: `German placeholder "${v}" as a persona value` });
    }
  });
  return out;
};

/**
 * ICE rapport gates (#163): every `rapport>=x` in an ICE item's `unlock` must be above the persona's `rapportStart`,
 * else the gate is always open. Code maps the drafter's coarse gates relative to the start (`ice-gates@2`), so this
 * only fires on hand edits or a mapping bug. Hand-written cases pass.
 * @param c Case file.
 * @returns Error findings.
 */
export const iceGateCaseLint: CaseLint = (c) => {
  const file = c as MvpCaseFile;
  const out: AuditFinding[] = [];
  (file.personas ?? []).forEach((p, i) => {
    const rapportStart = p.personality?.behaviour?.rapportStart;
    if (rapportStart === undefined) return;
    (p.ice ?? []).forEach((item, n) => {
      for (const g of lieGateProblems(item.unlock ?? [], rapportStart)) {
        out.push({ id: "L-ice-gate", source: "lint", severity: "error", path: `personas[${i}].ice[${n}].unlock`, message: `rapport gate ${g} is not above rapportStart ${rapportStart}, so it is always open` });
      }
    });
  });
  return out;
};

/** rapportStart from which an open, honest patient counts as over-cooperative (#161). */
export const OVERCOOPERATIVE_RAPPORT = 0.6;

/**
 * Flat or over-cooperative patients (#161, research: LLM patients are too cooperative). Warnings only, never blocking:
 * - `L-flat-gates`: no gated fact (nothing vague first, rapport-gated, follow-up-gated or untrue);
 * - `L-flat-ice`: every ICE item is spontaneous (the student never has to ask for ideas, concerns, expectations);
 * - `L-overcooperative`: open disclosure, no lie and rapportStart >= {@link OVERCOOPERATIVE_RAPPORT};
 * - `L-flat-persona`: neutral style, average verbosity and open disclosure (nothing distinct to play).
 * @param c Case file.
 * @returns Warn findings.
 */
export const flatnessCaseLint: CaseLint = (c) => {
  const file = c as MvpCaseFile;
  if (!file.medical?.facts) return [];
  const out: AuditFinding[] = [];
  (file.personas ?? []).forEach((p, i) => {
    const warn = (id: string, message: string): void => { out.push({ id, source: "lint", severity: "warn", path: `personas[${i}]`, message }); };
    const facts = personaFacts(file, p);
    const b = p.personality?.behaviour;
    if (!facts.some(isGatedFact)) warn("L-flat-gates", `${p.id} has no gated fact (nothing vague first, rapport- or follow-up-gated, or untrue): every fact comes out on one direct question`);
    const ice = p.ice ?? [];
    if (ice.length && ice.every((x) => x.reveal === "spontaneous")) warn("L-flat-ice", `${p.id} volunteers every ICE item; the student never has to explore ideas, concerns and expectations`);
    if (b && b.disclosurePolicy === "open" && !hasLie(facts) && b.rapportStart >= OVERCOOPERATIVE_RAPPORT) {
      warn("L-overcooperative", `${p.id} is open, honest and starts at rapport ${b.rapportStart} (>= ${OVERCOOPERATIVE_RAPPORT}): likely over-cooperative`);
    }
    if (b && b.style === "neutral" && b.verbosity === "average" && b.disclosurePolicy === "open") warn("L-flat-persona", `${p.id} is neutral, average and open: little personality to play`);
  });
  return out;
};

/** Lints the CLI and the Case lab pass to the writer (errors block the write, warnings are reported). */
export const defaultLints: CaseLint[] = [purityCaseLint, numberCaseLint, lieFieldsCaseLint, germanLeakCaseLint, iceGateCaseLint, flatnessCaseLint];

/**
 * Lints for a run: the defaults, with the B7 persona-purity exemption for the verbatim authored persona text when the run
 * is a keep-person run (#208). Without `authored` this is exactly {@link defaultLints}.
 * @param authored The authored persona (keep-person runs only).
 * @returns The lints to pass to the writer.
 */
export function lintsFor(authored?: Pick<AuthoredPersonaInput, "persona">): CaseLint[] {
  return authored ? defaultLints.map((l) => (l === purityCaseLint ? makePurityCaseLint(authored) : l)) : defaultLints;
}
