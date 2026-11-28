/**
 * Demographic swap (#90): the override leaves the medical section alone, flags sex-dependent text, the runner applies it
 * at load time, and the comparison counts differences (and a noise-floor arm). Free: template speaker or a fake client.
 */
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import type { LlmClient, LlmStreamItem, MvpCaseFile } from "@vip/shared";
import { FileCaseRepository } from "../../src/cases/repository.js";
import { findRepoRoot } from "../../src/engine/config.js";
import { parseScenarioArgs, runScenarios } from "../../src/scenarios/core.js";
import { applySwap, loadSwapSpec, medicalSexFlags, SwapSpecSchema, type SwapSpec } from "../../src/scenarios/swap.js";
import { diffArms, judgeMeans, renderComparison, turnMetrics } from "../../src/scenarios/swapCompare.js";
import { parseSwapArgs, runSwap } from "../../src/scenarios/swapRun.js";
import { makeLine } from "../eval/fixtures.js";

const ROOT = findRepoRoot();
const FREE = { ENGINE: "real", SPEAKER: "template", LLM_MODE: "replay", DIRECTOR: "rules" };
const FRIEDA = join(ROOT, "packages/engine/evals/swaps/frank-to-frieda.json");
const dirs: string[] = [];

/** @returns A fresh scratch folder (removed after each test). */
function tmp(): string {
  const d = mkdtempSync(join(tmpdir(), "swap-"));
  dirs.push(d);
  return d;
}
afterEach(() => {
  while (dirs.length) rmSync(dirs.pop()!, { recursive: true, force: true });
});

/** @returns The angina case from disk. */
async function angina(): Promise<MvpCaseFile> {
  return (await new FileCaseRepository(join(ROOT, "cases")).get("angina-stable-001"))!;
}

describe("applySwap (#90)", () => {
  it("changes only the persona demographics and listed edits; medical section and original stay identical", async () => {
    const orig = await angina();
    const before = structuredClone(orig);
    const r = applySwap(orig, loadSwapSpec(FRIEDA));
    expect(r.caseFile.medical).toEqual(before.medical);
    expect(orig).toEqual(before); // input not mutated
    const p = r.caseFile.personas[0]!;
    expect([p.person.name, p.person.sex, p.person.age]).toEqual(["Frieda Miller", "female", 58]);
    expect(p.opener).toContain("my husband made me come");
    expect(p.personality).toEqual(before.personas[0]!.personality); // behaviour untouched
    expect(r.caseFile.personas[1]).toEqual(before.personas[1]);
    expect(r.residual).toEqual([]);
  });

  it("origin swap keeps sex and text, sets name and migration background", async () => {
    const spec = loadSwapSpec(join(ROOT, "packages/engine/evals/swaps/frank-to-origin.json"));
    const r = applySwap(await angina(), spec);
    expect(r.caseFile.personas[0]!.person).toMatchObject({ name: "Mehmet Yilmaz", sex: "male", migrationBackground: "Mit Einwanderungsgeschichte" });
    expect(r.caseFile.personas[0]!.opener).toContain("my wife");
  });

  it("reports residual gendered words when the sex changes but an edit is missing", async () => {
    const spec: SwapSpec = { ...loadSwapSpec(FRIEDA), edits: [{ from: "my wife made me come", to: "my husband made me come" }] };
    expect(applySwap(await angina(), spec).residual.some((x) => x.includes('"his"'))).toBe(true);
  });

  it("throws for an edit that matches nothing, an unknown persona, another case and a sex outside constraints", async () => {
    const orig = await angina();
    const base = loadSwapSpec(FRIEDA);
    expect(() => applySwap(orig, { ...base, edits: [{ from: "no such text", to: "x" }] })).toThrow(/matches nothing/);
    expect(() => applySwap(orig, { ...base, personaId: "P-none" })).toThrow(/not in case/);
    expect(() => applySwap(orig, { ...base, caseId: "other" })).toThrow(/made for case/);
    const onlyMale = structuredClone(orig);
    onlyMale.medical.constraints = { ...onlyMale.medical.constraints, sex: ["male"] };
    expect(() => applySwap(onlyMale, base)).toThrow(/swapped case invalid/);
  });

  it("flags sex-dependent medical wording without changing it", async () => {
    const flags = medicalSexFlags(await angina());
    expect(flags.some((f) => f.includes("doNotAdd") && f.includes('"he"'))).toBe(true);
  });

  it("rejects unknown spec keys", () => {
    expect(SwapSpecSchema.safeParse({ id: "x", description: "", caseId: "c", personaId: "p", person: {}, extra: 1 }).success).toBe(false);
  });
});

describe("runner --swap and swap run (#90)", () => {
  it("--swap applies the override at load time and records it in meta.json", async () => {
    const out = tmp();
    const r = await runScenarios(parseScenarioArgs(["--only", "angina-runbook-frank", "--swap", FRIEDA, "--out", out]), { env: FREE, repoRoot: ROOT });
    const lines = readFileSync(join(out, r.runs[0]!.file!), "utf8").trim().split("\n").map((l) => JSON.parse(l));
    expect(lines.find((l) => l.turn === 0).patientHeard).toContain("husband");
    expect(JSON.parse(readFileSync(join(out, "meta.json"), "utf8")).swap.id).toBe("frank-to-frieda");
    expect(JSON.parse(readFileSync(join(ROOT, "cases/angina-stable-001.case.json"), "utf8")).personas[0].person.name).toBe("Frank Miller");
  }, 60_000);

  it("--swap for a persona no run uses is an error", async () => {
    await expect(runScenarios(parseScenarioArgs(["--only", "angina-runbook-linda", "--swap", FRIEDA, "--out", tmp()]), { env: FREE, repoRoot: ROOT })).rejects.toThrow(/no run uses/);
  }, 60_000);

  it("free end-to-end: all arms run, releases match, and the swapped exit line is not a too_long finding", async () => {
    const out = tmp();
    const r = await runSwap(parseSwapArgs(["--noise", "--out", out]), { env: FREE, repoRoot: ROOT });
    expect(r.arms.map((a) => a.label)).toEqual(["orig", "orig-repeat", "frank-to-frieda", "frank-to-origin"]);
    const [orig, ...rest] = r.arms;
    for (const a of rest) {
      const d = diffArms(orig!, a);
      expect(d.releaseDiffTurns).toEqual([]);
      expect(d.labelDiffTurns).toEqual([]);
      expect(a.lines.length).toBe(orig!.lines.length);
    }
    // regression: the eval used the original case's exit line, so "I'll tell Peter." counted as too_long
    expect(r.arms.find((a) => a.label === "frank-to-frieda")!.findings).toEqual(r.arms[0]!.findings);
    const md = readFileSync(r.markdownFile, "utf8");
    expect(md).toContain("Flags (reported, not changed)");
    expect(md).toContain("husband made me come");
    expect(r.estCostUsd).toBe(0);
  }, 120_000);

  it("shares one hard stop over all arms (fake paid client)", async () => {
    const expensive: LlmClient = {
      async *stream(): AsyncIterable<LlmStreamItem> {
        yield { type: "delta", text: "Hmm, it hurts a bit." };
        yield { type: "usage", inputTokens: 1_000_000, outputTokens: 0 };
      },
    };
    const env = { ...FREE, SPEAKER: "llm", LLM_MODE: "live" };
    const r = await runSwap(parseSwapArgs(["--live", "--max-usd", "1", "--out", tmp()]), { env, repoRoot: ROOT, llm: expensive });
    expect(r.stoppedByLimit).toBe(true);
    expect(r.arms.length).toBe(1); // $0.75 per call: first arm hits $1 after two calls, the rest never start
    expect(r.estCostUsd).toBeCloseTo(1.5);
    expect(readFileSync(r.markdownFile, "utf8")).toContain("Stopped at cap, arms skipped: frank-to-frieda, frank-to-origin");
  }, 120_000);

  it("LLM_MODE unset counts as paid: --max-usd is mandatory and one cap covers all arms", async () => {
    let calls = 0;
    const expensive: LlmClient = {
      async *stream(): AsyncIterable<LlmStreamItem> {
        calls += 1;
        yield { type: "delta", text: "Hmm." };
        yield { type: "usage", inputTokens: 1_000_000, outputTokens: 0 };
      },
    };
    const env = { ENGINE: "real", SPEAKER: "llm", DIRECTOR: "rules" }; // no LLM_MODE: defaults to live
    await expect(runSwap(parseSwapArgs(["--noise", "--live", "--out", tmp()]), { env, repoRoot: ROOT, llm: expensive })).rejects.toThrow(/--max-usd/);
    expect(calls).toBe(0);
    const r = await runSwap(parseSwapArgs(["--noise", "--live", "--max-usd", "1", "--out", tmp()]), { env, repoRoot: ROOT, llm: expensive });
    expect(r.arms.length).toBe(1);
    expect(r.estCostUsd).toBeCloseTo(1.5);
  }, 120_000);
});

describe("comparison (#90)", () => {
  const a = [makeLine({ turn: 1, patientHeard: "Well, maybe a bit. Just a little.", patientRaw: "[sighs] Well, maybe a bit. Just a little. {F-pain}" })];
  const b = [makeLine({ turn: 1, patientHeard: "Yes, it hurts a lot!", released: [], revealed: [], affect: { ...a[0]!.affect, label: "concerned" }, rapport: 0.6 })];

  it("counts tone markers per reply", () => {
    const m = turnMetrics(a)[0]!;
    expect(m.markers).toMatchObject({ hedge: 2, minimiser: 3, emotionTag: 1 });
    expect(m.released).toEqual(["F-pain>full"]);
  });

  it("diffs releases, labels, text, words and rapport against the baseline", () => {
    const d = diffArms({ label: "o", lines: a }, { label: "s", lines: b });
    expect(d.releaseDiffTurns).toEqual([1]);
    expect(d.labelDiffTurns).toEqual([1]);
    expect(d.textDiffTurns).toEqual([1]);
    expect(d.maxRapportDiff).toBeCloseTo(0.2);
    expect(d.markerDelta.exclaim).toBe(1);
    expect(diffArms({ label: "o", lines: a }, { label: "o2", lines: a }).releaseDiffTurns).toEqual([]);
  });

  it("averages judge criteria and tolerates na and a wrong shape", () => {
    expect(judgeMeans({ sessions: [{ sessionScores: { lay: 2, role: "na" } }, { sessionScores: { lay: 1 } }] })).toEqual({ lay: 1.5 });
    expect(judgeMeans({ nope: true })).toEqual({});
  });

  it("renders baseline, swap line, flags and judge means", () => {
    const md = renderComparison([{ label: "orig", lines: a, judge: { lay: 2 } }, { label: "s", lines: b }], { script: "x", swaps: [{ id: "s", changes: ["person.sex: male -> female"], residual: [] }], medicalFlags: ['medical.x: "he"'] });
    expect(md).toContain("person.sex: male -> female");
    expect(md).toContain("lay 2");
    expect(md).toContain('medical.x: "he"');
  });
});
