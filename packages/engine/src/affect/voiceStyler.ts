/**
 * VoiceStyler (T-CM3 S1.2; expressive delivery #75): affect to OpenAI TTS `instructions` and an affect-driven
 * `speed`. Deterministic, at most MAX_INSTRUCTION_CHARS, no origin, no accent beyond the persona's "no accent" line.
 *
 * #75: the voice sounded robotic (one short tone + pace line per reply, constant speed). The instructions now carry a
 * fixed "talk like a real person" line (pitch and rhythm variation, natural pauses, breath), richer tone / pace lines
 * per label × band, an undertone from strong secondary affect dimensions, and tag hints; `speed()` shifts the
 * persona's base speed with the emotion (anxious / irritated faster, sad / in pain slower).
 *
 * #94 (D-RM2 / D-CM51): the label is now the avatar's cue (`concerned` = worry or embarrassment, `angry`, `distressed`
 * = pain, plus positive cues). The voice keys on the finer `fineMood` (mood.ts), so the #75 tone / pace / speed values
 * stay under their old mood names (calm → neutral); #96 adds lines for the positive cues.
 *
 * #166 (D-CM63): with `VoiceProfile.baselineAffect` the voice is rendered relative to the persona's usual self
 * (zone.ts): usual → the persona's resting tone, stirred → mid, strongly stirred → high, relieved → an eased line;
 * positive cues keep their intensity band. Without a baseline the band comes from the intensity on the same scale.
 */
import type { AffectState, EmotionTag, VoiceProfile, VoiceStyler } from "@vip/shared";
import type { FineMood } from "./mood.js";
import { BAND_STRENGTH, DIMENSION_MOOD, painless, renderAffect, undertone, type Band, type RenderedAffect } from "./zone.js";

// #166: the band scale moved to zone.ts (one scale for voice and speaker); re-exported for existing importers.
export { VOICE_GAIN, voicedIntensity, bandOf, UNDERTONE_MIN, type Band } from "./zone.js";

/** Hard length cap of the instruction text (#75: was 400; the API allows 4096). */
export const MAX_INSTRUCTION_CHARS = 1700; // #75: 900 cut the persona character at strong moods; 1700 for the voice anchors (API limit 4096)
/**
 * Last line of every instruction (listen test 2026-11-28: at "angry" / "in pain" the female marin voice sometimes
 * dropped into a male-sounding register): the mood changes the delivery, never the speaker.
 */
export const VOICE_ANCHOR =
  "Whatever the mood, keep exactly the same voice, pitch range and timbre as described at the start: the feeling changes how this person speaks, never who is speaking.";

/** Speed range the styler may choose (OpenAI TTS accepts 0.25–4.0; outside this range speech sounds unnatural). */
export const MIN_SPEED = 0.8; // #75 listen check: wider range (was 0.85-1.2), emotions were hard to hear
export const MAX_SPEED = 1.25;

/** Always-on delivery line (#75): a person talking, not a narrator reading. */
export const NATURAL_DELIVERY =
  "Talk like a real person in a doctor's office, not like a narrator reading aloud: let pitch and rhythm vary " +
  "between phrases, take small natural pauses at commas and dashes, and a light breath before a longer answer. " +
  "Never monotone.";

/** Tone line per fine mood and band. */
export const TONE: Readonly<Record<FineMood, Record<Band, string>>> = {
  neutral: {
    low: "Sound relaxed and even, with a friendly, easy warmth.",
    mid: "Sound calm and steady, unhurried, matter-of-fact.",
    high: "Sound very calm and composed, low and even.",
  },
  anxious: {
    low: "Sound slightly worried; a little tension creeps into the voice now and then.",
    mid: "Sound clearly worried: a tense, slightly higher voice that rises at the end of phrases.",
    high: "Sound very anxious: breathy, unsteady, the voice catching and rising, close to pleading.",
  },
  irritated: {
    low: "Sound a little annoyed, with a dry edge.",
    mid: "Sound visibly irritated: clipped words, a flat, hard tone, stressing single words.",
    high: "Sound openly angry and curt: sharp, louder, biting off the ends of words.",
  },
  sad: {
    low: "Sound a bit low, the energy slightly down.",
    mid: "Sound sad and subdued: softer, lower pitch, falling at the end of phrases.",
    high: "Sound heavy-hearted, close to tears: a thin, wavering voice that almost breaks.",
  },
  in_pain: {
    low: "Sound slightly uncomfortable, a small strain under the words.",
    mid: "Sound pained: strained voice, a short sharp breath in before speaking.",
    high: "Sound in considerable pain: tight, strained and halting, wincing between words.",
  },
  embarrassed: {
    low: "Sound a little sheepish, with a small awkward laugh in the voice.",
    mid: "Sound embarrassed: quieter, hesitant, looking for words.",
    high: "Sound deeply ashamed: mumbling, very quiet, words trailing away.",
  },
  // #96: positive cues (#95 produces them only while no negative dimension is on).
  happy: {
    low: "Sound pleased, a light smile in the voice.",
    mid: "Sound happy and bright: a lifted pitch and a smile you can hear.",
    high: "Sound delighted: bright and lively, close to laughing.",
  },
  warm: {
    low: "Sound a touch lighter and friendlier, the tension easing.",
    mid: "Sound warm and open: softer, a kind, grateful tone, a warm exhale in the voice.",
    high: "Sound very warm and grateful: soft, heartfelt, almost moved.",
  },
  playful: {
    low: "Sound lightly amused, with a dry, joking edge.",
    mid: "Sound playful: a teasing lilt, as if sharing a small joke.",
    high: "Sound openly joking: lively and teasing, grinning through the words.",
  },
  curious: {
    low: "Sound mildly interested.",
    mid: "Sound curious and attentive, the pitch lifting a little on the important words.",
    high: "Sound very curious, eager to understand: alert and leaning in.",
  },
  supportive: {
    low: "Sound kind and agreeable.",
    mid: "Sound supportive: warm, gentle and agreeable.",
    high: "Sound very supportive: gentle, warm and encouraging.",
  },
  surprised: {
    low: "Sound slightly taken aback.",
    mid: "Sound surprised: a quick rise in pitch and a short catch of breath.",
    high: "Sound astonished: a sharp intake of breath, the voice jumping up.",
  },
  laughter: {
    low: "Sound amused, a small chuckle in the voice.",
    mid: "Laugh lightly while talking: a warm chuckle at the start of the sentence.",
    high: "Laugh out loud at first, then talk through the laughter.",
  },
};

/**
 * Mood line when the mood is neutral (#75: was "calm"), and since #166 whenever the patient is in their usual zone:
 * keep the persona's resting manner (its `restingTone`, in the base instructions).
 */
export const CALM_LINE = "Right now no strong mood: sound exactly like your usual self as described above.";

/** Line for the relieved zone (#166): the usual self, eased. */
export const EASED_LINE =
  "Right now you are more at ease than usual: still your usual self as described above, but the edge has gone out " +
  "of it, a touch softer and slower, a small breath out.";

/** Speed shift of the relieved zone (#166): a little slower than the persona's base speed. */
export const EASED_SPEED_SHIFT = -0.03;

/** Pacing line per fine mood and band (pauses, tempo changes). */
const PACE: Readonly<Record<FineMood, Record<Band, string>>> = {
  neutral: { low: "Natural, easy pace.", mid: "Even pace, relaxed pauses.", high: "Slow, even pace." },
  anxious: {
    low: "Slightly quicker than normal.",
    mid: "Quick, words tumbling out, then small pauses to think.",
    high: "Rushed and uneven: fast bursts, then shaky pauses.",
  },
  irritated: { low: "Brisk.", mid: "Brisk, short sentences, no pauses for niceties.", high: "Sharp and fast, cutting sentences short." },
  sad: { low: "A little slower than normal.", mid: "Slow and soft, pausing before hard words.", high: "Very slow, long pauses, sentences trailing off." },
  in_pain: { low: "Occasional small pauses.", mid: "Short pauses to breathe through the discomfort.", high: "Frequent pauses to breathe, words pushed out." },
  embarrassed: { low: "Small hesitations.", mid: "Hesitant, restarting a phrase, trailing off.", high: "Halting, long hesitations, trailing off." },
  happy: { low: "Natural pace, a little lighter.", mid: "Lively pace.", high: "Quick and lively." },
  warm: { low: "Natural pace.", mid: "Slightly slower and softer.", high: "Slow, soft, unhurried." },
  playful: { low: "Easy pace.", mid: "A light, bouncy rhythm.", high: "Quick and bouncy, with playful pauses." },
  curious: { low: "Natural pace.", mid: "Natural pace, a small pause to listen.", high: "A little quicker, eager." },
  supportive: { low: "Natural pace.", mid: "Calm and unhurried.", high: "Slow and gentle." },
  surprised: { low: "A small pause first.", mid: "A short pause, then a little quicker.", high: "A sharp pause, then fast." },
  laughter: { low: "Natural pace.", mid: "Light, broken by a chuckle.", high: "Broken up by laughter." },
};

/** Hint per emotion tag. */
const TAG_HINT: Readonly<Record<EmotionTag, string>> = {
  sighs: "an audible sigh",
  hesitates: "a hesitation",
  laughs: "a short laugh",
  laughs_nervously: "a nervous laugh",
  clears_throat: "clearing the throat",
  coughs: "a cough",
  winces: "a wince of pain",
  breath: "an audible breath",
  voice_shaky: "a shaky voice",
  pause: "a noticeable pause",
};

/** Speed shift per fine mood at intensity 1 (scaled by intensity; #75; widened after the 19:20 listen check). */
export const SPEED_SHIFT: Readonly<Record<FineMood, number>> = {
  neutral: 0,
  anxious: 0.15,
  irritated: 0.12,
  sad: -0.15,
  in_pain: -0.12,
  embarrassed: -0.08,
  // #96: positive cues
  happy: 0.06,
  warm: -0.04,
  playful: 0.05,
  curious: 0.03,
  supportive: -0.03,
  surprised: 0.08,
  laughter: 0.04,
};

/**
 * Cuts text to a limit at a sentence or word boundary.
 * @param s Text.
 * @param max Max characters.
 * @returns Text of at most `max` characters.
 */
function fit(s: string, max: number): string {
  if (s.length <= max) return s;
  const cut = s.slice(0, max);
  const stop = Math.max(cut.lastIndexOf(". "), cut.lastIndexOf("."));
  return stop > 0 ? cut.slice(0, stop + 1) : cut.slice(0, cut.lastIndexOf(" ")).trimEnd();
}

/**
 * What the voice renders: renderAffect, with an `in_pain` mood without any pain voiced as neutral (review #2).
 * @param voice Persona voice profile.
 * @param affect Current affect.
 * @returns Zone, mood, band, driver.
 */
function voiced(voice: VoiceProfile, affect: AffectState): RenderedAffect {
  const r = renderAffect(affect, voice.baselineAffect);
  return painless(r.mood, affect) ? { ...r, mood: "neutral" } : r;
}

/**
 * Undertone sentence (#75), from the shared undertone (zone.ts, #166). In a stirred zone whose driver differs from the
 * label's dimension, the label's feeling stays audible underneath (Tom getting worried keeps his impatience).
 * @param affect Current affect.
 * @param r What is rendered this turn.
 * @returns e.g. "Underneath, a hint of worry and physical discomfort." or "".
 */
function undertoneLine(affect: AffectState, r: RenderedAffect): string {
  const labelDim = r.driver && r.zone !== "relieved" ? labelDimension(affect) : undefined;
  const words = undertone(affect, r.mood, labelDim && DIMENSION_MOOD[labelDim] !== r.mood ? labelDim : undefined);
  return words.length ? `Underneath, a hint of ${words.join(" and ")}.` : "";
}

/**
 * The dimension behind a negative label (the strongest one), if any.
 * @param affect Current affect.
 * @returns The dimension, or undefined for neutral / positive labels.
 */
function labelDimension(affect: AffectState): keyof typeof DIMENSION_MOOD | undefined {
  if (!["concerned", "angry", "sad", "distressed"].includes(affect.label)) return undefined;
  const dims = Object.keys(DIMENSION_MOOD) as (keyof typeof DIMENSION_MOOD)[];
  return dims.reduce((a, b) => (affect[b] > affect[a] ? b : a));
}

/**
 * Tone and pace lines for a rendered affect (#166): usual → the persona's resting tone (CALM_LINE), relieved → the
 * eased line, else the mood's tone and pace at the band.
 * @param r What is rendered this turn.
 * @returns The lines.
 */
function moodLines(r: RenderedAffect): string[] {
  if (r.band === "eased") return [EASED_LINE];
  if (r.band === "rest" || r.mood === "neutral") return [CALM_LINE];
  return [TONE[r.mood][r.band as Band], PACE[r.mood][r.band as Band]];
}

/** Builds TTS instructions and speed from persona voice and current affect. */
export const voiceStyler: VoiceStyler = {
  /**
   * @param voice Persona voice profile (`baselineAffect` set → relative rendering, #166).
   * @param affect Current affect.
   * @param tags Optional tags of the current sentence.
   * @returns At most MAX_INSTRUCTION_CHARS: base line, natural delivery, tone, pacing, undertone, tag hint, voice anchor.
   */
  instructions(voice: VoiceProfile, affect: AffectState, tags: EmotionTag[] = []): string {
    const r = voiced(voice, affect);
    // #75: when neutral, the persona's own resting manner (in baseInstructions) carries the voice; the generic calm line
    // ("relaxed and even, friendly warmth") made every calm persona sound alike. #166: the same at the usual zone.
    const parts = [NATURAL_DELIVERY, ...moodLines(r), undertoneLine(affect, r)].filter(Boolean);
    const hints = [...new Set(tags)].map((t) => TAG_HINT[t]).filter(Boolean);
    if (hints.length) parts.push(`Include ${hints.join(" and ")}.`);
    parts.push(VOICE_ANCHOR);
    const tail = parts.join(" ");
    const base = fit(voice.baseInstructions.trim(), MAX_INSTRUCTION_CHARS - tail.length - 1);
    return fit(`${base} ${tail}`.trim(), MAX_INSTRUCTION_CHARS);
  },

  /**
   * Affect-driven speed (#75): persona base speed shifted by the rendered mood × band strength (#166: the usual zone
   * keeps the base speed, relieved is a little slower), clamped to [MIN_SPEED, MAX_SPEED], two decimals (stable cache
   * keys in the TTS adapter).
   * @param voice Persona voice profile (`speed` = base).
   * @param affect Current affect.
   * @returns Speed for this reply.
   */
  speed(voice: VoiceProfile, affect: AffectState): number {
    const r = voiced(voice, affect);
    const shift = r.band === "eased" ? EASED_SPEED_SHIFT : SPEED_SHIFT[r.mood] * BAND_STRENGTH[r.band];
    return Math.round(Math.min(MAX_SPEED, Math.max(MIN_SPEED, voice.speed + shift)) * 100) / 100;
  },
};
