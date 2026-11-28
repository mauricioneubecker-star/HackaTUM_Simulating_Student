/** T-CM14 (#22): read a session turn log (JSONL). */
import type { TurnLogLine } from "@vip/shared";

/**
 * @param text JSONL content.
 * @returns The parsed turn log lines (blank lines skipped).
 * @throws On invalid JSON, naming the line number.
 */
export function parseTurnLog(text: string): TurnLogLine[] {
  return text
    .split("\n")
    .map((l, n) => ({ l: l.trim(), n }))
    .filter(({ l }) => l !== "")
    .map(({ l, n }) => {
      try {
        return JSON.parse(l) as TurnLogLine;
      } catch {
        throw new Error(`line ${n + 1}: invalid JSON`);
      }
    });
}

/**
 * @param argv CLI arguments after the script name.
 * @returns The session file (first positional argument) and the optional `--case` folder.
 */
export function parseCliArgs(argv: string[]): { file?: string; caseDir?: string } {
  const flag = argv.indexOf("--case");
  const caseDir = flag >= 0 ? argv[flag + 1] : undefined;
  const file = argv.find((a, i) => !a.startsWith("--") && (flag < 0 || i !== flag + 1));
  return { file, caseDir };
}
