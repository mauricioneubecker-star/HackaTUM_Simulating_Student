/**
 * Relative affect rendering (#166, D-CM63; Fable character review on #157). Every renderer used to read absolute
 * values, while personality is encoded as a high absolute baseline: Linda rested at "very anxious", Tom at "openly
 * angry", Frank never left "low". Here the affect is read **against the persona's fixed baseline**
 * (`PersonaProfile.baselineAffect`, set once per session by the persona factory):
 *
 * - `zone(affect, baseline)`: relieved / usual / stirred / strongly stirred, from the largest deviation;
 * - `renderAffect(affect, baseline?)`: the mood and band that voice (VoiceStyler) and speaker (feeling line) both
 *   render, so they share ONE band scale;
 * - `undertone(affect, mood)`: the shared undertone (strong secondary feelings) for voice and speaker.
 *
 * Seam for #159 (arm E): a slow-brain anchor may later move the affect model's **decay target** only. Zones stay
 * against the fixed persona baseline, because renderers get the baseline from the profile (VoiceProfile /
 * SpeakerContext `baselineAffect`), never from the affect model. Passing an anchor changes neither this API nor
 * its callers. The label derivation (`label.ts`) is unchanged (step 5 of the review waits for a listen check and RM).
 * Pure, deterministic.
 */
import type { AffectDimension, AffectState } from "@vip/shared";
import { fineMood, type FineMood } from "./mood.js";

/** The five negative dimensions, in label tie-break order (label.ts). */
export const AFFECT_DIMS: ReadonlyArray<AffectDimension> = ["anxiety", "irritation", "sadness", "pain", "embarrassment"];

/** The five dimensions of an affect or baseline. */
export type AffectDimsOf = Pick<AffectState, AffectDimension>;

/** Where the patient is relative to their usual self. */
export type Zone = "relieved" | "usual" | "stirred" | "strongly_stirred";

/**
 * Deviation above the baseline from which the patient is "stirred". One clear event moves a dimension by 0.08–0.15
 * (jargon +0.08, repeat question +0.1, interruption +0.1, brain appraisal up to ±APPRAISAL_MAX_DELTA), so a single
 * event shows for about one turn and then decays back into "usual". 0.1 sits above the cue gate's 0.05 margin
 * (D-CM64): a turn that blocks a cue need not yet sound different.
 */
export const ZONE_STIRRED = 0.1;
/**
 * Deviation above the baseline from which the patient is "strongly stirred": two or three stacked events, or one big
 * one (a caught lie: embarrassment +0.5 × gain). About a quarter of the scale, so it stays rare.
 */
export const ZONE_STRONG = 0.25;
/**
 * Drop below the baseline from which the patient is "relieved" (when nothing is stirred): one strong relief turn for
 * an anxious patient (empathy −0.08 plus reassurance −0.12 at rapport), two ordinary ones for anyone else.
 */
export const ZONE_RELIEVED = 0.1;

/** Float tolerance at a threshold: noise of the decay arithmetic must not flip a zone or a word. */
const EPS = 1e-9;

/** Zones in words, for prompts that read the patient's state (the slow brain's trail, #159). */
export const ZONE_WORDS: Readonly<Record<Zone, string>> = {
  relieved: "more at ease than usual",
  usual: "as usual",
  stirred: "stirred",
  strongly_stirred: "strongly stirred",
};

/**
 * Words for how far one value is from its usual level, on the zone scale (#166, one scale with voice and speaker).
 * @param d Value minus its usual value (baseline dimension, or starting rapport).
 * @param ref What "usual" is called ("usual", "start").
 * @returns "" below ZONE_STIRRED (rise) / ZONE_RELIEVED (drop); "above <ref>" / "below <ref>"; from ZONE_STRONG on
 *   "well above <ref>" / "well below <ref>".
 */
export function deviationWords(d: number, ref = "usual"): string {
  const far = Math.abs(d) >= ZONE_STRONG - EPS;
  if (d > 0 && (far || d >= ZONE_STIRRED - EPS)) return `${far ? "well " : ""}above ${ref}`;
  if (d < 0 && (far || -d >= ZONE_RELIEVED - EPS)) return `${far ? "well " : ""}below ${ref}`;
  return "";
}

/** A zone with the dimension that decided it. */
export interface ZoneReading {
  zone: Zone;
  /** The dimension with the largest rise (stirred zones) or drop (relieved); absent at "usual". */
  driver?: AffectDimension;
  /** Signed deviation of the driver from its baseline (0 at "usual"). */
  deviation: number;
}

/**
 * Reads the zone and the dimension that decided it.
 * @param affect Current dimensions.
 * @param baseline The persona's FIXED baseline dimensions (not a decay target or slow-brain anchor).
 * @returns Stirred zones when the largest rise is ≥ ZONE_STIRRED / ZONE_STRONG (ties: first in AFFECT_DIMS order);
 *   else relieved when the largest drop is ≥ ZONE_RELIEVED; else usual.
 */
export function readZone(affect: AffectDimsOf, baseline: AffectDimsOf): ZoneReading {
  let up: AffectDimension | undefined;
  let upDev = 0;
  let down: AffectDimension | undefined;
  let downDev = 0;
  for (const d of AFFECT_DIMS) {
    const dev = (affect[d] ?? 0) - (baseline[d] ?? 0);
    if (dev > upDev) [up, upDev] = [d, dev];
    if (dev < downDev) [down, downDev] = [d, dev];
  }
  if (up && upDev >= ZONE_STRONG - EPS) return { zone: "strongly_stirred", driver: up, deviation: upDev };
  if (up && upDev >= ZONE_STIRRED - EPS) return { zone: "stirred", driver: up, deviation: upDev };
  if (down && -downDev >= ZONE_RELIEVED - EPS) return { zone: "relieved", driver: down, deviation: downDev };
  return { zone: "usual", deviation: 0 };
}

/**
 * The zone of an affect relative to the persona's fixed baseline (#166).
 * @param affect Current dimensions.
 * @param baseline The persona's fixed baseline dimensions.
 * @returns relieved / usual / stirred / strongly_stirred (readZone).
 */
export function zone(affect: AffectDimsOf, baseline: AffectDimsOf): Zone {
  return readZone(affect, baseline).zone;
}

/**
 * Voice-only gain on the affect intensity (#75, MN: "more focus on emotions"): the voice shows a mood a step stronger
 * than the affect model rates it. The engine, brain and turn log keep the unscaled value. Since #166 it only applies
 * to positive cues and to renderers without a baseline; negative moods take their band from the zone.
 */
export const VOICE_GAIN = 1.35;

/**
 * @param intensity Affect intensity in [0,1].
 * @returns Intensity as voiced, in [0,1].
 */
export function voicedIntensity(intensity: number): number {
  return Math.min(1, Math.max(0, intensity * VOICE_GAIN));
}

/** Intensity band. */
export type Band = "low" | "mid" | "high";

/**
 * Maps a voiced intensity to a band: THE band scale of voice and speaker (#166; the speaker had 0.4 / 0.7 and 0.3 /
 * 0.67 scales of its own).
 * @param intensity Value in [0,1] (already voiced, see voicedIntensity).
 * @returns low (< 0.34), mid (< 0.67) or high.
 */
export function bandOf(intensity: number): Band {
  return intensity < 0.34 ? "low" : intensity < 0.67 ? "mid" : "high";
}

/**
 * The band a renderer shows: a strength band, or `rest` (the persona's usual self: its resting tone) or `eased`
 * (calmer than usual).
 */
export type RenderBand = Band | "rest" | "eased";

/** Band per zone (#166): usual → resting tone, stirred → mid, strongly stirred → high, relieved → eased. */
export const ZONE_BAND: Readonly<Record<Zone, RenderBand>> = {
  relieved: "eased",
  usual: "rest",
  stirred: "mid",
  strongly_stirred: "high",
};

/** Strength of a band in [0,1] (scales the voice's speed shift): one scale for every renderer. */
export const BAND_STRENGTH: Readonly<Record<RenderBand, number>> = { eased: 0, rest: 0, low: 0.33, mid: 0.6, high: 1 };

/** Fine mood each dimension shows as. */
export const DIMENSION_MOOD: Readonly<Record<AffectDimension, FineMood>> = {
  anxiety: "anxious",
  irritation: "irritated",
  sadness: "sad",
  pain: "in_pain",
  embarrassment: "embarrassed",
};

/** Positive cue moods (#95): rendered from their own intensity, not from the zone. */
const CUE_MOODS = new Set<FineMood>(["happy", "warm", "playful", "curious", "supportive", "surprised", "laughter"]);

/** What voice and speaker render for one turn. */
export interface RenderedAffect {
  /** Zone against the fixed baseline; absent without a baseline (legacy absolute rendering). */
  zone?: Zone;
  /** The mood to act: a positive cue, the stirred dimension's mood, or the label's fine mood. */
  mood: FineMood;
  /** The band to act it at (shared scale). */
  band: RenderBand;
  /** The dimension that decided a stirred or relieved zone. */
  driver?: AffectDimension;
}

/**
 * The mood and band voice and speaker render this turn (#166).
 * - Positive cue label (#157): the cue, band from its intensity (bandOf ∘ voicedIntensity).
 * - With a baseline: band from the zone (ZONE_BAND). In a stirred zone the mood is the **driver's** (what changed;
 *   Tom getting worried is voiced as worry, not as his usual irritation); else the label's fine mood.
 * - Without a baseline (callers that do not pass one): band from the intensity on the same scale, label's mood.
 * Renderers voice an `in_pain` mood without any pain as neutral themselves (`painless`, review #2, finding 2).
 * @param affect Current affect (label, intensity, dimensions).
 * @param baseline The persona's fixed baseline dimensions, if known.
 * @returns Zone, mood, band, driver.
 */
export function renderAffect(
  affect: Pick<AffectState, "label" | "intensity"> & Partial<AffectDimsOf>,
  baseline?: AffectDimsOf,
): RenderedAffect {
  const labelMood = fineMood(affect);
  const dims = dimsOf(affect);
  const reading = baseline ? readZone(dims, baseline) : undefined;
  const at = reading ? { zone: reading.zone, ...(reading.driver ? { driver: reading.driver } : {}) } : {};
  if (CUE_MOODS.has(labelMood)) return { ...at, mood: labelMood, band: bandOf(voicedIntensity(affect.intensity)) };
  if (!reading) return { mood: labelMood, band: bandOf(voicedIntensity(affect.intensity)) };
  const stirred = reading.zone === "stirred" || reading.zone === "strongly_stirred";
  const mood = stirred && reading.driver ? DIMENSION_MOOD[reading.driver] : labelMood;
  return { ...at, mood, band: ZONE_BAND[reading.zone] };
}

/**
 * @param affect Affect with optional dimensions.
 * @returns The five dimensions, missing ones as 0.
 */
function dimsOf(affect: Partial<AffectDimsOf>): AffectDimsOf {
  return {
    anxiety: affect.anxiety ?? 0,
    irritation: affect.irritation ?? 0,
    sadness: affect.sadness ?? 0,
    pain: affect.pain ?? 0,
    embarrassment: affect.embarrassment ?? 0,
  };
}

/**
 * Never act pained without any pain (review #2, finding 2).
 * @param mood Rendered mood.
 * @param affect Affect (a missing pain counts as none).
 * @returns True for `in_pain` while pain is not above 0.
 */
export function painless(mood: FineMood, affect: Partial<AffectDimsOf>): boolean {
  return mood === "in_pain" && !((affect.pain ?? 0) > 0);
}

/** Undertone word per dimension (#75), shared by voice and speaker (#166). */
export const UNDERTONE_WORD: Readonly<Record<AffectDimension, string>> = {
  anxiety: "worry",
  irritation: "impatience",
  sadness: "sadness",
  pain: "physical discomfort",
  embarrassment: "embarrassment",
};

/** A secondary dimension at or above this value colours voice and words. */
export const UNDERTONE_MIN = 0.35; // #75: was 0.45 (mixed feelings were rarely voiced)

/**
 * The shared undertone (#166): strong secondary dimensions, strongest first, at most two, never the acted mood's
 * own dimension. Absolute on purpose: under a positive cue or the usual self, a strong standing feeling (Linda's
 * worry, Walter's sadness) is exactly what should still come through.
 * @param affect Current dimensions.
 * @param mood The mood being acted (its dimension is left out).
 * @param extra A dimension to include whatever its value (e.g. the label's when the driver differs), optional.
 * @returns Undertone words, e.g. ["worry", "physical discomfort"]; empty when none.
 */
export function undertone(affect: Partial<AffectDimsOf>, mood: FineMood, extra?: AffectDimension): string[] {
  const dims = dimsOf(affect);
  return AFFECT_DIMS.filter((d) => DIMENSION_MOOD[d] !== mood && (dims[d] >= UNDERTONE_MIN || d === extra))
    .sort((a, b) => dims[b] - dims[a] || a.localeCompare(b))
    .slice(0, 2)
    .map((d) => UNDERTONE_WORD[d]);
}
