/**
 * #159: the offline slow-brain replay. A session made by the text runner (rule Director, template speaker, fake slow
 * brain; free) is replayed through the affect model: with the logged plans it reproduces the logged dimensions
 * exactly, without them the targeted dimension differs; the state metric collapses neutral turns.
 */
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import type { AffectState, PersonaId } from "@vip/shared";
import { loadRepoCase } from "@vip/shared/testing/contract";
import { FileCaseRepository } from "../packages/engine/src/cases/repository.js";
import { findRepoRoot } from "../packages/engine/src/engine/config.js";
import { createEngineFactory } from "../packages/engine/src/engine/factory.js";
import { replay, type EvalScript } from "../packages/engine/src/eval/replay.js";
import { FakeLlmClient } from "../packages/engine/src/llm/fake.js";
import { parseLines, replaySession, replayTurns, stateKey, type ReplayLine } from "./slowbrain-replay.js";

const ANGINA = loadRepoCase("angina-stable-001");
const LINES = ["Hello, what brings you in?", "How long has it been going on?", "Does it spread anywhere?", "Any medication?", "Do you smoke?", "Any family history?", "Where exactly is the pain?", "Thank you, that is all."];

/**
 * @returns Logged lines of a free text-runner session with a slow brain that targets high sadness.
 */
async function session(): Promise<ReplayLine[]> {
  const repo = new FileCaseRepository(join(findRepoRoot(), "cases"));
  const caseFile = (await repo.get("angina-stable-001"))!;
  const llm = new FakeLlmClient(() => JSON.stringify({ moodTarget: { sadness: 0.9, anxiety: 0.2 } }));
  const script: EvalScript = { id: "t", description: "", caseId: "angina-stable-001", personas: ["P-worrier"], kind: "long", turns: LINES };
  const lines = await replay(script, createEngineFactory(), {
    caseFile,
    personaId: "P-worrier" as PersonaId,
    llm,
    config: { speaker: "template", speakerModel: "none", llmMode: "fake", slowBrain: { enabled: true, model: "m", reasoning: "medium", every: 2, timeoutMs: 5000 } },
  });
  return JSON.parse(JSON.stringify(lines)) as ReplayLine[];
}

describe("slowbrain-replay (#159)", () => {
  it("with the logged plans the replay reproduces the logged dimensions (fidelity 0); without them sadness differs", async () => {
    const lines = await session();
    expect(lines.some((l) => l.director?.slowBrain?.applied)).toBe(true);
    const r = replaySession(lines, ANGINA, 2);
    expect(r.turns).toBe(LINES.length + 1);
    expect(r.fidelity).toBe(0);
    const on = replayTurns(lines, ANGINA, { every: 2, plans: true });
    const off = replayTurns(lines, ANGINA, { every: 2, plans: false });
    expect(on.at(-1)!.replayed.sadness).toBeGreaterThan(off.at(-1)!.replayed.sadness + 0.05);
    expect(r.withPlans).toBeGreaterThanOrEqual(1);
    expect(r.withoutPlans).toBeGreaterThanOrEqual(1);
  });

  it("stateKey: fine mood × voice band; every neutral turn is one state", () => {
    const base = { anxiety: 0, irritation: 0, sadness: 0, pain: 0, embarrassment: 0 };
    expect(stateKey({ ...base, label: "neutral", intensity: 0.1 } as AffectState)).toBe("neutral");
    expect(stateKey({ ...base, label: "neutral", intensity: 0.9 } as AffectState)).toBe("neutral");
    expect(stateKey({ ...base, anxiety: 0.6, label: "concerned", intensity: 0.66 } as AffectState)).toMatch(/^anxious\//);
    expect(stateKey({ ...base, embarrassment: 0.6, label: "concerned", intensity: 0.6 } as AffectState)).toMatch(/^embarrassed\//);
    const lo = stateKey({ ...base, sadness: 0.3, label: "sad", intensity: 0.1 } as AffectState);
    const hi = stateKey({ ...base, sadness: 0.9, label: "sad", intensity: 0.9 } as AffectState);
    expect(lo).not.toBe(hi);
  });

  it("parseLines skips blank and broken lines; replay rejects an unknown persona", () => {
    expect(parseLines('{"turn":0}\n\nnot json\n{"turn":1}\n')).toHaveLength(2);
    expect(() => replayTurns([{ personaId: "P-none", turn: 0, affect: {} }], ANGINA, { every: 2, plans: true })).toThrow(/persona/);
  });
});
