/**
 * Assembler (#128): a PURE function from (disease module, persona, binding, assembly data) to an `MvpCaseFile`.
 * No LLM, no IO, no randomness: same inputs give byte-identical output. The writer (`writer.ts`) validates it.
 */
import type { FactBody, MvpCaseFile, MvpFact, MvpPersona, Reveal, Trigger } from "@vip/shared";
import { DEFAULT_ASSEMBLY_VERSION, type Assembly, type AssemblyVersion, type FactView } from "./assembly.js";
import { authoredCaseId } from "./persona/authored.js";
import type { Binding, DiseaseModule, PersonaDraft } from "./types.js";

/**
 * Fact id of a module symptom: `S-exertional-pressure` becomes `F-exertional-pressure`.
 * @param symptomId Symptom id.
 * @returns Case-file fact id.
 */
export function factIdOf(symptomId: string): `F-${string}` {
  return `F-${symptomId.replace(/^[A-Z]{1,3}-/, "")}`;
}

/**
 * Map the module's disclosure stage to the case-file reveal vocabulary.
 * @param d Disclosure of a module symptom.
 * @returns Reveal.
 */
function revealOf(d: DiseaseModule["symptoms"][number]["disclosure"]): Reveal {
  return d === "follow_up" ? "specific_question" : d;
}

/**
 * The base (shared, persona-independent) facts of a case: module symptoms plus the author's extra facts.
 * @param disease Disease module.
 * @param assembly Assembly data.
 * @returns Facts with their lie eligibility.
 */
export function baseFacts(disease: DiseaseModule, assembly: Assembly): FactView[] {
  const fromModule: FactView[] = disease.symptoms.map((s) => {
    const a = assembly.symptomFacts[s.id];
    const fact: MvpFact = {
      id: factIdOf(s.id),
      category: s.category as MvpFact["category"],
      relevance: s.relevance,
      truth: s.truth,
      lay: s.lay,
      reveal: revealOf(s.disclosure),
      ...(a ? { triggers: a.triggers as Trigger[] } : {}),
      ...(a?.keywords ? { keywords: a.keywords } : {}),
      ...(a?.body ? { body: a.body as FactBody } : {}),
    };
    return { fact };
  });
  const extra: FactView[] = assembly.extraFacts.map((e) => ({
    fact: {
      id: e.id as MvpFact["id"],
      category: e.category as MvpFact["category"],
      relevance: e.relevance,
      truth: e.truth,
      lay: e.lay,
      ...(e.vague ? { vague: e.vague } : {}),
      reveal: e.reveal as Reveal,
      triggers: e.triggers as Trigger[],
      ...(e.keywords ? { keywords: e.keywords } : {}),
    },
    ...(e.lieAllowed && e.lieTopic ? { lieTopic: e.lieTopic } : {}),
  }));
  return [...fromModule, ...extra];
}

/**
 * Case id of a generated case.
 * @param disease Disease module.
 * @param row Dataset row index.
 * @param seed Seed.
 * @returns e.g. `gen-angina-stable-r0-s7`.
 */
export function caseIdOf(disease: DiseaseModule, row: number, seed: number): string {
  return `gen-${disease.id.replace(/^disease:/, "")}-r${row}-s${seed}`;
}

/** TTS voices by sex (neutral choice, not from origin). */
const VOICE: Record<string, string> = { male: "cedar", female: "marin" };

/**
 * Assemble the case file.
 * @param a.disease Disease module.
 * @param a.persona Persona draft.
 * @param a.binding Final binding.
 * @param a.assembly Assembly data.
 * @param a.row Dataset row index.
 * @param a.seed Seed.
 * @param a.assemblyVersion Assembly version (default `assembly@1`); recorded in the provenance marker.
 * @returns A case file (not yet validated; the writer does that).
 */
export function assembleCase(a: { disease: DiseaseModule; persona: PersonaDraft; binding: Binding; assembly: Assembly; row: number; seed: number; assemblyVersion?: AssemblyVersion }): MvpCaseFile {
  const { disease, persona, binding, assembly } = a;
  const facts = baseFacts(disease, assembly).map((v) => v.fact);
  const sex = persona.person.sex === "female" ? "female" : "male";
  const ice = binding.ice.map((i) => ({
    id: `I-${i.type}` as const,
    type: i.type,
    text: i.text,
    reveal: i.reveal,
    ...(i.unlock && i.unlock.length ? { unlock: i.unlock } : {}),
  }));
  const p = persona.personality;
  const keep = persona.authored;
  const personaOut: MvpPersona = {
    id: (keep?.personaId ?? "P-generated") as MvpPersona["id"],
    person: persona.person,
    // An authored persona keeps its whole personality (rules, example phrases, voice) as written (#208, D-CM93).
    personality: keep ? p : {
      ...(p.ocean ? { ocean: p.ocean } : {}),
      behaviour: p.behaviour,
      rules: { do: [persona.speechStyle], never: ["use medical terms", "volunteer details nobody asked about"] },
      voice: { ttsVoiceId: VOICE[sex] ?? "cedar", allowedTags: ["sighs", "hesitates", "laughs", "clears_throat"] },
    },
    opener: binding.opener,
    mood: binding.mood,
    innerMonologue: binding.innerMonologue,
    ice,
    ...(Object.keys(binding.factOverrides).length ? { factOverrides: binding.factOverrides as MvpPersona["factOverrides"] } : {}),
    endTriggers: [{ if: "closing", exitLine: binding.exitLine }],
  };
  return {
    caseId: keep ? authoredCaseId({ baseCaseId: keep.baseCaseId, persona: { id: keep.personaId } as MvpPersona }, disease.id.replace(/^disease:/, ""), a.seed) : caseIdOf(disease, a.row, a.seed),
    schemaVersion: "0.2",
    review: "unreviewed",
    // Provenance marker (#150, CONTRACTS §1 0.3.6): lets the Case lab tell generated cases from hand-written ones.
    provenance: {
      source: "case-factory",
      llmDrafted: true,
      generator: "case-factory",
      assembly: a.assemblyVersion ?? DEFAULT_ASSEMBLY_VERSION,
    },
    medical: {
      scenario: assembly.scenario as MvpCaseFile["medical"]["scenario"],
      conditions: [
        { id: "D-1", label: disease.label, role: "presenting" },
        ...(assembly.conditions as MvpCaseFile["medical"]["conditions"]),
      ],
      facts,
      pertinentNegatives: [...disease.pertinentNegatives.map((n) => n.text), ...(assembly.extraPertinentNegatives ?? [])],
      exam: assembly.exam as unknown as MvpCaseFile["medical"]["exam"],
      diagnostics: assembly.diagnostics as unknown as MvpCaseFile["medical"]["diagnostics"],
      referencePathRef: assembly.referencePathRef,
    },
    personas: [personaOut],
  };
}
