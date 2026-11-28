/** T-CM14 (#22): read a session turn log (JSONL) and the CLI arguments. */
import type { TurnLogLine } from "@vip/shared";

/** Array fields every turn log line must have. */
const ARRAY_FIELDS = ["topics", "acts", "revealed", "iceRevealed", "deflections"] as const;

/**
 * Minimal shape check of one parsed line.
 * @param v Parsed JSON value.
 * @returns A problem description, or undefined when the line looks like a TurnLogLine.
 */
function shapeProblem(v: unknown): string | undefined {
  if (typeof v !== "object" || v === null || Array.isArray(v)) return "not a JSON object";
  const o = v as Record<string, unknown>;
  if (typeof o.v !== "string") return 'missing "v"';
  if (!Number.isInteger(o.turn)) return 'missing or invalid "turn"';
  for (const k of ["personaId", "caseId", "sessionId", "student", "patientHeard"]) {
    if (typeof o[k] !== "string") return `missing or invalid "${k}"`;
  }
  for (const k of ARRAY_FIELDS) if (!Array.isArray(o[k])) return `missing or invalid "${k}" (array expected)`;
  return undefined;
}

/**
 * @param text JSONL content.
 * @returns The parsed turn log lines (blank lines skipped), all from one session and persona. Lines with a `kind`
 *   property (e.g. `OrderLogLine`, §3 0.2.13, #77) are not turn lines and are skipped.
 * @throws On invalid JSON, a wrong shape, or a line whose sessionId / personaId / caseId differs from the first
 *   line; the message names the line number.
 */
export function parseTurnLog(text: string): TurnLogLine[] {
  const out: TurnLogLine[] = [];
  text.split("\n").forEach((raw, n) => {
    const l = raw.trim();
    if (l === "") return;
    let parsed: unknown;
    try {
      parsed = JSON.parse(l);
    } catch {
      throw new Error(`line ${n + 1}: invalid JSON`);
    }
    if (typeof parsed === "object" && parsed !== null && "kind" in parsed) return; // order line etc. (§3 0.2.13)
    const problem = shapeProblem(parsed);
    if (problem) throw new Error(`line ${n + 1}: ${problem}`);
    const line = parsed as TurnLogLine;
    const first = out[0];
    if (first) {
      for (const k of ["sessionId", "personaId", "caseId"] as const) {
        if (line[k] !== first[k]) {
          throw new Error(`line ${n + 1}: ${k} "${line[k]}" differs from the first line's "${first[k]}" (one session per file)`);
        }
      }
    }
    out.push(line);
  });
  return out;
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
