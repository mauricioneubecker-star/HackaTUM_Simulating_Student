/**
 * Versioned prompt of the fusion/binding drafter (`binding-draft@1`). Bump {@link BINDING_PROMPT_VERSION} on any change
 * of the text (it is part of the cache key). The drafter sees the persona and the disease facts and writes only the
 * persona-specific lay wording; it never decides medical facts or numbers.
 */
import { demographicsLine } from "../../../../packages/engine/src/brain/demographics.js";
import type { FactView } from "../assembly.js";
import type { AuditFinding, Binding, DiseaseModule, PersonaDraft } from "../types.js";
import type { Msg } from "../llm.js";
import { BINDING_PROMPT_VERSION } from "./schema.js";

/**
 * Compact English profile of a persona for prompts (shared by drafter and auditor).
 * @param p Persona draft.
 * @returns Multi-line text.
 */
export function personaProfile(p: PersonaDraft): string {
  const b = p.personality.behaviour;
  const o = p.personality.ocean;
  return [
    `Name: ${p.person.name}; ${p.person.age}-year-old ${p.person.sex}; occupation (German dataset value): "${p.person.occupation ?? "n/a"}".`,
    demographicsLine(p.person) ?? "",
    `Biography: ${p.person.biography}`,
    `Family: ${p.family}`,
    `Hobbies: ${p.hobbies.join(", ")}`,
    `Speech style: ${p.speechStyle}`,
    `Behaviour: style ${b.style}, verbosity ${b.verbosity}, disclosure policy ${b.disclosurePolicy}.`,
    o ? `Big Five T-scores (50 = average): O${o.O} C${o.C} E${o.E} A${o.A} N${o.N}.` : "",
  ].filter(Boolean).join("\n");
}

/**
 * Render facts for a prompt.
 * @param facts Base facts.
 * @returns One line per fact.
 */
export function renderFacts(facts: FactView[]): string {
  return facts.map(({ fact, lieTopic }) => {
    const flags = [fact.body ? "wording fixed" : "", lieTopic ? "lie allowed" : "", fact.vague ? `vague stage: "${fact.vague}"` : ""].filter(Boolean).join("; ");
    return `- ${fact.id} [${fact.relevance}, reveal ${fact.reveal}] truth: ${fact.truth} | default lay wording: "${fact.lay}"${flags ? ` | ${flags}` : ""}`;
  }).join("\n");
}

/**
 * Build the drafter messages.
 * @param a.disease Disease module.
 * @param a.persona Persona draft.
 * @param a.facts Base facts of the case.
 * @param a.chiefComplaint Chief complaint in plain words.
 * @param a.prior Previous binding and the findings to fix (repair round), if any.
 * @returns System and user message.
 */
export function buildBindingMessages(a: { disease: DiseaseModule; persona: PersonaDraft; facts: FactView[]; chiefComplaint: string; prior?: { binding: Binding; findings: AuditFinding[] } }): Msg[] {
  const system = [
    `You write the persona-specific lines of a simulated patient for a medical-education role-play (prompt ${BINDING_PROMPT_VERSION}). Write in English, in the patient's own plain voice.`,
    "You do NOT decide medical facts. The facts and their truth are fixed; you only choose how THIS person words them, how they open, what they think, fear and expect (ICE), and whether they hide something.",
    "Hard rules:",
    "- The patient never uses medical terms and never names a diagnosis.",
    "- Never write any number: no digits and no spelled-out numbers (ages, durations, counts, amounts, doses). Say it without numbers or leave the wording unchanged (null).",
    "- Everything must fit the person: age, job, family, place, speech style and behaviour. Use only names and relatives that appear in the profile.",
    "- A lay wording may only say what the fact's truth supports; do not add symptoms, causes or history.",
    "- ICE: exactly one idea, one concern and one expectation. `reveal` says when it comes out; use unlockTopics / unlockByEmpathy / rapportGate for gates (rapportGate none = no rapport gate).",
    "- factOverrides: only for facts that benefit from this person's own wording; set lay or vague to null when unchanged. Facts marked 'wording fixed' or carrying numbers keep lay = null.",
    "- lie: at most one, only on a fact marked 'lie allowed', only if the behaviour (minimising, guarded, concealing, embarrassed) makes it plausible; otherwise null. `stated` is the false claim the patient makes (no numbers); the lie is resolved by a follow-up question, optionally by empathy and a rapport gate.",
    "Answer with one JSON object matching the schema.",
  ].join("\n");
  const user = [
    `Persona:\n${a.persona.id}\n${personaProfile(a.persona)}`,
    `Presenting complaint (plain words): ${a.chiefComplaint}. Condition (never said by the patient): ${a.disease.label}.`,
    `Facts (ids to use in factOverrides / lie):\n${renderFacts(a.facts)}`,
    a.prior
      ? `Your previous draft (code form):\n${JSON.stringify({ opener: a.prior.binding.opener, mood: a.prior.binding.mood, innerMonologue: a.prior.binding.innerMonologue, exitLine: a.prior.binding.exitLine, ice: a.prior.binding.ice, factOverrides: a.prior.binding.factOverrides })}\nProblems found, fix all of them and keep everything else:\n${a.prior.findings.map((f) => `- [${f.severity}] ${f.path ?? ""}: ${f.message}${f.suggestion ? ` (fix: ${f.suggestion})` : ""}`).join("\n")}`
      : "",
  ].filter(Boolean).join("\n\n");
  return [{ role: "system", content: system }, { role: "user", content: user }];
}
