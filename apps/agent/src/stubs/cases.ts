// TODO(T-CM2 #1): delete when @vip/engine exports it
import { readFile, readdir } from "node:fs/promises";
import { join } from "node:path";
import type { MvpCaseFile } from "@vip/shared";

/**
 * Load a case by id from `<casesDir>/*.case.json` (JSON.parse, no validation).
 * @param casesDir Absolute cases folder.
 * @param caseId `MvpCaseFile.caseId`.
 * @returns The case file.
 * @throws If no file has this case id.
 */
export async function loadCase(casesDir: string, caseId: string): Promise<MvpCaseFile> {
  for (const f of (await readdir(casesDir)).filter((n) => n.endsWith(".case.json"))) {
    const c = JSON.parse(await readFile(join(casesDir, f), "utf8")) as MvpCaseFile;
    if (c.caseId === caseId) return c;
  }
  throw new Error(`case not found: ${caseId}`);
}
