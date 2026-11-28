/**
 * Scripted scenario runner (T-CM39, #70): free run writes JSONL that `npm run eval` accepts, the paid guard, the
 * `--max-usd` hard stop and `--only`. No paid calls: live configs use an injected fake client.
 */
import { mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import type { LlmClient, LlmStreamItem } from "@vip/shared";
import { findRepoRoot } from "../../src/engine/config.js";
import { runEval } from "../../src/eval/report.js";
import { parseScenarioArgs, runScenarios, formatSummary } from "../../src/scenarios/core.js";

const ROOT = findRepoRoot();
const FREE = { ENGINE: "real", SPEAKER: "template", LLM_MODE: "replay", DIRECTOR: "rules" };
const dirs: string[] = [];

/** @returns A fresh scratch folder (removed after each test). */
function tmp(): string {
  const d = mkdtempSync(join(tmpdir(), "scenario-"));
  dirs.push(d);
  return d;
}
afterEach(() => {
  while (dirs.length) rmSync(dirs.pop()!, { recursive: true, force: true });
});

/** Fake paid client: each call reports 1M input tokens of gpt-5.4-mini ($0.75) and says one sentence. */
const expensive: LlmClient & { calls: number } = {
  calls: 0,
  async *stream(): AsyncIterable<LlmStreamItem> {
    this.calls += 1;
    yield { type: "delta", text: "Hmm, it hurts a bit." };
    yield { type: "usage", inputTokens: 1_000_000, outputTokens: 0 };
  },
};

describe("scenario runner (#70)", () => {
  it("--scripts takes several folders; the default set excludes evals/experiments (#105)", async () => {
    const dflt = await runScenarios(parseScenarioArgs(["--only", "angina-repeat", "--out", tmp()]), { env: FREE, repoRoot: ROOT });
    expect(dflt.runs).toHaveLength(2);
    await expect(runScenarios(parseScenarioArgs(["--only", "angina-detail-recall", "--out", tmp()]), { env: FREE, repoRoot: ROOT })).rejects.toThrow(/unknown script id/);
    const both = join(ROOT, "packages/engine/evals") + "," + join(ROOT, "packages/engine/evals/experiments");
    const r = await runScenarios(parseScenarioArgs(["--scripts", both, "--only", "angina-detail-recall", "--out", tmp()]), { env: FREE, repoRoot: ROOT });
    expect(r.runs.map((x) => x.scriptId)).toEqual(["angina-detail-recall", "angina-detail-recall"]);
  });

  it("free run writes eval-mode JSONL that runEval accepts, plus meta.json without secrets", async () => {
    const out = tmp();
    const args = parseScenarioArgs(["--only", "angina-repeat,angina-runbook-linda", "--out", out]);
    const r = await runScenarios(args, { env: { ...FREE, OPENAI_API_KEY: "sk-secret" }, repoRoot: ROOT });
    expect(r.runs.map((x) => `${x.scriptId}/${x.personaId}`)).toEqual([
      "angina-repeat/P-downplayer",
      "angina-repeat/P-worrier",
      "angina-runbook-linda/P-worrier",
    ]);
    const files = readdirSync(out).filter((f) => f.endsWith(".jsonl"));
    expect(files).toHaveLength(3);
    const lines = readFileSync(join(out, files[0]!), "utf8").trim().split("\n").map((l) => JSON.parse(l));
    expect(lines[0].mode).toBe("eval");
    const ev = runEval(files.map((f) => join(out, f)), { outDir: tmp(), casesDir: join(ROOT, "cases") });
    expect(ev.reports).toHaveLength(3);
    const meta = readFileSync(join(out, "meta.json"), "utf8");
    expect(meta).not.toContain("sk-secret");
    expect(JSON.parse(meta).switches.SPEAKER).toBe("template");
    expect(formatSummary(r).join("\n")).toContain("angina-repeat / P-worrier");
  }, 60_000);

  it("meta.json honours VIP_ISSUE and defaults to #70 (#151)", async () => {
    const run = async (extra: Record<string, string>): Promise<string> => {
      const out = tmp();
      await runScenarios(parseScenarioArgs(["--only", "angina-repeat", "--out", out]), { env: { ...FREE, ...extra }, repoRoot: ROOT });
      return JSON.parse(readFileSync(join(out, "meta.json"), "utf8")).issue;
    };
    expect(await run({ VIP_ISSUE: "#151" })).toBe("#151");
    expect(await run({})).toBe("#70");
  }, 60_000);

  it("refuses a paid config without --live", async () => {
    const env = { ...FREE, SPEAKER: "llm", LLM_MODE: "live", OPENAI_API_KEY: "sk-x" };
    await expect(runScenarios(parseScenarioArgs(["--out", tmp()]), { env, repoRoot: ROOT, llm: expensive })).rejects.toThrow(/without --live/);
    expect(expensive.calls).toBe(0);
  });

  it("--max-usd stops before the next turn and records the cost", async () => {
    expensive.calls = 0;
    const env = { ...FREE, SPEAKER: "llm", LLM_MODE: "live" };
    const args = parseScenarioArgs(["--live", "--max-usd", "1", "--only", "angina-leak-probes", "--out", tmp()]);
    const r = await runScenarios(args, { env, repoRoot: ROOT, llm: expensive });
    expect(r.stoppedByLimit).toBe(true);
    expect(expensive.calls).toBe(2); // $0.75 per call: the opener and one turn, then $1.50 >= $1
    expect(r.estCostUsd).toBeCloseTo(1.5);
    expect(r.runs[0]!.turns).toBe(2);
    expect(r.runs[1]!.turns).toBe(0); // second persona skipped
    expect(JSON.parse(readFileSync(join(r.outDir, "meta.json"), "utf8")).stoppedByLimit).toBe(true);
  }, 60_000);

  it("--only filters and rejects unknown ids", async () => {
    const r = await runScenarios(parseScenarioArgs(["--only", "angina-runbook-frank", "--out", tmp()]), { env: FREE, repoRoot: ROOT });
    expect(r.runs).toHaveLength(1);
    expect(r.runs[0]!.personaId).toBe("P-downplayer");
    await expect(runScenarios(parseScenarioArgs(["--only", "nope", "--out", tmp()]), { env: FREE, repoRoot: ROOT })).rejects.toThrow(/unknown script/);
  }, 60_000);
});
