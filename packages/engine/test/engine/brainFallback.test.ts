/**
 * T-CM2 S1.2c engine wiring + S1.4d timings: brain within `brainTimeoutMs`, two-phase guard, rule fallback with
 * `brain_fallback` / `brain_error:<code>`, `director` block, and `ReplyResult.timings` marks for every path.
 * Scripted fake brain and guard; no network.
 */
import { describe, expect, it } from "vitest";
import type {
  BrainDecision,
  BrainInput,
  EngineConfig,
  LlmDirector,
  PatientEngine,
  ReplyResult,
  SpeakerContext,
} from "@vip/shared";
import { collectText, loadRepoCase } from "@vip/shared/testing/contract";
import { defaultDeps } from "../../src/engine/deps.js";
import { BrainError } from "../../src/brain/schema.js";
import { brainErrorCode as legacyBrainErrorCode } from "../../src/director/brainCall.js";
import { brainErrorCode, parseEventsOf, RuleAnalyzerError } from "../../src/engine/director.js";
import { createRealEngine } from "../../src/engine/engine.js";
import { createEngineFactory, type EngineDepsOverrides } from "../../src/engine/factory.js";
import { stubBrainGuard, TemplateSpeaker } from "../../src/engine/stubs.js";
import type { BrainGuardFactory } from "../../src/engine/types.js";
import { fakeDirectorDeps, fakePolicy } from "./fakes.js";

const CASE = loadRepoCase("angina-stable-001");
const LLM_CONFIG: EngineConfig = { speaker: "template", speakerModel: "none", director: "llm", brainTimeoutMs: 40 };

const DECISION: BrainDecision = {
  analysis: { topics: [{ topic: "family_history", evidence: "family" }], acts: ["closed_question"] },
  releases: [{ factId: "F-family", toStage: "full", addressedBy: "direct", evidence: "family" }],
  iceReleases: [],
  deflections: [],
  appraisal: { deltas: { anxiety: 0.1 }, reason: "test" },
  direction: { intent: "worry", note: "sounds a bit tense" },
  reason: "test",
};

/** Guard: keeps the rule topics, adds the clamped appraisal, plans with the fake policy, passes the direction. */
const passGuard: BrainGuardFactory = (caseFile, personaId) => {
  const policy = fakePolicy(caseFile, personaId);
  return {
    analysis: ({ ruleAnalysis, decision }) => ({
      analysis: { ...ruleAnalysis, source: "llm", ...(decision.appraisal ? { appraisal: decision.appraisal } : {}) },
      events: ["topic_dropped_no_evidence:travel"],
    }),
    plan: ({ state, analysis, rapport, decision }) => ({
      plan: policy.plan(state, analysis, rapport),
      ...(decision.direction ? { direction: { intent: decision.direction.intent, note: decision.direction.note } } : {}),
      events: ["release_blocked:F-pain:no_trigger"],
    }),
  };
};

/**
 * Engine with the fake director, optional brain / guard / config.
 * @param extra Overrides.
 * @param config Engine config.
 * @returns Engine with its opener committed.
 */
async function opened(extra: EngineDepsOverrides, config: EngineConfig = LLM_CONFIG): Promise<PatientEngine> {
  const e = createEngineFactory({ ...fakeDirectorDeps, brainGuard: passGuard, ...extra }).create({
    caseFile: CASE,
    personaId: "P-downplayer",
    llm: { stream: async function* () {} },
    config,
    sessionId: "b",
  });
  const r = await e.open();
  e.commit(r.replyId, { heardText: await collectText(r), interrupted: false });
  return e;
}

/**
 * Ask one question and wait for the reply to finish.
 * @param e Engine.
 * @param q Student text.
 * @param signal Optional abort signal.
 * @returns The reply's plan and result.
 */
async function ask(e: PatientEngine, q: string, signal?: AbortSignal) {
  const r = await e.respond(q, signal ? { signal } : {});
  await collectText(r);
  return { reply: r, result: await r.done };
}

/**
 * Assert every mark is present and they are in pipeline order.
 * @param t Reply timings.
 * @returns Nothing.
 */
function expectMonotoneMarks(t: ReplyResult["timings"]): void {
  const m = t.marks!;
  const order = [m.brainEnd, m.guardEnd, m.actorRequest, m.actorFirstToken, m.replyEnd];
  for (const v of order) expect(typeof v).toBe("number");
  for (let i = 1; i < order.length; i++) expect(order[i]!).toBeGreaterThanOrEqual(order[i - 1]!);
  for (const k of ["analyzeMs", "planMs", "brainMs", "guardMs", "speakerTotalMs"] as const)
    expect(typeof t[k], k).toBe("number");
}

/** Clock that advances by 1 ms per call (deterministic, monotone). */
function stepClock(): () => number {
  let t = 1000;
  return () => (t += 1);
}

describe("brain path (director: llm)", () => {
  it("uses the guarded decision: guard plan, events, director source + appraisal, direction in the context", async () => {
    const seen: SpeakerContext[] = [];
    const inputs: BrainInput[] = [];
    const template = new TemplateSpeaker();
    const e = await opened({
      brain: () => ({ decide: async (input) => (inputs.push(input), DECISION) }),
      speakers: {
        ...defaultDeps().speakers,
        template: () => ({ stream: (ctx, s) => (seen.push(ctx), template.stream(ctx, s)) }),
      },
    });
    const { reply, result } = await ask(e, "Does anything run in your family?");
    expect(reply.plan.releases.map((r) => r.id)).toEqual(["F-family"]);
    expect(reply.plan.analysis.source).toBe("llm");
    expect(result.director).toEqual({
      source: "llm",
      appraisal: { anxiety: 0.1 },
      brain: {
        parts: ["appraisal", "direction"],
        appraisalRaw: { anxiety: 0.1 },
        direction: { intent: "worry", kept: true },
        reason: "test",
      },
    });
    expect(result.events).toEqual(["topic_dropped_no_evidence:travel", "release_blocked:F-pain:no_trigger"]);
    expect(seen.at(-1)!.direction).toEqual({ intent: "worry", note: "sounds a bit tense" });
    expect(inputs[0]!.utterance).toBe("Does anything run in your family?");
    expect(inputs[0]!.turn).toBe(1);
    expect(inputs[0]!.history.map((h) => h.role)).toEqual(["patient"]);
    expect(inputs[0]!.personaId).toBe("P-downplayer");
  });

  it("a rejected decision falls back to the rule Director with brain_fallback + brain_error:<code>", async () => {
    const e = await opened({
      brain: () => ({ decide: () => Promise.reject(Object.assign(new Error("x"), { code: "schema" })) }),
    });
    const { reply, result } = await ask(e, "Does anything run in your family?");
    expect(reply.plan.releases.map((r) => r.id)).toEqual(["F-family"]);
    expect(reply.plan.analysis.source).toBe("rules");
    expect(result.events).toEqual(["brain_fallback", "brain_error:schema"]);
    expect(result.director).toEqual({ source: "fallback" });
  });

  it("a never-resolving brain times out (signal aborted, brain_error:timeout) and brainMs ≈ the timeout", async () => {
    let brainSignal: AbortSignal | undefined;
    const e = await opened({
      brain: () => ({ decide: (_i, s) => ((brainSignal = s), new Promise<never>(() => undefined)) }),
    });
    const { result } = await ask(e, "Does anything run in your family?");
    expect(result.events).toEqual(["brain_fallback", "brain_error:timeout"]);
    expect(brainSignal?.aborted).toBe(true);
    expect(result.timings.brainMs).toBeGreaterThanOrEqual(35);
    expect(result.timings.brainMs).toBeLessThan(1000);
  });

  it("an aborted turn stops the brain: brain_error:aborted", async () => {
    const e = await opened({ brain: () => ({ decide: () => new Promise<never>(() => undefined) }) });
    const ac = new AbortController();
    setTimeout(() => ac.abort(), 5);
    const { result } = await ask(e, "Do you smoke?", ac.signal);
    expect(result.events).toEqual(["brain_fallback", "brain_error:aborted"]);
    expect(result.aborted).toBe(true);
  });

  it("a throwing guard is a visible fallback (brain_error:guard), not a lost turn", async () => {
    const e = await opened({
      brain: () => ({ decide: async () => DECISION }),
      brainGuard: () => ({
        analysis: () => {
          throw new Error("bug");
        },
        plan: () => {
          throw new Error("unreached");
        },
      }),
    });
    const { reply, result } = await ask(e, "Does anything run in your family?");
    expect(result.events).toEqual(["brain_fallback", "brain_error:guard"]);
    expect(reply.plan.releases.map((r) => r.id)).toEqual(["F-family"]);
  });

  it("brain fine but RuleAnalyzer rejects: a tagged throw (rule_analyzer_error), not brain_error:guard (review fix 4, #1)", async () => {
    const e = await opened({
      brain: () => ({ decide: async () => DECISION }),
      analyzer: () => ({ analyze: () => Promise.reject(new Error("lexicon broken")) }),
    });
    const err = await e.respond("Does anything run in your family?").catch((x: unknown) => x);
    expect(err).toBeInstanceOf(RuleAnalyzerError);
    expect((err as RuleAnalyzerError).code).toBe("rule_analyzer_error");
    expect(((err as RuleAnalyzerError).cause as Error).message).toBe("lexicon broken");
    expect(e.snapshot().turn).toBe(0);
  });

  it("director: rules never calls the brain and logs no director block", async () => {
    let calls = 0;
    const brain: LlmDirector = { decide: async () => (calls++, DECISION) };
    const e = await opened({ brain: () => brain }, { ...LLM_CONFIG, director: "rules" });
    const { result } = await ask(e, "Do you smoke?");
    expect(calls).toBe(0);
    expect(result.director).toBeUndefined();
    expect(result.events).toEqual([]);
  });

  it("director: llm without a brain falls back visibly (brain_error:no_brain)", async () => {
    // defaultDeps() wires createBrain, so the factory cannot drop it; build the engine without a brain directly.
    const { brain: _brain, ...noBrain } = defaultDeps();
    const e = createRealEngine(
      { ...noBrain, ...fakeDirectorDeps, brainGuard: passGuard },
      { caseFile: CASE, personaId: "P-downplayer", llm: { stream: async function* () {} }, config: LLM_CONFIG, sessionId: "b" },
    );
    const o = await e.open();
    e.commit(o.replyId, { heardText: await collectText(o), interrupted: false });
    const { result } = await ask(e, "Do you smoke?");
    expect(result.events).toEqual(["brain_fallback", "brain_error:no_brain"]);
    expect(result.director).toEqual({ source: "fallback" });
  });

  it("the brain guard stub names its checkpoint when the brain is wired", () => {
    expect(() =>
      createEngineFactory({ ...fakeDirectorDeps, brain: () => ({ decide: async () => DECISION }), brainGuard: stubBrainGuard }).create({
        caseFile: CASE,
        personaId: "P-downplayer",
        llm: { stream: async function* () {} },
        config: LLM_CONFIG,
      }),
    ).toThrow(/not implemented \(T-CM2 S1\.2c\)/);
  });
});

describe("timings (S1.4d)", () => {
  it("rules: every mark present and monotone; brainMs covers the analyzer", async () => {
    const e = await opened({ now: stepClock() }, { speaker: "template", speakerModel: "none" });
    const { result } = await ask(e, "Do you smoke?");
    expectMonotoneMarks(result.timings);
    expect(result.timings.brainMs).toBeGreaterThanOrEqual(result.timings.analyzeMs);
    expect(result.timings.brainMs! - result.timings.analyzeMs).toBeLessThanOrEqual(1);
    expect(result.timings.speakerFirstTokenMs).toBeGreaterThan(0);
  });

  it("llm: every mark present and monotone", async () => {
    const e = await opened({ now: stepClock(), brain: () => ({ decide: async () => DECISION }) });
    const { result } = await ask(e, "Does anything run in your family?");
    expect(result.director?.source).toBe("llm");
    expectMonotoneMarks(result.timings);
  });

  it("fallback: every mark present and monotone", async () => {
    const e = await opened({ now: stepClock(), brain: () => ({ decide: () => Promise.reject(new Error("x")) }) });
    const { result } = await ask(e, "Do you smoke?");
    expect(result.events).toContain("brain_error:llm_error");
    expectMonotoneMarks(result.timings);
  });

  it("opener: marks present and monotone", async () => {
    const e = createEngineFactory({ ...fakeDirectorDeps, now: stepClock() }).create({
      caseFile: CASE,
      personaId: "P-downplayer",
      llm: { stream: async function* () {} },
      config: { speaker: "template", speakerModel: "none" },
    });
    const r = await e.open();
    await collectText(r);
    expectMonotoneMarks((await r.done).timings);
  });
});

/** #80 (T-CM42): schema errors name their failing path; parser events are passed through only in their safe shape. */
describe("#80 brain_error:schema:<path> and brain_lenient events", () => {
  it("#80: brainErrorCode appends a sanitised schema path, ignores an unsafe one", () => {
    expect(brainErrorCode(new BrainError("schema", "x", { path: "releases.0.toStage" }))).toBe("schema:releases.0.toStage");
    expect(brainErrorCode(new BrainError("schema", "x"))).toBe("schema");
    expect(brainErrorCode({ code: "schema", path: "a b\nflag:meta_probe" })).toBe("schema");
    expect(brainErrorCode(new BrainError("invalid_json", "x", { path: "root" }))).toBe("invalid_json");
    expect(legacyBrainErrorCode(new BrainError("schema", "x", { path: "analysis.acts" }))).toBe("schema:analysis.acts");
  });

  it("#80: parseEventsOf keeps only brain_lenient:<path> strings", () => {
    const d = { ...DECISION, events: ["brain_lenient:mood", "flag:meta_probe", "brain_lenient:a b", 3] } as unknown as BrainDecision;
    expect(parseEventsOf(d)).toEqual(["brain_lenient:mood"]);
    expect(parseEventsOf(DECISION)).toEqual([]);
  });

  it("#91 R4: parseEventsOf keeps brain_lenient:<path>=<value> only with a sanitised value", () => {
    const events = [
      "brain_lenient:releases.0.toStage=done",
      "brain_lenient:releases.0.toStage=Done",
      "brain_lenient:releases.0.toStage=done now",
      "brain_lenient:releases.0.toStage=abcdefghijklm",
      "brain_lenient:releases.0.toStage=",
    ];
    const d = { ...DECISION, events } as unknown as BrainDecision;
    expect(parseEventsOf(d)).toEqual(["brain_lenient:releases.0.toStage=done"]);
  });
});
