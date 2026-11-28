/**
 * Output writer (#128): `validateCase` + lints, then `cases/generated/<id>.case.json` and `<id>.lock.json`.
 * Refuses (writes nothing) when the case is invalid or a lint reports an error. Nothing in the engine loads
 * `cases/generated/` (the case repository reads `cases/*.case.json` only, non-recursively).
 */
import { createHash } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { formatIssue, validateCase } from "../../../packages/engine/src/cases/validate.js";
import type { AuditFinding, Lock } from "./types.js";

/** A lint over a validated case; returns findings (severity "error" blocks the write). */
export type CaseLint = (caseFile: unknown) => AuditFinding[];

/** Thrown when the writer refuses a case. */
export class WriteRefusedError extends Error {
  constructor(readonly reasons: string[]) {
    super(`refusing to write case:\n  ${reasons.join("\n  ")}`);
    this.name = "WriteRefusedError";
  }
}

/**
 * sha256 hex of a string.
 * @param s Content.
 * @returns Hash.
 */
export function sha256(s: string): string {
  return createHash("sha256").update(s).digest("hex");
}

/**
 * Validate and write a generated case plus its lock file.
 * @param raw The case file object.
 * @param lockBase Lock without `caseId` and `output` (filled here).
 * @param outDir Output folder (e.g. `cases/generated`).
 * @param lints Extra lints (B7 purity etc.).
 * @returns Paths written and warnings (validator warnings and non-error lint findings).
 * @throws WriteRefusedError on shape/rule errors or lint errors; nothing is written then.
 */
export function writeCase(
  raw: unknown,
  lockBase: Omit<Lock, "caseId" | "output">,
  outDir: string,
  lints: CaseLint[] = [],
): { casePath: string; lockPath: string; warnings: string[] } {
  const checked = validateCase(raw);
  const lintFindings = lints.flatMap((l) => l(raw));
  const reasons = [
    ...(checked.ok ? [] : checked.errors.map(formatIssue)),
    ...lintFindings.filter((f) => f.severity === "error").map((f) => `${f.id}: ${f.message}`),
  ];
  if (!checked.ok || reasons.length) throw new WriteRefusedError(reasons);
  const caseId = checked.caseFile.caseId;
  if (!/^[a-z0-9][a-z0-9._-]*$/.test(caseId)) throw new WriteRefusedError([`caseId "${caseId}" is not a safe file name`]);
  const text = `${JSON.stringify(raw, null, 2)}\n`;
  const lock: Lock = { ...lockBase, caseId, output: sha256(text) };
  mkdirSync(outDir, { recursive: true });
  const casePath = join(outDir, `${caseId}.case.json`);
  const lockPath = join(outDir, `${caseId}.lock.json`);
  writeFileSync(casePath, text);
  writeFileSync(lockPath, `${JSON.stringify(lock, null, 2)}\n`);
  return {
    casePath,
    lockPath,
    warnings: [...checked.warnings.map(formatIssue), ...lintFindings.filter((f) => f.severity !== "error").map((f) => `${f.id}: ${f.message}`)],
  };
}
