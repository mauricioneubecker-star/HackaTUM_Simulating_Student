/**
 * Case-factory spike types (#128), a trimmed version of the #125 section 2.3 registry types. Only what the spike's
 * stages exchange; the full registry types come with `packages/shared/src/registry.ts` later.
 */
import type { MvpCaseFile, MvpPerson, MvpPersonality } from "@vip/shared";

export type ReviewStatus = "draft" | "llm_drafted" | "audited" | "in_review" | "reviewed" | "rejected";

/** Review marker; medical content produced by an LLM is always `llm_drafted` / `unreviewed`. */
export interface Review {
  status: ReviewStatus;
  scope: "medical" | "persona" | "pedagogy";
  by?: string;
  date?: string;
  auditor?: { model?: string; passed: boolean; issues?: string[] };
}

/** Where a piece of content comes from (#125 Provenance, trimmed). */
export interface Provenance {
  kind: "guideline" | "dataset" | "statistics" | "llm" | "author";
  ref?: string;
  section?: string;
  url?: string;
  quote?: string;
  licence?: string;
  model?: string;
  promptHash?: string;
}

/** Predicate tree node of the constraint layer (#125 section 3.1, spike subset). */
export type Pred =
  | { all: Pred[] }
  | { any: Pred[] }
  | { not: Pred }
  | { field: "age" | "sex"; op: "<" | "<=" | ">" | ">=" | "=="; value: number | string };

/** Hard / warn constraint with a readable reason (feeds `explain`). */
export interface Constraint {
  id: string;
  kind: "hard" | "warn";
  mechanism: "physiological" | "epidemiological" | "pedagogical" | "timeline";
  when: Pred;
  message: string;
  source?: Provenance;
}

/** A symptom/history fact of a disease module, with disclosure stages. Numbers are never LLM-chosen. */
export interface FactTemplate {
  id: string;
  category: string;
  truth: string;
  lay: string;
  vague?: string;
  disclosure?: "open" | "asked" | "probed";
  appliesWhen?: Pred;
  source?: Provenance;
}

/** Disease module drafted from a guideline excerpt (#125 DiseaseModule, spike subset). */
export interface DiseaseModule {
  id: `disease:${string}`;
  rev: number;
  schema: "vip-registry/0.1";
  title: string;
  label: string;
  review: Review;
  provenance: Provenance[];
  facts: FactTemplate[];
  pertinentNegatives: { text: string; appliesWhen?: Pred }[];
  riskFactors: string[];
  constraints: Constraint[];
}

/** Persona draft: demographics from a dataset row (never LLM-chosen, B8), non-medical text from the LLM (B7). */
export interface PersonaDraft {
  id: `persona:${string}`;
  rev: number;
  schema: "vip-registry/0.1";
  review: Review;
  provenance: Provenance[];
  person: MvpPerson;
  personality: MvpPersonality;
  biography: string;
  family: { relation: string; name?: string; note?: string }[];
  speechStyle: string;
}

/** Persona x disease binding drafted by the fusion step (#125 CaseBinding, spike subset). */
export interface Binding {
  persona: PersonaDraft["id"];
  disease: DiseaseModule["id"];
  quality: "llm_drafted";
  opener: string;
  mood: string;
  ice: { type: "idea" | "concern" | "expectation"; text: string }[];
  factOverrides: Record<string, { lay?: string; vague?: string }>;
  review: Review;
}

/** One finding of a constraint check, the LLM auditor or a lint. */
export interface AuditFinding {
  id: string;
  source: "constraint" | "lint" | "auditor";
  severity: "error" | "warn" | "info";
  path?: string;
  message: string;
  suggestion?: string;
}

/** Answer of `explain`: why a disease x persona pairing is (not) possible. */
export interface Verdict {
  ok: boolean;
  findings: (AuditFinding & { passed: boolean })[];
}

/** Lock file: everything needed to reproduce (or audit) one generated case. */
export interface Lock {
  schema: "vip-case-lock/0.1";
  caseId: string;
  disease: string;
  row: number;
  seed: number;
  model: string;
  mode: "replay" | "live";
  promptVersions: Record<string, string>;
  /** Input files and registry entries with their content hashes. */
  inputs: { id: string; sha256: string }[];
  /** Cache keys of every LLM call that produced this case, in call order. */
  cacheKeys: string[];
  /** sha256 of the written `.case.json`. */
  output: string;
}

/** Options shared by all stages. */
export interface StageContext {
  disease: string;
  row: number;
  seed: number;
  /** Cached LLM client (replay/live). */
  llm: import("./llm.js").CachedLlm;
  /** Report an input (file content or registry entry) for the lock. */
  recordInput(id: string, content: string): void;
  /** Report a prompt version for the lock. */
  recordPrompt(stage: string, version: string): void;
}

/** Result of the whole pipeline before writing. */
export interface GeneratedCase {
  caseFile: MvpCaseFile;
  findings: AuditFinding[];
}

/** The stages parts B, C and the integrator fill in. */
export interface Stages {
  /** Guideline excerpt -> disease module (LLM draft, llm_drafted + citation). */
  disease(ctx: StageContext): Promise<DiseaseModule>;
  /** Dataset row + independent OCEAN -> persona with a non-medical LLM biography. */
  persona(ctx: StageContext): Promise<PersonaDraft>;
  /** Hard constraints in code (age/sex, timeline, contraindications). */
  constraints(ctx: StageContext, disease: DiseaseModule, persona: PersonaDraft): Promise<Verdict>;
  /** LLM drafts the binding for this person x disease. */
  fusion(ctx: StageContext, disease: DiseaseModule, persona: PersonaDraft): Promise<Binding>;
  /** Separate LLM consistency audit, up to 1-2 repair rounds; returns the final binding and findings. */
  audit(ctx: StageContext, disease: DiseaseModule, persona: PersonaDraft, binding: Binding): Promise<{ binding: Binding; findings: AuditFinding[] }>;
  /** Assemble the case file from the checked parts. */
  assemble(ctx: StageContext, disease: DiseaseModule, persona: PersonaDraft, binding: Binding): Promise<MvpCaseFile>;
}
