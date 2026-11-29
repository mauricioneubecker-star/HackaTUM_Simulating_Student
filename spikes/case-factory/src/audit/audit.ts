/**
 * Consistency auditor (#128): a SEPARATE call with its own prompt version (`case-audit@4`) and a configurable model
 * (default: the drafting model, e.g. gpt-5.4-mini). It checks medical consistency (lay statements are a subset of the
 * truth, plausible course, findings fit the module) and world consistency (job, family names, place, age) and returns
 * structured findings {severity, path, problem, fix}. `auditWithRepair` feeds error findings back to the drafter
 * (max 2 rounds). Since @4 (#148) it sees every lie field (`stated`, `caughtWhen`, `onCaught`, `maintainStance`,
 * `doNotAdd`) and checks their form.
 *
 * TODO (#128): the auditor should ideally be ANOTHER MODEL FAMILY than the drafter (independent errors); the model
 * is configurable (`--audit-model`) but only OpenAI models are wired in this spike.
 */
import { z } from "zod";
import { parseExcerpts } from "../guidelines.js";
import { baseFacts } from "../assemble.js";
import type { Assembly } from "../assembly.js";
import { draftBinding } from "../binding/draft.js";
import { DEFAULT_LIE_RULE, type LieRuleVersion } from "../binding/lie.js";
import { personaProfile, renderFacts } from "../binding/prompt.js";
import type { Msg } from "../llm.js";
import type { Lie } from "@vip/shared";
import type { AuditFinding, AuditRound, Binding, DiseaseModule, PersonaDraft, StageContext } from "../types.js";

/** Version of the auditor prompt; part of the cache key and the lock. */
export const AUDIT_PROMPT_VERSION = "case-audit@4";
/**
 * Prompt version used when an age-scope note is added (D-CM102, #208): the persona is outside the authored example case's
 * age range but inside the module's sourced band. Runs without a note keep `case-audit@4` byte for byte, so every cached
 * audit still replays; only the new, previously refused combinations use this version.
 */
export const AUDIT_PROMPT_VERSION_AGE_SCOPE = "case-audit@5";

/**
 * Prompt version for an audit run.
 * @param ageScope Age-scope note, if any.
 * @returns The version string (cache key and lock).
 */
export function auditPromptVersion(ageScope?: string): string {
  return ageScope ? AUDIT_PROMPT_VERSION_AGE_SCOPE : AUDIT_PROMPT_VERSION;
}

/** Strict output schema of the auditor (all fields required; empty strings where a field does not apply). */
export const AuditSchema = z.object({
  findings: z.array(z.object({
    area: z.enum(["medical", "world"]),
    severity: z.enum(["error", "warn", "info"]),
    path: z.string(),
    problem: z.string(),
    fix: z.string(),
    /** Source of the conflict (fact id, excerpt id, persona field or binding field) and the quoted conflicting text found in it. */
    evidence: z.object({ ref: z.string(), quote: z.string() }),
  })),
  /** Verdict on each finding of the previous round (empty in the first round). */
  previous: z.array(z.object({ id: z.string(), status: z.enum(["fixed", "not_fixed"]), note: z.string() })),
});
export type AuditOutput = z.infer<typeof AuditSchema>;

/**
 * Normalise text for quote matching (case, whitespace, surrounding quotes/punctuation).
 * @param t Text.
 * @returns Normalised text.
 */
function norm(t: string): string {
  return t.toLowerCase().replace(/[\u2018\u2019\u201c\u201d"']/g, "").replace(/\s+/g, " ").trim();
}

/**
 * Texts that evidence may point to, by reference name: fact ids (truth, lay, vague, overrides, lie), module item ids,
 * excerpt ids, binding fields (`opener`, `ice[0].text`, ...) and the persona profile (`persona`, `biography`, `age`, ...).
 * @param a.disease Disease module.
 * @param a.persona Persona draft.
 * @param a.binding Binding under audit.
 * @param a.assembly Assembly data.
 * @param a.excerpts Rendered cited excerpts.
 * @returns Map from lower-cased ref to the text it names.
 */
export function evidenceSources(a: { disease: DiseaseModule; persona: PersonaDraft; binding: Binding; assembly: Assembly; excerpts?: string }): Map<string, string> {
  const m = new Map<string, string>();
  const add = (ref: string, text: string): void => {
    m.set(ref.toLowerCase(), `${m.get(ref.toLowerCase()) ?? ""} ${text}`.trim());
  };
  for (const { fact } of baseFacts(a.disease, a.assembly)) {
    const o = a.binding.factOverrides[fact.id];
    const lie = o?.untruth?.kind === "lie" ? o.untruth : undefined;
    add(fact.id, [fact.truth, fact.lay, fact.vague ?? "", o?.lay ?? "", o?.vague ?? "", lie ? lieText(lie) : ""].join(" "));
    if (lie) {
      add(`factOverrides.${fact.id}.untruth`, lieText(lie));
      add("lie", lieText(lie));
      // code-built fields have their own refs (#148); they are not part of the fact's text
      for (const [ref, text] of [["maintainStance", lie.maintainStance ?? ""], ["doNotAdd", (lie.doNotAdd ?? []).join(" ")]] as const) {
        add(`factOverrides.${fact.id}.untruth.${ref}`, text);
        add(`lie.${ref}`, text);
      }
    }
  }
  const items = [...a.disease.symptoms.map((x) => [x.id, `${x.truth} ${x.lay}`]), ...a.disease.pertinentNegatives.map((x) => [x.id, x.text]), ...a.disease.redFlags.map((x) => [x.id, x.text])];
  for (const [id, text] of items) add(id as string, text as string);
  for (const [id, text] of parseExcerpts(a.excerpts ?? "")) add(id, text);
  const b = a.binding;
  for (const [k, v] of [["opener", b.opener], ["mood", b.mood], ["innerMonologue", b.innerMonologue], ["exitLine", b.exitLine]] as const) add(k, v);
  b.ice.forEach((i, n) => {
    add(`ice[${n}]`, i.text);
    add(`ice[${n}].text`, i.text);
  });
  const profile = personaProfile(a.persona);
  for (const k of ["persona", "row", "dataset", "biography", "family", "hobbies", "speechstyle", "age", "sex", "occupation", "household", "region", "job", "name", "persona profile"]) add(k, profile);
  return m;
}

/**
 * Evidence rule: an error needs a named, known source and a quote that really occurs in it.
 * @param f Auditor finding.
 * @param sources Evidence sources.
 * @returns Reason the evidence is invalid, or undefined if it holds.
 */
export function evidenceProblem(f: { evidence: { ref: string; quote: string } }, sources: Map<string, string>): string | undefined {
  const raw = f.evidence.ref.trim().toLowerCase();
  const text = sources.get(raw) ?? sources.get(raw.replace(/^persona\.(?:person\.)?/, ""));
  if (text === undefined) return `evidence names an unknown source "${f.evidence.ref}"`;
  const q = norm(f.evidence.quote);
  if (q.length < 3) return "evidence has no quoted text";
  if (!norm(text).includes(q)) return `quoted text not found in "${f.evidence.ref}"`;
  return undefined;
}

/**
 * The drafter-written lie fields as one text (evidence source for the fact id and the `lie` refs). The code-built
 * fields (`maintainStance`, `doNotAdd`) are not included (#148): an error quoting them must not pass the evidence check.
 * @param l The lie.
 * @returns stated and onCaught joined.
 */
function lieText(l: Lie): string {
  return [l.stated, l.onCaught ?? ""].join(" ");
}

/**
 * One auditor line per lie (#148): every field, so the auditor can check the wording and the form.
 * @param id Fact id.
 * @param l The lie.
 * @returns E.g. `- F-alcohol: says "..." | caughtWhen: ... | onCaught: ... | maintainStance: ... | doNotAdd: ...`.
 */
export function renderLie(id: string, l: Lie): string {
  return `- ${id}: says "${l.stated}" | caughtWhen: ${l.caughtWhen.join(", ")} | onCaught: "${l.onCaught ?? ""}" | maintainStance: "${l.maintainStance ?? ""}" | doNotAdd: ${(l.doNotAdd ?? []).map((x) => `"${x}"`).join(", ") || "(none)"}`;
}

/**
 * Whether a finding's path (or evidence ref) names a lie field that code builds (#148): the drafter cannot fix it, so
 * an error there is demoted to warn (kept for the human reviewer; the writer's lie lint enforces the form). The field
 * name counts anywhere in the path (`lie.maintainStance`, `factOverrides.F-x.untruth.doNotAdd[0]`, ...).
 * @param path Finding path or evidence ref.
 * @returns The demotion reason, or undefined.
 */
export function codeBuiltLieField(path: string): string | undefined {
  const m = /\b(caughtWhen|maintainStance|doNotAdd)\b/.exec(path);
  return m ? `${m[1]} is built by the lie rule (#148), not by the drafter` : undefined;
}

/** Thrown when error findings remain after the repair rounds. */
export class AuditFailedError extends Error {
  constructor(readonly findings: AuditFinding[]) {
    super(`consistency audit failed after repair rounds:\n${findings.map((f) => `  [${f.severity}] ${f.path ?? ""}: ${f.message}${f.suggestion ? ` (fix: ${f.suggestion})` : ""}`).join("\n")}`);
    this.name = "AuditFailedError";
  }
}

/** Rule added to the auditor's system prompt when an age-scope note is given (D-CM102). */
const AGE_SCOPE_RULE = "AGE SCOPE. The section 'Age scope of this condition' states the age range this case may be written for, with its medical basis. Any guideline excerpt that quotes an age range (for example 'The authored case is written for ... aged ...') describes the single authored EXAMPLE case and is not a limit: a persona inside the stated age scope is NOT a contradiction with that excerpt and must not be reported as an error because of age alone. Still report, with the usual evidence, any fact, course or wording that is medically implausible for THIS persona's age (for example a history longer than the person's life, or a fact that cannot exist at that age). Check durations against the age (onset age plus duration, years since quitting plus pack-years). A fact that is merely uncommon for the age is at most a warn; a fact that is impossible at that age, or contradicts the guideline excerpts, remains an error.";

/**
 * Build the auditor messages.
 * @param a.disease Disease module.
 * @param a.persona Persona draft.
 * @param a.binding Binding to audit.
 * @param a.assembly Assembly data.
 * @param a.excerpts Cited guideline excerpts (rendered text) to check the facts against; may be empty.
 * @param a.previous Findings of the previous round (the drafter has revised the case since); empty in round 0.
 * @param a.ageScope Age-scope note (module age band and its sources); only when the persona lies outside the authored example case's range (D-CM102). Adds a rule and a section; absent = the unchanged @4 prompt.
 * @returns System and user message.
 */
export function buildAuditMessages(a: { disease: DiseaseModule; persona: PersonaDraft; binding: Binding; assembly: Assembly; excerpts?: string; previous?: AuditFinding[]; ageScope?: string }): Msg[] {
  const facts = baseFacts(a.disease, a.assembly);
  const eff = facts.map(({ fact }) => {
    const o = a.binding.factOverrides[fact.id];
    return `- ${fact.id}: truth "${fact.truth}" -> patient says "${o?.lay ?? fact.lay}"${o?.vague ? ` (first vague: "${o.vague}")` : ""}${o?.untruth ? ` | LIE (intended, not an error): says "${o.untruth.kind === "lie" ? o.untruth.stated : ""}"` : ""}`;
  });
  const lies = Object.entries(a.binding.factOverrides).flatMap(([id, o]) => (o.untruth?.kind === "lie" ? [renderLie(id, o.untruth)] : []));
  const system = [
    `You are a strict consistency checker for a simulated-patient case (prompt ${auditPromptVersion(a.ageScope)}). You do not write the case; you only find problems.`,
    "Medical checks: (1) every lay statement is supported by the fact's truth (the patient says no more than the truth contains; intended lies are not errors); (2) the course of the complaint is plausible for the condition; (3) nothing contradicts the pertinent negatives; (4) the patient's own ideas and fears do not state a diagnosis in medical language; (5) the facts and the course fit the guideline excerpts given below (a history that contradicts the excerpts, e.g. a new or worsening pattern in a stable-disease case, is an error).",
    "World checks: job, family members and names, place, age and household in the opener, mood, ICE and wording match the persona profile and each other.",
    "Lie checks (only if a lie is listed; whether and about what the patient lies is decided by the case rules and is not an error): `stated` is a false, played-down claim on the lie's fact, in lay words, and differs from the truth; `onCaught` is a short description of the reaction when caught, fitting the persona; `maintainStance` is a description of behaviour (not a spoken line, no admission); `doNotAdd` lists concrete details of the lie's topic the patient must not volunteer (not rules such as 'digits' or 'medical terms'). A malformed `stated` or `onCaught` is an error with the fact id as evidence ref; `caughtWhen`, `maintainStance` and `doNotAdd` are set by the case rules, so report problems with them as warn (path factOverrides.<id>.untruth.<field>).",
    "SEVERITY RUBRIC. error ONLY for (a) a concrete contradiction with a NAMED fact (F-... / S-... / N-... id) or a cited guideline excerpt (E..), (b) a world inconsistency with the persona's dataset facts (age, job, household, region, family names), or (c) a malformed `stated` or `onCaught` of a lie (see the lie checks). Everything else - style, wording, tone, plausibility opinions, things the persona merely does not mention, 'not established by the biography' - is at most warn. A patient wanting something checked, worrying, or hesitating is not a contradiction. When unsure, use warn.",
    "EVIDENCE. Every finding carries evidence {ref, quote}: ref = the fact id (also for its lie fields), excerpt id, binding field (opener, mood, innerMonologue, exitLine, ice[n].text) or persona field (persona, biography, age, occupation, household, region) that holds the conflicting text, and quote = the exact conflicting words copied from that source. An error without a valid ref and an exactly quoted text is automatically downgraded to warn; for warn/info the evidence may be empty strings.",
    "For each finding give the path (e.g. opener, ice[1].text, factOverrides.F-smoking.lay, factOverrides.F-alcohol.untruth.onCaught), the problem and a concrete fix without any numbers. Report only real problems; return an empty list if there are none.",
    "REPAIR ROUNDS. If previous findings are listed, the drafter has revised the case since. In `previous` state for EACH one (by its P-id) whether it is fixed or not_fixed in the text you now see, with a short note. Report a finding again only if it is still present. New errors in a later round must satisfy the same evidence rule; do not move the goalposts with new opinions.",
    ...(a.ageScope ? [AGE_SCOPE_RULE] : []),
    "Answer with one JSON object matching the schema.",
  ].join("\n");
  const user = [
    `Persona:\n${personaProfile(a.persona)}`,
    `Condition: ${a.disease.label}`,
    `Fact truths and what the patient says:\n${eff.join("\n")}`,
    `Facts (reference):\n${renderFacts(facts)}`,
    ...(a.ageScope ? [`Age scope of this condition (judge the persona's age against this, not against the authored example case):\n${a.ageScope}`] : []),
    ...(a.excerpts ? [`Guideline excerpts cited by the module (check against these):\n${a.excerpts}`] : []),
    `Pertinent negatives (patient does NOT have): ${a.disease.pertinentNegatives.map((n) => n.text).join("; ")}`,
    `Opener: "${a.binding.opener}"\nMood: ${a.binding.mood}\nInner monologue: ${a.binding.innerMonologue}\nExit line: "${a.binding.exitLine}"`,
    `ICE:\n${a.binding.ice.map((i, n) => `- ice[${n}] ${i.type} (reveal ${i.reveal}): ${i.text}`).join("\n")}`,
    `Lie (intended; check its fields):\n${lies.length ? lies.join("\n") : "none"}`,
    ...(a.previous?.length ? [`Previous round's findings (state fixed / not_fixed for each in "previous"):\n${a.previous.map((f, n) => `- P${n + 1} [${f.severity}] ${f.path ?? ""}: ${f.message}`).join("\n")}`] : []),
  ].join("\n\n");
  return [{ role: "system", content: system }, { role: "user", content: user }];
}

/**
 * Run the auditor once and apply the evidence rule (an error without valid evidence becomes a warn).
 * @param ctx Stage context.
 * @param disease Disease module.
 * @param persona Persona draft.
 * @param binding Binding to audit.
 * @param assembly Assembly data.
 * @param excerpts Rendered cited guideline excerpts (default none).
 * @param previous Findings of the previous round (default none).
 * @param round Round number (0-based, for the lock record).
 * @param ageScope Age-scope note (see {@link buildAuditMessages}); absent keeps the @4 prompt.
 * @returns Findings (id `audit-<area>-<n>`, severity after the evidence check) and the round record for the lock.
 */
export async function auditOnce(ctx: StageContext, disease: DiseaseModule, persona: PersonaDraft, binding: Binding, assembly: Assembly, excerpts = "", previous: AuditFinding[] = [], round = 0, ageScope?: string): Promise<{ findings: AuditFinding[]; record: AuditRound }> {
  const model = ctx.auditModel ?? ctx.llm.model;
  const reasoning = ctx.auditReasoning ?? "medium";
  const res = await ctx.llm.call({
    stage: "audit", promptVersion: auditPromptVersion(ageScope), model, seed: ctx.seed, schemaName: "case_audit", schema: AuditSchema, reasoning,
    messages: buildAuditMessages({ disease, persona, binding, assembly, excerpts, previous, ...(ageScope ? { ageScope } : {}) }),
  });
  ctx.recordPrompt("audit", auditPromptVersion(ageScope));
  ctx.recordModel("audit", model);
  const sources = evidenceSources({ disease, persona, binding, assembly, excerpts });
  const findings = res.output.findings.map((f, i): AuditFinding => {
    const problem = f.severity === "error" ? (codeBuiltLieField(f.path) ?? codeBuiltLieField(f.evidence.ref) ?? evidenceProblem(f, sources)) : undefined;
    return {
      id: `audit-${f.area}-${i + 1}`, source: "auditor", severity: problem ? "warn" : f.severity, path: f.path, message: f.problem, suggestion: f.fix,
      ...(f.evidence.ref || f.evidence.quote ? { evidence: f.evidence } : {}),
      ...(problem ? { demoted: `error downgraded to warn: ${problem}` } : {}),
    };
  });
  const record: AuditRound = {
    round, model, reasoning,
    findings: findings.map((f, i) => ({
      id: f.id, ...(f.path ? { path: f.path } : {}), area: res.output.findings[i]?.area ?? "", originalSeverity: res.output.findings[i]?.severity ?? f.severity, severity: f.severity, message: f.message,
      ...(f.evidence ? { evidence: f.evidence } : {}), ...(f.demoted ? { demoted: f.demoted } : {}),
    })),
    previous: res.output.previous,
  };
  ctx.recordAuditRound?.(record);
  return { findings, record };
}

/**
 * Audit and repair: error findings go back to the drafter, up to `maxRounds` times.
 * @param ctx Stage context.
 * @param disease Disease module.
 * @param persona Persona draft.
 * @param binding First binding.
 * @param assembly Assembly data.
 * @param maxRounds Repair rounds (default 2).
 * @param excerpts Rendered cited guideline excerpts for the auditor (default none).
 * @param lieRule Lie-rule version for the repair redrafts (default {@link DEFAULT_LIE_RULE}; the same as the first draft, #163).
 * @param ageScope Age-scope note for the auditor (default none = unchanged @4 prompt).
 * @returns Final binding (marked audited) and the non-error findings.
 * @throws AuditFailedError if errors remain after the last round.
 */
export async function auditWithRepair(ctx: StageContext, disease: DiseaseModule, persona: PersonaDraft, binding: Binding, assembly: Assembly, maxRounds = 2, excerpts = "", lieRule: LieRuleVersion = DEFAULT_LIE_RULE, ageScope?: string): Promise<{ binding: Binding; findings: AuditFinding[] }> {
  let current = binding;
  let lastFindings: AuditFinding[] = [];
  for (let round = 0; ; round++) {
    const { findings } = await auditOnce(ctx, disease, persona, current, assembly, excerpts, lastFindings, round, ageScope);
    lastFindings = findings;
    const errors = findings.filter((f) => f.severity === "error");
    if (errors.length === 0) {
      const model = ctx.auditModel ?? ctx.llm.model;
      const done: Binding = { ...current, review: { status: "audited", scope: "persona", auditor: { model, passed: true, issues: findings.map((f) => `${f.path ?? ""}: ${f.message}`) } } };
      return { binding: done, findings };
    }
    if (round >= maxRounds) throw new AuditFailedError(errors);
    current = await draftBinding(ctx, disease, persona, assembly, { binding: current, findings: errors }, 2, lieRule);
  }
}
