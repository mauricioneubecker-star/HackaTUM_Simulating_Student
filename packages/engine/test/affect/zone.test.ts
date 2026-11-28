/**
 * #166 (D-CM63): relative affect rendering. zone() against the fixed persona baseline, the shared render (one band
 * scale for voice and speaker) and undertone, and how the VoiceStyler and the speaker's feeling line consume them.
 */
import { describe, expect, it } from "vitest";
import { EMOTION_TAGS } from "@vip/shared";
import type { AffectState, PersonaId, PersonaProfile } from "@vip/shared";
import { loadRepoCase } from "@vip/shared/testing/contract";
import {
  readZone,
  renderAffect,
  undertone,
  zone,
  ZONE_RELIEVED,
  ZONE_STIRRED,
  ZONE_STRONG,
  type AffectDimsOf,
} from "../../src/affect/zone.js";
import { CALM_LINE, EASED_LINE, EASED_SPEED_SHIFT, MAX_INSTRUCTION_CHARS, TONE, VOICE_ANCHOR, voiceStyler } from "../../src/affect/voiceStyler.js";
import { deriveLabel } from "../../src/affect/label.js";
import { personaFactory, STYLE_PRESETS } from "../../src/persona/index.js";
import { feelingLine } from "../../src/speaker/prompt.js";

const ZERO: AffectDimsOf = { anxiety: 0, irritation: 0, sadness: 0, pain: 0, embarrassment: 0 };

/**
 * Builds a repo persona's profile.
 * @param caseId Case id.
 * @param id Persona id.
 * @returns Profile.
 */
function profile(caseId: string, id: string): PersonaProfile {
  return personaFactory.build(loadRepoCase(caseId), id as PersonaId);
}

/**
 * An affect with the label and intensity derived from the dimensions, like the affect model writes it.
 * @param dims Dimensions.
 * @param expressiveness Style expressiveness (1 = none).
 * @returns AffectState.
 */
function affectOf(dims: AffectDimsOf, expressiveness = 1): AffectState {
  return { ...dims, ...deriveLabel(dims, expressiveness) };
}

describe("zone(affect, baseline) (#166)", () => {
  const base: AffectDimsOf = { ...ZERO, anxiety: 0.6, irritation: 0.1, sadness: 0.2 };

  it("usual at the baseline and for small moves; stirred / strongly stirred by the largest rise", () => {
    expect(zone(base, base)).toBe("usual");
    expect(zone({ ...base, anxiety: 0.69 }, base)).toBe("usual");
    expect(zone({ ...base, anxiety: 0.6 + ZONE_STIRRED }, base)).toBe("stirred");
    expect(zone({ ...base, irritation: 0.1 + ZONE_STRONG }, base)).toBe("strongly_stirred");
  });

  it("relieved only when nothing is stirred; a rise elsewhere wins over a drop", () => {
    expect(zone({ ...base, anxiety: 0.6 - ZONE_RELIEVED }, base)).toBe("relieved");
    expect(zone({ ...base, anxiety: 0.3, sadness: 0.35 }, base)).toBe("stirred");
  });

  it("names the driver and its signed deviation; ties go to the first dimension in label order", () => {
    expect(readZone({ ...base, sadness: 0.4 }, base)).toEqual({ zone: "stirred", driver: "sadness", deviation: expect.closeTo(0.2) });
    expect(readZone({ ...base, anxiety: 0.45 }, base)).toMatchObject({ zone: "relieved", driver: "anxiety", deviation: expect.closeTo(-0.15) });
    expect(readZone({ ...ZERO, anxiety: 0.2, irritation: 0.2 }, ZERO).driver).toBe("anxiety");
    expect(readZone(base, base)).toEqual({ zone: "usual", deviation: 0 });
  });

  it("float noise at a threshold does not flip the zone", () => {
    expect(zone({ ...base, anxiety: 0.6 + 0.1 - 1e-12 }, base)).toBe("stirred");
  });

  it("is measured against the fixed baseline: a high absolute value at the baseline is usual (review finding 1)", () => {
    // Linda (anxious) rests at anxiety 0.6: absolutely "very anxious", relatively her usual self.
    const linda = profile("angina-stable-001", "P-worrier");
    expect(zone(linda.baselineAffect, linda.baselineAffect)).toBe("usual");
    expect(linda.baselineAffect.label).toBe("concerned");
  });
});

describe("renderAffect: one mood and band for voice and speaker (#166)", () => {
  const base: AffectDimsOf = { ...ZERO, anxiety: 0.2, irritation: 0.5 };

  it("usual → rest, stirred → mid, strongly stirred → high, relieved → eased", () => {
    expect(renderAffect(affectOf(base), base)).toMatchObject({ zone: "usual", band: "rest", mood: "irritated" });
    expect(renderAffect(affectOf({ ...base, irritation: 0.62 }), base)).toMatchObject({ zone: "stirred", band: "mid" });
    expect(renderAffect(affectOf({ ...base, irritation: 0.8 }), base)).toMatchObject({ zone: "strongly_stirred", band: "high" });
    expect(renderAffect(affectOf({ ...base, irritation: 0.35 }), base)).toMatchObject({ zone: "relieved", band: "eased" });
  });

  it("a stirred zone acts the driver's mood, not the label's (Tom getting worried sounds worried)", () => {
    const r = renderAffect(affectOf({ ...base, anxiety: 0.35 }), base);
    expect(r).toMatchObject({ zone: "stirred", driver: "anxiety", mood: "anxious" });
  });

  it("a positive cue keeps its own intensity band", () => {
    const cue = { ...affectOf(base), label: "warm" as const, intensity: 0.4 };
    expect(renderAffect(cue, base)).toMatchObject({ zone: "usual", mood: "warm", band: "mid" });
    expect(renderAffect({ ...cue, intensity: 0.2 }, base).band).toBe("low");
  });

  it("without a baseline: the label's mood at the intensity band (legacy absolute path)", () => {
    expect(renderAffect({ ...affectOf(base), intensity: 0.5 })).toEqual({ mood: "irritated", band: "high" });
    expect(renderAffect({ ...affectOf(base), intensity: 0.2 })).toEqual({ mood: "irritated", band: "low" });
  });
});

describe("undertone(): shared by voice and speaker (#166)", () => {
  it("strong secondary dimensions, strongest first, at most two, never the acted mood's own", () => {
    const a = { ...ZERO, anxiety: 0.6, sadness: 0.4, pain: 0.5, irritation: 0.36 };
    expect(undertone(a, "anxious")).toEqual(["physical discomfort", "sadness"]);
    expect(undertone(a, "warm")).toEqual(["worry", "physical discomfort"]);
    expect(undertone({ ...ZERO, anxiety: 0.2 }, "neutral")).toEqual([]);
  });

  it("an extra dimension is included whatever its value", () => {
    expect(undertone({ ...ZERO, anxiety: 0.5, irritation: 0.2 }, "anxious", "irritation")).toEqual(["impatience"]);
  });
});

describe("VoiceStyler renders relative to the persona's usual self (#166)", () => {
  const personas: ReadonlyArray<[string, string]> = [
    ["angina-stable-001", "P-downplayer"],
    ["angina-stable-001", "P-worrier"],
    ["pneumonia-cap-001", "P-chatty"],
    ["pneumonia-cap-001", "P-withdrawn"],
    ["t2dm-newonset-001", "P-impatient"],
    ["t2dm-newonset-001", "P-distrustful"],
  ];

  it("every repo persona at its baseline gets its resting tone (CALM_LINE), not a pinned band (review finding 1/2)", () => {
    for (const [c, id] of personas) {
      const p = profile(c, id);
      expect(p.voice.baselineAffect, id).toBeDefined();
      const text = voiceStyler.instructions(p.voice, p.baselineAffect);
      expect(text, id).toContain(CALM_LINE);
      expect(text, id).toContain(STYLE_PRESETS[p.style!].restingTone);
      expect(voiceStyler.speed!(p.voice, p.baselineAffect), id).toBe(Math.round(p.voice.speed * 100) / 100);
    }
  });

  it("Tom (impatient) at rest no longer sounds 'openly angry'; a stirred turn does, at mid", () => {
    const tom = profile("t2dm-newonset-001", "P-impatient");
    const e = STYLE_PRESETS.impatient.expressiveness;
    expect(voiceStyler.instructions(tom.voice, tom.baselineAffect)).not.toContain(TONE.irritated.high);
    const stirred = affectOf({ ...tom.voice.baselineAffect!, irritation: tom.baselineAffect.irritation + 0.15 }, e);
    expect(voiceStyler.instructions(tom.voice, stirred)).toContain(TONE.irritated.mid);
    const strong = affectOf({ ...tom.voice.baselineAffect!, irritation: tom.baselineAffect.irritation + 0.3 }, e);
    expect(voiceStyler.instructions(tom.voice, strong)).toContain(TONE.irritated.high);
    expect(voiceStyler.speed!(tom.voice, strong)).toBeGreaterThan(voiceStyler.speed!(tom.voice, stirred));
  });

  it("Frank (stoic) can now leave his band: a stirred worry is voiced at mid (review finding 1)", () => {
    const frank = profile("angina-stable-001", "P-downplayer");
    const worried = affectOf({ ...frank.voice.baselineAffect!, anxiety: frank.baselineAffect.anxiety + 0.12 }, 0.5);
    expect(voiceStyler.instructions(frank.voice, worried)).toContain(TONE.anxious.mid);
  });

  it("strongest relative render (strongly stirred, two undertones, every tag) keeps the whole base and the voice anchor within MAX_INSTRUCTION_CHARS", () => {
    for (const [c, id] of personas) {
      const p = profile(c, id);
      const b = p.voice.baselineAffect!;
      const worst = affectOf({ ...b, irritation: b.irritation + 0.4, anxiety: Math.max(b.anxiety, 0.6), sadness: Math.max(b.sadness, 0.5), pain: 0.5 });
      const text = voiceStyler.instructions(p.voice, worst, [...EMOTION_TAGS]);
      expect(renderAffect(worst, b).zone, id).toBe("strongly_stirred");
      expect(text.length, id).toBeLessThanOrEqual(MAX_INSTRUCTION_CHARS);
      expect(text.startsWith(p.voice.baseInstructions), id).toBe(true);
      expect(text.endsWith(VOICE_ANCHOR), id).toBe(true);
      expect(text, id).toMatch(/Underneath, a hint of \w+/);
    }
  });

  it("relieved → the eased line and a slightly slower speed", () => {
    const linda = profile("angina-stable-001", "P-worrier");
    const eased = affectOf({ ...linda.voice.baselineAffect!, anxiety: 0.45 }, 1.1);
    expect(voiceStyler.instructions(linda.voice, eased)).toContain(EASED_LINE);
    expect(voiceStyler.speed!(linda.voice, eased)).toBe(Math.round((linda.voice.speed + EASED_SPEED_SHIFT) * 100) / 100);
  });

  it("a stirred driver other than the label keeps the label's feeling as undertone", () => {
    const tom = profile("t2dm-newonset-001", "P-impatient");
    const worried = affectOf({ ...tom.voice.baselineAffect!, anxiety: tom.baselineAffect.anxiety + 0.15 }, 1);
    expect(worried.label).toBe("angry"); // irritation 0.5 still dominates absolutely
    const text = voiceStyler.instructions(tom.voice, worried);
    expect(text).toContain(TONE.anxious.mid);
    expect(text).toMatch(/Underneath, a hint of impatience/);
  });
});

describe("speaker feeling line is relative, on the voice's band scale (#166)", () => {
  const base: AffectDimsOf = { ...ZERO, anxiety: 0.6, irritation: 0.1, sadness: 0.2 };
  /**
   * @param a Affect.
   * @returns The feeling line for a context with the baseline.
   */
  const line = (a: AffectState): string => feelingLine({ affect: a, baselineAffect: base, allowedTags: [] } as never);

  it("usual → no line (the persona's static lines carry it)", () => {
    expect(line(affectOf(base))).toBe("");
  });
  it("stirred → 'more … than your usual self'; strongly stirred → 'much more …, strongly'", () => {
    expect(line(affectOf({ ...base, anxiety: 0.72 }))).toContain("you are more worried and on edge than your usual self.");
    expect(line(affectOf({ ...base, anxiety: 0.9 }))).toContain("much more worried and on edge than your usual self, strongly");
  });
  it("relieved → 'more at ease than your usual self'", () => {
    expect(line(affectOf({ ...base, anxiety: 0.45 }))).toContain("more at ease than your usual self");
  });
  it("a positive cue carries the shared undertone (#157)", () => {
    expect(line({ ...affectOf(base), label: "warm", intensity: 0.44 })).toContain("warm and grateful, with worry still underneath");
    expect(line({ ...affectOf(base), label: "warm", intensity: 0.2 })).toContain("just a little");
  });
});
