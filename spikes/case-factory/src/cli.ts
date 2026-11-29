/**
 * Case-factory CLI (#128): `npm run case -- generate|explain|report ...`.
 *
 *   generate --disease <id> --row <n> --seed <s> [--live] [--max-usd 1.5] [--max-usd-total <usd>] [--budget-ledger <file>]
 *            [--model gpt-5.4-mini] [--audit-model <m>] [--behaviour-map 1|2] [--lie-rule 1|2]
 *   explain  --disease <id> --row <n> [--seed <s>] [--live] [--behaviour-map 1|2] [--lie-rule 1|2]
 *   verify   [<lock file>...]   replay each case from its lock (replay only, free) and compare hashes; default: all of cases/generated; exit 1 on a difference
 *   report   [--dir cases/generated] [--trace] [--json] | report --sample <n> [--behaviour-map 1|2] [--lie-rule 1|2] [--json]   (free, #161)
 *
 * Default is replay (free, cache only). `--live` is paid: it needs CM's yes and a BUDGET line first.
 * `--max-usd` caps the spend of THIS PROCESS only. Spend across processes accumulates in the ledger file
 * (`--budget-ledger`, default `spikes/case-factory/cache/spend.json`, local and gitignored) and is capped by `--max-usd-total` if given.
 */
import { existsSync, readdirSync } from "node:fs";
import { basename, join } from "node:path";
import { parseArgs } from "node:util";
import { createUsageRecorder } from "../../../packages/engine/src/usage/recorder.js";
import { findRepoRoot } from "../../../packages/engine/src/engine/config.js";
import { createCachedLlm, DEFAULT_MODEL, readLedger } from "./llm.js";
import { defaultOutDir, explain, generate } from "./pipeline.js";
import { ENRICH_PROMPT_VERSION, ENRICH_PROMPT_VERSION_V3, ENRICH_PROMPT_VERSION_V4, type EnrichVersion } from "./persona/enrich.js";
import { ASSEMBLY_VERSIONS, DEFAULT_ASSEMBLY_VERSION, type AssemblyVersion } from "./assembly.js";
import { authoredRow, loadAuthoredPerson } from "./persona/authored.js";
import { verifyLock } from "./verify.js";
import { createRealStages } from "./stages-real.js";
import { lintsFor } from "./lints.js";
import { DEFAULT_BEHAVIOUR_MAP, loadRows, parseBehaviourMap, type BehaviourMapVersion } from "./persona/sample.js";
import { LIE_RULE_FOR_MAP, parseLieRule, type LieRuleVersion } from "./binding/lie.js";
import { batchReport, caseRows, loadGeneratedCases, renderBatchReport, renderSampleReport, sampleReport } from "./review/report.js";
import type { Stages } from "./types.js";

/** Parsed command line. */
export interface CliArgs {
  command: "generate" | "explain";
  disease: string;
  row: number;
  /** `<caseId>/<personaId>` of an authored persona kept as written (#208, D-CM93); then `row` is its stand-in row (`--row` not needed). */
  person?: string;
  seed: number;
  live: boolean;
  /** Spend cap for this process only. */
  maxUsd: number;
  /** Cap on the ledger total across processes (none if omitted). */
  maxUsdTotal?: number;
  /** Spend ledger file. */
  budgetLedger: string;
  model: string;
  /** Model of the separate consistency auditor (default: same as `model`). */
  auditModel?: string;
  /** Reasoning effort of the auditor (default "medium"; offline, latency does not matter). */
  auditReasoning: "none" | "low" | "medium" | "high";
  enrichVersion: EnrichVersion;
  /** Assembly version (#150); default `assembly@1` keeps the committed replay cache valid. */
  assembly: AssemblyVersion;
  /** OCEAN to behaviour mapping (default {@link DEFAULT_BEHAVIOUR_MAP}, #163). */
  behaviourMap: BehaviourMapVersion;
  /** Lie rule (default: the one calibrated for `behaviourMap`, {@link LIE_RULE_FOR_MAP}; #163). */
  lieRule: LieRuleVersion;
}

/** Parsed `report` command line (#161). */
export interface ReportArgs {
  command: "report";
  /** Folder of generated cases (default `<repo>/cases/generated`). */
  dir?: string;
  /** Sampler-only report over this many draws instead of case files. */
  sample?: number;
  behaviourMap: BehaviourMapVersion;
  /** Lie rule for the sampler's lie rate (default: the one calibrated for `behaviourMap`). */
  lieRule: LieRuleVersion;
  trace: boolean;
  json: boolean;
}

/** Default spend ledger (local per-machine counter, gitignored; the team ledger is coordination/BUDGET.md). */
export const DEFAULT_LEDGER = join(import.meta.dirname, "..", "cache", "spend.json");

/** Usage text (also printed on `--help`). */
export const USAGE = `usage: case generate|explain --disease <id> (--row <n> | --person <caseId>/<personaId>) [--seed <s>] [--live] [--max-usd 1.5] [--max-usd-total <usd>] [--budget-ledger <file>] [--model <m>] [--audit-model <m>] [--audit-reasoning medium] [--assembly assembly@1|assembly@2]
  --live              paid calls (needs an explicit yes); default is free replay from the cache
  --max-usd <usd>     spend cap for THIS PROCESS only (default 1.5); a second process starts again at 0
  --max-usd-total     cap on the ledger total across all processes (off if omitted)
  --audit-reasoning   reasoning effort of the auditor only: none|low|medium|high (default medium; the drafter is unchanged)
  --enrich-version    persona enrichment prompt: 2 (default, committed cache) or 3 (English occupation, former occupation, no-dialect rule; needs a paid regenerate, #149) or 4 (like 3, household facts from the dataset row, no household booleans; #206; new cache keys, paid)
  --assembly          assembly version: assembly@1 (default, committed cache) | assembly@2 (#150 fixes; changes the prompts, so replay needs a paid regenerate)
  --budget-ledger     file that accumulates spend across processes (default spikes/case-factory/cache/spend.json)
  --behaviour-map     OCEAN to behaviour mapping: 1 or 2 (default ${DEFAULT_BEHAVIOUR_MAP.slice(-1)}); a non-default map misses the replay cache of committed cases
  --lie-rule          lie rule: 1 or 2 (default: the one calibrated for the behaviour map, map 1 -> 1, map 2 -> 2; #163)
usage: case verify [<lock file>...]    replay committed cases from their locks (free, replay only), compare output and input hashes
       case report [--dir <folder>] [--trace] [--json]          batch diversity report over generated cases (free)
       case report --sample <n> [--behaviour-map 1|2] [--lie-rule 1|2] [--json]  sampler-only report: names, behaviour rates, lie rate (free, no LLM)`;

/**
 * Parse the `report` command line (#161).
 * @param argv Arguments including the command.
 * @returns Parsed args.
 * @throws On an unknown option or a bad number.
 */
export function parseReportArgs(argv: string[]): ReportArgs {
  const { values } = parseArgs({
    args: argv,
    allowPositionals: true,
    strict: true,
    options: {
      dir: { type: "string" },
      sample: { type: "string" },
      "behaviour-map": { type: "string" },
      "lie-rule": { type: "string" },
      trace: { type: "boolean", default: false },
      json: { type: "boolean", default: false },
    },
  });
  const sample = values.sample === undefined ? undefined : Number(values.sample);
  if (sample !== undefined && !(Number.isInteger(sample) && sample > 0)) throw new Error("--sample must be a positive integer");
  const behaviourMap = values["behaviour-map"] ? parseBehaviourMap(values["behaviour-map"]) : DEFAULT_BEHAVIOUR_MAP;
  return {
    command: "report",
    ...(values.dir ? { dir: values.dir } : {}),
    ...(sample !== undefined ? { sample } : {}),
    behaviourMap,
    lieRule: values["lie-rule"] ? parseLieRule(values["lie-rule"]) : LIE_RULE_FOR_MAP[behaviourMap],
    trace: values.trace ?? false,
    json: values.json ?? false,
  };
}

/**
 * Run the free `report` command (#161).
 * @param a Parsed args.
 * @param root Repo root.
 * @returns The text (or JSON) to print.
 */
export function runReport(a: ReportArgs, root: string): string {
  if (a.sample !== undefined) {
    const r = sampleReport(loadRows(), a.sample, a.behaviourMap, a.lieRule);
    return a.json ? JSON.stringify(r, null, 2) : renderSampleReport(r);
  }
  const r = batchReport(caseRows(loadGeneratedCases(a.dir ?? defaultOutDir(root))), loadRows());
  return a.json ? JSON.stringify(r, null, 2) : renderBatchReport(r, { trace: a.trace });
}

/**
 * Parse argv (after the script name).
 * @param argv Arguments.
 * @returns Parsed args.
 * @throws On an unknown command, a missing option or a non-numeric value.
 */
export function parseCliArgs(argv: string[]): CliArgs {
  const { values, positionals } = parseArgs({
    args: argv,
    allowPositionals: true,
    strict: true,
    options: {
      disease: { type: "string" },
      row: { type: "string" },
      person: { type: "string" },
      seed: { type: "string", default: "7" },
      live: { type: "boolean", default: false },
      "max-usd": { type: "string", default: "1.5" },
      model: { type: "string", default: DEFAULT_MODEL },
      "max-usd-total": { type: "string" },
      "budget-ledger": { type: "string", default: DEFAULT_LEDGER },
      "audit-model": { type: "string" },
      "audit-reasoning": { type: "string", default: "medium" },
      "enrich-version": { type: "string", default: "3" },
      assembly: { type: "string", default: DEFAULT_ASSEMBLY_VERSION },
      "behaviour-map": { type: "string" },
      "lie-rule": { type: "string" },
      help: { type: "boolean", default: false },
    },
  });
  const command = positionals[0];
  if (values.help) throw new Error(USAGE);
  if (command !== "generate" && command !== "explain") throw new Error(USAGE);
  if (!values.disease) throw new Error("--disease is required");
  if (values.person !== undefined && !/^[\w.-]+\/[\w.-]+$/.test(values.person)) throw new Error("--person must be <caseId>/<personaId>, e.g. angina-stable-001/P-worrier");
  const num = (name: string, v: string | undefined): number => {
    const n = Number(v);
    if (v === undefined || v === "" || !Number.isFinite(n)) throw new Error(`--${name} must be a number`);
    return n;
  };
  const reasoning = values["audit-reasoning"] ?? "medium";
  if (!["none", "low", "medium", "high"].includes(reasoning)) throw new Error("--audit-reasoning must be none|low|medium|high");
  if (!["2", "3", "4"].includes(values["enrich-version"] ?? "")) throw new Error("--enrich-version must be 2, 3 or 4");
  const assembly = values.assembly ?? DEFAULT_ASSEMBLY_VERSION;
  const behaviourMap = values["behaviour-map"] ? parseBehaviourMap(values["behaviour-map"]) : DEFAULT_BEHAVIOUR_MAP;
  if (!(ASSEMBLY_VERSIONS as readonly string[]).includes(assembly)) throw new Error(`--assembly must be ${ASSEMBLY_VERSIONS.join("|")}`);
  return {
    command,
    assembly: assembly as AssemblyVersion,
    enrichVersion: values["enrich-version"] === "4" ? ENRICH_PROMPT_VERSION_V4 : values["enrich-version"] === "3" ? ENRICH_PROMPT_VERSION_V3 : ENRICH_PROMPT_VERSION,
    auditReasoning: reasoning as CliArgs["auditReasoning"],
    disease: values.disease,
    row: values.person !== undefined && values.row === undefined ? 0 : num("row", values.row),
    ...(values.person !== undefined ? { person: values.person } : {}),
    seed: num("seed", values.seed),
    live: values.live ?? false,
    maxUsd: num("max-usd", values["max-usd"]),
    ...(values["max-usd-total"] !== undefined ? { maxUsdTotal: num("max-usd-total", values["max-usd-total"]) } : {}),
    budgetLedger: values["budget-ledger"] ?? DEFAULT_LEDGER,
    model: values.model ?? DEFAULT_MODEL,
    ...(values["audit-model"] ? { auditModel: values["audit-model"] } : {}),
    behaviourMap,
    lieRule: values["lie-rule"] ? parseLieRule(values["lie-rule"]) : LIE_RULE_FOR_MAP[behaviourMap],
  };
}

export { loadAuthoredPerson };

/**
 * Run the CLI.
 * @param argv Arguments after the script name.
 * @param injected Stage implementations (default: the real stages for `--enrich-version`, `--assembly`, `--behaviour-map` and `--lie-rule`).
 * @returns Process exit code.
 */
export async function main(argv: string[], injected?: Stages): Promise<number> {
  if (argv[0] === "verify") {
    const paths = argv.slice(1);
    const root = findRepoRoot();
    const lockPaths = paths.length ? paths : readdirSync(defaultOutDir(root)).filter((f) => f.endsWith(".lock.json")).sort().map((f) => join(defaultOutDir(root), f));
    let failed = 0;
    for (const p of lockPaths) {
      const r = await verifyLock(p, { root });
      console.log(`${r.ok ? "ok  " : "FAIL"} ${basename(p)}`);
      for (const d of r.diffs) console.log(`       ${d}`);
      if (!r.ok) failed++;
    }
    return failed ? 1 : 0;
  }
  if (argv[0] === "report") {
    try {
      console.log(runReport(parseReportArgs(argv), findRepoRoot()));
      return 0;
    } catch (e) {
      console.error(e instanceof Error ? e.message : String(e));
      return 2;
    }
  }
  const a = parseCliArgs(argv);
  const root = findRepoRoot();
  const authored = a.person ? loadAuthoredPerson(root, a.person) : undefined;
  if (authored) a.row = authoredRow(authored);
  const stages = injected ?? createRealStages({ ...(authored ? { authored } : {}), enrichVersion: a.enrichVersion, assemblyVersion: a.assembly, behaviourMap: a.behaviourMap, lieRule: a.lieRule });
  if (a.live) {
    const envFile = join(root, ".env");
    if (!process.env.OPENAI_API_KEY && existsSync(envFile)) process.loadEnvFile(envFile);
  }
  const recorder = a.live ? createUsageRecorder({ source: "cli", runId: `case-factory-${a.disease.replace(/[^\w-]/g, "-")}-r${a.row}-s${a.seed}` }) : undefined;
  const llm = createCachedLlm({ mode: a.live ? "live" : "replay", model: a.model, maxUsd: a.maxUsd, ledgerPath: a.budgetLedger, ...(a.maxUsdTotal !== undefined ? { maxUsdTotal: a.maxUsdTotal } : {}), ...(recorder ? { recorder } : {}) });
  try {
    if (a.command === "explain") {
      const { text } = await explain({ disease: a.disease, row: a.row, seed: a.seed, llm, stages, ...(a.auditModel ? { auditModel: a.auditModel } : {}), auditReasoning: a.auditReasoning });
      console.log(text);
    } else {
      const r = await generate({ disease: a.disease, row: a.row, seed: a.seed, llm, stages, outDir: defaultOutDir(root), lints: lintsFor(authored), ...(a.auditModel ? { auditModel: a.auditModel } : {}), auditReasoning: a.auditReasoning });
      console.log(`wrote ${r.casePath}\nwrote ${r.lockPath}`);
      for (const w of r.warnings) console.log(`warning: ${w}`);
    }
    return 0;
  } catch (e) {
    console.error(e instanceof Error ? `${e.name}: ${e.message}` : String(e));
    return 2;
  } finally {
    await recorder?.flush();
    if (a.live) console.log(`spent ~$${llm.spentUsd().toFixed(4)} in this process (cap $${a.maxUsd}, per process); ledger total $${readLedger(a.budgetLedger).totalUsd.toFixed(4)}${a.maxUsdTotal !== undefined ? ` (cap $${a.maxUsdTotal})` : ""} in ${a.budgetLedger}`);
  }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main(process.argv.slice(2)).then((c) => process.exit(c), (e) => {
    console.error(e instanceof Error ? e.message : String(e));
    process.exit(2);
  });
}
