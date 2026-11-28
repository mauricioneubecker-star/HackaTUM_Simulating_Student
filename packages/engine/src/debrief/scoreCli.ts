/**
 * T-MN9 (#119): `npm run score -w @vip/engine -- <turnlog.jsonl> [--json] [--case-dir <dir>]` prints one score card
 * per session in the file (grouped by sessionId).
 */
import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import type { TurnLogLine } from "@vip/shared";
import { FileCaseRepository } from "../cases/repository.js";
import { findRepoRoot } from "../engine/config.js";
import { renderScoreMarkdown } from "./renderScore.js";
import { buildScoreCard } from "./score.js";

/**
 * Read turn lines of all sessions (lenient: skips lines with a `kind` and non-turn lines).
 * @param text JSONL content.
 * @returns Turn lines grouped by session id, in file order.
 */
function groupSessions(text: string): Map<string, TurnLogLine[]> {
  const out = new Map<string, TurnLogLine[]>();
  for (const raw of text.split("\n")) {
    const l = raw.trim();
    if (l === "") continue;
    const o = JSON.parse(l) as Partial<TurnLogLine> & { kind?: string };
    if (o.kind !== undefined || typeof o.sessionId !== "string" || !Number.isInteger(o.turn)) continue;
    const list = out.get(o.sessionId) ?? [];
    list.push(o as TurnLogLine);
    out.set(o.sessionId, list);
  }
  return out;
}

/**
 * CLI entry.
 * @param argv Arguments after the script name.
 * @returns Process exit code.
 */
export async function main(argv: string[]): Promise<number> {
  const dirFlag = argv.indexOf("--case-dir");
  const caseDir = dirFlag >= 0 ? argv[dirFlag + 1] : undefined;
  const file = argv.find((a, i) => !a.startsWith("--") && (dirFlag < 0 || i !== dirFlag + 1));
  if (!file || (dirFlag >= 0 && caseDir === undefined)) {
    console.error("usage: npm run score -w @vip/engine -- <turnlog.jsonl> [--json] [--case-dir <dir>]");
    return 2;
  }
  const repo = new FileCaseRepository(caseDir !== undefined ? resolve(caseDir) : join(findRepoRoot(), "cases"));
  const sessions = groupSessions(readFileSync(resolve(file), "utf8"));
  if (sessions.size === 0) {
    console.error("no turn lines found");
    return 1;
  }
  const cards = [];
  for (const lines of sessions.values()) {
    const first = lines[0];
    if (!first) continue;
    const caseFile = await repo.get(first.caseId);
    if (!caseFile) {
      console.error(`case ${first.caseId} not found`);
      return 1;
    }
    cards.push(buildScoreCard(lines, caseFile, first.personaId));
  }
  if (argv.includes("--json")) console.log(JSON.stringify(cards, null, 2));
  else console.log(cards.map(renderScoreMarkdown).join("\n\n---\n\n"));
  return 0;
}

main(process.argv.slice(2)).then(
  (code) => process.exit(code),
  (err: unknown) => {
    console.error(err instanceof Error ? err.message : err);
    process.exit(1);
  },
);
