/**
 * File-backed case repository (T-CM2). Reads `*.case.json` and validates each file with `validateCase` (Zod shape +
 * CONTRACTS §1 rules, S1.1a); invalid files are skipped and reported in `errors` (`path: rule: message` lines).
 * Lint warnings of valid files are available via `warnings()` (not part of `list()`).
 */
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import type { CaseRepository, MvpCaseFile } from "@vip/shared";
import { formatIssue, validateCase, type CaseIssue } from "./validate.js";

const CASE_SUFFIX = ".case.json";
type ListOut = { cases: MvpCaseFile[]; errors: { file: string; issues: string[] }[] };
type ListResult = ListOut & {
  warnings: { file: string; caseId: string; warnings: CaseIssue[] }[];
};

/**
 * Error text of an unknown thrown value.
 * @param err Thrown value.
 * @returns Message.
 */
function messageOf(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

/**
 * Freeze a parsed case so no session can change what another session reads (cases are shared from the cache).
 * @param value Parsed JSON.
 * @returns The same value, deep-frozen.
 */
function deepFreeze<T>(value: T): T {
  if (typeof value === "object" && value !== null && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const child of Object.values(value)) deepFreeze(child);
  }
  return value;
}

/** Reads `*.case.json` from one folder; read once per instance (restart to pick up new files, Stage 1). */
export class FileCaseRepository implements CaseRepository {
  /** Absolute cases folder (EngineEnvConfig.casesDir). */
  readonly dir: string;
  private cache: Promise<ListResult> | undefined;

  /**
   * @param dir Absolute folder with `*.case.json` files (config.casesDir). No I/O happens here.
   */
  constructor(dir: string) {
    this.dir = dir;
  }

  /**
   * @returns All valid cases (sorted by file name, deep-frozen, shared across sessions); invalid files and a
   *   missing folder are reported in `errors`, never thrown. Duplicate caseIds: the first file by name wins.
   */
  async list(): Promise<ListOut> {
    this.cache ??= this.load();
    const loaded = await this.cache;
    // Fresh arrays per call; the case objects themselves are deep-frozen.
    return { cases: [...loaded.cases], errors: loaded.errors.map((e) => ({ file: e.file, issues: [...e.issues] })) };
  }

  /**
   * Lint warnings of the loaded cases.
   * @returns Lint warnings (W-rules, CONTRACTS §1) of the valid cases, per file; fresh copy per call.
   */
  async warnings(): Promise<ListResult["warnings"]> {
    return (await (this.cache ??= this.load())).warnings.map((w) => ({ ...w, warnings: [...w.warnings] }));
  }

  /**
   * @param caseId Case id.
   * @returns The case, or undefined.
   */
  async get(caseId: string): Promise<MvpCaseFile | undefined> {
    return (await this.list()).cases.find((c) => c.caseId === caseId);
  }

  /**
   * Read and check every case file once.
   * @returns Cases and per-file problems.
   */
  private async load(): Promise<ListResult> {
    const result: ListResult = { cases: [], errors: [], warnings: [] };
    let files: string[];
    try {
      files = (await readdir(this.dir)).filter((f) => f.endsWith(CASE_SUFFIX)).sort();
    } catch (err) {
      result.errors.push({ file: this.dir, issues: [`cannot read cases folder: ${messageOf(err)}`] });
      return result;
    }
    const seen = new Set<string>();
    for (const file of files) {
      let json: unknown;
      try {
        json = JSON.parse((await readFile(join(this.dir, file), "utf8")).replace(/^﻿/, ""));
      } catch (err) {
        result.errors.push({ file, issues: [`invalid JSON: ${messageOf(err)}`] });
        continue;
      }
      const checked = validateCase(json);
      if (!checked.ok) {
        result.errors.push({ file, issues: checked.errors.map(formatIssue) });
        continue;
      }
      const caseFile = checked.caseFile;
      if (seen.has(caseFile.caseId)) {
        result.errors.push({ file, issues: [`caseId: R1: duplicate "${caseFile.caseId}"`] });
        continue;
      }
      seen.add(caseFile.caseId);
      if (checked.warnings.length > 0) result.warnings.push({ file, caseId: caseFile.caseId, warnings: checked.warnings });
      result.cases.push(deepFreeze(caseFile));
    }
    return result;
  }
}
