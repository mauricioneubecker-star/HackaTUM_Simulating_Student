/**
 * Tutor-only case file view (`case_debug`, CONTRACTS §2 0.3.7, T-CM38 #67). Built from the persona-effective
 * facts, so it shows what this persona actually does. Carries hidden data: only the Encounter sends it, and only
 * when `debug && allowDebug`. Pure; the result shares nothing with the case file.
 */
import type { CaseDebug, CaseDebugFact, MvpCaseFile, MvpFact, PersonaId, Untruth } from "@vip/shared";
import { effectiveFacts, getPersona } from "../director/caseView.js";

/**
 * Flatten an untruth to what the tutor needs (statement and the triggers that resolve it).
 * @param u The untruth.
 * @returns Kind, stated text and resolving triggers.
 */
function untruthOf(u: Untruth): NonNullable<CaseDebugFact["untruth"]> {
  if (u.kind === "lie") return { kind: "lie", stated: u.stated, resolveTriggers: [...u.caughtWhen] };
  if (u.kind === "honest_error") return { kind: "honest_error", stated: u.stated, resolveTriggers: [...u.clarifiedWhen] };
  return { kind: "contradiction", stated: u.statements.join(" / "), resolveTriggers: [...u.resolvedWhen] };
}

/**
 * Map one effective fact to its tutor view; optional fields only when set.
 * @param f Persona-effective fact (already a copy).
 * @returns The debug fact.
 */
function factOf(f: MvpFact): CaseDebugFact {
  return {
    id: f.id,
    category: f.category,
    relevance: f.relevance,
    ...(f.reveal ? { reveal: f.reveal } : {}),
    ...(f.triggers ? { triggers: [...f.triggers] } : {}),
    lay: f.lay,
    ...(f.vague ? { vague: f.vague } : {}),
    truth: f.truth,
    ...(f.untruth ? { untruth: untruthOf(f.untruth) } : {}),
    ...(f.body ? { body: { ...f.body } } : {}),
  };
}

/**
 * Build the tutor case view for one persona.
 * @param caseFile Case (may be deep-frozen).
 * @param personaId Persona id.
 * @returns A `CaseDebug` with persona-effective facts (overrides applied) in case-file order; deep-copy safe.
 * @throws If the persona does not exist.
 */
export function buildCaseDebug(caseFile: MvpCaseFile, personaId: PersonaId): CaseDebug {
  const persona = getPersona(caseFile, personaId);
  const { behaviour } = persona.personality;
  return {
    caseId: caseFile.caseId,
    doorNote: caseFile.medical.scenario.doorNote,
    chiefComplaint: caseFile.medical.scenario.chiefComplaint,
    persona: {
      personaId: persona.id,
      name: persona.person.name,
      age: persona.person.age,
      sex: persona.person.sex,
      biography: persona.person.biography,
      style: behaviour.style,
      verbosity: behaviour.verbosity,
      disclosurePolicy: behaviour.disclosurePolicy,
      rapportStart: behaviour.rapportStart,
      opener: persona.opener,
      mood: persona.mood,
    },
    facts: effectiveFacts(caseFile, personaId).map(factOf),
    ice: persona.ice.map((i) => ({
      id: i.id,
      type: i.type,
      text: i.text,
      reveal: i.reveal,
      ...(i.unlock ? { unlock: [...i.unlock] } : {}),
    })),
    pertinentNegatives: [...caseFile.medical.pertinentNegatives],
  };
}
