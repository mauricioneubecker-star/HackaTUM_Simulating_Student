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
 */
import type { AffectState, EmotionTag, VoiceProfile, VoiceStyler } from "@vip/shared";
import { fineMood, type FineMood } from "./mood.js";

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

/**
 * Voice-only gain on the affect intensity (#75, MN: "more focus on emotions"): the voice shows a mood a step stronger
 * than the affect model rates it. The engine, brain and turn log keep the unscaled value.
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
 * Maps intensity to a band.
 * @param intensity Value in [0,1].
 * @returns low (< 0.34), mid (< 0.67) or high.
 */
export function bandOf(intensity: number): Band {
  return intensity < 0.34 ? "low" : intensity < 0.67 ? "mid" : "high";
}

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

/** Mood line when the mood is neutral (#75: was "calm"): keep the persona's resting manner from the base instructions. */
export const CALM_LINE = "Right now no strong mood: sound exactly like your usual self as described above.";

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

/** Undertone per secondary dimension (#75), used when it is strong but not the label. */
const UNDERTONE: Readonly<Record<"anxiety" | "irritation" | "sadness" | "pain" | "embarrassment", string>> = {
  anxiety: "worry",
  irritation: "impatience",
  sadness: "sadness",
  pain: "physical discomfort",
  embarrassment: "embarrassment",
};
/** Fine mood each undertone dimension belongs to (no undertone of the voiced mood's own dimension). */
const DIMENSION_MOOD: Readonly<Record<keyof typeof UNDERTONE, FineMood>> = {
  anxiety: "anxious",
  irritation: "irritated",
  sadness: "sad",
  pain: "in_pain",
  embarrassment: "embarrassed",
};
/** A secondary dimension at or above this value colours the voice. */
export const UNDERTONE_MIN = 0.35; // #75: was 0.45 (mixed feelings were rarely voiced)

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
 * The mood actually voiced: never sound pained without any pain (review #2, finding 2).
 * @param affect Current affect.
 * @returns Fine mood (mood.ts).
 */
function voicedMood(affect: AffectState): FineMood {
  const mood = fineMood(affect);
  return mood === "in_pain" && !(affect.pain > 0) ? "neutral" : mood;
}

/**
 * Undertone sentence from strong secondary dimensions, strongest first (at most two).
 * @param affect Current affect.
 * @param mood Voiced fine mood.
 * @returns e.g. "Underneath, a hint of worry and physical discomfort." or "".
 */
function undertone(affect: AffectState, mood: FineMood): string {
  const dims = (Object.keys(UNDERTONE) as (keyof typeof UNDERTONE)[])
    .filter((d) => DIMENSION_MOOD[d] !== mood && affect[d] >= UNDERTONE_MIN)
    .sort((a, b) => affect[b] - affect[a] || a.localeCompare(b))
    .slice(0, 2);
  return dims.length ? `Underneath, a hint of ${dims.map((d) => UNDERTONE[d]).join(" and ")}.` : "";
}

/** Builds TTS instructions and speed from persona voice and current affect. */
export const voiceStyler: VoiceStyler = {
  /**
   * @param voice Persona voice profile.
   * @param affect Current affect.
   * @param tags Optional tags of the current sentence.
   * @returns At most MAX_INSTRUCTION_CHARS: base line, natural delivery, tone, pacing, undertone, tag hint, voice anchor.
   */
  instructions(voice: VoiceProfile, affect: AffectState, tags: EmotionTag[] = []): string {
    const band = bandOf(voicedIntensity(affect.intensity));
    const mood = voicedMood(affect);
    // #75: when neutral, the persona's own resting manner (in baseInstructions) carries the voice; the generic calm line
    // ("relaxed and even, friendly warmth") made every calm persona sound alike.
    const lines = mood === "neutral" ? [CALM_LINE] : [TONE[mood][band], PACE[mood][band]];
    const parts = [NATURAL_DELIVERY, ...lines, undertone(affect, mood)].filter(Boolean);
    const hints = [...new Set(tags)].map((t) => TAG_HINT[t]).filter(Boolean);
    if (hints.length) parts.push(`Include ${hints.join(" and ")}.`);
    parts.push(VOICE_ANCHOR);
    const tail = parts.join(" ");
    const base = fit(voice.baseInstructions.trim(), MAX_INSTRUCTION_CHARS - tail.length - 1);
    return fit(`${base} ${tail}`.trim(), MAX_INSTRUCTION_CHARS);
  },

  /**
   * Affect-driven speed (#75): persona base speed shifted by the voiced mood × intensity, clamped to
   * [MIN_SPEED, MAX_SPEED], two decimals (stable cache keys in the TTS adapter).
   * @param voice Persona voice profile (`speed` = base).
   * @param affect Current affect.
   * @returns Speed for this reply.
   */
  speed(voice: VoiceProfile, affect: AffectState): number {
    const shifted = voice.speed + SPEED_SHIFT[voicedMood(affect)] * voicedIntensity(affect.intensity);
    return Math.round(Math.min(MAX_SPEED, Math.max(MIN_SPEED, shifted)) * 100) / 100;
  },
};
