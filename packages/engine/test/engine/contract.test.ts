/**
 * T-CM2 S1.4b: the shared PatientEngine contract suite against the real engine.
 * - fake director (inline analyzer + policy), and the real RuleAnalyzer with the fake policy: run now;
 * - `director: "llm"` with a fake brain + guard, and with a brain that always fails (rule fallback): runs now;
 * - `defaultDeps()`: switches on by itself once the real RuleAnalyzer / RuleDisclosurePolicy replace the stubs.
 */
import { describe, expect, it } from "vitest";
import type { BrainDecision, LlmDirector } from "@vip/shared";
import { loadRepoCase, runEngineContract } from "@vip/shared/testing/contract";
import { createRuleAnalyzer } from "../../src/director/analyzer.js";
import { defaultDeps } from "../../src/engine/deps.js";
import { createEngineFactory } from "../../src/engine/factory.js";
import { stubAnalyzer, stubPolicy } from "../../src/engine/stubs.js";
import type { BrainGuardFactory } from "../../src/engine/types.js";
import { fakeDirectorDeps, fakePolicy } from "./fakes.js";

const CASE = loadRepoCase("angina-stable-001");

/**
 * Whether `create()` works with the default deps (no stub left that throws "not implemented (T-CM2 …)").
 * Any other error is a regression and is rethrown.
 * @returns True when the defaults can build an engine.
 */
function defaultsReady(): boolean {
  try {
    createEngineFactory().create({
      caseFile: CASE,
      personaId: "P-downplayer",
      llm: { stream: async function* () {} },
      config: { speaker: "template", speakerModel: "none" },
    });
    return true;
  } catch (err) {
    if (err instanceof Error && /^not implemented \(T-CM2 /.test(err.message)) return false;
    throw err;
  }
}

/** Brain that proposes nothing; the fake guard below plans with the fake policy. */
const emptyBrain: LlmDirector = {
  decide: async (): Promise<BrainDecision> => ({
    analysis: { topics: [], acts: [] },
    releases: [],
    iceReleases: [],
    deflections: [],
    reason: "test",
  }),
};

/** Guard that keeps the rule analysis and plans with the fake policy (the real guard is stream A's). */
const passGuard: BrainGuardFactory = (caseFile, personaId) => {
  const policy = fakePolicy(caseFile, personaId);
  return {
    analysis: ({ ruleAnalysis }) => ({ analysis: { ...ruleAnalysis, source: "llm" }, events: [] }),
    plan: ({ state, analysis, rapport }) => ({ plan: policy.plan(state, analysis, rapport), events: [] }),
  };
};

runEngineContract("real engine (template, fake director)", createEngineFactory(fakeDirectorDeps));

runEngineContract(
  "real engine (template, real RuleAnalyzer, fake policy)",
  createEngineFactory({ ...fakeDirectorDeps, analyzer: () => createRuleAnalyzer() }),
);

runEngineContract(
  "real engine (template, director llm, fake brain + guard)",
  createEngineFactory({ ...fakeDirectorDeps, brain: () => emptyBrain, brainGuard: passGuard }),
  { config: { speaker: "template", speakerModel: "none", director: "llm" } },
);

runEngineContract(
  "real engine (template, director llm, failing brain → rule fallback)",
  createEngineFactory({
    ...fakeDirectorDeps,
    brain: () => ({ decide: () => Promise.reject(Object.assign(new Error("bad"), { code: "schema" })) }),
    brainGuard: passGuard,
  }),
  { config: { speaker: "template", speakerModel: "none", director: "llm" } },
);

describe.skipIf(!defaultsReady())("default deps (real RuleAnalyzer + RuleDisclosurePolicy)", () => {
  runEngineContract("real engine (template, defaultDeps)", createEngineFactory());
});

describe("defaultDeps contract run is not silently skipped", () => {
  it("skips exactly while deps.ts still uses the analyzer or policy stub", () => {
    const deps = defaultDeps();
    const usesStub = deps.analyzer === stubAnalyzer || deps.policy === stubPolicy;
    expect(defaultsReady(), usesStub ? "a stub is wired, so the run must skip" : "no stub left, so the run must run").toBe(
      !usesStub,
    );
  });
});
