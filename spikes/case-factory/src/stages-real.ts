/**
 * Real stage implementations (#128): disease module from the registry, persona (dataset row + seeded OCEAN +
 * enrichment), constraints (module + timeline, before and after fusion), fusion (binding drafter), audit (separate
 * model call with repair loop) and the pure assembler. The LLM client is the cached one from `ctx.llm`, so every call is
 * replayable. Each stage stays swappable through the `Stages` object (`stages.ts`).
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { assembleCase, baseFacts } from "./assemble.js";
import { bindingConstraints } from "./constraints/binding.js";
import { applyAssemblyV2, DEFAULT_ASSEMBLY_VERSION, deriveExposures, loadAssembly, loadAssemblyV2, resolveAssembly, type Assembly, type AssemblyV2, type AssemblyVersion, type ExposureDraw } from "./assembly.js";
import { auditWithRepair } from "./audit/audit.js";
import { draftBinding } from "./binding/draft.js";
import { LIE_RULE_FOR_MAP, type LieRuleVersion } from "./binding/lie.js";
import { householdClaims } from "./constraints/constraints.js";
import { explainResults } from "./constraints/explain.js";
import { ageScopeIds, citedIds, readExcerptFile, renderExcerpts } from "./guidelines.js";
import { ageScopeNote, evaluateModule } from "./constraints/module.js";
import { DiseaseModule as DiseaseModuleSchema } from "./disease/schema.js";
import { ENRICH_PROMPT_VERSION, ENRICH_PROMPT_VERSION_V3, ENRICH_PROMPT_VERSION_V4, type EnrichVersion, enrichmentSchemaOf, enrichPersona, type JsonLlm } from "./persona/enrich.js";
import { type AuthoredPersonaInput } from "./persona/authored.js";
import { pinnedCaseId, type PersonalityOverride } from "./persona/pin.js";
import { NAMES_VERSION, drawFirstName, drawSurname } from "./persona/names.js";
import { rowSubstream } from "./persona/prng.js";
import { formerOccupation, isRetired, occupationEnglish, stripInvisible } from "./persona/occupation.js";
import { DEFAULT_BEHAVIOUR_MAP, DEFAULT_ROWS_PATH, loadRows, samplePersona, type BehaviourMapVersion, type NemotronRow } from "./persona/sample.js";
import type { ConstraintRow, PersonaFacts } from "./constraints/types.js";
import type { AuditFinding, DiseaseModule, PersonaDraft, Stages, StageContext, Verdict } from "./types.js";

const SPIKE_DIR = join(import.meta.dirname, "..");
const REGISTRY_DIR = join(SPIKE_DIR, "registry", "diseases");

/** Thrown when the persona enrichment cannot be made pure/valid; carries the readable reasons. */
export class PersonaRejectedError extends Error {
  constructor(readonly reasons: string[]) {
    super(`persona rejected (purity lint / schema after repair rounds):\n${reasons.map((r) => `  ${r}`).join("\n")}`);
    this.name = "PersonaRejectedError";
  }
}

/** Options of {@link createRealStages}. */
export interface RealStagesOptions {
  /** Folder with `<slug>.module.json` and `<slug>.assembly.json` (default: the spike's registry). */
  registryDir?: string;
  /** Dataset rows file (default: the committed excerpt). */
  rowsPath?: string;
  /** Persona enrichment prompt version (default `persona-enrich@2`; `@3` = English occupation, former occupation, no-dialect rule, #149). */
  enrichVersion?: EnrichVersion;
  /**
   * Assembly version (#150). `assembly@1` (default) is the behaviour the committed replay cache was recorded with.
   * `assembly@2` adds the seeded smoking timeline, the medication fact, the GI-alarm pertinent negative and symmetric
   * under-threshold constraints; it changes the LLM prompts, so it needs a paid regenerate (cache miss on replay).
   */
  assemblyVersion?: AssemblyVersion;
  /**
   * OCEAN to behaviour mapping (default {@link DEFAULT_BEHAVIOUR_MAP}, #163). Another version changes the persona's
   * behaviour and so the binding and audit prompts: cached cases made with the default then replay with a miss.
   */
  behaviourMap?: BehaviourMapVersion;
  /**
   * Lie rule (#163). Default: the rule calibrated for the behaviour map ({@link LIE_RULE_FOR_MAP}), so the default is
   * `lie-rule@2` and `behaviourMap: "behaviour-map@1"` alone reproduces the pre-#163 cases.
   */
  lieRule?: LieRuleVersion;
  /**
   * Build from an authored case persona instead of a dataset row (#208, D-CM93): the persona stage and the pre-screen use it
   * (no LLM, no dataset); the person, personality and voice stay as written, and only the disease part is drafted. The caller
   * passes `authoredRow(...)` as the run's `row`.
   */
  authored?: AuthoredPersonaInput;
  /**
   * Pinned personality (#219): replaces the drawn OCEAN and behaviour BEFORE enrichment and binding, and adds a hash suffix to the
   * case id. Absent = drawn: no cache key and no case id changes. Ignored for an authored persona (it keeps its whole personality).
   */
  personalityOverride?: PersonalityOverride;
}

/**
 * Persona draft of an authored persona (pure, no LLM): identity and personality verbatim, constraint row from its demographics,
 * timeline facts from the assembly's exposure parameters. Job tenure, children and household claims are not known, so those
 * constraints have nothing to check.
 * @param a Authored persona.
 * @param exposures Timeline facts for the persona's age.
 * @param row Stand-in row ({@link authoredRow}).
 * @returns The draft.
 */
export function authoredDraft(a: AuthoredPersonaInput, exposures: PersonaFacts, row: number): PersonaDraft {
  const { persona } = a;
  const person = persona.person as PersonaDraft["person"] & { maritalStatus?: string; householdType?: string };
  return {
    id: `persona:authored-${a.baseCaseId}-${persona.id}`,
    schema: "vip-registry/0.1",
    review: { status: "reviewed", scope: "persona" },
    provenance: [{ kind: "author", ref: `${a.baseCaseId}/${persona.id}` }],
    rowIndex: row,
    person: persona.person,
    personality: persona.personality,
    family: "",
    hobbies: [],
    speechStyle: persona.personality.rules.do.join("; "),
    authored: { baseCaseId: a.baseCaseId, personaId: persona.id },
    constraintRow: {
      index: row,
      authored: true,
      age: person.age,
      sex: person.sex === "female" ? "female" : "male",
      ...(person.householdType ? { householdType: person.householdType } : {}),
      ...(person.maritalStatus ? { maritalStatus: person.maritalStatus } : {}),
    },
    facts: exposures,
  };
}

/**
 * Registry slug of a disease id (`disease:angina-stable` or `angina-stable`).
 * @param id Disease id from the CLI.
 * @returns Slug, validated as a safe file name part.
 * @throws On an unsafe id.
 */
export function slugOf(id: string): string {
  const slug = id.replace(/^disease:/, "");
  if (!/^[a-z0-9][a-z0-9-]*$/.test(slug)) throw new Error(`unsafe disease id "${id}"`);
  return slug;
}

/**
 * Map constraint results to a verdict (reasons are the `explain` lines).
 * @param label Disease label.
 * @param row Dataset row facts.
 * @param results Constraint results.
 * @returns Verdict with one finding per result.
 */
export function verdictOf(label: string, row: ConstraintRow, results: ReturnType<typeof evaluateModule>): Verdict {
  const ex = explainResults(label, row, results);
  return {
    ok: ex.accepted,
    findings: results.map((r, i) => ({
      id: r.id,
      source: "constraint" as const,
      severity: r.level === "hard" && !r.ok ? ("error" as const) : r.level === "warn" && !r.ok ? ("warn" as const) : ("info" as const),
      message: ex.lines[i] ?? r.reason,
      passed: r.ok,
    })),
  };
}

/**
 * Constraint row of a dataset row.
 * @param index Row index.
 * @param row Dataset row.
 * @returns Row facts for the constraint layer.
 */
function constraintRowOf(index: number, row: NemotronRow): ConstraintRow {
  return { index, age: row.age, sex: row.sex === "Weiblich" ? "female" : "male", householdType: row.household_type, maritalStatus: row.marital_status };
}

/**
 * Timeline facts that follow from the assembly's exposure parameters and the age alone (no LLM).
 * @param assembly Assembly data.
 * @param age Persona age.
 * @param draw Seed and row for the seeded `assembly@2` draws.
 * @returns Smoking and hypertension facts (only those the assembly defines).
 */
function exposureFacts(assembly: Assembly, age: number, draw: ExposureDraw): PersonaFacts {
  const d = deriveExposures(assembly, age, draw);
  return {
    ...(d.smoking ? { smoking: { startAge: d.smoking.startAge, packsPerDay: d.smoking.packsPerDay, packYears: d.smoking.packYears } } : {}),
    ...(d.hypertension ? { hypertension: { yearsAgo: d.hypertension.yearsAgo } } : {}),
  };
}

/**
 * Create the real stages.
 * @param opts Registry and dataset locations.
 * @returns A `Stages` object.
 */
export function createRealStages(opts: RealStagesOptions = {}): Stages {
  const dir = opts.registryDir ?? REGISTRY_DIR;
  const behaviourMap = opts.behaviourMap ?? DEFAULT_BEHAVIOUR_MAP;
  const lieRule = opts.lieRule ?? LIE_RULE_FOR_MAP[behaviourMap];
  const version = opts.assemblyVersion ?? DEFAULT_ASSEMBLY_VERSION;
  const assemblies = new Map<string, { assembly: Assembly; text: string; overlay?: { overlay: AssemblyV2; text: string } }>();

  /**
   * Load (and cache) the assembly data of a disease, recording its hash for the lock.
   * @param ctx Stage context.
   * @returns Assembly data.
   */
  const assemblyOf = (ctx: StageContext): Assembly => {
    const slug = slugOf(ctx.disease);
    let a = assemblies.get(slug);
    if (!a) {
      const base = loadAssembly(join(dir, `${slug}.assembly.json`));
      if (version === "assembly@2") {
        const overlay = loadAssemblyV2(join(dir, `${slug}.assembly-v2.json`));
        const redFlagIds = (JSON.parse(readFileSync(join(dir, `${slug}.module.json`), "utf8")) as { redFlags?: { id: string }[] }).redFlags?.map((r) => r.id) ?? [];
        a = { assembly: applyAssemblyV2(base.assembly, overlay.overlay, redFlagIds), text: base.text, overlay };
      } else a = base;
      assemblies.set(slug, a);
    }
    if (a.overlay) {
      ctx.recordInput(`registry/diseases/${slug}.assembly-v2.json`, a.overlay.text);
      ctx.recordPrompt("assembly", version);
    }
    // Record on every run, not only on the first load: a long-lived Stages instance (the #142 server) runs many
    // pipelines, and each lock needs the assembly hash (MN, 2026-11-28).
    ctx.recordInput(`registry/diseases/${slug}.assembly.json`, a.text);
    return a.assembly;
  };

  const excerpts = new Map<string, string>();
  /** Rendered age-scope excerpts per disease slug (D-CM102): only used in the auditor's age-scope note. */
  const ageScopeExcerpts = new Map<string, string>();

  /**
   * Resolved assembly (age-relative numbers filled in) for a persona.
   * @param ctx Stage context.
   * @param persona Persona draft.
   * @returns Assembly with placeholders replaced.
   */
  const assemblyFor = (ctx: StageContext, persona: PersonaDraft): Assembly => resolveAssembly(assemblyOf(ctx), persona.person.age, { seed: ctx.seed, row: persona.rowIndex });

  return {
    async disease(ctx): Promise<DiseaseModule> {
      const slug = slugOf(ctx.disease);
      const text = readFileSync(join(dir, `${slug}.module.json`), "utf8");
      ctx.recordInput(`registry/diseases/${slug}.module.json`, text);
      assemblyOf(ctx);
      const parsed = DiseaseModuleSchema.parse(JSON.parse(text));
      // assembly@2: symmetric under-threshold constraints (same mechanism and weight for both sexes), by id from the overlay
      const overrides = assemblies.get(slug)?.overlay?.overlay.constraintOverrides ?? [];
      const module: DiseaseModule = overrides.length
        ? { ...parsed, constraints: parsed.constraints.map((c) => {
            const o = overrides.find((x) => x.id === c.id);
            return o ? { ...c, strength: o.strength, ...(o.weight !== undefined ? { weight: o.weight } : {}) } : c;
          }) }
        : parsed;
      const excerptText = readExcerptFile(SPIKE_DIR, module.source.excerptFile);
      ctx.recordInput(module.source.excerptFile, excerptText);
      const scopeIds = ageScopeIds(excerptText);
      excerpts.set(slug, renderExcerpts(excerptText, citedIds(module).filter((id) => !scopeIds.includes(id))));
      ageScopeExcerpts.set(slug, renderExcerpts(excerptText, citedIds(module).filter((id) => scopeIds.includes(id))));
      return module;
    },

    async prescreen(ctx, disease): Promise<Verdict> {
      if (opts.authored) {
        const d = authoredDraft(opts.authored, exposureFacts(assemblyOf(ctx), opts.authored.persona.person.age, { seed: ctx.seed, row: ctx.row }), ctx.row);
        return verdictOf(disease.label, d.constraintRow, evaluateModule(disease, d.constraintRow, d.facts));
      }
      const seeded = samplePersona(loadRows(opts.rowsPath ?? DEFAULT_ROWS_PATH), ctx.seed, ctx.row);
      const row = constraintRowOf(seeded.rowIndex, seeded.row);
      return verdictOf(disease.label, row, evaluateModule(disease, row, exposureFacts(assemblyOf(ctx), row.age, { seed: ctx.seed, row: seeded.rowIndex })));
    },

    async persona(ctx): Promise<PersonaDraft> {
      if (opts.authored) {
        ctx.recordInput(`authored-persona:${opts.authored.baseCaseId}/${opts.authored.persona.id}`, JSON.stringify(opts.authored.persona));
        ctx.recordPrompt("behaviour-map", "authored");
        return authoredDraft(opts.authored, exposureFacts(assemblyOf(ctx), opts.authored.persona.person.age, { seed: ctx.seed, row: ctx.row }), ctx.row);
      }
      const rows = loadRows(opts.rowsPath ?? DEFAULT_ROWS_PATH);
      const drawn = samplePersona(rows, ctx.seed, ctx.row, behaviourMap);
      const seeded = opts.personalityOverride ? { ...drawn, ocean: opts.personalityOverride.ocean, behaviour: opts.personalityOverride.behaviour } : drawn;
      if (opts.personalityOverride) ctx.recordPrompt("personality-pin", "pin@1");
      ctx.recordInput(`dataset-row:${seeded.rowIndex}`, JSON.stringify(seeded.row));
      const sex = seeded.row.sex === "Weiblich" ? "female" : "male";
      // Name drawn in code from streams keyed on (seed, row) (#146, research 07 2.2): the LLM never picks it.
      const firstName = drawFirstName(rowSubstream(ctx.seed, seeded.rowIndex, "firstname"), sex, seeded.row.age);
      const surname = drawSurname(rowSubstream(ctx.seed, seeded.rowIndex, "surname"));
      const fullName = `${firstName} ${surname}`;
      const version: EnrichVersion = opts.enrichVersion ?? ENRICH_PROMPT_VERSION_V3; // #149: default since the paid regenerate of 2026-11-28 23:10
      const v3 = version === ENRICH_PROMPT_VERSION_V3 || version === ENRICH_PROMPT_VERSION_V4;
      const rowDe = stripInvisible(seeded.row.occupation).trim();
      const former = v3 && isRetired(seeded.row) ? formerOccupation(ctx.seed, seeded.rowIndex) : undefined;
      if (v3) ctx.recordInput(`dataset-occupation-de:${rowDe}`, rowDe);
      const jsonLlm: JsonLlm = {
        async json(req) {
          const res = await ctx.llm.call({
            stage: "persona-enrich", promptVersion: version, schema: enrichmentSchemaOf(version), schemaName: req.schemaName, seed: ctx.seed,
            messages: [{ role: "system", content: req.system }, { role: "user", content: req.user }],
          });
          return res.output;
        },
      };
      const r = await enrichPersona(jsonLlm, seeded.row, seeded.ocean, fullName, 2, { version, ...(former ? { formerOccupation: former } : {}) });
      ctx.recordPrompt("persona-enrich", version);
      ctx.recordPrompt("behaviour-map", behaviourMap);
      ctx.recordPrompt("names", NAMES_VERSION);
      ctx.recordModel("persona-enrich", ctx.llm.model);
      if (!r.ok || !r.enrichment) {
        throw new PersonaRejectedError([...r.findings.map((f) => f.reason), ...(r.schemaErrors ?? [])]);
      }
      const e = r.enrichment;
      const row = seeded.row;
      const crow = constraintRowOf(seeded.rowIndex, row);
      const facts: PersonaFacts = {
        ...exposureFacts(assemblyOf(ctx), row.age, { seed: ctx.seed, row: seeded.rowIndex }),
        yearsInCurrentJob: e.yearsInCurrentJob,
        children: e.children.map((c) => ({ age: c.age })),
        // #206: the household follows from the dataset row in code; the LLM's booleans (@2/@3) are not trusted.
        claims: householdClaims(crow),
      };
      return {
        id: `persona:r${seeded.rowIndex}-s${ctx.seed}`,
        schema: "vip-registry/0.1",
        review: { status: "llm_drafted", scope: "persona" },
        provenance: [
          { kind: "dataset", ref: row.uuid, licence: "CC BY 4.0", url: "https://huggingface.co/datasets/nvidia/Nemotron-Personas-Germany" },
          { kind: "llm", model: ctx.llm.model, promptHash: version },
        ],
        rowIndex: seeded.rowIndex,
        person: {
          name: fullName, age: row.age, sex, biography: e.biography,
          maritalStatus: row.marital_status, migrationBackground: row.migration_background, householdType: row.household_type,
          housingTenure: row.housing_tenure, education: row.education_level, employmentStatus: row.employment_status,
          jobPosition: row.job_position, industry: row.industry, occupation: v3 ? (isRetired(row) ? "retired" : (occupationEnglish(rowDe) ?? rowDe)) : row.occupation, kreis: row.kreis, region: row.bundesland,
          country: row.country, personaSource: { dataset: "nvidia/Nemotron-Personas-Germany", rowId: row.uuid, licence: "CC BY 4.0" },
        } as PersonaDraft["person"],
        personality: {
          ocean: seeded.ocean,
          behaviour: seeded.behaviour,
          rules: { do: [e.speechStyle], never: [] },
          voice: { ttsVoiceId: sex === "female" ? "marin" : "cedar", allowedTags: ["sighs", "hesitates", "laughs", "clears_throat"] },
        },
        family: e.family,
        hobbies: e.hobbies,
        speechStyle: e.speechStyle,
        constraintRow: crow,
        facts,
        ...(v3 ? { occupationDe: rowDe, ...(former ? { formerOccupation: former } : {}) } : {}),
      };
    },

    async constraints(ctx, disease, persona, binding): Promise<Verdict> {
      const base = verdictOf(disease.label, persona.constraintRow, evaluateModule(disease, persona.constraintRow, persona.facts));
      if (!binding) return base;
      // Post-binding run: also check the final binding (identity and fact ids), not only the row's facts again.
      const factIds = baseFacts(disease, assemblyFor(ctx, persona)).map((f) => f.fact.id);
      const extra = bindingConstraints({ personaId: persona.id, diseaseId: disease.id, factIds }, binding);
      return {
        ok: base.ok && !extra.some((r) => r.level === "hard" && !r.ok),
        findings: [...base.findings, ...extra.map((r) => ({ id: r.id, source: "constraint" as const, severity: r.ok ? ("info" as const) : ("error" as const), message: r.reason, passed: r.ok }))],
      };
    },

    async fusion(ctx, disease, persona) {
      return draftBinding(ctx, disease, persona, assemblyFor(ctx, persona), undefined, 2, lieRule);
    },

    async audit(ctx, disease, persona, binding) {
      // Keep-person runs only (D-CM102): dataset-row audits keep the @4 prompt so the committed replay cache (t2dm rows aged 61-73 were audited outside the authored range) still replays.
      const ageScope = opts.authored ? ageScopeNote(disease, persona.constraintRow, ageScopeExcerpts.get(slugOf(ctx.disease)) ?? "") : undefined;
      const r = await auditWithRepair(ctx, disease, persona, binding, assemblyFor(ctx, persona), 2, excerpts.get(slugOf(ctx.disease)) ?? "", lieRule, ageScope);
      ctx.recordFindings(r.findings);
      return r;
    },

    async assemble(ctx, disease, persona, binding) {
      const made = assembleCase({ disease, persona, binding, assembly: assemblyFor(ctx, persona), row: ctx.row, seed: ctx.seed, assemblyVersion: version });
      return opts.personalityOverride && !opts.authored ? { ...made, caseId: pinnedCaseId(made.caseId, opts.personalityOverride) } : made;
    },
  };
}
