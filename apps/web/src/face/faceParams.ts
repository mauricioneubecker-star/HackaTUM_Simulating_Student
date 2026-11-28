/**
 * Emotion → face mapping of PatientView (brief §5, plan §3), pure and unit-tested.
 * `faceParams` blends linearly from NEUTRAL_FACE (intensity 0, or no emotion yet) to the label's
 * target face (intensity 1); `facePaths` turns the parameters into the SVG geometry of the
 * 200×200 face drawn by PatientView.
 */
import type { EmotionLabel } from "@vip/shared";

/** Expression parameters of the stylised face. */
export interface FaceParams {
  /** -1..1: +1 raises the inner brow ends (worry, sadness), -1 lowers them (anger, pain). */
  browTilt: number;
  /** -1..1: vertical brow offset, +1 raised. */
  browRaise: number;
  /** 0..1: 0 closed, 0.78 neutral, 1 wide open. */
  eyeOpen: number;
  /** -1..1: +1 smile, -1 frown. */
  mouthCurve: number;
  /** 0..1: 0 lips closed, 1 wide open. */
  mouthOpen: number;
  /** 0..1: cheek flush. */
  blush: number;
}

/** The face before the first `patient_emotion`: relaxed, a hint of friendliness. */
export const NEUTRAL_FACE: Readonly<FaceParams> = Object.freeze({
  browTilt: 0,
  browRaise: 0,
  eyeOpen: 0.78,
  mouthCurve: 0.1,
  mouthOpen: 0,
  blush: 0,
});

/**
 * Target face per label at intensity 1. `satisfies` makes a missing or unknown EmotionLabel a
 * compile error, so a new label in @vip/shared cannot be forgotten here.
 */
const TARGETS = {
  // #94/#97: neutral + Anam's 11 cues. The five that replace old labels keep their old faces (calm, anxious,
  // irritated, in pain); embarrassment now shows as `concerned` (D-RM2).
  neutral: { browTilt: 0, browRaise: 0.1, eyeOpen: 0.8, mouthCurve: 0.38, mouthOpen: 0, blush: 0 },
  concerned: { browTilt: 0.85, browRaise: 0.85, eyeOpen: 1, mouthCurve: -0.3, mouthOpen: 0.22, blush: 0 },
  angry: { browTilt: -0.95, browRaise: -0.65, eyeOpen: 0.38, mouthCurve: -0.42, mouthOpen: 0, blush: 0 },
  sad: { browTilt: 1, browRaise: -0.1, eyeOpen: 0.42, mouthCurve: -0.8, mouthOpen: 0, blush: 0 },
  distressed: { browTilt: -0.9, browRaise: -0.8, eyeOpen: 0.18, mouthCurve: -0.3, mouthOpen: 0.5, blush: 0 },
  happy: { browTilt: 0.1, browRaise: 0.3, eyeOpen: 0.7, mouthCurve: 0.9, mouthOpen: 0.15, blush: 0.2 },
  warm: { browTilt: 0.3, browRaise: 0.2, eyeOpen: 0.65, mouthCurve: 0.6, mouthOpen: 0.05, blush: 0.15 },
  playful: { browTilt: -0.2, browRaise: 0.45, eyeOpen: 0.6, mouthCurve: 0.7, mouthOpen: 0.1, blush: 0 },
  curious: { browTilt: 0.2, browRaise: 0.7, eyeOpen: 0.95, mouthCurve: 0.15, mouthOpen: 0.05, blush: 0 },
  supportive: { browTilt: 0.55, browRaise: 0.45, eyeOpen: 0.8, mouthCurve: 0.35, mouthOpen: 0, blush: 0 },
  surprised: { browTilt: 0.2, browRaise: 1, eyeOpen: 1, mouthCurve: 0, mouthOpen: 0.7, blush: 0 },
  laughter: { browTilt: 0.2, browRaise: 0.35, eyeOpen: 0.35, mouthCurve: 1, mouthOpen: 0.75, blush: 0.3 },
} as const satisfies Record<EmotionLabel, FaceParams>;

const KEYS = Object.keys(NEUTRAL_FACE) as (keyof FaceParams)[];

/**
 * Face parameters for an emotion.
 * @param emotion Latest emotion label, or null before the first one.
 * @param intensity 0..1; clamped, a non-number counts as 0.
 * @returns A new FaceParams object, blended from NEUTRAL_FACE towards the label's target.
 */
export function faceParams(emotion: EmotionLabel | null, intensity: number): FaceParams {
  const t = Number.isFinite(intensity) ? Math.min(1, Math.max(0, intensity)) : 0;
  const target: Readonly<FaceParams> = emotion ? TARGETS[emotion] : NEUTRAL_FACE;
  const out = { ...NEUTRAL_FACE };
  for (const k of KEYS) out[k] = +(NEUTRAL_FACE[k] + (target[k] - NEUTRAL_FACE[k]) * t).toFixed(3);
  return out;
}

/** SVG geometry of one expression (viewBox 0 0 200 200, same coordinates as PatientView). */
export interface FacePaths {
  /** Left brow (viewer's left), path `M … Q …`. */
  browL: string;
  /** Right brow, the mirror image of browL. */
  browR: string;
  /** Mouth outline, path `M … Q … Q … Z` (upper and lower lip line). */
  mouth: string;
  /** Vertical shift of the upper lids in viewBox units (positive = lower, more closed). */
  lidOffset: number;
  /** The talking-mouth ellipse, placed on the upper lip line. */
  talk: { cy: number; rx: number; ry: number };
  /** Upper teeth band inside the open mouth (height 0 while the lips are closed). */
  teeth: { x: number; y: number; width: number; height: number };
}

/**
 * Format a coordinate for path data.
 * @param n Number.
 * @returns The number with at most two decimals.
 */
function f(n: number): string {
  return String(+n.toFixed(2));
}

/**
 * Brow path from its three points (outer end, control point, inner end).
 * @param pts The points as [x, y].
 * @returns Path data.
 */
function browPath(pts: [number, number][]): string {
  const [o, c, i] = pts as [[number, number], [number, number], [number, number]];
  return `M${f(o[0])} ${f(o[1])} Q${f(c[0])} ${f(c[1])} ${f(i[0])} ${f(i[1])}`;
}

/**
 * SVG geometry for a set of face parameters.
 * @param p Face parameters (from faceParams).
 * @returns Brow and mouth paths, lid offset and talking-mouth ellipse.
 */
export function facePaths(p: FaceParams): FacePaths {
  // Left brow at rest: outer end (72, 80), control (81, 75.5), inner end (91, 78).
  const lift = -p.browRaise * 4;
  const left: [number, number][] = [
    [72, 80 + lift + p.browTilt * 1.5],
    [81, 75.5 + lift - p.browTilt * 1],
    [91, 78 + lift - p.browTilt * 4.5],
  ];
  const right = left.map(([x, y]) => [200 - x, y] as [number, number]);

  // Mouth: corners move up with a smile; as the mouth opens it widens, the upper lip flattens
  // (a grimace, not a pout) and the lower lip line drops.
  const cx = 100;
  const y = 126;
  const w = 15 + p.mouthOpen * 8;
  const corner = y - p.mouthCurve * 8;
  const upper = y + p.mouthCurve * 12 * (1 - p.mouthOpen) - p.mouthOpen * 1.5;
  const lower = upper + p.mouthOpen * 26;
  const mouth = `M${f(cx - w)} ${f(corner)} Q${cx} ${f(upper)} ${f(cx + w)} ${f(corner)} Q${cx} ${f(lower)} ${f(cx - w)} ${f(corner)} Z`;

  // Eye opening spans y 87..101; the lid edge (89.5 at rest) sits at 101.5 - eyeOpen * 15.
  const lidOffset = +(12 - p.eyeOpen * 15).toFixed(2);

  return {
    browL: browPath(left),
    browR: browPath(right),
    mouth,
    lidOffset,
    talk: { cy: +((corner + upper) / 2 + 0.6).toFixed(2), rx: +(w * 0.5).toFixed(2), ry: +(4 + p.mouthOpen * 3).toFixed(2) },
    // The lip opening at the centre is (lower - upper) / 2 high; the teeth fill its upper part.
    teeth: {
      x: +(cx - w).toFixed(2),
      y: +((corner + upper) / 2 - 1).toFixed(2),
      width: +(2 * w).toFixed(2),
      height: +(1 + ((lower - upper) / 2) * 0.55).toFixed(2) * (p.mouthOpen > 0 ? 1 : 0),
    },
  };
}
