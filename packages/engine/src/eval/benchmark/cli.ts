import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { readFile, realpath } from "node:fs/promises";
import { findRepoRoot } from "../../engine/config.js";
import { downloadPriMock57, normalizePriMock57Directory } from "./download.js";
import type { BenchSample, VipEvidenceKind } from "./analysisTypes.js";
import { buildComparisonReport, loadPriMock57Samples, writeComparisonReport } from "./comparison.js";
import { normalizeVipTurnLog } from "./vip.js";
import { normalizeFareezDirectory } from "./fareez.js";
import { loadFareezSamples } from "./fareezSamples.js";

const USAGE = "usage: npm run benchmark -w @vip/engine -- download|normalize primock57 [--data-dir <directory>] OR normalize fareez [--data-dir <directory>] [--archive-path <Data.zip>] OR compare primock57|fareez|all --vip-kind fake|replay|live --vip-log <jsonl> [--vip-log <jsonl> ...] [--data-dir <directory>] [--out-dir <directory>]";

type HumanSampleLoader = (dataRoot: string) => Promise<BenchSample[]>;
const comparisonSources = new Map<string, HumanSampleLoader>([
  ["primock57", loadPriMock57Samples], ["fareez", loadFareezSamples],
  ["all", async (dataRoot) => [...await loadPriMock57Samples(dataRoot), ...await loadFareezSamples(dataRoot)]],
]);

async function normalizeFareezInput(options: string[]): Promise<number> {
  const values = new Map<string, string>();
  for (let index = 0; index < options.length; index += 2) {
    const flag = options[index];
    const value = options[index + 1];
    if (!flag || !["--data-dir", "--archive-path"].includes(flag) || !value || value.startsWith("--") || values.has(flag)) {
      console.error(USAGE); return 2;
    }
    values.set(flag, value);
  }
  const cwd = process.env.INIT_CWD ?? process.cwd();
  const dataRoot = values.has("--data-dir") ? resolve(cwd, values.get("--data-dir")!) : resolve(findRepoRoot(), "data");
  const archivePath = values.has("--archive-path") ? resolve(cwd, values.get("--archive-path")!) : undefined;
  console.log(JSON.stringify(await normalizeFareezDirectory(dataRoot, { archivePath }), null, 2));
  return 0;
}

async function compare(options: string[], loadHumanSamples: HumanSampleLoader): Promise<number> {
  const values = new Map<string, string>();
  const logs: string[] = [];
  for (let index = 0; index < options.length; index += 2) {
    const flag = options[index];
    const value = options[index + 1];
    if (!flag || !["--data-dir", "--out-dir", "--vip-kind", "--vip-log"].includes(flag) || !value || value.startsWith("--")) {
      console.error(USAGE); return 2;
    }
    if (flag === "--vip-log") logs.push(value);
    else if (values.has(flag)) { console.error(USAGE); return 2; }
    else values.set(flag, value);
  }
  const kind = values.get("--vip-kind");
  if (!logs.length || !kind || !["fake", "replay", "live"].includes(kind)) { console.error(USAGE); return 2; }
  const cwd = process.env.INIT_CWD ?? process.cwd();
  const resolvedFiles = logs.map((path) => resolve(cwd, path));
  if (new Set(resolvedFiles).size !== resolvedFiles.length) throw new Error("Duplicate benchmark log input");
  const files = await Promise.all(resolvedFiles.map((path) => realpath(path)));
  if (new Set(files).size !== files.length) throw new Error("Duplicate benchmark log input (same canonical file)");
  const dataRoot = values.has("--data-dir") ? resolve(cwd, values.get("--data-dir")!) : resolve(findRepoRoot(), "data");
  const outDir = values.has("--out-dir") ? resolve(cwd, values.get("--out-dir")!) : resolve(findRepoRoot(), "logs/benchmark");
  const vipSamples = [];
  for (const file of files) {
    const sessions = normalizeVipTurnLog(await readFile(file, "utf8"), kind as VipEvidenceKind, file);
    if (!sessions.length) throw new Error(`VIP log contains no sessions: ${file}`);
    vipSamples.push(...sessions);
  }
  const samples = [...await loadHumanSamples(dataRoot), ...vipSamples];
  const report = buildComparisonReport(samples);
  const written = await writeComparisonReport(report, outDir);
  console.log(JSON.stringify({ written, groups: report.groups.map((group) => ({ source: group.source, personaId: group.personaId,
    evidenceKind: group.evidenceKind, transcripts: group.transcripts, patientTurns: group.patientTurns })) }, null, 2));
  return 0;
}

/** Offline ingestion or descriptive comparison; no model/network client is constructed by compare. */
export async function main(argv: string[]): Promise<number> {
  const [command, dataset, ...options] = argv;
  if (command === "normalize" && dataset === "fareez") return normalizeFareezInput(options);
  const loadHumanSamples = dataset ? comparisonSources.get(dataset) : undefined;
  if (command === "compare" && loadHumanSamples) return compare(options, loadHumanSamples);
  if (!["download", "normalize"].includes(command ?? "") || dataset !== "primock57" ||
      (options.length !== 0 && (options.length !== 2 || options[0] !== "--data-dir" || !options[1]))) {
    console.error(USAGE);
    return 2;
  }
  const dataRoot = options[1] ? resolve(options[1]) : resolve(findRepoRoot(), "data");
  if (command === "download") await downloadPriMock57(dataRoot);
  console.log(JSON.stringify(await normalizePriMock57Directory(dataRoot), null, 2));
  return 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  main(process.argv.slice(2)).then((code) => { process.exitCode = code; }, (error: unknown) => {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  });
}
