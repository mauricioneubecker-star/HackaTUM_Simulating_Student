/**
 * Case-factory spike types (#128), a trimmed version of the #125 section 2.3 registry types. Only what the spike's
 * stages exchange; the full registry types come with `packages/shared/src/registry.ts` later.
 */
import type { MvpCaseFile, MvpPerson, MvpPersonality, Reveal, Trigger, Untruth } from "@vip/shared";
import type { ConstraintRow, PersonaFacts } from "./constraints/types.js";
import type { DiseaseModuleT } from "./disease/schema.js";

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

/** The disease module is the guideline-derived zod type of part B (`disease/schema.ts`); one source of truth. */
export type DiseaseModule = DiseaseModuleT;

/** Persona draft: demographics from a dataset row (never LLM-chosen, B8), non-medical text from the LLM (B7). */
export interface PersonaDraft {
  id: `persona:${string}`;
  schema: "vip-registry/0.1";
  review: Review;
  provenance: Provenance[];
  /** Index of the dataset row (0-based in the excerpt file). */
  rowIndex: number;
  person: MvpPerson;
  personality: MvpPersonality;
  /** Hobbies and family text of the enrichment (non-medical). */
  family: string;
  hobbies: string[];
  speechStyle: string;
  /** persona-enrich@3 only (#149): the dataset's German occupation term (person.occupation is then the English label). */
  occupationDe?: string;
  /** persona-enrich@3 only (#149): code-drawn former occupation of a retired row. */
  formerOccupation?: string;
  /** Set when the person is an authored case persona kept as written (#208, D-CM93): personality, voice, id and case id come from it. */
  authored?: { baseCaseId: string; personaId: string };
  /** Row fields the constraint layer looks at. */
  constraintRow: ConstraintRow;
  /** Timeline and household facts from the enrichment (children, job tenure, ...). */
  facts: PersonaFacts;
}

/**
 * Persona x disease binding drafted by the fusion step (#125 CaseBinding, spike subset). Already in code-owned form:
 * triggers are built by code from the LLM's topic and gate choices, so no number is LLM-chosen.
 */
export interface Binding {
  persona: PersonaDraft["id"];
  disease: DiseaseModule["id"];
  quality: "llm_drafted";
  opener: string;
  mood: string;
  innerMonologue: string;
  exitLine: string;
  ice: { type: "idea" | "concern" | "expectation"; text: string; reveal: Reveal; unlock?: Trigger[] }[];
  /** Persona wording of module facts, by fact id (`F-...`). */
  factOverrides: Record<string, { lay?: string; vague?: string; untruth?: Untruth }>;
  review: Review;
}

/** One finding of a constraint check, the LLM auditor or a lint. */
export interface AuditFinding {
  id: string;
  source: "constraint" | "lint" | "guard" | "auditor";
  severity: "error" | "warn" | "info";
  path?: string;
  message: string;
  suggestion?: string;
  /** Auditor evidence: the named source (fact id, excerpt id, persona field, binding field) and the quoted conflicting text. */
  evidence?: { ref: string; quote: string };
  /** Set when code lowered the severity (reason), e.g. an error without valid evidence. */
  demoted?: string;
}

/** One audit round as recorded in the lock. */
export interface AuditRound {
  round: number;
  model: string;
  reasoning: string;
  /** Findings after the evidence check (`severity` is final, `originalSeverity` what the auditor said). */
  findings: { id: string; path?: string; area: string; originalSeverity: string; severity: string; message: string; evidence?: { ref: string; quote: string }; demoted?: string }[];
  /** The auditor's verdict on the previous round's findings (empty in round 0). */
  previous: { id: string; status: string; note: string }[];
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
  promptVersions: Record<string, string>;
  /** Code's lie decision (#148): rule version, probability (2 decimals) and the fact lied about, if any. */
  lieDecision?: { rule: string; p: number; factId?: string };
  /** Input files and registry entries with their content hashes. */
  inputs: { id: string; sha256: string }[];
  /** Cache keys of every LLM call that produced this case, in call order. */
  cacheKeys: string[];
  /** Models used per stage (the auditor may differ from the drafter). */
  models: Record<string, string>;
  /** Non-error findings (warnings, info) and the final auditor result, for the human reviewer. */
  findings: AuditFinding[];
  /** Every audit round with per-finding demotions and the fixed/not-fixed verdicts. */
  auditRounds?: AuditRound[];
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
  /** Report the lie decision (lock, #148). */
  recordLie?(d: { rule: string; p: number; factId?: string }): void;
  /** Report the model a stage used (lock). */
  recordModel(stage: string, model: string): void;
  /** Report findings worth a human look (lock). */
  recordFindings(findings: AuditFinding[]): void;
  /** Model of the separate consistency auditor (default: the drafting model). */
  auditModel?: string;
  /** Reasoning effort of the auditor (default "medium"; the drafter is unaffected). */
  auditReasoning?: "none" | "low" | "medium" | "high";
  /** Report one audit round (lock). */
  recordAuditRound?(round: AuditRound): void;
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
  /**
   * Optional, free, no LLM: constraints that the raw dataset row alone decides (module age/sex, timeline from exposure parameters).
   * `explain` runs it first so it is usable without a paid persona enrichment.
   */
  prescreen?(ctx: StageContext, disease: DiseaseModule): Promise<Verdict>;
  /** Dataset row + independent OCEAN -> persona with a non-medical LLM biography. */
  persona(ctx: StageContext): Promise<PersonaDraft>;
  /** Hard constraints in code (age/sex, timeline, contraindications). */
  /** Runs before fusion (no binding) and again after the audit (with the final binding). */
  constraints(ctx: StageContext, disease: DiseaseModule, persona: PersonaDraft, binding?: Binding): Promise<Verdict>;
  /** LLM drafts the binding for this person x disease. */
  fusion(ctx: StageContext, disease: DiseaseModule, persona: PersonaDraft): Promise<Binding>;
  /** Separate LLM consistency audit, up to 1-2 repair rounds; returns the final binding and findings. */
  audit(ctx: StageContext, disease: DiseaseModule, persona: PersonaDraft, binding: Binding): Promise<{ binding: Binding; findings: AuditFinding[] }>;
  /** Assemble the case file from the checked parts. */
  assemble(ctx: StageContext, disease: DiseaseModule, persona: PersonaDraft, binding: Binding): Promise<MvpCaseFile>;
}
