/**
 * #102: `director.brain` (what the brain proposed vs what the guard did), reason cap, the reason never reaching the
 * actor, and the per-run counts of the eval summary. Fakes only, no network.
 */
import { describe, expect, it } from "vitest";
import type { BrainDecision, SpeakerContext, TurnLogLine } from "@vip/shared";
import { collectText, loadRepoCase } from "@vip/shared/testing/contract";
import { buildBrainLog, BRAIN_LOG_REASON_MAX_CHARS } from "../../src/director/brainLog.js";
import { defaultDeps } from "../../src/engine/deps.js";
import { createEngineFactory } from "../../src/engine/factory.js";
import { TemplateSpeaker } from "../../src/engine/stubs.js";
import type { BrainGuardFactory } from "../../src/engine/types.js";
import { summariseBrain } from "../../src/eval/brainUsage.js";
import { parseTurnLog, renderMarkdown, summarizeByPersona } from "../../src/eval/report.js";
import { checkSession } from "../../src/eval/checks.js";
import { fakeDirectorDeps, fakePolicy } from "../engine/fakes.js";
import { makeLine } from "../eval/fixtures.js";

const BASE: BrainDecision = {
  analysis: { topics: [], acts: [] },
  releases: [],
  iceReleases: [],
  deflections: [],
  reason: "",
};
const OUT = { directionKept: true, endHonoured: false };

describe("buildBrainLog", () => {
  it("a bare decision has no parts", () => {
    expect(buildBrainLog(BASE, OUT)).toEqual({ parts: [] });
  });

  it("names each optional part the model sent, with raw (unclamped) appraisal", () => {
    const log = buildBrainLog(
      {
        ...BASE,
        appraisal: { deltas: { anxiety: 0.9, rapport: 0.4 }, reason: "r" },
        direction: { intent: "worry", note: "n" },
        lie: { factId: "F-alcohol", action: "maintain" },
        end: false,
        deflections: [{ topic: "sexual_history", reason: "rapport_low" } as never],
        iceReleases: ["I-x" as never],
        reason: "because",
      },
      OUT,
    );
    expect(log.parts).toEqual(["appraisal", "direction", "lie", "end", "deflections", "iceReleases"]);
    expect(log.appraisalRaw).toEqual({ anxiety: 0.9, rapport: 0.4 });
    expect(log.lie).toEqual({ factId: "F-alcohol", action: "maintain", applied: false });
    expect(log.end).toEqual({ proposed: false, honoured: false });
    expect(log.reason).toBe("because");
  });

  it("a dropped direction has kept: false", () => {
    const d: BrainDecision = { ...BASE, direction: { intent: "joke", note: "leaky" } };
    expect(buildBrainLog(d, { directionKept: false, endHonoured: false }).direction).toEqual({ intent: "joke", kept: false });
  });

  it("end: honoured only when proposed and a trigger fired", () => {
    expect(buildBrainLog({ ...BASE, end: true }, { directionKept: false, endHonoured: true }).end).toEqual({
      proposed: true,
      honoured: true,
    });
    expect(buildBrainLog({ ...BASE, end: true }, OUT).end).toEqual({ proposed: true, honoured: false });
  });

  it("cuts the reason to 160 characters", () => {
    const log = buildBrainLog({ ...BASE, reason: "x".repeat(500) }, OUT);
    expect(log.reason).toHaveLength(BRAIN_LOG_REASON_MAX_CHARS);
    expect(BRAIN_LOG_REASON_MAX_CHARS).toBe(160);
  });
});

describe("engine wiring", () => {
  const CASE = loadRepoCase("angina-stable-001");
  const passGuard: BrainGuardFactory = (caseFile, personaId) => {
    const policy = fakePolicy(caseFile, personaId);
    return {
      analysis: ({ ruleAnalysis }) => ({ analysis: { ...ruleAnalysis, source: "llm" }, events: [] }),
      // drops the direction like a leak
      plan: ({ state, analysis, rapport }) => ({ plan: policy.plan(state, analysis, rapport), events: ["direction_dropped_leak"] }),
    };
  };

  it("logs kept:false for a guard-dropped direction and never sends the reason to the actor", async () => {
    const seen: SpeakerContext[] = [];
    const template = new TemplateSpeaker();
    const SECRET = "SECRET-BRAIN-REASON-" + "y".repeat(300);
    const decision: BrainDecision = { ...BASE, direction: { intent: "joke", note: "n" }, reason: SECRET };
    const e = createEngineFactory({
      ...fakeDirectorDeps,
      brainGuard: passGuard,
      brain: () => ({ decide: async () => decision }),
      speakers: { ...defaultDeps().speakers, template: () => ({ stream: (ctx, s) => (seen.push(structuredClone(ctx)), template.stream(ctx, s)) }) },
    }).create({
      caseFile: CASE,
      personaId: "P-downplayer",
      llm: { stream: async function* () {} },
      config: { speaker: "template", speakerModel: "none", director: "llm", brainTimeoutMs: 40 },
      sessionId: "b",
    });
    const o = await e.open();
    e.commit(o.replyId, { heardText: await collectText(o), interrupted: false });
    const r = await e.respond("How are you?");
    await collectText(r);
    const result = await r.done;
    expect(result.director?.brain?.direction).toEqual({ intent: "joke", kept: false });
    expect(result.director?.brain?.reason).toBe(SECRET.slice(0, 160));
    expect(JSON.stringify(seen)).not.toContain("SECRET-BRAIN-REASON");
  });
});

describe("eval summary counts", () => {
  /** An llm turn with the given brain log. */
  const llm = (turn: number, brain?: NonNullable<TurnLogLine["director"]>["brain"]): TurnLogLine =>
    makeLine({ turn, director: { source: "llm", ...(brain ? { brain } : {}) } });

  it("counts parts, direction kept / dropped, lie actions, nonzero rapport; skips order lines and non-llm turns", () => {
    const lines = [
      llm(1, { parts: ["appraisal", "direction"], appraisalRaw: { rapport: 0.05 }, direction: { intent: "worry", kept: true } }),
      llm(2, { parts: ["direction", "lie", "end"], direction: { intent: "joke", kept: false }, lie: { factId: "F-a" as never, action: "maintain", applied: false }, end: { proposed: true, honoured: true } }),
      llm(3, { parts: ["appraisal"], appraisalRaw: { rapport: 0, anxiety: 0.1 } }),
      llm(4),
      makeLine({ turn: 5, director: { source: "fallback" } }),
      { v: "0.2", kind: "order", turn: 5 } as unknown as TurnLogLine,
    ];
    const u = summariseBrain(lines);
    expect(u.llmTurns).toBe(4);
    expect(u.withBrain).toBe(3);
    expect(u.parts).toEqual({ appraisal: 2, direction: 2, lie: 1, end: 1, deflections: 0, iceReleases: 0 });
    expect([u.directionKept, u.directionDropped]).toEqual([1, 1]);
    expect(u.lieActions).toEqual({ maintain: 1 });
    expect(u.appraisalRapportNonzero).toBe(1);
    expect([u.endProposed, u.endHonoured]).toEqual([1, 1]);
  });

  it("flows into the session report, the persona summary and the markdown; parseTurnLog skips order lines", () => {
    const report = checkSession([llm(1, { parts: ["lie"] })], { maxSentences: () => undefined });
    expect(report.brain?.parts.lie).toBe(1);
    const summaries = summarizeByPersona([report]);
    expect(summaries[0]?.brain?.llmTurns).toBe(1);
    expect(renderMarkdown([report], summaries)).toContain("## Brain output");
    const text = [JSON.stringify(llm(1)), JSON.stringify({ v: "0.2", kind: "order", turn: 1 })].join("\n");
    expect(parseTurnLog(text)).toHaveLength(1);
  });
});
