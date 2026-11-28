/** faceParams / facePaths (src/face/faceParams.ts): the pure emotion → face mapping of PatientView. */
import { describe, expect, it } from "vitest";
import type { EmotionLabel } from "@vip/shared";
import { NEUTRAL_FACE, faceParams, facePaths, type FaceParams } from "../src/face/faceParams.js";
import { EMOTION_LABELS } from "../src/protocol/parse.js";

/** Every EmotionLabel; faceParams.ts checks at compile time that each has a target face. */
const ALL: readonly EmotionLabel[] = EMOTION_LABELS;

/** Sign of a parameter at intensity 1 relative to NEUTRAL_FACE: -1 below, +1 above. */
type Direction = Partial<Record<keyof FaceParams, -1 | 1>>;

/**
 * Expected look per label: which way each pinned parameter moves from neutral at intensity 1.
 * Unlisted parameters are free. mouthOpen and blush are checked separately (only some labels).
 */
const DIRECTION: Record<EmotionLabel, Direction> = {
  // #94/#97: neutral + Anam's 11 cues
  neutral: { mouthCurve: 1 },
  concerned: { mouthCurve: -1, browTilt: 1, eyeOpen: 1 },
  angry: { mouthCurve: -1, browTilt: -1, eyeOpen: -1 },
  sad: { mouthCurve: -1, browTilt: 1, eyeOpen: -1 },
  distressed: { mouthCurve: -1, browTilt: -1, eyeOpen: -1 },
  happy: { mouthCurve: 1, browRaise: 1 },
  warm: { mouthCurve: 1, browTilt: 1 },
  playful: { mouthCurve: 1, browTilt: -1, browRaise: 1 },
  curious: { browRaise: 1, eyeOpen: 1 },
  supportive: { mouthCurve: 1, browTilt: 1 },
  surprised: { browRaise: 1, eyeOpen: 1, mouthCurve: -1 },
  laughter: { mouthCurve: 1, eyeOpen: -1 },
};

/** Labels whose lips part at intensity 1. */
const OPEN_MOUTH: readonly EmotionLabel[] = ["concerned", "distressed", "happy", "warm", "playful", "curious", "surprised", "laughter"];
/** Labels whose cheeks flush at intensity 1 (embarrassment shows as `concerned` since #94, without a blush). */
const BLUSH: readonly EmotionLabel[] = ["happy", "warm", "laughter"];

/** Allowed range per parameter. */
const RANGE: Record<keyof FaceParams, [number, number]> = {
  browTilt: [-1, 1],
  browRaise: [-1, 1],
  eyeOpen: [0, 1],
  mouthCurve: [-1, 1],
  mouthOpen: [0, 1],
  blush: [0, 1],
};

/** Top edge of the eye opening in viewBox units (PatientView: eye ellipse cy 94, ry 7). */
const EYE_TOP = 87;

/**
 * Sum of absolute parameter differences.
 * @param a One face.
 * @param b Another face.
 * @returns The L1 distance.
 */
function distance(a: FaceParams, b: FaceParams): number {
  return (Object.keys(RANGE) as (keyof FaceParams)[]).reduce((sum, k) => sum + Math.abs(a[k] - b[k]), 0);
}

/**
 * All numbers of an SVG path, as [x, y] pairs (the paths use only absolute M / Q / Z commands).
 * @param d Path data.
 * @returns Coordinate pairs.
 */
function points(d: string): [number, number][] {
  const nums = (d.match(/-?\d+(?:\.\d+)?/g) ?? []).map(Number);
  const out: [number, number][] = [];
  for (let i = 0; i + 1 < nums.length; i += 2) out.push([nums[i]!, nums[i + 1]!]);
  return out;
}

describe("faceParams", () => {
  it.each(ALL.flatMap((label) => [0, 0.5, 1].map((i) => [label, i] as const)))(
    "%s at %s stays in range",
    (label, intensity) => {
      const p = faceParams(label, intensity);
      for (const [k, [lo, hi]] of Object.entries(RANGE) as [keyof FaceParams, [number, number]][]) {
        expect(p[k], k).toBeGreaterThanOrEqual(lo);
        expect(p[k], k).toBeLessThanOrEqual(hi);
      }
    },
  );

  it("is neutral for neutral at 0 and for no emotion", () => {
    expect(faceParams("neutral", 0)).toEqual(NEUTRAL_FACE);
    expect(faceParams(null, 0)).toEqual(NEUTRAL_FACE);
    expect(faceParams(null, 1)).toEqual(NEUTRAL_FACE);
  });

  it("is neutral at intensity 0 for every label", () => {
    for (const label of ALL) expect(faceParams(label, 0)).toEqual(NEUTRAL_FACE);
  });

  it("blends linearly: intensity 0.5 lies halfway between neutral and 1", () => {
    for (const label of ALL) {
      const half = faceParams(label, 0.5);
      const full = faceParams(label, 1);
      for (const k of Object.keys(RANGE) as (keyof FaceParams)[]) {
        expect(half[k]).toBeCloseTo((NEUTRAL_FACE[k] + full[k]) / 2, 2);
      }
    }
  });

  it("clamps the intensity to 0..1 and treats a non-number as 0", () => {
    expect(faceParams("concerned", 7)).toEqual(faceParams("concerned", 1));
    expect(faceParams("concerned", -3)).toEqual(NEUTRAL_FACE);
    expect(faceParams("concerned", Number.NaN)).toEqual(NEUTRAL_FACE);
  });

  it("gives the twelve labels pairwise clearly different faces at intensity 1", () => {
    for (let i = 0; i < ALL.length; i++) {
      for (let j = i + 1; j < ALL.length; j++) {
        const d = distance(faceParams(ALL[i]!, 1), faceParams(ALL[j]!, 1));
        expect(d, `${ALL[i]} vs ${ALL[j]}`).toBeGreaterThan(0.5);
      }
    }
  });

  it("moves every label visibly away from neutral at intensity 1", () => {
    for (const label of ALL) expect(distance(faceParams(label, 1), NEUTRAL_FACE), label).toBeGreaterThan(0.3);
  });

  it.each(ALL)("gives %s its expression: frown or smile, brow tilt and eyes point the right way", (label) => {
    const p = faceParams(label, 1);
    for (const [k, sign] of Object.entries(DIRECTION[label]) as [keyof FaceParams, -1 | 1][]) {
      if (sign > 0) expect(p[k], k).toBeGreaterThan(NEUTRAL_FACE[k]);
      else expect(p[k], k).toBeLessThan(NEUTRAL_FACE[k]);
    }
  });

  it.each(ALL)("opens the mouth of %s only if the label calls for it, and blushes only for the happy cues", (label) => {
    const p = faceParams(label, 1);
    if (OPEN_MOUTH.includes(label)) expect(p.mouthOpen).toBeGreaterThan(0);
    else expect(p.mouthOpen).toBe(0);
    if (BLUSH.includes(label)) expect(p.blush).toBeGreaterThan(0);
    else expect(p.blush).toBe(0);
  });

  it("returns a fresh object (callers cannot change NEUTRAL_FACE)", () => {
    const p = faceParams(null, 0);
    p.blush = 1;
    expect(NEUTRAL_FACE.blush).toBe(0);
  });
});

describe("facePaths", () => {
  const faces = [NEUTRAL_FACE, ...ALL.flatMap((l) => [0.5, 1].map((i) => faceParams(l, i)))];

  it("keeps every path point inside the 200×200 viewBox", () => {
    for (const p of faces) {
      const { browL, browR, mouth } = facePaths(p);
      for (const [x, y] of [browL, browR, mouth].flatMap(points)) {
        expect(x).toBeGreaterThanOrEqual(0);
        expect(x).toBeLessThanOrEqual(200);
        expect(y).toBeGreaterThanOrEqual(0);
        expect(y).toBeLessThanOrEqual(200);
      }
    }
  });

  it("keeps the same command structure, so CSS can interpolate the paths", () => {
    const shape = (d: string) => d.replace(/-?\d+(?:\.\d+)?/g, "n");
    const ref = facePaths(NEUTRAL_FACE);
    for (const p of faces) {
      const paths = facePaths(p);
      expect(shape(paths.browL)).toBe(shape(ref.browL));
      expect(shape(paths.browR)).toBe(shape(ref.browR));
      expect(shape(paths.mouth)).toBe(shape(ref.mouth));
    }
  });

  it("mirrors the brows", () => {
    for (const p of faces) {
      const { browL, browR } = facePaths(p);
      const l = points(browL);
      const r = points(browR);
      l.forEach(([x, y], i) => {
        expect(r[i]![0]).toBeCloseTo(200 - x, 2);
        expect(r[i]![1]).toBeCloseTo(y, 2);
      });
    }
  });

  it("keeps the brows above the eyes, even for the lowest brows", () => {
    for (const p of faces) {
      for (const [, y] of points(facePaths(p).browL)) expect(y).toBeLessThan(EYE_TOP);
    }
  });

  it("raises the inner brow ends for a positive tilt and lowers them for a negative one", () => {
    const innerY = (p: FaceParams) => points(facePaths(p).browL).at(-1)![1];
    const base = innerY(NEUTRAL_FACE);
    expect(innerY({ ...NEUTRAL_FACE, browTilt: 1 })).toBeLessThan(base);
    expect(innerY({ ...NEUTRAL_FACE, browTilt: -1 })).toBeGreaterThan(base);
  });

  it("lifts the mouth corners for a smile and drops them for a frown", () => {
    const cornerY = (p: FaceParams) => points(facePaths(p).mouth)[0]![1];
    const base = cornerY(NEUTRAL_FACE);
    expect(cornerY({ ...NEUTRAL_FACE, mouthCurve: 1 })).toBeLessThan(base);
    expect(cornerY({ ...NEUTRAL_FACE, mouthCurve: -1 })).toBeGreaterThan(base);
  });

  it("draws an open mouth as a wide grimace, not a pout (UI loop S1.6 cycle 1)", () => {
    const width = (p: FaceParams) => {
      const xs = points(facePaths(p).mouth).map(([x]) => x);
      return Math.max(...xs) - Math.min(...xs);
    };
    const upperLipDrop = (p: FaceParams) => {
      const [corner, ctrl] = points(facePaths(p).mouth);
      return corner![1] - ctrl![1];
    };
    const pain = faceParams("distressed", 1);
    const closedFrown = { ...pain, mouthOpen: 0 };
    expect(width(pain)).toBeGreaterThan(width(closedFrown) + 4);
    expect(upperLipDrop(pain)).toBeLessThan(upperLipDrop(closedFrown) * 0.9);
  });

  it("keeps the eyes of distressed (pain) a squint, not closed (UI loop S1.6 cycle 1)", () => {
    expect(faceParams("distressed", 1).eyeOpen).toBeGreaterThanOrEqual(0.15);
  });

  it("shows teeth only in an open mouth, inside the mouth (UI loop S1.6 cycle 2)", () => {
    expect(facePaths(NEUTRAL_FACE).teeth.height).toBe(0);
    for (const p of faces.filter((f) => f.mouthOpen > 0)) {
      const { mouth, teeth } = facePaths(p);
      const pts = points(mouth);
      const xs = pts.map(([x]) => x);
      expect(teeth.height).toBeGreaterThan(0);
      expect(teeth.x).toBeCloseTo(Math.min(...xs), 1);
      expect(teeth.x + teeth.width).toBeCloseTo(Math.max(...xs), 1);
      const [corner, upper, , lower] = pts.map(([, y]) => y);
      expect(teeth.y).toBeGreaterThanOrEqual((corner! + upper!) / 2 - 1.01);
      expect(teeth.y + teeth.height).toBeLessThan((corner! + lower!) / 2);
    }
  });

  it("lowers the upper lid as the eyes close", () => {
    expect(facePaths({ ...NEUTRAL_FACE, eyeOpen: 0 }).lidOffset).toBeGreaterThan(facePaths(NEUTRAL_FACE).lidOffset);
    expect(facePaths({ ...NEUTRAL_FACE, eyeOpen: 1 }).lidOffset).toBeLessThan(facePaths(NEUTRAL_FACE).lidOffset);
  });

  it("places the talking mouth on the mouth", () => {
    for (const p of faces) {
      const { mouth, talk } = facePaths(p);
      const ys = points(mouth).map(([, y]) => y);
      expect(talk.cy).toBeGreaterThanOrEqual(Math.min(...ys) - 1);
      expect(talk.cy).toBeLessThanOrEqual(Math.max(...ys) + 1);
      expect(talk.rx).toBeGreaterThan(0);
      expect(talk.ry).toBeGreaterThan(0);
    }
  });
});
