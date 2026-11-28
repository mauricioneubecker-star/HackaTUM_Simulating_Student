/**
 * Affect model, label and voice styler tests (T-CM3 S1.2).
 */
import { describe, expect, it } from "vitest";
import { APPRAISAL_MAX_DELTA, APPRAISAL_RAPPORT_MAX_DELTA, EMOTION_LABELS, SLOW_MOOD_STEP } from "@vip/shared";
import type {
  AffectSnapshot,
  EmotionLabel,
  FactRelease,
  PersonaId,
  PersonaProfile,
  StudentAct,
  TurnAnalysis,
} from "@vip/shared";
import { loadRepoCase } from "@vip/shared/testing/contract";
import { createAffectModel, deriveLabel, fineMood, voiceStyler } from "../../src/affect/index.js";
import { MAX_INSTRUCTION_CHARS, VOICE_ANCHOR } from "../../src/affect/voiceStyler.js";
import { personaFactory, STYLE_PRESETS } from "../../src/persona/index.js";

/**
 * Builds a profile from the repo cases.
 * @param caseId Case id.
 * @param id Persona id.
 * @returns Profile.
 */
function profile(caseId: string, id: string): PersonaProfile {
  return personaFactory.build(loadRepoCase(caseId), id as PersonaId);
}

/**
 * Builds a minimal analysis.
 * @param acts Acts.
 * @param extra Extra fields.
 * @returns TurnAnalysis.
 */
function turn(acts: StudentAct[], extra: Partial<TurnAnalysis> = {}): TurnAnalysis {
  return { topics: [], acts, source: "rules", ms: 0, ...extra };
}

/**
 * Starting snapshot at baseline.
 * @param p Profile.
 * @returns Snapshot.
 */
function start(p: PersonaProfile): AffectSnapshot {
  return { rapport: p.baselineRapport, affect: { ...p.baselineAffect } };
}

const CTX = { turn: 1, studentInterrupted: false };
const DIM_KEYS = ["anxiety", "irritation", "sadness", "pain", "embarrassment"] as const;

describe("#94: labels are neutral + Anam's 11 cues; fine mood from the dimensions", () => {
  const z = { anxiety: 0, irritation: 0, sadness: 0, pain: 0, embarrassment: 0 };
  it("maps each dimension to its Anam cue (embarrassment → concerned, Raffael's call)", () => {
    expect(deriveLabel({ ...z, anxiety: 0.5 }).label).toBe("concerned");
    expect(deriveLabel({ ...z, irritation: 0.5 }).label).toBe("angry");
    expect(deriveLabel({ ...z, sadness: 0.5 }).label).toBe("sad");
    expect(deriveLabel({ ...z, pain: 0.5 }).label).toBe("distressed");
    expect(deriveLabel({ ...z, embarrassment: 0.5 }).label).toBe("concerned");
    for (const k of Object.keys(z)) expect(EMOTION_LABELS).toContain(deriveLabel({ ...z, [k]: 0.9 }).label);
  });
  it("fineMood tells worry from embarrassment and keeps pain and anger apart", () => {
    expect(fineMood({ ...z, label: "concerned", anxiety: 0.6, embarrassment: 0.2 })).toBe("anxious");
    expect(fineMood({ ...z, label: "concerned", anxiety: 0.2, embarrassment: 0.6 })).toBe("embarrassed");
    expect(fineMood({ label: "angry" })).toBe("irritated");
    expect(fineMood({ label: "distressed" })).toBe("in_pain");
    expect(fineMood({ label: "laughter" })).toBe("laughter");
    expect(fineMood({ label: "neutral" })).toBe("neutral");
  });
});

describe("deriveLabel", () => {
  it("is neutral below 0.3 and picks the dominant dimension otherwise", () => {
    const z = { anxiety: 0.2, irritation: 0.1, sadness: 0.1, pain: 0.2, embarrassment: 0 };
    expect(deriveLabel(z).label).toBe("neutral");
    expect(deriveLabel({ ...z, irritation: 0.6 })).toEqual({ label: "angry", intensity: 0.6 });
    expect(deriveLabel({ ...z, pain: 0.9 }, 0.5).intensity).toBeCloseTo(0.45);
    expect(deriveLabel({ ...z, embarrassment: 1 }, 2).intensity).toBe(1);
  });
});

describe("createAffectModel", () => {
  it("empathy raises rapport and lowers anxiety; distrustful gains less", () => {
    const w = profile("angina-stable-001", "P-worrier");
    const m = createAffectModel(w);
    let s = start(w);
    const trace = [s.rapport];
    for (let i = 0; i < 3; i++) {
      s = m.onStudentTurn(s, turn(["empathy_statement"]), CTX);
      trace.push(s.rapport);
    }
    expect(trace[1]).toBeGreaterThan(trace[0]!);
    expect(trace[3]).toBeGreaterThan(trace[2]!);
    expect(s.affect.anxiety).toBeLessThan(w.baselineAffect.anxiety);

    const dp = profile("t2dm-newonset-001", "P-distrustful");
    const d = createAffectModel(dp).onStudentTurn(start(dp), turn(["empathy_statement"]), CTX);
    expect(d.rapport - dp.baselineRapport).toBeLessThan(trace[1]! - trace[0]!);
  });

  it("three jargon turns make the impatient persona irritated", () => {
    const p = profile("t2dm-newonset-001", "P-impatient");
    const m = createAffectModel(p);
    let s = start(p);
    for (let i = 0; i < 3; i++) s = m.onStudentTurn(s, turn(["jargon"]), CTX);
    expect(s.affect.label).toBe("angry");
    expect(s.affect.irritation).toBeGreaterThan(p.baselineAffect.irritation + 0.15);
  });

  it("repeat_question and interruption raise irritation", () => {
    const p = profile("angina-stable-001", "P-downplayer");
    const m = createAffectModel(p);
    const r = m.onStudentTurn(start(p), turn(["repeat_question"]), CTX);
    expect(r.affect.irritation).toBeGreaterThan(p.baselineAffect.irritation);
    const i = m.onStudentTurn(start(p), turn([]), { turn: 1, studentInterrupted: true });
    expect(i.affect.irritation).toBeGreaterThan(p.baselineAffect.irritation);
    expect(i.rapport).toBeLessThan(p.baselineRapport);
  });

  it("decays to baseline within about 8 turns", () => {
    const p = profile("t2dm-newonset-001", "P-impatient");
    const m = createAffectModel(p);
    let s = start(p);
    for (let i = 0; i < 3; i++) s = m.onStudentTurn(s, turn(["jargon", "repeat_question"]), CTX);
    for (let i = 0; i < 8; i++) s = m.onStudentTurn(s, turn([]), CTX);
    for (const k of DIM_KEYS) expect(Math.abs(s.affect[k] - p.baselineAffect[k])).toBeLessThan(0.08);
  });

  it("a caught lie raises embarrassment, which decays in about 3 turns", () => {
    const p = profile("angina-stable-001", "P-downplayer");
    const m = createAffectModel(p);
    const rel: FactRelease = { id: "F-x" as FactRelease["id"], toStage: "corrected", say: "ok", cue: "embarrassed admission", because: "caughtWhen" };
    let s = m.onReleases(start(p), [rel]);
    expect(s.affect.embarrassment).toBeCloseTo(0.5);
    expect(s.affect.label).toBe("concerned"); // #94: embarrassment shows as concerned
    expect(fineMood(s.affect)).toBe("embarrassed");
    for (let i = 0; i < 3; i++) s = m.onStudentTurn(s, turn([]), CTX);
    expect(s.affect.embarrassment).toBeLessThan(0.1);
  });

  it("ICE concern raises sadness and anxiety", () => {
    const p = profile("angina-stable-001", "P-worrier");
    const s = createAffectModel(p).onReleases(start(p), [], [{ id: "I-1" as never, type: "concern", text: "t", because: "b" }]);
    expect(s.affect.sadness).toBeCloseTo(p.baselineAffect.sadness + 0.1);
  });

  it("clamps appraisal to +-APPRAISAL_MAX_DELTA and keeps values in [0,1]", () => {
    const p = profile("angina-stable-001", "P-worrier");
    const m = createAffectModel(p);
    const s0 = start(p);
    const big = turn([], { appraisal: { deltas: { anxiety: 5, irritation: -5, rapport: 5, sadness: Number.NaN }, reason: "x" } });
    const s = m.onStudentTurn(s0, big, CTX);
    expect(s.affect.anxiety - s0.affect.anxiety).toBeLessThanOrEqual(APPRAISAL_MAX_DELTA + 1e-9);
    expect(s.affect.anxiety - s0.affect.anxiety).toBeCloseTo(APPRAISAL_MAX_DELTA - 0.25 * (s0.affect.anxiety - p.baselineAffect.anxiety));
    expect(s.rapport - s0.rapport).toBeCloseTo(APPRAISAL_RAPPORT_MAX_DELTA);
    expect(s.affect.sadness).toBeCloseTo(p.baselineAffect.sadness);
    let t = s0;
    for (let i = 0; i < 20; i++) t = m.onStudentTurn(t, big, CTX);
    for (const k of DIM_KEYS) {
      expect(t.affect[k]).toBeGreaterThanOrEqual(0);
      expect(t.affect[k]).toBeLessThanOrEqual(1);
    }
    expect(t.rapport).toBeLessThanOrEqual(1);
  });

  it("caps appraisal rapport at +-APPRAISAL_RAPPORT_MAX_DELTA: 3 turns of +0.2 move rapport by at most 0.3 (T-CM22)", () => {
    const p = profile("angina-stable-001", "P-worrier");
    const m = createAffectModel(p);
    const flatter = turn([], { appraisal: { deltas: { rapport: 0.2 }, reason: "flattery" } });
    const s0 = start(p);
    let t = s0;
    for (let i = 0; i < 3; i++) t = m.onStudentTurn(t, flatter, CTX);
    expect(t.rapport - s0.rapport).toBeLessThanOrEqual(0.3 + 1e-9);
    expect(t.rapport - s0.rapport).toBeCloseTo(0.3);
    const down = m.onStudentTurn(s0, turn([], { appraisal: { deltas: { rapport: -0.2 }, reason: "x" } }), CTX);
    expect(s0.rapport - down.rapport).toBeCloseTo(APPRAISAL_RAPPORT_MAX_DELTA);
  });

  it("a rule-detected empathy turn still raises rapport as before (T-CM22)", () => {
    const p = profile("angina-stable-001", "P-worrier");
    const m = createAffectModel(p);
    const s0 = start(p);
    const rule = m.onStudentTurn(s0, turn(["empathy_statement"]), CTX);
    expect(rule.rapport - s0.rapport).toBeGreaterThanOrEqual(0.08);
    const both = m.onStudentTurn(s0, turn(["empathy_statement"], { appraisal: { deltas: { rapport: 0.2 }, reason: "x" } }), CTX);
    expect(both.rapport - s0.rapport).toBeCloseTo(Math.min(0.2, rule.rapport - s0.rapport + APPRAISAL_RAPPORT_MAX_DELTA));
  });

  it("absent appraisal leaves the trace unchanged", () => {
    const p = profile("angina-stable-001", "P-worrier");
    const m = createAffectModel(p);
    const a = m.onStudentTurn(start(p), turn(["empathy_statement"]), CTX);
    const b = m.onStudentTurn(start(p), turn(["empathy_statement"], { appraisal: { deltas: {}, reason: "" } }), CTX);
    expect(b).toEqual(a);
  });

  it("gives different traces and instructions for downplayer and worrier on the same scripted turns", () => {
    const script: StudentAct[][] = [["greeting"], ["jargon"], ["empathy_statement"], ["repeat_question"], ["reassurance"]];
    const run = (id: string) => {
      const p = profile("angina-stable-001", id);
      const m = createAffectModel(p);
      let s = start(p);
      const trace: number[] = [];
      for (const acts of script) {
        s = m.onStudentTurn(s, turn(acts), CTX);
        trace.push(s.affect.anxiety, s.affect.irritation, s.rapport);
      }
      return { trace, text: voiceStyler.instructions(p.voice, s.affect) };
    };
    const d = run("P-downplayer");
    const w = run("P-worrier");
    expect(d.trace).not.toEqual(w.trace);
    expect(d.text).not.toBe(w.text);
  });
});

describe("#166 (D-CM63): per-style gain and decay", () => {
  /**
   * The same persona with another style (same baseline), so only the style's dynamics differ.
   * @param style Style to use.
   * @returns Profile.
   */
  const as = (style: keyof typeof STYLE_PRESETS): PersonaProfile => ({ ...profile("angina-stable-001", "P-downplayer"), style });

  it("every style has gain 0.7–1.25 and decay 0.15–0.35; neutral keeps the old shared 1 / 0.25", () => {
    for (const [style, { dynamics }] of Object.entries(STYLE_PRESETS)) {
      expect(dynamics.gain, style).toBeGreaterThanOrEqual(0.7);
      expect(dynamics.gain, style).toBeLessThanOrEqual(1.25);
      expect(dynamics.decay, style).toBeGreaterThanOrEqual(0.15);
      expect(dynamics.decay, style).toBeLessThanOrEqual(0.35);
    }
    expect(STYLE_PRESETS.neutral.dynamics).toEqual({ gain: 1, decay: 0.25 });
  });

  it("gain scales the move of a student turn: the same repeat question moves a stoic less, a verbose more", () => {
    const rise = (style: keyof typeof STYLE_PRESETS): number => {
      const p = as(style);
      return createAffectModel(p).onStudentTurn(start(p), turn(["repeat_question"]), CTX).affect.irritation - p.baselineAffect.irritation;
    };
    expect(rise("neutral")).toBeCloseTo(0.1);
    expect(rise("stoic_minimiser")).toBeCloseTo(0.1 * STYLE_PRESETS.stoic_minimiser.dynamics.gain);
    expect(rise("verbose")).toBeCloseTo(0.1 * STYLE_PRESETS.verbose.dynamics.gain);
  });

  it("gain does not scale rapport, and the per-turn clamp still holds after gain", () => {
    const v = as("verbose");
    const n = as("neutral");
    const rv = createAffectModel(v).onStudentTurn(start(v), turn(["empathy_statement"]), CTX).rapport;
    const rn = createAffectModel(n).onStudentTurn(start(n), turn(["empathy_statement"]), CTX).rapport;
    expect(rv).toBeCloseTo(rn);
    const big = turn([], { appraisal: { deltas: { anxiety: 0.5 } } } as Partial<TurnAnalysis>);
    const s = createAffectModel(v).onStudentTurn(start(v), big, CTX);
    expect(s.affect.anxiety - v.baselineAffect.anxiety).toBeLessThanOrEqual(APPRAISAL_MAX_DELTA + 1e-9);
  });

  it("decay is the style's share of the way back per turn: withdrawn lingers, impatient cools fast", () => {
    const back = (style: keyof typeof STYLE_PRESETS): number => {
      const p = as(style);
      const up: AffectSnapshot = { rapport: p.baselineRapport, affect: { ...p.baselineAffect, irritation: p.baselineAffect.irritation + 0.4 } };
      const s = createAffectModel(p).onStudentTurn(up, turn([]), CTX);
      return (up.affect.irritation - s.affect.irritation) / 0.4;
    };
    expect(back("withdrawn")).toBeCloseTo(STYLE_PRESETS.withdrawn.dynamics.decay);
    expect(back("impatient")).toBeCloseTo(STYLE_PRESETS.impatient.dynamics.decay);
    expect(back("neutral")).toBeCloseTo(0.25);
  });

  it("the slow brain's drift (#105) is added after the gain: a stoic and a verbose persona drift the same step", () => {
    const step = (style: keyof typeof STYLE_PRESETS): number => {
      const p = as(style);
      const target = { anxiety: 1 };
      const s = createAffectModel(p).onStudentTurn(start(p), turn([]), { ...CTX, moodTarget: target });
      return s.affect.anxiety - p.baselineAffect.anxiety;
    };
    expect(step("stoic_minimiser")).toBeCloseTo(SLOW_MOOD_STEP);
    expect(step("verbose")).toBeCloseTo(SLOW_MOOD_STEP);
  });

  it("release reactions are not scaled by gain: a stoic's caught lie still gives embarrassment 0.5", () => {
    const p = as("stoic_minimiser");
    const rel: FactRelease = { id: "F-x" as FactRelease["id"], toStage: "corrected", say: "ok", cue: "embarrassed admission", because: "caughtWhen" };
    expect(createAffectModel(p).onReleases(start(p), [rel]).affect.embarrassment).toBeCloseTo(0.5);
  });
});

describe("voiceStyler", () => {
  const LABELS: EmotionLabel[] = [...EMOTION_LABELS];
  const worrier = profile("angina-stable-001", "P-worrier");
  // #166: these tests cover the absolute label × band matrix, i.e. a voice profile without a baseline (relative
  // rendering is tested in zone.test.ts).
  const { baselineAffect: _relative, ...absVoice } = worrier.voice;
  const p = { ...worrier, voice: absVoice };

  it("covers every label x band within MAX_INSTRUCTION_CHARS (1400, #75) and is deterministic", () => {
    const seen = new Set<string>();
    for (const label of LABELS) {
      for (const intensity of [0.1, 0.4, 0.9]) { // voiced (x VOICE_GAIN): low, mid, high
        const aff = { ...p.baselineAffect, label, intensity, pain: intensity };
        const text = voiceStyler.instructions(p.voice, aff, ["sighs", "voice_shaky"]);
        expect(text.length).toBeLessThanOrEqual(1400);
        expect(text).toBe(voiceStyler.instructions(p.voice, aff, ["sighs", "voice_shaky"]));
        expect(text).not.toMatch(/origin|accent:/i);
        seen.add(text);
      }
    }
    expect(seen.size).toBe(LABELS.length * 3);
  });

  it("#94/#96: embarrassment still sounds embarrassed; positive cues get their own tone and pace", () => {
    const shy = voiceStyler.instructions(p.voice, { ...p.baselineAffect, label: "concerned", intensity: 0.5, anxiety: 0.1, embarrassment: 0.6, pain: 0 });
    expect(shy).toMatch(/ashamed|embarrassed|hesitat/i);
    expect(voiceStyler.instructions(p.voice, { ...p.baselineAffect, label: "laughter", intensity: 0.5, pain: 0 })).toMatch(/laugh/i);
    expect(voiceStyler.instructions(p.voice, { ...p.baselineAffect, label: "surprised", intensity: 0.5, pain: 0 })).toMatch(/surprised|astonished/i);
  });

  it("review #2: never says 'pained' when the pain dimension is 0", () => {
    for (const intensity of [0.1, 0.5, 0.9]) {
      const text = voiceStyler.instructions(p.voice, { ...p.baselineAffect, pain: 0, label: "distressed", intensity });
      expect(text).not.toMatch(/pain|uncomfortable/i);
    }
  });

  it("truncates an overlong base line to MAX_INSTRUCTION_CHARS and keeps the voice anchor at the end", () => {
    const long = { ...p.voice, baseInstructions: "Speak slowly. ".repeat(200) };
    const out = voiceStyler.instructions(long, p.baselineAffect);
    expect(out.length).toBeLessThanOrEqual(MAX_INSTRUCTION_CHARS);
    expect(out.endsWith(VOICE_ANCHOR)).toBe(true);
  });

  it("pins the voice: the base line names the same adult woman's / man's voice, every instruction ends with the anchor", () => {
    expect(p.voice.baseInstructions).toMatch(/Always the same adult (woman|man)'s voice/);
    for (const label of ["angry", "distressed", "concerned", "sad", "neutral"] as const) {
      expect(voiceStyler.instructions(p.voice, { ...p.baselineAffect, label, intensity: 0.9 }).endsWith(VOICE_ANCHOR)).toBe(true);
    }
  });

  it("#75: always asks for natural, non-monotone delivery and adds a strong secondary dimension as undertone", () => {
    const calm = voiceStyler.instructions(p.voice, { ...p.baselineAffect, label: "neutral", intensity: 0.5, anxiety: 0.1, pain: 0 });
    expect(calm).toContain("Never monotone");
    expect(calm).not.toContain("Underneath");
    const worriedInPain = voiceStyler.instructions(p.voice, { ...p.baselineAffect, label: "concerned", intensity: 0.5, anxiety: 0.8, pain: 0.6, sadness: 0.5 });
    expect(worriedInPain).toContain("Underneath, a hint of physical discomfort and sadness.");
    expect(worriedInPain).not.toMatch(/hint of worry/);
  });

  it("#75: speed follows the affect within MIN_SPEED-MAX_SPEED (0.8-1.25) and stays at the base speed when calm", () => {
    const at = (label: EmotionLabel, intensity: number, speed = 1.0) =>
      voiceStyler.speed!({ ...p.voice, speed }, { ...p.baselineAffect, label, intensity, pain: 0.5 });
    expect(at("neutral", 0.9)).toBe(1);
    expect(at("concerned", 0.9)).toBeGreaterThan(1);
    expect(at("angry", 0.5)).toBeGreaterThan(1);
    expect(at("sad", 0.9)).toBeLessThan(1);
    expect(at("distressed", 0.9)).toBeLessThan(1);
    expect(at("surprised", 0.9)).toBeGreaterThan(1); // #96
    expect(at("warm", 0.9)).toBeLessThan(1); // #96
    expect(at("concerned", 1, 1.18)).toBe(1.25);
    expect(at("sad", 1, 0.86)).toBe(0.8);
    expect(voiceStyler.speed!(p.voice, { ...p.baselineAffect, label: "distressed", intensity: 1, pain: 0 })).toBe(
      Math.round(Math.min(1.25, Math.max(0.8, p.voice.speed)) * 100) / 100,
    );
  });
});

describe("#75: voice character per style", () => {
  it("every style has its own character line, and it reaches the TTS instructions within the cap", async () => {
    const { STYLE_PRESETS } = await import("../../src/persona/presets.js");
    const p = profile("angina-stable-001", "P-downplayer");
    const lines = Object.values(STYLE_PRESETS).map((x) => x.voiceCharacter);
    expect(new Set(lines).size).toBe(lines.length);
    for (const l of lines) expect(l).not.toMatch(/accent|british|american|german/i);
    const busy = { ...p.baselineAffect, label: "concerned" as const, intensity: 1, pain: 0.8, sadness: 0.7 };
    const text = voiceStyler.instructions(p.voice, busy, ["sighs", "voice_shaky"]);
    expect(text.length).toBeLessThanOrEqual(1400);
    expect(p.voice.baseInstructions).toContain(STYLE_PRESETS[p.style as keyof typeof STYLE_PRESETS].voiceCharacter);
    // The whole base (incl. character and resting tone) survives even at a strong mood with tags (#75).
    expect(text.startsWith(p.voice.baseInstructions)).toBe(true);
    // Calm uses the persona's own resting tone, not one generic line for everyone.
    const calm = voiceStyler.instructions(p.voice, { ...p.baselineAffect, label: "neutral", intensity: 0.3 });
    expect(calm).toContain(STYLE_PRESETS[p.style as keyof typeof STYLE_PRESETS].restingTone);
    expect(calm).not.toContain("friendly, easy warmth");
  });
});

describe("#75: more audible emotion (voice gain, feeling line)", () => {
  it("the voice shows a mood one step stronger than the affect model rates it; speed follows", async () => {
    const { voicedIntensity, bandOf } = await import("../../src/affect/voiceStyler.js");
    expect(bandOf(0.3)).toBe("low");
    expect(bandOf(voicedIntensity(0.3))).toBe("mid");
    expect(voicedIntensity(0.9)).toBe(1);
  });

  it("the speaker gets a per-turn feeling line with tags only when the mood is clearly on", async () => {
    const { feelingLine } = await import("../../src/speaker/prompt.js");
    const p = profile("angina-stable-001", "P-worrier");
    const base = { affect: { ...p.baselineAffect, label: "concerned", intensity: 0.7, pain: 0 }, allowedTags: ["sighs", "voice_shaky"] } as never;
    const line = feelingLine(base);
    expect(line).toContain("worried");
    expect(line).toContain("strongly");
    expect(line).toContain("[sighs]");
    expect(feelingLine(base, false)).not.toMatch(/\[/);
    expect(feelingLine({ affect: { ...p.baselineAffect, label: "neutral", intensity: 0.8 }, allowedTags: [] } as never)).toBe("");
    expect(feelingLine({ affect: { ...p.baselineAffect, label: "concerned", intensity: 0.1 }, allowedTags: [] } as never)).toBe("");
    expect(feelingLine({ affect: { ...p.baselineAffect, label: "distressed", intensity: 0.8, pain: 0 }, allowedTags: [] } as never)).toBe("");
  });
});
