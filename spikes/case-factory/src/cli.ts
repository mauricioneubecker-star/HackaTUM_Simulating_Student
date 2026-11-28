/**
 * Case-factory CLI (#128): `npm run case -- generate|explain ...`.
 *
 *   generate --disease <id> --row <n> --seed <s> [--live] [--max-usd 1.5] [--model gpt-5.4-mini] [--audit-model <m>]
 *   explain  --disease <id> --row <n> [--seed <s>] [--live]
 *
 * Default is replay (free, cache only). `--live` is paid: it needs CM's yes and a BUDGET line first.
 */
import { existsSync } from "node:fs";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { createUsageRecorder } from "../../../packages/engine/src/usage/recorder.js";
import { findRepoRoot } from "../../../packages/engine/src/engine/config.js";
import { createCachedLlm, DEFAULT_MODEL } from "./llm.js";
import { defaultOutDir, explain, generate } from "./pipeline.js";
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
  maxUsd: number;
  model: string;
  /** Model of the separate consistency auditor (default: same as `model`). */
  auditModel?: string;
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
      seed: { type: "string", default: "7" },
      live: { type: "boolean", default: false },
      "max-usd": { type: "string", default: "1.5" },
      model: { type: "string", default: DEFAULT_MODEL },
      "audit-model": { type: "string" },
    },
  });
  const command = positionals[0];
  if (command !== "generate" && command !== "explain") throw new Error(`usage: case generate|explain --disease <id> --row <n> [--seed <s>] [--live] [--max-usd 1.5]`);
  if (!values.disease) throw new Error("--disease is required");
  const num = (name: string, v: string | undefined): number => {
    const n = Number(v);
    if (v === undefined || v === "" || !Number.isFinite(n)) throw new Error(`--${name} must be a number`);
    return n;
  };
  return {
    command,
    disease: values.disease,
    row: num("row", values.row),
    seed: num("seed", values.seed),
    live: values.live ?? false,
    maxUsd: num("max-usd", values["max-usd"]),
    model: values.model ?? DEFAULT_MODEL,
    ...(values["audit-model"] ? { auditModel: values["audit-model"] } : {}),
  };
}

/**
 * Run the CLI.
 * @param argv Arguments after the script name.
 * @param stages Stage implementations (default: stubs).
 * @returns Process exit code.
 */
export async function main(argv: string[], stages: Stages = createRealStages()): Promise<number> {
  const a = parseCliArgs(argv);
  const root = findRepoRoot();
  if (a.live) {
    const envFile = join(root, ".env");
    if (!process.env.OPENAI_API_KEY && existsSync(envFile)) process.loadEnvFile(envFile);
  }
  const recorder = a.live ? createUsageRecorder({ source: "cli", runId: `case-factory-${a.disease.replace(/[^\w-]/g, "-")}-r${a.row}-s${a.seed}` }) : undefined;
  const llm = createCachedLlm({ mode: a.live ? "live" : "replay", model: a.model, maxUsd: a.maxUsd, ...(recorder ? { recorder } : {}) });
  try {
    if (a.command === "explain") {
      const { text } = await explain({ disease: a.disease, row: a.row, seed: a.seed, llm, stages, ...(a.auditModel ? { auditModel: a.auditModel } : {}) });
      console.log(text);
    } else {
      const r = await generate({ disease: a.disease, row: a.row, seed: a.seed, llm, stages, outDir: defaultOutDir(root), lints: defaultLints, ...(a.auditModel ? { auditModel: a.auditModel } : {}) });
      console.log(`wrote ${r.casePath}\nwrote ${r.lockPath}`);
      for (const w of r.warnings) console.log(`warning: ${w}`);
    }
    return 0;
  } catch (e) {
    console.error(e instanceof Error ? `${e.name}: ${e.message}` : String(e));
    return 2;
  } finally {
    await recorder?.flush();
    if (a.live) console.log(`spent ~$${llm.spentUsd().toFixed(4)} (cap $${a.maxUsd})`);
  }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main(process.argv.slice(2)).then((c) => process.exit(c), (e) => {
    console.error(e instanceof Error ? e.message : String(e));
    process.exit(2);
  });
}
