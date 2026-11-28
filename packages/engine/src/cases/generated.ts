/**
 * Case lab cases (#142, #168): `cases/generated/<id>.case.json` written by the case factory. The server and the voice
 * agent both wrap their normal repository with `withGeneratedCases`, so a generated case plays in text and in voice.
 * Pure file reading; nothing here imports the spike.
 */
import { join } from "node:path";
import type { CaseRepository, MvpCaseFile } from "@vip/shared";
import { FileCaseRepository } from "./repository.js";

const CASE_ID_RE = /^[a-z0-9][a-z0-9._-]*$/;

/**
 * Default folder of generated cases (the case factory's output folder).
 * @param repoRoot Repo root.
 * @returns `<repoRoot>/cases/generated`.
 */
export function generatedCasesDir(repoRoot: string): string {
  return join(repoRoot, "cases", "generated");
}

/**
 * Read and validate one generated case.
 * @param dir Folder of generated cases.
 * @param caseId Case id (checked as a safe file name).
 * @returns The validated case, or undefined when the id is unsafe, the file is missing or invalid.
 */
export async function readGeneratedCase(dir: string, caseId: string): Promise<MvpCaseFile | undefined> {
  if (!CASE_ID_RE.test(caseId)) return undefined;
  // A fresh repository per call: a case generated since the last call is found, and validation + freezing are reused.
  const { cases } = await new FileCaseRepository(dir).list();
  return cases.find((c) => c.caseId === caseId);
}

/**
 * Case repository whose `get` also finds `<dir>/<id>.case.json`, while `list` stays exactly the base list (the picker
 * does not change).
 * @param base The normal repository.
 * @param dir Folder of generated cases.
 * @returns The wrapped repository.
 */
export function withGeneratedCases(base: CaseRepository, dir: string): CaseRepository {
  return {
    list: () => base.list(),
    async get(caseId) {
      const found = await base.get(caseId);
      return found ?? (await readGeneratedCase(dir, caseId));
    },
  };
}

/**
 * The repository a process uses to load a case: the normal one, plus generated cases when the Case lab is on.
 * Same gate as the server (`CASE_FACTORY=1` and `ALLOW_DEBUG`): tutor-only features stay off in a student deployment.
 * @param base The normal repository.
 * @param env Process env.
 * @param allowDebug Effective `ALLOW_DEBUG` (EngineEnvConfig.allowDebug).
 * @param repoRoot Repo root.
 * @returns `base` itself or the wrapped repository.
 */
export function caseRepositoryFor(base: CaseRepository, env: Record<string, string | undefined>, allowDebug: boolean, repoRoot: string): CaseRepository {
  if (env.CASE_FACTORY?.trim() !== "1" || !allowDebug) return base;
  return withGeneratedCases(base, generatedCasesDir(repoRoot));
}
