/**
 * Session report and CLI core (T-CM7, #6): runEval on temp JSONL files.
 */
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { main } from "../../src/eval/cli.js";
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

  it("skips order lines (kind) as first, middle and last line; they never count as turns (#77)", () => {
    const order = JSON.stringify({
      v: "0.2",
      kind: "order",
      ts: "2026-11-28T10:00:01.000Z",
      sessionId: "s1",
      caseId: "angina-stable-001",
      personaId: "P-downplayer",
      mode: "text",
      turn: 0,
      method: "labs",
      available: true,
    });
    const a = JSON.stringify(makeLine({ turn: 0 }));
    const b = JSON.stringify(makeLine({ turn: 1 }));
    const lines = parseTurnLog([order, a, order, b, order].join("\n") + "\n", "f");
    expect(lines.map((l) => l.turn)).toEqual([0, 1]);
    expect(lines.every((l) => !("kind" in l))).toBe(true);
  });
});

describe("missing case file (regression)", () => {
  it("warns on stderr and marks the report instead of silently skipping checks", () => {
    const dir = tmp();
    const file = join(dir, "m.jsonl");
    writeFileSync(file, JSON.stringify(makeLine({ caseId: "no-such-case" })) + "\n");
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const res = runEval([file], { outDir: join(dir, "o"), casesDir: join(dir, "cases") });
    expect(warn).toHaveBeenCalledOnce();
    warn.mockRestore();
    expect(res.reports[0]!.warnings?.[0]).toContain("case file not found");
    expect(res.markdown).toContain("WARNING: case file not found");
  });
});

describe("CLI main: relative paths and exit codes", () => {
  /**
   * Run main() with captured output.
   * @param argv Arguments.
   * @param cwd Folder relative paths resolve against.
   * @param root Repo root stand-in.
   * @returns Exit code and captured text.
   */
  function run(argv: string[], cwd: string, root: string) {
    const out: string[] = [];
    const err: string[] = [];
    const code = main(argv, { cwd, root, out: (s) => out.push(s), err: (s) => err.push(s) });
    return { code, out: out.join("\n"), err: err.join("\n") };
  }
  /**
   * Make a fake repo root with a clean or leaking log.
   * @param leak Whether the log contains a leak.
   * @returns Root folder (the log is `x.jsonl` inside it).
   */
  function repo(leak: boolean): string {
    const root = tmp();
    const line = makeLine(leak ? { events: ["unexpected_ref:F-alcohol"] } : {});
    writeFileSync(join(root, "x.jsonl"), JSON.stringify(line) + "\n");
    return root;
  }
  it("resolves relative paths against cwd; clean -> 0, leaks -> 1", () => {
    const clean = repo(false);
    expect(run(["x.jsonl"], clean, clean).code).toBe(0);
    expect(readFileSync(join(clean, "logs", "eval", "s1.report.json"), "utf8")).toContain('"sessionId"');
    const bad = repo(true);
    expect(run(["x.jsonl"], bad, bad).code).toBe(1);
  });
  it("returns 2 for usage, unreadable, unparsable and empty input", () => {
    const root = repo(false);
    writeFileSync(join(root, "bad.jsonl"), "{nope\n");
    writeFileSync(join(root, "empty.jsonl"), "\n");
    expect(run([], root, root)).toMatchObject({ code: 2, err: expect.stringContaining("usage") });
    expect(run(["missing.jsonl"], root, root)).toMatchObject({ code: 2, err: expect.stringContaining("eval:") });
    expect(run(["bad.jsonl"], root, root)).toMatchObject({ code: 2, err: expect.stringContaining("not valid JSON") });
    expect(run(["empty.jsonl"], root, root)).toMatchObject({ code: 2, err: expect.stringContaining("no turn-log lines") });
  });
});
