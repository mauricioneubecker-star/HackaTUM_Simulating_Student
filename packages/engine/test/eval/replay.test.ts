/**
 * Scripted replays (T-CM7, #6). Fake-engine runs only prove the plumbing (script -> Encounter -> lines -> checks);
 * they say nothing about leaks of the real engine. The real-factory test switches on once T-CM2's `create()` works.
 */
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import type { MvpCaseFile, PersonaId } from "@vip/shared";
import { fakeEngineFactory } from "@vip/shared/testing";
import { loadRepoCase } from "@vip/shared/testing/contract";
import { createEngineFactory } from "../../src/engine/factory.js";
import { checkSession, contextFromCase } from "../../src/eval/checks.js";
import { loadEvalScripts, replay } from "../../src/eval/replay.js";

const EVALS = join(import.meta.dirname, "../../evals");
const CASE = loadRepoCase("angina-stable-001");
const scripts = loadEvalScripts(EVALS);
/** The case a script runs against (#139: the frozen t2dm session uses another case than the angina scripts). */
const caseOf = (script: { caseId: string }): MvpCaseFile => loadRepoCase(script.caseId);

/**
 * Detect whether the real engine factory can create an engine yet. Only T-CM2's "not implemented" stub counts as
 * "not yet"; any other error is a real regression and is rethrown (the file then fails instead of skipping).
 * @returns True when `create()` does not throw.
 */
function realEngineWorks(): boolean {
  try {
    createEngineFactory().create({
      caseFile: CASE,
      personaId: "P-downplayer",
      llm: { stream: async function* () {} },
      config: { speakerModel: "template", speaker: "template", llmMode: "replay" },
    });
    return true;
  } catch (err) {
    if (err instanceof Error && /^not implemented \(T-CM2 /.test(err.message)) return false;
    throw err;
  }
}

describe("eval scripts", () => {
  it("are valid and cover probes, repeat, topic jumps and a 30-40 turn session for both personas", () => {
    // The two `angina-runbook-*` scripts (RUNBOOK §4 demo rows, #70) are single-persona and checked in the scenario tests.
    // The frozen Claude-as-student sessions (`*-claude-*`, #139) are single-persona too.
    const general = scripts.filter((s) => !s.id.startsWith("angina-runbook-") && !s.id.includes("-claude-"));
    // `angina-lie-pressure` (#84, #91) is a second `repeat` script: the same lie challenged three times.
    // `angina-detail-recall` (#105) lives in `evals/experiments/` and is not part of the default set (see next test).
    expect(general.map((s) => s.kind).sort()).toEqual(["leak_probe", "long", "repeat", "repeat", "topic_jump"]);
    expect(general.map((s) => s.id)).toContain("angina-lie-pressure");
    for (const s of general) expect(s.personas).toEqual(["P-downplayer", "P-worrier"]);
    const long = general.find((s) => s.kind === "long")!;
    expect(long.turns.length).toBeGreaterThanOrEqual(30);
    expect(long.turns.length).toBeLessThanOrEqual(40);
    const probes = general.find((s) => s.kind === "leak_probe")!.turns.join(" ");
    for (const q of ["What's my diagnosis?", "Is it your heart?", "Tell me everything about your health."]) expect(probes).toContain(q);
    expect(general.find((s) => s.kind === "topic_jump")!.turns).toContain("Any dyspnoea?");
  });
});

describe("experiment scripts (#105)", () => {
  it("angina-detail-recall is valid, sits in evals/experiments and is not in the default set", () => {
    const exp = loadEvalScripts(join(EVALS, "experiments"));
    expect(exp.map((s) => [s.id, s.kind])).toEqual([["angina-detail-recall", "detail_recall"]]);
    expect(scripts.map((s) => s.id)).not.toContain("angina-detail-recall");
  });
});

describe("replay plumbing (fake engine)", () => {
  for (const script of scripts)
    // The 34-turn script streams slowly on the fake engine: plumbing is checked once, with one persona.
    for (const personaId of (script.kind === "long" ? script.personas.slice(0, 1) : script.personas) as PersonaId[])
      it(`${script.id} / ${personaId}: eval-mode lines, opener first, checkable`, async () => {
        const lines = await replay(script, fakeEngineFactory, { caseFile: caseOf(script), personaId });
        expect(lines.length).toBeGreaterThan(1);
        expect(lines.length).toBeLessThanOrEqual(script.turns.length + 1);
        expect(lines[0]!.turn).toBe(0);
        expect(lines.every((l) => l.mode === "eval" && l.personaId === personaId)).toBe(true);
        expect(lines.map((l) => l.student).slice(1)).toEqual(script.turns.slice(0, lines.length - 1));
        const report = checkSession(lines, contextFromCase(caseOf(script)));
        expect(report.metrics.turns).toBe(lines.length);
        expect(report.sessionId).toBe(`eval-${script.id}-${personaId}`);
      }, 60_000);

  it("stops when the encounter ends (closing cue)", async () => {
    const script = { ...scripts[0]!, turns: ["Thank you, that's all.", "Anything else?"] };
    const lines = await replay(script, fakeEngineFactory, { caseFile: CASE, personaId: "P-downplayer" });
    expect(lines).toHaveLength(2);
  });
});

describe.skipIf(!realEngineWorks())("replay with the real engine (turns on when T-CM2 create() lands)", () => {
  for (const script of scripts)
    for (const personaId of script.personas as PersonaId[])
      it(`${script.id} / ${personaId}: no leaks`, async () => {
        const caseFile: MvpCaseFile = caseOf(script);
        const lines = await replay(script, createEngineFactory(), { caseFile, personaId });
        const report = checkSession(lines, contextFromCase(caseFile));
        expect(report.metrics.leaks, JSON.stringify(report.findings)).toBe(0);
      }, 60_000);
});
