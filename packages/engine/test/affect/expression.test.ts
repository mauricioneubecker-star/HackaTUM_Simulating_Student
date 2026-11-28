/** #95: positive / reactive emotion cues (src/affect/expression.ts) and their engine hook. */
import { describe, expect, it } from "vitest";
import type { AffectModel, AffectState, PersonaId, Speaker, SpeakerContext } from "@vip/shared";
import { brainAffectWords } from "../../src/brain/prompt.js";
import { TemplateSpeaker } from "../../src/engine/stubs.js";
import { collectText, loadRepoCase } from "@vip/shared/testing/contract";
import {
  AMBIENT_COOLDOWN_TURNS,
  AMBIENT_CUES,
  atEase,
  BASELINE_MARGIN,
  cueIntensity,
  expressCue,
  MIN_CUE_INTENSITY,
  positiveCue,
  POSITIVE_CUE_INTENSITY,
} from "../../src/affect/expression.js";
import type { AffectDimsOf } from "../../src/affect/zone.js";
import { STYLE_PRESETS } from "../../src/persona/presets.js";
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
  const engine = (affectModel?: AffectModel, personaId = "P-downplayer") =>
    createEngineFactory({ ...defaultDeps(), speakers, ...(affectModel ? { affectModel: () => affectModel } : {}) }).create({
      caseFile,
      personaId: personaId as PersonaId,
      llm: NOOP_LLM_CLIENT,
      config: { speaker: "template", speakerModel: "none" },
      sessionId: "expr",
    });
  const turn = async (e: ReturnType<typeof engine>, text: string) => {
    const r = await e.respond(text);
    e.commit(r.replyId, { heardText: await collectText(r), interrupted: false });
    return r;
  };

  it("summary → curious, reassurance inside the ambient cooldown → none, later reassurance → warm, plain → neutral (#95, #157)", async () => {
    const e = engine(calmModel, "P-worrier");
    const opener = await e.open();
    e.commit(opener.replyId, { heardText: await collectText(opener), interrupted: false });
    const summary = await turn(e, "So, to summarise, you get chest tightness when you climb stairs.");
    expect(summary.plan.analysis.acts).toContain("summary");
    // #157: 0.4 × the anxious style's expressiveness 1.1.
    expect(summary.plan.affect).toMatchObject({ label: "curious", anxiety: 0.1 });
    expect(summary.plan.affect.intensity).toBeCloseTo(0.44);
    const early = await turn(e, "Don't worry, we'll find out what's going on.");
    expect(early.plan.analysis.acts).toContain("reassurance");
    expect(early.plan.affect.label).toBe("neutral"); // #157: warm is ambient, one per 3 turns
    await turn(e, "Do you smoke?");
    const reassured = await turn(e, "Don't worry, we'll find out what's going on.");
    expect(reassured.plan.affect.label).toBe("warm");
    // The cue reaches the voice (TTS instructions) and the actor (SpeakerContext), not only the wire.
    expect(reassured.tts.instructions).toMatch(/warm/i);
    expect(seen.at(-1)?.affect.label).toBe("warm");
    // The next brain call does not see the cue echoed back (brain state line from the dimensions).
    expect(brainAffectWords(reassured.plan.affect)).toBe("calm 0.10");
    const plain = await turn(e, "Do you smoke?");
    expect(plain.plan.affect.label).toBe("neutral");
  });

  it("the real affect model: Frank (stoic) never shows curious (not on his cue list, #157), stays his usual concerned self", async () => {
    const e = engine();
    const opener = await e.open();
    e.commit(opener.replyId, { heardText: await collectText(opener), interrupted: false });
    const r = await turn(e, "So, to summarise, you get chest tightness when you climb stairs.");
    expect(r.plan.affect.anxiety).toBeGreaterThanOrEqual(0.3);
    expect(r.plan.affect.label).toBe("concerned");
  });

  it("#157: the engine passes the fixed baseline and the pre-turn affect; a rise this turn blocks the cue", async () => {
    // Anxiety rises by 0.04 each turn (inside the +0.05 margin at first): the first turn rose, so no cue.
    let anxiety = 0.6;
    const rising: AffectModel = {
      onStudentTurn: () => ({ rapport: 0.6, affect: { ...calm, anxiety: (anxiety += 0.04), sadness: 0.2, label: "concerned", intensity: 0.7 } }),
      onReleases: (prev) => prev,
    };
    const e = engine(rising, "P-worrier");
    const opener = await e.open();
    e.commit(opener.replyId, { heardText: await collectText(opener), interrupted: false });
    const r = await turn(e, "So, to summarise, you get chest tightness when you climb stairs.");
    expect(r.plan.affect.label).toBe("concerned");
    // Control: the same affect without the rise (Linda at her usual anxiety 0.6) shows the cue.
    const steady: AffectModel = {
      onStudentTurn: () => ({ rapport: 0.6, affect: { ...calm, anxiety: 0.6, sadness: 0.2, label: "concerned", intensity: 0.7 } }),
      onReleases: (prev) => prev,
    };
    const s = engine(steady, "P-worrier");
    const o2 = await s.open();
    s.commit(o2.replyId, { heardText: await collectText(o2), interrupted: false });
    expect((await turn(s, "So, to summarise, you get chest tightness when you climb stairs.")).plan.affect.label).toBe("curious");
  });
});

describe("#157 (D-CM64): cue gate against the fixed persona baseline", () => {
  /** Frank-like stoic baseline (anxiety 0.35 rests above the old 0.3 threshold). */
  const frank: AffectDimsOf = { anxiety: 0.35, irritation: 0.25, sadness: 0.1, pain: 0, embarrassment: 0 };
  /** Affect at a given set of dimensions, label as derived (here always concerned). */
  const at = (dims: Partial<AffectDimsOf>): AffectState => ({ ...frank, ...dims, label: "concerned", intensity: 0.4 });
  const reassure = { acts: ["reassurance" as const], rapport: 0.6, style: "stoic_minimiser" as const, baseline: frank };

  it("at the baseline: a negative label no longer blocks a cue (warm on reassurance)", () => {
    expect(expressCue(at({}), { ...reassure, previous: frank }).label).toBe("warm");
  });
  it("up to baseline + 0.05 still counts as the usual self; above it does not", () => {
    expect(atEase(at({ anxiety: 0.35 + BASELINE_MARGIN }), { baseline: frank })).toBe(true);
    expect(expressCue(at({ anxiety: 0.45 }), { ...reassure, previous: frank }).label).toBe("concerned");
  });
  it("a dimension that rose this turn blocks the cue, even inside the margin", () => {
    expect(expressCue(at({ irritation: 0.28 }), { ...reassure, previous: frank }).label).toBe("concerned");
  });
  it("drifting back up toward the baseline from below is decay, not a rise", () => {
    expect(atEase(at({ anxiety: 0.3 }), { baseline: frank, previous: { ...frank, anxiety: 0.25 } })).toBe(true);
  });
  it("pain wins only when it is above its own baseline", () => {
    expect(atEase(at({ pain: 0.1 }), { baseline: frank })).toBe(false);
    const sore = { ...frank, pain: 0.4 };
    expect(atEase({ ...sore, label: "distressed", intensity: 0.4 }, { baseline: sore, previous: sore })).toBe(true);
    expect(atEase({ ...sore, pain: 0.42, label: "distressed", intensity: 0.42 }, { baseline: sore })).toBe(false);
  });
  it("without a baseline the old rule holds: only a neutral label allows a cue", () => {
    expect(atEase(at({}), {})).toBe(false);
    expect(atEase(calm, {})).toBe(true);
  });
});

describe("#157 (D-CM64): allowed-cue list per style, cooldown, intensity", () => {
  it("every style lists its cues in presets.ts; supportive never; laughter and happy only for verbose", () => {
    for (const [style, preset] of Object.entries(STYLE_PRESETS)) {
      expect(preset.cues.length, style).toBeGreaterThan(0);
      expect(preset.cues, style).not.toContain("supportive");
      if (style !== "verbose") expect(preset.cues, style).not.toContain("laughter");
      if (style !== "verbose") expect(preset.cues, style).not.toContain("happy");
    }
  });
  it("a style only shows the cues on its list; the next matching rule may still fire", () => {
    expect(positiveCue({ acts: [], intent: "joke", rapport: 0.3, style: "distrustful" })).toBeUndefined();
    expect(positiveCue({ acts: ["summary"], rapport: 0.3, style: "stoic_minimiser" })).toBeUndefined();
    expect(positiveCue({ acts: ["summary"], rapport: 0.3, style: "withdrawn" })).toBeUndefined();
    expect(positiveCue({ acts: ["greeting", "summary"], rapport: 0.3, style: "anxious" })).toBe("curious");
  });
  it("ambient cues (warm / happy / curious) at most once per 3 turns; event cues always fire", () => {
    const warm = { acts: ["reassurance" as const], rapport: 0.6, style: "verbose" as const };
    expect(positiveCue({ ...warm, turnsSinceAmbientCue: 1 })).toBeUndefined();
    expect(positiveCue({ ...warm, turnsSinceAmbientCue: AMBIENT_COOLDOWN_TURNS - 1 })).toBeUndefined();
    expect(positiveCue({ ...warm, turnsSinceAmbientCue: AMBIENT_COOLDOWN_TURNS })).toBe("warm");
    expect(positiveCue({ ...warm, turnsSinceAmbientCue: undefined })).toBe("warm");
    expect(positiveCue({ acts: ["points_out_discrepancy"], rapport: 0.3, style: "verbose", turnsSinceAmbientCue: 1 })).toBe("surprised");
    expect(positiveCue({ acts: [], intent: "joke", rapport: 0.3, style: "verbose", turnsSinceAmbientCue: 1 })).toBe("laughter");
    expect(AMBIENT_CUES.has("surprised")).toBe(false);
  });
  it("cue intensity = 0.4 × expressiveness, at least 0.2", () => {
    expect(cueIntensity()).toBeCloseTo(POSITIVE_CUE_INTENSITY);
    expect(cueIntensity("stoic_minimiser")).toBeCloseTo(MIN_CUE_INTENSITY); // 0.4 × 0.5 = 0.2
    expect(cueIntensity("withdrawn")).toBeCloseTo(0.24); // 0.4 × 0.6
    expect(cueIntensity("verbose")).toBeCloseTo(0.44);
    for (const style of Object.keys(STYLE_PRESETS) as (keyof typeof STYLE_PRESETS)[]) {
      expect(cueIntensity(style)).toBeGreaterThanOrEqual(MIN_CUE_INTENSITY);
    }
  });
});
