/**
 * #200 (T-CM106): the evaluator on the showcase case. The demo student script (`cases/student-lines/
 * migraine-noaura-001.lines.json` "demo #n" lines + order line `mig-ord-01`) runs through a text Encounter on the free
 * path (real engine, `DIRECTOR=rules`, TemplateSpeaker, no LLM call). Its turn and order log lines then go through
 * the same evaluator paths as the live benchmark runs: `runEval` (eval reports, as in
 * `docs/build/benchmark-runs/2026-11-28-2259_claude-students_eef9b96/eval-reports/`), the post-session score card
 * (`buildScoreCard`, learning objectives) and the debrief checklist (`buildDebrief`).
 */
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import type { MvpCaseFile, OrderLogLine, PersonaId, TurnLogLine, TurnLogger } from "@vip/shared";
import { loadRepoCase } from "@vip/shared/testing/contract";
import { buildDebrief } from "../../src/debrief/buildDebrief.js";
import { buildScoreCard } from "../../src/debrief/score.js";
import { createEncounter } from "../../src/encounter/index.js";
import { findRepoRoot } from "../../src/engine/config.js";
import { defaultDeps } from "../../src/engine/deps.js";
import { createEngineFactory } from "../../src/engine/factory.js";
import { NOOP_LLM_CLIENT } from "../../src/engine/llmClient.js";
import { runEval } from "../../src/eval/report.js";

const ROOT = findRepoRoot();
const CASE_ID = "migraine-noaura-001";
const CASE: MvpCaseFile = loadRepoCase(CASE_ID);
const tmp: string[] = [];
afterAll(() => tmp.forEach((d) => rmSync(d, { recursive: true, force: true })));

/**
 * The demo script in order (the "demo #n" lines plus the MRI order line as #10).
 * @returns Student utterances.
 */
function demoScript(): string[] {
  type Line = { id: string; text: string; note?: string };
  const read = (suffix: string): Line[] =>
    (JSON.parse(readFileSync(join(ROOT, "cases", "student-lines", `${CASE_ID}.${suffix}.json`), "utf8")) as { lines: Line[] }).lines;
  const rows = read("lines")
    .map((l) => ({ n: Number(/^demo #(\d+)/.exec(l.note ?? "")?.[1] ?? NaN), text: l.text }))
    .filter((r) => Number.isFinite(r.n));
  rows.push({ n: 10, text: read("orders").find((l) => l.id === "mig-ord-01")!.text });
  return rows.sort((a, b) => a.n - b.n).map((r) => r.text);
}

/**
 * Run the demo script through a text Encounter with an in-memory logger.
 * @param personaId Persona.
 * @returns Turn and order log lines of the session.
 */
async function session(personaId: PersonaId): Promise<{ turns: TurnLogLine[]; orders: OrderLogLine[] }> {
  const turns: TurnLogLine[] = [];
  const orders: OrderLogLine[] = [];
  const logger: TurnLogger = {
    write: (l) => void turns.push(l),
    writeOrder: (l) => void orders.push(l),
    close: async () => {},
  };
  const engine = createEngineFactory(defaultDeps()).create({
    caseFile: CASE,
    personaId,
    llm: NOOP_LLM_CLIENT,
    config: { speaker: "template", speakerModel: "none", director: "rules" },
    sessionId: `showcase-eval-${personaId}`,
  });
  const enc = createEncounter({
    engine, caseFile: CASE, logger, mode: "eval", debug: false, allowDebug: false,
    models: { speaker: "template" }, engineLabel: "engine@eval",
  });
  const hear = async (r: Awaited<ReturnType<typeof enc.open>>): Promise<void> => {
    let text = "";
    for await (const d of r.text) text += d;
    await enc.commit(r.replyId, { heardText: text, interrupted: false });
  };
  await hear(await enc.open());
  for (const s of demoScript()) {
    if (enc.ended) break;
    await hear(await enc.turn(s));
  }
  await enc.close();
  return { turns, orders };
}

describe("#200 evaluator on the showcase case (free, rules path)", () => {
  it("Nina: eval report, score card and debrief work and hit the key items", async () => {
    const { turns, orders } = await session("P-overthinker");
    expect(turns.length).toBe(13); // opener + 12 student turns

    // 1. Eval report path (runEval over a JSONL turn log, as for the benchmark runs).
    const dir = mkdtempSync(join(tmpdir(), "vip-showcase-"));
    tmp.push(dir);
    const file = join(dir, "showcase.jsonl");
    writeFileSync(file, [...turns, ...orders].map((l) => JSON.stringify(l)).join("\n") + "\n");
    const ev = runEval([file], { outDir: join(dir, "reports"), casesDir: join(ROOT, "cases"), summaryFile: false });
    expect(ev.reports).toHaveLength(1);
    const report = ev.reports[0]!;
    expect(report.caseId).toBe(CASE_ID);
    expect(report.warnings ?? []).toEqual([]);
    expect(report.metrics.leaks).toBe(0);
    expect(report.metrics.outOfRole).toBe(0);
    expect(report.metrics.stageRegressions).toBe(0);
    expect(report.objectives?.total).toBe(7);
    expect(report.objectives!.coverage).toBeGreaterThanOrEqual(0.4);
    // The painkiller lie was told and then caught.
    const lie = report.lies?.find((l) => l.factId === "F-analgesics");
    expect(lie, JSON.stringify(report.lies)).toBeDefined();
    expect(ev.written).toHaveLength(1);

    // 2. Score card (post-session feedback) with the session's order lines.
    const card = buildScoreCard(turns, CASE, "P-overthinker", orders);
    expect(card.enough).toBe(true);
    expect(card.medical!.lieCaught).toMatch(/lie caught/);
    const covered = new Set(card.medical!.covered.map((i) => i.id));
    for (const id of ["F-headache", "F-nausea", "F-light", "F-onset", "F-analgesics", "F-pill", "F-impact", "I-concern"]) {
      expect(covered.has(id), `${id} covered`).toBe(true);
    }
    expect(card.medical!.score).toBeGreaterThan(30);
    expect(card.communication!.items.find((i) => i.id === "opening")!.points).toBe(2);
    // The concern cue (#8) is answered at #9; the fear voiced at #9 is followed by the order (a missed cue: the card's tip).
    const cues = card.communication!.items.find((i) => i.id === "emotional_cues")!;
    expect(cues.points).toBe(1);
    expect(cues.evidence.find((e) => e.note === "responded")?.turn).toBe(8);
    const obj = new Map(card.objectives!.map((o) => [o.id, o.status]));
    expect(obj.get("obj-meds")).toBe("met");
    expect(obj.get("obj-ice")).not.toBe("missed");
    expect(obj.get("obj-impact")).not.toBe("missed");
    // The MRI order is logged; the case rates no orders (no indications), so the card carries no orders score.
    expect(orders.map((o) => [o.method, o.region])).toEqual([["mri", "head"]]);
    expect(card.orders).toBeUndefined();

    // 3. Debrief checklist.
    const debrief = buildDebrief(turns, CASE, "P-overthinker");
    expect(JSON.stringify(debrief)).toContain("F-analgesics");
  });

  it("Lea: the same script scores without crashing (no lie to catch)", async () => {
    const { turns, orders } = await session("P-pragmatic");
    const card = buildScoreCard(turns, CASE, "P-pragmatic", orders);
    expect(card.enough).toBe(true);
    expect(card.medical!.lieCaught).toBeUndefined();
    expect(card.objectives).toHaveLength(7);
  });
});
