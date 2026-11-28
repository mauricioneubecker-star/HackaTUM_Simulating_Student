/**
 * Committed benchmark / probe run folders (D-CM40, #62): `docs/build/benchmark-runs/<YYYY-MM-DD-HHMM>_<kind>_<sha7>/`
 * with meta.json, results.json and summary.md. Any probe can use it (brain latency today; voice / conversation runs
 * later). Refuses content that looks like an API key.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

/** Repo-relative folder of all run folders. */
export const RUNS_DIR = join("docs", "build", "benchmark-runs");

/** Metadata every run folder carries (extra fields allowed). */
export interface RunMeta {
  kind: string;
  issue: string;
  startedAt: string;
  gitSha: string;
  gitDirty: boolean;
  command: string;
  env: Record<string, string | number | boolean>;
  upperBoundUsd: number;
  /** Cost computed from logged tokens and list prices (`npm run usage`), or a note. */
  actualUsd: number | string;
  budgetLine: string;
  notes?: string;
  [extra: string]: unknown;
}

const KEY_PATTERN = /sk-[A-Za-z0-9_-]{20,}/;

/**
 * Run folder name `<YYYY-MM-DD-HHMM>_<kind>_<sha7>` (local time of the run).
 * @param date Start of the run.
 * @param kind Run kind, e.g. `brain-latency`.
 * @param sha Git SHA (shortened to 7).
 * @returns Folder name.
 */
export function runFolderName(date: Date, kind: string, sha: string): string {
  const p = (n: number) => String(n).padStart(2, "0");
  const stamp = `${date.getFullYear()}-${p(date.getMonth() + 1)}-${p(date.getDate())}-${p(date.getHours())}${p(date.getMinutes())}`;
  return `${stamp}_${kind}_${sha.slice(0, 7)}`;
}

/**
 * Write one run folder.
 * @param root Repo root.
 * @param name Folder name ({@link runFolderName}).
 * @param meta Run metadata.
 * @param results Raw results.
 * @param summary Markdown summary.
 * @returns The folder path.
 * @throws If any file would contain something that looks like an API key.
 */
export function writeRunFolder(root: string, name: string, meta: RunMeta, results: unknown, summary: string): string {
  const files: [string, string][] = [
    ["meta.json", `${JSON.stringify(meta, null, 2)}\n`],
    ["results.json", `${JSON.stringify(results, null, 2)}\n`],
    ["summary.md", summary.endsWith("\n") ? summary : `${summary}\n`],
  ];
  for (const [file, text] of files) {
    if (KEY_PATTERN.test(text)) throw new Error(`refusing to write ${file}: looks like an API key`);
  }
  const dir = join(root, RUNS_DIR, name);
  mkdirSync(dir, { recursive: true });
  for (const [file, text] of files) writeFileSync(join(dir, file), text);
  return dir;
}
