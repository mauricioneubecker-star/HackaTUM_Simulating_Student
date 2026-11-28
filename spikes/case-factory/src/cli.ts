/**
 * Case-factory CLI (#128): `npm run case -- generate|explain ...`.
 *
 *   generate --disease <id> --row <n> --seed <s> [--live] [--max-usd 1.5] [--max-usd-total <usd>] [--budget-ledger <file>]
 *            [--model gpt-5.4-mini] [--audit-model <m>]
 *   explain  --disease <id> --row <n> [--seed <s>] [--live]
 *
 * Default is replay (free, cache only). `--live` is paid: it needs CM's yes and a BUDGET line first.
 * `--max-usd` caps the spend of THIS PROCESS only. Spend across processes accumulates in the ledger file
 * (`--budget-ledger`, default `spikes/case-factory/cache/spend.json`, committed) and is capped by `--max-usd-total` if given.
 */
import { existsSync } from "node:fs";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { createUsageRecorder } from "../../../packages/engine/src/usage/recorder.js";
import { findRepoRoot } from "../../../packages/engine/src/engine/config.js";
import { createCachedLlm, DEFAULT_MODEL, readLedger } from "./llm.js";
import { defaultOutDir, explain, generate } from "./pipeline.js";
import { ENRICH_PROMPT_VERSION, ENRICH_PROMPT_VERSION_V3, type EnrichVersion } from "./persona/enrich.js";
import { ASSEMBLY_VERSIONS, DEFAULT_ASSEMBLY_VERSION, type AssemblyVersion } from "./assembly.js";
import { createRealStages } from "./stages-real.js";
import { defaultLints } from "./lints.js";
import type { Stages } from "./types.js";

/** Parsed command line. */
export interface CliArgs {
  command: "generate" | "explain";
  disease: string;
  row: number;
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
}

/** Default spend ledger (committed, so the total survives across sessions). */
export const DEFAULT_LEDGER = join(import.meta.dirname, "..", "cache", "spend.json");

/** Usage text (also printed on `--help`). */
export const USAGE = `usage: case generate|explain --disease <id> --row <n> [--seed <s>] [--live] [--max-usd 1.5] [--max-usd-total <usd>] [--budget-ledger <file>] [--model <m>] [--audit-model <m>] [--audit-reasoning medium] [--assembly assembly@1|assembly@2]
  --live              paid calls (needs an explicit yes); default is free replay from the cache
  --max-usd <usd>     spend cap for THIS PROCESS only (default 1.5); a second process starts again at 0
  --max-usd-total     cap on the ledger total across all processes (off if omitted)
  --audit-reasoning   reasoning effort of the auditor only: none|low|medium|high (default medium; the drafter is unchanged)
  --enrich-version    persona enrichment prompt: 2 (default, committed cache) or 3 (English occupation, former occupation, no-dialect rule; needs a paid regenerate, #149)
  --assembly          assembly version: assembly@1 (default, committed cache) | assembly@2 (#150 fixes; changes the prompts, so replay needs a paid regenerate)
  --budget-ledger     file that accumulates spend across processes (default spikes/case-factory/cache/spend.json)`;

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
      seed: { type: "string", default: "7" },
      live: { type: "boolean", default: false },
      "max-usd": { type: "string", default: "1.5" },
      model: { type: "string", default: DEFAULT_MODEL },
      "max-usd-total": { type: "string" },
      "budget-ledger": { type: "string", default: DEFAULT_LEDGER },
      "audit-model": { type: "string" },
      "audit-reasoning": { type: "string", default: "medium" },
      "enrich-version": { type: "string", default: "2" },
      assembly: { type: "string", default: DEFAULT_ASSEMBLY_VERSION },
      help: { type: "boolean", default: false },
    },
  });
  const command = positionals[0];
  if (values.help) throw new Error(USAGE);
  if (command !== "generate" && command !== "explain") throw new Error(USAGE);
  if (!values.disease) throw new Error("--disease is required");
  const num = (name: string, v: string | undefined): number => {
    const n = Number(v);
    if (v === undefined || v === "" || !Number.isFinite(n)) throw new Error(`--${name} must be a number`);
    return n;
  };
  const reasoning = values["audit-reasoning"] ?? "medium";
  if (!["none", "low", "medium", "high"].includes(reasoning)) throw new Error("--audit-reasoning must be none|low|medium|high");
  if (values["enrich-version"] !== "2" && values["enrich-version"] !== "3") throw new Error("--enrich-version must be 2 or 3");
  const assembly = values.assembly ?? DEFAULT_ASSEMBLY_VERSION;
  if (!(ASSEMBLY_VERSIONS as readonly string[]).includes(assembly)) throw new Error(`--assembly must be ${ASSEMBLY_VERSIONS.join("|")}`);
  return {
    command,
    assembly: assembly as AssemblyVersion,
    enrichVersion: values["enrich-version"] === "3" ? ENRICH_PROMPT_VERSION_V3 : ENRICH_PROMPT_VERSION,
    auditReasoning: reasoning as CliArgs["auditReasoning"],
    disease: values.disease,
    row: num("row", values.row),
    seed: num("seed", values.seed),
    live: values.live ?? false,
    maxUsd: num("max-usd", values["max-usd"]),
    ...(values["max-usd-total"] !== undefined ? { maxUsdTotal: num("max-usd-total", values["max-usd-total"]) } : {}),
    budgetLedger: values["budget-ledger"] ?? DEFAULT_LEDGER,
    model: values.model ?? DEFAULT_MODEL,
    ...(values["audit-model"] ? { auditModel: values["audit-model"] } : {}),
  };
}

/**
 * Run the CLI.
 * @param argv Arguments after the script name.
 * @param injected Stage implementations (default: the real stages for `--enrich-version` and `--assembly`).
 * @returns Process exit code.
 */
export async function main(argv: string[], injected?: Stages): Promise<number> {
  const a = parseCliArgs(argv);
  const stages = injected ?? createRealStages({ enrichVersion: a.enrichVersion, assemblyVersion: a.assembly });
  const root = findRepoRoot();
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
      const r = await generate({ disease: a.disease, row: a.row, seed: a.seed, llm, stages, outDir: defaultOutDir(root), lints: defaultLints, ...(a.auditModel ? { auditModel: a.auditModel } : {}), auditReasoning: a.auditReasoning });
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
