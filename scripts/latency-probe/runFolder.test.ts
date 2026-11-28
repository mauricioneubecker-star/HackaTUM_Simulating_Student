/** #62: run folder naming and the no-secrets guard. */
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { RUNS_DIR, runFolderName, writeRunFolder, type RunMeta } from "./runFolder.js";

const meta: RunMeta = {
  kind: "brain-latency",
  issue: "#57",
  startedAt: "2026-11-28T14:12:00Z",
  gitSha: "7cca839",
  gitDirty: false,
  command: "npm run latency:brain -- --live",
  env: { DIRECTOR: "llm" },
  upperBoundUsd: 0.1,
  actualUsd: 0.05,
  budgetLine: "BUDGET.md",
};

describe("runFolder", () => {
  it("names folders <YYYY-MM-DD-HHMM>_<kind>_<sha7> in local time", () => {
    expect(runFolderName(new Date(2026, 10, 28, 15, 2), "brain-latency", "7cca839abcdef")).toBe("2026-11-28-1502_brain-latency_7cca839");
  });

  it("writes the three files and refuses anything that looks like a key", () => {
    const root = mkdtempSync(join(tmpdir(), "runs-"));
    try {
      const dir = writeRunFolder(root, "r1", meta, { calls: [] }, "# s");
      expect(dir).toBe(join(root, RUNS_DIR, "r1"));
      expect(JSON.parse(readFileSync(join(dir, "meta.json"), "utf8")).gitSha).toBe("7cca839");
      expect(readFileSync(join(dir, "summary.md"), "utf8")).toBe("# s\n");
      expect(() => writeRunFolder(root, "r2", meta, { key: `sk-${"x".repeat(24)}` }, "# s")).toThrow(/API key/);
      expect(existsSync(join(root, RUNS_DIR, "r2"))).toBe(false);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});
