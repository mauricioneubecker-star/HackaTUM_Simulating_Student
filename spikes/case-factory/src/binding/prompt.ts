/**
 * Versioned prompt of the fusion/binding drafter (`binding-draft@2`). Bump {@link BINDING_PROMPT_VERSION} on any change
 * of the text (it is part of the cache key). The drafter sees the persona and the disease facts and writes only the
 * persona-specific lay wording; it never decides medical facts or numbers. Since @2 (#148, D-CM55) it no longer decides
 * the lie: code tells it which fact to lie about (or that there is none), and its demographics line leaves out the
 * migration background; the auditor keeps the full profile.
 */
import { demographicsLine } from "../../../../packages/engine/src/brain/demographics.js";
import type { FactView } from "../assembly.js";
import type { AuditFinding, Binding, DiseaseModule, PersonaDraft } from "../types.js";
import type { Msg } from "../llm.js";
import type { LieDecision } from "./lie.js";
import { BINDING_PROMPT_VERSION } from "./schema.js";

/**
 * Compact English profile of a persona for prompts. The auditor gets the full profile (world checks need the dataset
 * demographics); the drafter gets the same line without the migration background (#148, D-CM55: the lie decision is
 * code, so wording may use the world facts, but the migration background is left out).
 * @param p Persona draft.
 * @param opts.migrationBackground Include the migration background in the demographics line (default true).
 * @returns Multi-line text.
 */
export function personaProfile(p: PersonaDraft, opts: { migrationBackground?: boolean } = {}): string {
  const b = p.personality.behaviour;
  const o = p.personality.ocean;
  return [
    p.occupationDe !== undefined
      ? `Name: ${p.person.name}; ${p.person.age}-year-old ${p.person.sex}; occupation: "${p.person.occupation ?? "n/a"}"${p.formerOccupation ? `; former occupation: ${p.formerOccupation}` : ""}.`
      : `Name: ${p.person.name}; ${p.person.age}-year-old ${p.person.sex}; occupation (German dataset value): "${p.person.occupation ?? "n/a"}".`,
    demographicsLine(opts.migrationBackground === false ? { ...p.person, migrationBackground: undefined } : p.person) ?? "",
    `Biography: ${p.person.biography}`,
    // An authored persona has no separate family/hobbies text (they are part of the biography); the lines are left out.
    p.family ? `Family: ${p.family}` : "",
    p.hobbies.length ? `Hobbies: ${p.hobbies.join(", ")}` : "",
    `Speech style: ${p.speechStyle}`,
    `Behaviour: style ${b.style}, verbosity ${b.verbosity}, disclosure policy ${b.disclosurePolicy}.`,
    o ? `Big Five T-scores (50 = average): O${o.O} C${o.C} E${o.E} A${o.A} N${o.N}.` : "",
  ].filter(Boolean).join("\n");
}

/**
 * Render facts for a prompt. Lie eligibility is no longer shown (#148: code decides the lie); the fact code picked is
 * marked instead.
 * @param facts Base facts.
 * @param lieFactId The fact code decided the patient lies about, if any.
 * @returns One line per fact.
 */
export function renderFacts(facts: FactView[], lieFactId?: string): string {
  return facts.map(({ fact }) => {
    const flags = [fact.body ? "wording fixed" : "", fact.id === lieFactId ? "THE PATIENT LIES ABOUT THIS" : "", fact.vague ? `vague stage: "${fact.vague}"` : ""].filter(Boolean).join("; ");
    return `- ${fact.id} [${fact.relevance}, reveal ${fact.reveal}] truth: ${fact.truth} | default lay wording: "${fact.lay}"${flags ? ` | ${flags}` : ""}`;
  }).join("\n");
}

/**
 * The lie instruction for the drafter (#148): which fact code decided the patient lies about, or that there is none.
 * @param lie Code's lie decision.
 * @param facts Base facts (for the truthful wording of the lie fact).
 * @returns One paragraph.
 */
export function lieInstruction(lie: LieDecision, facts: FactView[]): string {
  const f = lie.factId ? facts.find((x) => x.fact.id === lie.factId) : undefined;
  if (!f) return "Lie: none. This patient does not lie; there is no lie field to fill.";
  return [
    `Lie (decided by the case rules, not by you): the patient lies about ${f.fact.id} (topic ${lie.topic}). Truth: ${f.fact.truth}. Truthful wording, said only once caught: "${f.fact.lay}".`,
    "Write `lie.stated`: the false, played-down claim this patient makes instead of the truth, in their own voice, one or two short sentences, no numbers, different from the truthful wording.",
    "Write `lie.onCaught`: a short description (two to five words) of how this patient reacts when caught, e.g. \"embarrassed admission\" or \"grudging admission\"; a description, not a spoken line.",
    "The opener, ICE items and exitLine must not reveal the truth of the lied-about fact; innerMonologue may.",
    "Do not write anything else about the lie: when it is caught, how it is held and what is not volunteered are set by the case rules.",
  ].join("\n");
}

/**
 * Build the drafter messages.
 * @param a.disease Disease module.
 * @param a.persona Persona draft.
 * @param a.facts Base facts of the case.
 * @param a.chiefComplaint Chief complaint in plain words.
 * @param a.lie Code's lie decision (#148).
 * @param a.prior Previous binding and the findings to fix (repair round), if any.
 * @returns System and user message.
 */
export function buildBindingMessages(a: { disease: DiseaseModule; persona: PersonaDraft; facts: FactView[]; chiefComplaint: string; lie: LieDecision; prior?: { binding: Binding; findings: AuditFinding[] } }): Msg[] {
  const system = [
    `You write the persona-specific lines of a simulated patient for a medical-education role-play (prompt ${BINDING_PROMPT_VERSION}). Write in English, in the patient's own plain voice.`,
    "You do NOT decide medical facts. The facts and their truth are fixed; you only choose how THIS person words them, how they open, what they think, fear and expect (ICE), and, if the case rules give the patient a lie, how they word it.",
    "Hard rules:",
    "- The patient never uses medical terms and never names a diagnosis.",
    "- Never write any number: no digits and no spelled-out numbers (ages, durations, counts, amounts, doses). Say it without numbers or leave the wording unchanged (null).",
    "- Everything must fit the person: age, job, family, place, speech style and behaviour. Use only names and relatives that appear in the profile.",
    "- A lay wording may only say what the fact's truth supports; do not add symptoms, causes or history.",
    "- ICE: exactly one idea, one concern and one expectation. `reveal` says when it comes out; use unlockTopics / unlockByEmpathy / rapportGate for gates (rapportGate none = no rapport gate).",
    "- factOverrides: only for facts that benefit from this person's own wording; set lay or vague to null when unchanged. Facts marked 'wording fixed' or carrying numbers keep lay = null.",
    "- lie: you never decide whether the patient lies or about what; the user message says it. Fill `lie` only if it is in the schema.",
    "Answer with one JSON object matching the schema.",
  ].join("\n");
  const user = [
    `Persona:\n${a.persona.id}\n${personaProfile(a.persona, { migrationBackground: false })}`,
    `Presenting complaint (plain words): ${a.chiefComplaint}. Condition (never said by the patient): ${a.disease.label}.`,
    `Facts (ids to use in factOverrides):\n${renderFacts(a.facts, a.lie.factId)}`,
    lieInstruction(a.lie, a.facts),
    a.prior
      ? `Your previous draft (code form):\n${JSON.stringify({ opener: a.prior.binding.opener, mood: a.prior.binding.mood, innerMonologue: a.prior.binding.innerMonologue, exitLine: a.prior.binding.exitLine, ice: a.prior.binding.ice, ...priorWording(a.prior.binding) })}\nProblems found, fix all of them and keep everything else:\n${a.prior.findings.map((f) => `- [${f.severity}] ${f.path ?? ""}: ${f.message}${f.suggestion ? ` (fix: ${f.suggestion})` : ""}`).join("\n")}`
      : "",
  ].filter(Boolean).join("\n\n");
  return [{ role: "system", content: system }, { role: "user", content: user }];
}

/**
 * The drafter's own wording in a previous binding (repair round): fact overrides without the code-built lie fields, and
 * the lie's `stated` / `onCaught` if there is a lie.
 * @param b Previous binding.
 * @returns `{factOverrides, lie?}` in drafter form.
 */
function priorWording(b: Binding): { factOverrides: Record<string, { lay?: string; vague?: string }>; lie?: { stated: string; onCaught?: string } } {
  const factOverrides: Record<string, { lay?: string; vague?: string }> = {};
  let lie: { stated: string; onCaught?: string } | undefined;
  for (const [id, o] of Object.entries(b.factOverrides)) {
    if (o.lay !== undefined || o.vague !== undefined) factOverrides[id] = { ...(o.lay !== undefined ? { lay: o.lay } : {}), ...(o.vague !== undefined ? { vague: o.vague } : {}) };
    if (o.untruth?.kind === "lie") lie = { stated: o.untruth.stated, ...(o.untruth.onCaught ? { onCaught: o.untruth.onCaught } : {}) };
  }
  return { factOverrides, ...(lie ? { lie } : {}) };
}
