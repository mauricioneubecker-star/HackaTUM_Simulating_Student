/**
 * T-CM14 (#22): `npm run debrief -w @vip/engine -- <session.jsonl> [--case <dir>]` prints the debrief as markdown.
 */
import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { FileCaseRepository } from "../cases/repository.js";
import { findRepoRoot } from "../engine/config.js";
import { buildDebrief } from "./buildDebrief.js";
import { parseCliArgs, parseTurnLog } from "./parseTurnLog.js";
import { renderDebriefMarkdown } from "./renderMarkdown.js";

/**
 * CLI entry.
 * @param argv Arguments after the script name.
 * @returns Process exit code.
 */
export async function main(argv: string[]): Promise<number> {
  const { file, caseDir } = parseCliArgs(argv);
  if (!file || (argv.includes("--case") && caseDir === undefined)) {
    console.error("usage: npm run debrief -w @vip/engine -- <session.jsonl> [--case <dir>]");
    return 2;
  }
  const casesDir = caseDir !== undefined ? resolve(caseDir) : join(findRepoRoot(), "cases");
  const lines = parseTurnLog(readFileSync(resolve(file), "utf8"));
  const first = lines[0];
  if (!first) {
    console.error("empty turn log");
    return 1;
  }
  const caseFile = await new FileCaseRepository(casesDir).get(first.caseId);
  if (!caseFile) {
    console.error(`case ${first.caseId} not found in ${casesDir}`);
    return 1;
  }
  console.log(renderDebriefMarkdown(buildDebrief(lines, caseFile, first.personaId)));
  return 0;
}

main(process.argv.slice(2)).then(
  (code) => process.exit(code),
  (err: unknown) => {
    console.error(err instanceof Error ? err.message : err);
    process.exit(1);
  },
);
