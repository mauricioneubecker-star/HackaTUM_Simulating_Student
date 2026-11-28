/**
 * Session report and CLI core (T-CM7, #6): runEval on temp JSONL files.
 */
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { parseTurnLog, runEval } from "../../src/eval/report.js";
import { makeLine } from "./fixtures.js";

const dirs: string[] = [];
/**
 * Make a temp dir (removed after each test).
 * @returns Its path.
 */
function tmp(): string {
  const d = mkdtempSync(join(tmpdir(), "vip-eval-"));
  dirs.push(d);
  return d;
}
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

describe("runEval", () => {
  it("writes one report per session, summarises per persona and renders markdown", () => {
    const dir = tmp();
    const casesDir = join(process.cwd(), "../../cases");
    const log = [
      makeLine({ sessionId: "sA", turn: 1 }),
      makeLine({ sessionId: "sA", turn: 2, patientRaw: "Hm. {F-smoking}", patientHeard: "Hm." }),
      makeLine({ sessionId: "sB", personaId: "P-worrier", turn: 1, patientHeard: "I get dyspnoea." }),
    ];
    const file = join(dir, "x.jsonl");
    writeFileSync(file, log.map((l) => JSON.stringify(l)).join("\n") + "\n");
    const res = runEval([file], { outDir: join(dir, "out"), casesDir });
    expect(res.written).toHaveLength(2);
    const sA = JSON.parse(readFileSync(join(dir, "out", "sA.report.json"), "utf8"));
    expect(sA.metrics.leaksMarkup).toBe(1);
    const by = Object.fromEntries(res.summaries.map((s) => [s.personaId, s]));
    expect(by["P-downplayer"]!.leaks).toBe(1);
    expect(by["P-worrier"]!.jargonRate).toBe(1);
    expect(res.markdown).toContain("| sA | 2 | leak |");
    expect(res.markdown).toContain("## Summary per persona");
  });
  it("reports no findings for a clean log", () => {
    const dir = tmp();
    const file = join(dir, "c.jsonl");
    writeFileSync(file, JSON.stringify(makeLine()) + "\n");
    const res = runEval([file], { outDir: join(dir, "o"), casesDir: join(process.cwd(), "../../cases") });
    expect(res.markdown).toContain("No findings.");
  });
});

describe("parseTurnLog", () => {
  it("rejects bad JSON and wrong versions with the line number", () => {
    expect(() => parseTurnLog("{nope", "f")).toThrow("f:1");
    expect(() => parseTurnLog(JSON.stringify({ v: "0.1" }) + "\n", "f")).toThrow("not a TurnLogLine v0.2");
  });
});
