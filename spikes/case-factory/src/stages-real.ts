/**
 * Real stage implementations (#128): disease module from the registry, persona (dataset row + seeded OCEAN +
 * enrichment), constraints (module + timeline, before and after fusion), fusion (binding drafter), audit (separate
 * model call with repair loop) and the pure assembler. The LLM client is the cached one from `ctx.llm`, so every call is
 * replayable. Each stage stays swappable through the `Stages` object (`stages.ts`).
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { assembleCase } from "./assemble.js";
import { loadAssembly, type Assembly } from "./assembly.js";
import { auditWithRepair } from "./audit/audit.js";
import { draftBinding } from "./binding/draft.js";
import { explainResults } from "./constraints/explain.js";
import { evaluateModule } from "./constraints/module.js";
import { DiseaseModule as DiseaseModuleSchema } from "./disease/schema.js";
import { ENRICH_PROMPT_VERSION, EnrichmentSchema, enrichPersona, type JsonLlm } from "./persona/enrich.js";
import { substream } from "./persona/prng.js";
import { DEFAULT_ROWS_PATH, loadRows, samplePersona } from "./persona/sample.js";
import type { ConstraintRow, PersonaFacts } from "./constraints/types.js";
import type { AuditFinding, DiseaseModule, PersonaDraft, Stages, StageContext, Verdict } from "./types.js";

const REGISTRY_DIR = join(import.meta.dirname, "..", "registry", "diseases");

/** Common German surnames; the persona's surname is picked by code from a seeded stream (the LLM only writes a first name). */
const SURNAMES = ["Müller", "Schmidt", "Schneider", "Fischer", "Weber", "Meyer", "Wagner", "Becker", "Schulz", "Hoffmann", "Koch", "Richter", "Klein", "Wolf", "Schröder", "Neumann", "Braun", "Zimmermann", "Krüger", "Hartmann"];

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
 * Create the real stages.
 * @param opts Registry and dataset locations.
 * @returns A `Stages` object.
 */
export function createRealStages(opts: RealStagesOptions = {}): Stages {
  const dir = opts.registryDir ?? REGISTRY_DIR;
  const assemblies = new Map<string, Assembly>();

  /**
   * Load (and cache) the assembly data of a disease, recording its hash for the lock.
   * @param ctx Stage context.
   * @returns Assembly data.
   */
  const assemblyOf = (ctx: StageContext): Assembly => {
    const slug = slugOf(ctx.disease);
    let a = assemblies.get(slug);
    if (!a) {
      const loaded = loadAssembly(join(dir, `${slug}.assembly.json`));
      ctx.recordInput(`registry/diseases/${slug}.assembly.json`, loaded.text);
      a = loaded.assembly;
      assemblies.set(slug, a);
    }
    return a;
  };

  return {
    async disease(ctx): Promise<DiseaseModule> {
      const slug = slugOf(ctx.disease);
      const text = readFileSync(join(dir, `${slug}.module.json`), "utf8");
      ctx.recordInput(`registry/diseases/${slug}.module.json`, text);
      assemblyOf(ctx);
      return DiseaseModuleSchema.parse(JSON.parse(text));
    },

    async persona(ctx): Promise<PersonaDraft> {
      const rows = loadRows(opts.rowsPath ?? DEFAULT_ROWS_PATH);
      const seeded = samplePersona(rows, ctx.seed, ctx.row);
      ctx.recordInput(`dataset-row:${seeded.rowIndex}`, JSON.stringify(seeded.row));
      const jsonLlm: JsonLlm = {
        async json(req) {
          const res = await ctx.llm.call({
            stage: "persona-enrich", promptVersion: ENRICH_PROMPT_VERSION, schema: EnrichmentSchema, schemaName: req.schemaName, seed: ctx.seed,
            messages: [{ role: "system", content: req.system }, { role: "user", content: req.user }],
          });
          return res.output;
        },
      };
      const r = await enrichPersona(jsonLlm, seeded.row, seeded.ocean);
      ctx.recordPrompt("persona-enrich", ENRICH_PROMPT_VERSION);
      ctx.recordModel("persona-enrich", ctx.llm.model);
      if (!r.ok || !r.enrichment) {
        throw new PersonaRejectedError([...r.findings.map((f) => f.reason), ...(r.schemaErrors ?? [])]);
      }
      const e = r.enrichment;
      const row = seeded.row;
      const sex = row.sex === "Weiblich" ? "female" : "male";
      const surname = SURNAMES[substream(ctx.seed, "surname").int(SURNAMES.length)] ?? "Müller";
      const facts: PersonaFacts = {
        yearsInCurrentJob: e.yearsInCurrentJob,
        children: e.children.map((c) => ({ age: c.age })),
        claims: [...(e.partnerLivesWithPerson ? (["lives-with-partner"] as const) : []), ...(e.children.some((c) => c.livesWithPerson) ? (["child-at-home"] as const) : [])],
      };
      return {
        id: `persona:r${seeded.rowIndex}-s${ctx.seed}`,
        schema: "vip-registry/0.1",
        review: { status: "llm_drafted", scope: "persona" },
        provenance: [
          { kind: "dataset", ref: row.uuid, licence: "CC BY 4.0", url: "https://huggingface.co/datasets/nvidia/Nemotron-Personas-Germany" },
          { kind: "llm", model: ctx.llm.model, promptHash: ENRICH_PROMPT_VERSION },
        ],
        rowIndex: seeded.rowIndex,
        person: {
          name: `${e.firstName} ${surname}`, age: row.age, sex, biography: e.biography,
          maritalStatus: row.marital_status, migrationBackground: row.migration_background, householdType: row.household_type,
          housingTenure: row.housing_tenure, education: row.education_level, employmentStatus: row.employment_status,
          jobPosition: row.job_position, industry: row.industry, occupation: row.occupation, kreis: row.kreis, region: row.bundesland,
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
        constraintRow: { index: seeded.rowIndex, age: row.age, sex, householdType: row.household_type, maritalStatus: row.marital_status },
        facts,
      };
    },

    async constraints(_ctx, disease, persona): Promise<Verdict> {
      return verdictOf(disease.label, persona.constraintRow, evaluateModule(disease, persona.constraintRow, persona.facts));
    },

    async fusion(ctx, disease, persona) {
      return draftBinding(ctx, disease, persona, assemblyOf(ctx));
    },

    async audit(ctx, disease, persona, binding) {
      const r = await auditWithRepair(ctx, disease, persona, binding, assemblyOf(ctx));
      ctx.recordFindings(r.findings);
      return r;
    },

    async assemble(ctx, disease, persona, binding) {
      return assembleCase({ disease, persona, binding, assembly: assemblyOf(ctx), row: ctx.row, seed: ctx.seed });
    },
  };
}
