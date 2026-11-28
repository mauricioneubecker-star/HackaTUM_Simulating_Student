/**
 * File-backed case repository (T-CM2). S1.0b: reads `*.case.json` with plain JSON and a minimal shape check;
 * the full Zod schema with CONTRACTS §1 rules 1–4 and 8 plugs in here in S1.1a (same class, same results shape).
 */
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import type { CaseRepository, MvpCaseFile } from "@vip/shared";

const CASE_SUFFIX = ".case.json";
type ListResult = { cases: MvpCaseFile[]; errors: { file: string; issues: string[] }[] };

/**
 * Error text of an unknown thrown value.
 * @param err Thrown value.
 * @returns Message.
 */
function messageOf(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

/**
 * Minimal structure check until the Zod schema lands (S1.1a).
 * @param json Parsed file content.
 * @returns Problems; empty if the file looks like a case.
 */
function shapeIssues(json: unknown): string[] {
  const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
  const isText = (v: unknown): boolean => typeof v === "string" && v !== "";
  if (!isObject(json)) return ["not a JSON object"];
  const issues: string[] = [];
  if (!isText(json.caseId)) issues.push("caseId: missing");
  const medical = json.medical;
  if (!isObject(medical)) issues.push("medical: missing");
  else {
    const scenario = medical.scenario;
    if (!isObject(scenario)) issues.push("medical.scenario: missing");
    else {
      if (!isText(scenario.setting)) issues.push("medical.scenario.setting: missing");
      if (typeof scenario.doorNote !== "string") issues.push("medical.scenario.doorNote: missing");
    }
    if (!Array.isArray(medical.facts)) issues.push("medical.facts: missing");
  }
  if (!Array.isArray(json.personas) || json.personas.length === 0) issues.push("personas: missing or empty");
  else {
    // Fields toCaseSummary and the engine read first; the full check is the Zod schema (S1.1a).
    json.personas.forEach((p: unknown, i: number) => {
      const person = isObject(p) ? p.person : undefined;
      const behaviour = isObject(p) && isObject(p.personality) ? p.personality.behaviour : undefined;
      if (!isObject(p) || !isText(p.id)) issues.push(`personas[${i}].id: missing`);
      if (!isObject(person) || !isText(person.name) || typeof person.age !== "number" || !isText(person.sex)) {
        issues.push(`personas[${i}].person: name, age or sex missing`);
      }
      if (!isObject(behaviour) || !isText(behaviour.style)) issues.push(`personas[${i}].personality.behaviour.style: missing`);
    });
  }
  return issues;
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
  async list(): Promise<ListResult> {
    this.cache ??= this.load();
    const loaded = await this.cache;
    // Fresh arrays per call; the case objects themselves are deep-frozen.
    return { cases: [...loaded.cases], errors: loaded.errors.map((e) => ({ file: e.file, issues: [...e.issues] })) };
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
    const result: ListResult = { cases: [], errors: [] };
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
      const issues = shapeIssues(json);
      const caseFile = json as MvpCaseFile;
      if (issues.length === 0 && seen.has(caseFile.caseId)) issues.push(`caseId: duplicate "${caseFile.caseId}"`);
      if (issues.length > 0) {
        result.errors.push({ file, issues });
        continue;
      }
      seen.add(caseFile.caseId);
      result.cases.push(deepFreeze(caseFile));
    }
    return result;
  }
}
