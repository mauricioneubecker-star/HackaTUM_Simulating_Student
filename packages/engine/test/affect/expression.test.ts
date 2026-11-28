/** #95: positive / reactive emotion cues (src/affect/expression.ts) and their engine hook. */
import { describe, expect, it } from "vitest";
import type { AffectModel, AffectState, PersonaId, Speaker, SpeakerContext } from "@vip/shared";
import { brainAffectWords } from "../../src/brain/prompt.js";
import { TemplateSpeaker } from "../../src/engine/stubs.js";
import { collectText, loadRepoCase } from "@vip/shared/testing/contract";
import { atEase, expressCue, positiveCue, POSITIVE_CUE_INTENSITY } from "../../src/affect/expression.js";
import { defaultDeps } from "../../src/engine/deps.js";
import { createEngineFactory } from "../../src/engine/factory.js";
import { NOOP_LLM_CLIENT } from "../../src/engine/llmClient.js";

const calm: AffectState = { anxiety: 0.1, irritation: 0.1, sadness: 0.1, pain: 0, embarrassment: 0, label: "neutral", intensity: 0.1 };

describe("positiveCue", () => {
  it("joke intent: laughter for a verbose persona, playful otherwise", () => {
    expect(positiveCue({ acts: [], intent: "joke", rapport: 0.3, style: "verbose" })).toBe("laughter");
    expect(positiveCue({ acts: [], intent: "joke", rapport: 0.3, style: "stoic_minimiser" })).toBe("playful");
  });
  it("discrepancy → surprised; empathy/reassurance at enough rapport → warm; verbose greeting → happy; summary → curious", () => {
    expect(positiveCue({ acts: ["points_out_discrepancy"], rapport: 0.3 })).toBe("surprised");
    expect(positiveCue({ acts: ["empathy_statement"], rapport: 0.6 })).toBe("warm");
    expect(positiveCue({ acts: ["reassurance"], rapport: 0.55 })).toBe("warm");
    expect(positiveCue({ acts: ["empathy_statement"], rapport: 0.4 })).toBeUndefined();
    expect(positiveCue({ acts: ["greeting"], rapport: 0.3, style: "verbose" })).toBe("happy");
    expect(positiveCue({ acts: ["small_talk"], rapport: 0.3, style: "withdrawn" })).toBeUndefined();
    expect(positiveCue({ acts: ["summary"], rapport: 0.3 })).toBe("curious");
    expect(positiveCue({ acts: ["closed_question"], rapport: 0.9 })).toBeUndefined();
  });
  it("never produces supportive (not the patient's role)", () => {
    const acts = ["greeting", "open_question", "empathy_statement", "reassurance", "summary", "small_talk", "closing"] as const;
    for (const style of ["verbose", "anxious", "withdrawn", undefined] as const) {
      expect(positiveCue({ acts: [...acts], rapport: 1, style })).not.toBe("supportive");
    }
  });
});

describe("expressCue", () => {
  it("sets the cue with a fixed intensity and keeps the dimensions", () => {
    const out = expressCue(calm, { acts: ["summary"], rapport: 0.3 });
    expect(out).toEqual({ ...calm, label: "curious", intensity: POSITIVE_CUE_INTENSITY });
  });
  it("a negative feeling always wins: no happy face in pain, worried or angry", () => {
    for (const label of ["distressed", "concerned", "angry", "sad"] as const) {
      const a = { ...calm, label, intensity: 0.6 };
      expect(expressCue(a, { acts: ["greeting"], intent: "joke", rapport: 1, style: "verbose" })).toBe(a);
    }
  });
  it("returns the same object when no rule matches", () => {
    expect(expressCue(calm, { acts: ["closed_question"], rapport: 0.5 })).toBe(calm);
  });});

describe("#157 (D-MN6): a cue at the persona's normal, not only below 0.3", () => {
  // Frank-like stoic baseline: anxiety 0.35 → label concerned from the first turn.
  const base = { anxiety: 0.35, irritation: 0.1, sadness: 0.1, pain: 0, embarrassment: 0.05 };
  const atNormal: AffectState = { ...base, label: "concerned", intensity: 0.35 };
  const ctx = { acts: ["reassurance"] as const, rapport: 0.6, baseline: base, previous: base };

  it("at baseline (+ margin) with no rise: reassurance → warm", () => {
    expect(expressCue(atNormal, { ...ctx, acts: [...ctx.acts] })).toEqual({ ...atNormal, label: "warm", intensity: POSITIVE_CUE_INTENSITY });
    const slightly = { ...atNormal, anxiety: 0.39 };
    expect(atEase(slightly, { baseline: base, previous: slightly })).toBe(true);
  });
  it("above baseline + margin: the negative label stays", () => {
    const worried = { ...atNormal, anxiety: 0.45, intensity: 0.45 };
    expect(expressCue(worried, { ...ctx, acts: [...ctx.acts], previous: worried })).toBe(worried);
  });
  it("a dimension that rose this turn blocks the cue, even inside the margin", () => {
    expect(atEase({ ...atNormal, anxiety: 0.38 }, { baseline: base, previous: { ...base, anxiety: 0.33 } })).toBe(false);
  });
  it("pain stays absolute: no positive cue at pain ≥ 0.3, even with a high pain baseline", () => {
    const sore = { ...base, pain: 0.4 };
    const a: AffectState = { ...sore, label: "distressed", intensity: 0.4 };
    expect(atEase(a, { baseline: sore, previous: sore })).toBe(false);
  });
  it("without a baseline only neutral allows a cue (old rule for other callers)", () => {
    expect(atEase(atNormal, {})).toBe(false);
    expect(atEase(calm, {})).toBe(true);
  });
});

describe("#94 review: no broken words, no distress tags on positive cues", () => {
  it("affect words say amused for laughter; the feeling line offers only [laughs] on laughing cues", async () => {
    const { feelingLine } = await import("../../src/speaker/prompt.js");
    const tags = ["sighs", "coughs", "laughs", "breath"] as const;
    const laugh = feelingLine({ affect: { ...calm, label: "laughter", intensity: 0.4 }, allowedTags: [...tags] } as never);
    expect(laugh).toContain("[laughs]");
    expect(laugh).not.toMatch(/\[sighs\]|\[coughs\]/);
    const warm = feelingLine({ affect: { ...calm, label: "warm", intensity: 0.4 }, allowedTags: [...tags] } as never);
    expect(warm).toContain("warm and grateful");
    expect(warm).not.toContain("[");
  });
  it("the brain line shows the dimensions' mood, never a cue", () => {
    expect(brainAffectWords({ ...calm, label: "laughter", intensity: 0.4 })).toBe("calm 0.10");
    expect(brainAffectWords({ ...calm, anxiety: 0.6, label: "concerned", intensity: 0.66 })).toBe("anxious 0.66");
    expect(brainAffectWords({ ...calm, embarrassment: 0.7, label: "concerned", intensity: 0.7 })).toBe("embarrassed 0.70");
  });
});

describe("engine hook (#95): the turn's emitted emotion carries the cue", () => {
  const caseFile = loadRepoCase("angina-stable-001");
  /** Affect model that keeps every negative dimension low (rapport 0.6), so the cue step decides the label. */
  const calmModel: AffectModel = {
    onStudentTurn: () => ({ rapport: 0.6, affect: { ...calm } }),
    onReleases: (prev) => prev,
  };
  const seen: SpeakerContext[] = [];
  const template = new TemplateSpeaker();
  const recorder: Speaker = {
    stream(ctx, signal) {
      seen.push(structuredClone(ctx));
      return template.stream(ctx, signal);
    },
  };
  const speakers = { ...defaultDeps().speakers, template: () => recorder };
  const engine = (affectModel?: AffectModel) =>
    createEngineFactory({ ...defaultDeps(), speakers, ...(affectModel ? { affectModel: () => affectModel } : {}) }).create({
      caseFile,
      personaId: "P-downplayer" as PersonaId,
      llm: NOOP_LLM_CLIENT,
      config: { speaker: "template", speakerModel: "none" },
      sessionId: "expr",
    });
  const turn = async (e: ReturnType<typeof engine>, text: string) => {
    const r = await e.respond(text);
    e.commit(r.replyId, { heardText: await collectText(r), interrupted: false });
    return r;
  };

  it("summary → curious, reassurance at rapport 0.6 → warm, then a plain question → neutral again", async () => {
    const e = engine(calmModel);
    const opener = await e.open();
    e.commit(opener.replyId, { heardText: await collectText(opener), interrupted: false });
    const summary = await turn(e, "So, to summarise, you get chest tightness when you climb stairs.");
    expect(summary.plan.analysis.acts).toContain("summary");
    expect(summary.plan.affect).toMatchObject({ label: "curious", intensity: POSITIVE_CUE_INTENSITY, anxiety: 0.1 });
    const reassured = await turn(e, "Don't worry, we'll find out what's going on.");
    expect(reassured.plan.analysis.acts).toContain("reassurance");
    expect(reassured.plan.affect.label).toBe("warm");
    // The cue reaches the voice (TTS instructions) and the actor (SpeakerContext), not only the wire.
    expect(reassured.tts.instructions).toMatch(/warm/i);
    expect(seen.at(-1)?.affect.label).toBe("warm");
    // The next brain call does not see the cue echoed back (brain state line from the dimensions).
    expect(brainAffectWords(reassured.plan.affect)).toBe("calm 0.10");
    const plain = await turn(e, "Do you smoke?");
    expect(plain.plan.affect.label).toBe("neutral");
  });

  it("the real affect model (#157): a stoic patient at his normal shows the cue; the dimensions stay as they are", async () => {
    const e = engine();
    const opener = await e.open();
    e.commit(opener.replyId, { heardText: await collectText(opener), interrupted: false });
    const r = await turn(e, "So, to summarise, you get chest tightness when you climb stairs.");
    expect(r.plan.affect.anxiety).toBeGreaterThanOrEqual(0.3); // still worried underneath: the brain sees "anxious"
    expect(r.plan.affect.label).toBe("curious");
    expect(brainAffectWords(r.plan.affect)).toMatch(/^anxious/);
  });
});
