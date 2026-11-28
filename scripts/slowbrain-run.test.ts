/**
 * Tests for scripts/slowbrain-run.ts with a fake executor: total cap, per-step budget, skipping, resume, sequential,
 * failure handling, command lines. No process is spawned, nothing is paid.
 */
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { collectUsageCalls, commandFor, costOfRunFolder, recordSince, ledgerSpent, PLAN, probeCostFromOutput, runPlan, SAFETY_USD, spendTable, stepBudget, TOTAL_CAP_USD, type StepExecutor } from "./slowbrain-run.js";

const tmp = mkdtempSync(join(tmpdir(), "sbrun-"));
afterAll(() => rmSync(tmp, { recursive: true, force: true }));
const quiet = (): void => {};

describe("plan", () => {
  it("has the agreed order and its estimates fit the total with headroom", () => {
    expect(PLAN.map((s) => s.id)).toEqual(["C1-r1", "A-r1", "C2-r1", "A-r2", "D-r1", "B-probe"]);
    const est = PLAN.reduce((a, s) => a + s.estUsd, 0);
    expect(est).toBeLessThan(TOTAL_CAP_USD - SAFETY_USD - 0.3);
    for (const s of PLAN) expect(s.estUsd).toBeLessThanOrEqual(s.capUsd);
    for (const s of PLAN.filter((x) => x.arm.startsWith("C"))) expect(s.env.SLOW_BRAIN_EVERY).toBe("4");
  });
  it("stepBudget is min(cap, total - spent - safety)", () => {
    const s = PLAN[0]!;
    expect(stepBudget(s, 0)).toBe(s.capUsd);
    expect(stepBudget(s, 3.5)).toBeCloseTo(0.4, 5);
    expect(stepBudget(s, 3.95)).toBe(0);
  });
});

describe("runPlan", () => {
  it("passes each step min(cap, remaining) and never exceeds the total, whatever the steps cost", async () => {
    const seen: { id: string; max: number }[] = [];
    const exec: StepExecutor = async (step, max) => {
      seen.push({ id: step.id, max });
      return { costUsd: max }; // worst case: every step spends its whole budget
    };
    const { rows, spent } = await runPlan({ executor: exec, log: quiet });
    expect(spent).toBeLessThanOrEqual(TOTAL_CAP_USD - SAFETY_USD + 1e-9);
    expect(seen[0]).toEqual({ id: "C1-r1", max: 1.0 });
    expect(rows.some((r) => r.status === "skipped")).toBe(true);
    for (const s of seen) expect(s.max).toBeLessThanOrEqual(PLAN.find((p) => p.id === s.id)!.capUsd);
  });

  it("skips steps that no longer fit, logs which, and keeps going with cheaper ones", async () => {
    const log: string[] = [];
    let first = true;
    const exec: StepExecutor = async () => {
      const c = first ? 3.2 : 0.01; // C1 costs far more than planned
      first = false;
      return { costUsd: c };
    };
    const { rows } = await runPlan({ executor: exec, log: (l) => log.push(l) });
    const by = Object.fromEntries(rows.map((r) => [r.id, r.status]));
    expect(by["C1-r1"]).toBe("done");
    expect(by["C2-r1"]).toBe("skipped"); // 4 - 3.2 - 0.1 = 0.7 < min 0.9
    expect(by["A-r1"]).toBe("done"); // the cheaper steps still fit
    expect(log.some((l) => l.startsWith("skip C2-r1"))).toBe(true);
  });

  it("never runs two steps at once", async () => {
    let active = 0;
    let maxActive = 0;
    const exec: StepExecutor = async () => {
      active += 1;
      maxActive = Math.max(maxActive, active);
      await new Promise((r) => setTimeout(r, 5));
      active -= 1;
      return { costUsd: 0.1 };
    };
    await runPlan({ executor: exec, log: quiet });
    expect(maxActive).toBe(1);
  });

  it("--from resumes with the money already spent counted and skips earlier steps", async () => {
    const ran: string[] = [];
    const { rows } = await runPlan({ executor: async (s) => (ran.push(s.id), { costUsd: 0.2 }), from: "C2-r1", spent0: 3.1, log: quiet });
    expect(ran[0]).not.toBe("C1-r1");
    expect(rows.find((r) => r.id === "C2-r1")?.status).toBe("skipped"); // 4 - 3.1 - 0.1 = 0.8 < 0.9
  });

  it("a failing step is charged its budget and aborts the rest", async () => {
    const exec: StepExecutor = async (s) => {
      if (s.id === "A-r1") throw new Error("boom");
      return { costUsd: 0.1 };
    };
    const { rows, spent } = await runPlan({ executor: exec, log: quiet });
    expect(rows.map((r) => r.status)).toEqual(["done", "failed", "skipped", "skipped", "skipped", "skipped"]);
    expect(spent).toBeCloseTo(0.1 + 0.6, 5);
  });

  it("rejects an unknown --from step", async () => {
    await expect(runPlan({ executor: async () => ({ costUsd: 0 }), from: "nope", log: quiet })).rejects.toThrow(/unknown step/);
  });
});

describe("helpers", () => {
  it("spendTable lists rows and the total", () => {
    const t = spendTable([{ id: "A-r1", status: "done", budgetUsd: 0.6, costUsd: 0.4 }], 0.4).join("\n");
    expect(t).toContain("| A-r1 | done | $0.60 | $0.4000 |");
    expect(t).toContain("**$0.4000** of $4.00");
  });
  it("costOfRunFolder prices meta usage and ignores unpriced labels", () => {
    const d = join(tmp, "run");
    mkdirSync(d);
    writeFileSync(join(d, "meta.json"), JSON.stringify({ usage: { "gpt-5.4-mini": { inputTokens: 1_000_000, cachedTokens: 0, outputTokens: 0 }, fake: { inputTokens: 5, outputTokens: 5 } } }));
    expect(costOfRunFolder(d)).toBeCloseTo(0.75, 5);
    expect(() => costOfRunFolder(join(tmp, "none"))).toThrow(/no meta.json/);
  });
  it("probeCostFromOutput reads the upper bound", () => {
    expect(probeCostFromOutput("x\nTotal upper bound: $0.373 (56 calls)\n")).toBeCloseTo(0.373, 5);
    expect(() => probeCostFromOutput("nothing")).toThrow();
  });
  it("ledgerSpent sums every attempt", () => {
    const f = join(tmp, "ledger.jsonl");
    writeFileSync(f, JSON.stringify({ costUsd: 0.5 }) + "\n" + JSON.stringify({ costUsd: 0.25 }) + "\n");
    expect(ledgerSpent(f)).toBeCloseTo(0.75, 5);
    expect(ledgerSpent(join(tmp, "absent"))).toBe(0);
  });
  it("commandFor: live scenario step, dry variant is free, probe uses --reasoning none,low", () => {
    const c1 = commandFor(PLAN[0]!, 1.0, false);
    expect(c1.args).toContain("--live");
    expect(c1.args.join(" ")).toContain("--scripts packages/engine/evals,packages/engine/evals/experiments");
    expect(c1.args.join(" ")).toContain("--only angina-long-session,angina-detail-recall");
    expect(c1.env.SLOW_BRAIN_MODEL).toBe("gpt-5.4-mini");
    const dry = commandFor(PLAN[0]!, 1.0, true);
    expect(dry.args).not.toContain("--live");
    expect(dry.env).toMatchObject({ LLM_MODE: "replay", SPEAKER: "template", DIRECTOR: "rules", SLOW_BRAIN: "on" });
    const b = commandFor(PLAN.at(-1)!, 0.6, false);
    expect(b.args.join(" ")).toContain("--reasoning none,low");
    expect(b.args.join(" ")).toContain("--gap-ms 6000");
    expect(commandFor(PLAN.at(-1)!, 0.6, true).args.join(" ")).not.toContain("--gap-ms"); // dry must not sleep
  });
});

describe("collectUsageCalls by record ts (#159, #151 item 3)", () => {
  it("copies only records written at or after the step start, whatever the file mtimes", () => {
    const root = mkdtempSync(join(tmp, "usage-"));
    const day = join(root, "logs", "usage", "2026-11-28");
    mkdirSync(day, { recursive: true });
    mkdirSync(join(root, "out"));
    const start = Date.parse("2026-11-28T21:00:00.000Z");
    const rec = (ts: string, kind: string): string => JSON.stringify({ ts, kind, model: "m", inputTokens: 1, outputTokens: 1 });
    // the previous step's file, appended to by this step (mtime is new, so mtime selection took both lines)
    writeFileSync(join(day, "scenario-a.jsonl"), [rec("2026-11-28T20:59:59.999Z", "brain"), rec("2026-11-28T21:00:00.000Z", "speaker")].join("\n") + "\n");
    // a file touched now that holds only old records
    writeFileSync(join(day, "scenario-b.jsonl"), rec("2026-11-28T20:30:00.000Z", "slow_brain") + "\n" + "not json\n" + JSON.stringify({ kind: "no ts" }) + "\n");
    // a new record in a file untouched since before the start is skipped by the mtime pre-filter
    writeFileSync(join(day, "scenario-c.jsonl"), rec("2026-11-28T21:05:00.000Z", "brain") + "\n");
    utimesSync(join(day, "scenario-c.jsonl"), new Date(start - 60_000), new Date(start - 60_000)); // well before (> MTIME_SLACK_MS)
    writeFileSync(join(day, "other.jsonl"), rec("2026-11-28T21:01:00.000Z", "brain") + "\n");
    expect(collectUsageCalls(root, "out", start)).toBe(1);
    const out = readFileSync(join(root, "out", "usage-calls.ndjson"), "utf8").trim().split("\n");
    expect(out.map((l) => (JSON.parse(l) as { kind: string }).kind)).toEqual(["speaker"]);
  });

  it("cold review: a file whose coarse mtime falls just before the step start is still read", () => {
    const root = mkdtempSync(join(tmp, "usage-mt-"));
    const day = join(root, "logs", "usage", "2026-11-28");
    mkdirSync(day, { recursive: true });
    mkdirSync(join(root, "out"));
    const start = Date.parse("2026-11-28T21:00:00.400Z");
    writeFileSync(join(day, "scenario-a.jsonl"), JSON.stringify({ ts: "2026-11-28T21:00:00.700Z", kind: "brain" }) + "\n");
    utimesSync(join(day, "scenario-a.jsonl"), new Date(start - 400), new Date(start - 400)); // truncated to the second
    expect(collectUsageCalls(root, "out", start)).toBe(1);
  });

  it("writes nothing and returns 0 without matching records", () => {
    const root = mkdtempSync(join(tmp, "usage0-"));
    mkdirSync(join(root, "logs", "usage", "2026-11-28"), { recursive: true });
    mkdirSync(join(root, "out"));
    expect(collectUsageCalls(root, "out", Date.now())).toBe(0);
    expect(existsSync(join(root, "out", "usage-calls.ndjson"))).toBe(false);
  });

  it("recordSince: ts at the boundary counts, unparsable lines and missing ts do not", () => {
    expect(recordSince(JSON.stringify({ ts: "2026-11-28T21:00:00.000Z" }), Date.parse("2026-11-28T21:00:00.000Z"))).toBe(true);
    expect(recordSince(JSON.stringify({ ts: "2026-11-28T20:59:59.999Z" }), Date.parse("2026-11-28T21:00:00.000Z"))).toBe(false);
    expect(recordSince("{", 0)).toBe(false);
    expect(recordSince(JSON.stringify({}), 0)).toBe(false);
  });
});
