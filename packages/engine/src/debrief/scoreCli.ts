/**
 * T-MN9 (#119): `npm run score -w @vip/engine -- <turnlog.jsonl> [--json] [--case-dir <dir>]` prints one score card
 * per session in the file (grouped by sessionId).
 */
import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import type { OrderLogLine, TurnLogLine } from "@vip/shared";
import { FileCaseRepository } from "../cases/repository.js";
import { findRepoRoot } from "../engine/config.js";
import { renderScoreMarkdown } from "./renderScore.js";
import { buildScoreCard } from "./score.js";

/**
 * Read turn lines of all sessions (lenient: skips lines with a `kind` and non-turn lines).
 * @param text JSONL content.
 * @returns Turn lines and order lines (#196) grouped by session id, in file order.
 */
function groupSessions(text: string): { turns: Map<string, TurnLogLine[]>; orders: Map<string, OrderLogLine[]> } {
  const turns = new Map<string, TurnLogLine[]>();
  const orders = new Map<string, OrderLogLine[]>();
  for (const raw of text.split("\n")) {
    const l = raw.trim();
    if (l === "") continue;
    const o = JSON.parse(l) as Partial<TurnLogLine> & { kind?: string };
    if (typeof o.sessionId !== "string" || !Number.isInteger(o.turn)) continue;
    if (o.kind === "order") {
      orders.set(o.sessionId, [...(orders.get(o.sessionId) ?? []), o as unknown as OrderLogLine]); // #196
      continue;
    }
    if (o.kind !== undefined) continue;
    const list = turns.get(o.sessionId) ?? [];
    list.push(o as TurnLogLine);
    turns.set(o.sessionId, list);
  }
  return { turns, orders };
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
  const { turns: sessions, orders } = groupSessions(readFileSync(resolve(file), "utf8"));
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
    cards.push(buildScoreCard(lines, caseFile, first.personaId, orders.get(first.sessionId) ?? []));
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
