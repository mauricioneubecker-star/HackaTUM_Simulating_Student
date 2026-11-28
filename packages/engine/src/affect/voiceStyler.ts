/**
 * VoiceStyler (T-CM3 S1.2; expressive delivery #75): affect to OpenAI TTS `instructions` and an affect-driven
 * `speed`. Deterministic, at most MAX_INSTRUCTION_CHARS, no origin, no accent beyond the persona's "no accent" line.
 *
 * #75: the voice sounded robotic (one short tone + pace line per reply, constant speed). The instructions now carry a
 * fixed "talk like a real person" line (pitch and rhythm variation, natural pauses, breath), richer tone / pace lines
 * per label × band, an undertone from strong secondary affect dimensions, and tag hints; `speed()` shifts the
 * persona's base speed with the emotion (anxious / irritated faster, sad / in pain slower).
 */
import type { AffectState, EmotionLabel, EmotionTag, VoiceProfile, VoiceStyler } from "@vip/shared";

/** Hard length cap of the instruction text (#75: was 400; the API allows 4096). */
export const MAX_INSTRUCTION_CHARS = 1400; // #75: 900 cut the persona character at strong moods (API limit 4096)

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

/** Tone line per label and band. */
export const TONE: Readonly<Record<EmotionLabel, Record<Band, string>>> = {
  calm: {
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
  relieved: {
    low: "Sound a touch lighter, the tension easing.",
    mid: "Sound relieved: softer, a warm exhale in the voice.",
    high: "Sound very relieved: a long exhale, warm and almost laughing.",
  },
  guarded: {
    low: "Sound a little reserved and polite.",
    mid: "Sound guarded and wary: cool, careful, giving little away.",
    high: "Sound closed off and distrustful: cold, flat and short.",
  },
};

/** Mood line when the label is calm (#75): keep the persona's resting manner from the base instructions. */
export const CALM_LINE = "Right now no strong mood: sound exactly like your usual self as described above.";

/** Pacing line per label and band (pauses, tempo changes). */
const PACE: Readonly<Record<EmotionLabel, Record<Band, string>>> = {
  calm: { low: "Natural, easy pace.", mid: "Even pace, relaxed pauses.", high: "Slow, even pace." },
  anxious: {
    low: "Slightly quicker than normal.",
    mid: "Quick, words tumbling out, then small pauses to think.",
    high: "Rushed and uneven: fast bursts, then shaky pauses.",
  },
  irritated: { low: "Brisk.", mid: "Brisk, short sentences, no pauses for niceties.", high: "Sharp and fast, cutting sentences short." },
  sad: { low: "A little slower than normal.", mid: "Slow and soft, pausing before hard words.", high: "Very slow, long pauses, sentences trailing off." },
  in_pain: { low: "Occasional small pauses.", mid: "Short pauses to breathe through the discomfort.", high: "Frequent pauses to breathe, words pushed out." },
  embarrassed: { low: "Small hesitations.", mid: "Hesitant, restarting a phrase, trailing off.", high: "Halting, long hesitations, trailing off." },
  relieved: { low: "Natural pace.", mid: "Slightly slower and softer.", high: "Slow, soft, unhurried." },
  guarded: { low: "Measured.", mid: "Measured and minimal, a short pause before answering.", high: "Terse, minimal, clipped answers." },
};

/** Undertone per secondary dimension (#75), used when it is strong but not the label. */
const UNDERTONE: Readonly<Record<"anxiety" | "irritation" | "sadness" | "pain" | "embarrassment", string>> = {
  anxiety: "worry",
  irritation: "impatience",
  sadness: "sadness",
  pain: "physical discomfort",
  embarrassment: "embarrassment",
};
/** Label each undertone dimension belongs to (no undertone of the label's own dimension). */
const DIMENSION_LABEL: Readonly<Record<keyof typeof UNDERTONE, EmotionLabel>> = {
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

/** Speed shift per label at intensity 1 (scaled by intensity; #75; widened after the 19:20 listen check). */
export const SPEED_SHIFT: Readonly<Record<EmotionLabel, number>> = {
  calm: 0,
  anxious: 0.15,
  irritated: 0.12,
  sad: -0.15,
  in_pain: -0.12,
  embarrassed: -0.08,
  relieved: -0.06,
  guarded: -0.04,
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
 * The label actually voiced: never sound pained without any pain (review #2, finding 2).
 * @param affect Current affect.
 * @returns Label.
 */
function voicedLabel(affect: AffectState): EmotionLabel {
  return affect.label === "in_pain" && !(affect.pain > 0) ? "calm" : affect.label;
}

/**
 * Undertone sentence from strong secondary dimensions, strongest first (at most two).
 * @param affect Current affect.
 * @param label Voiced label.
 * @returns e.g. "Underneath, a hint of worry and physical discomfort." or "".
 */
function undertone(affect: AffectState, label: EmotionLabel): string {
  const dims = (Object.keys(UNDERTONE) as (keyof typeof UNDERTONE)[])
    .filter((d) => DIMENSION_LABEL[d] !== label && affect[d] >= UNDERTONE_MIN)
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
   * @returns At most MAX_INSTRUCTION_CHARS: base line, natural delivery, tone, pacing, undertone, tag hint.
   */
  instructions(voice: VoiceProfile, affect: AffectState, tags: EmotionTag[] = []): string {
    const band = bandOf(voicedIntensity(affect.intensity));
    const label = voicedLabel(affect);
    // #75: when calm, the persona's own resting manner (in baseInstructions) carries the voice; the generic calm line
    // ("relaxed and even, friendly warmth") made every calm persona sound alike.
    const mood = label === "calm" ? [CALM_LINE] : [TONE[label][band], PACE[label][band]];
    const parts = [NATURAL_DELIVERY, ...mood, undertone(affect, label)].filter(Boolean);
    const hints = [...new Set(tags)].map((t) => TAG_HINT[t]).filter(Boolean);
    if (hints.length) parts.push(`Include ${hints.join(" and ")}.`);
    const tail = parts.join(" ");
    const base = fit(voice.baseInstructions.trim(), MAX_INSTRUCTION_CHARS - tail.length - 1);
    return fit(`${base} ${tail}`.trim(), MAX_INSTRUCTION_CHARS);
  },

  /**
   * Affect-driven speed (#75): persona base speed shifted by the voiced label × intensity, clamped to
   * [MIN_SPEED, MAX_SPEED], two decimals (stable cache keys in the TTS adapter).
   * @param voice Persona voice profile (`speed` = base).
   * @param affect Current affect.
   * @returns Speed for this reply.
   */
  speed(voice: VoiceProfile, affect: AffectState): number {
    const shifted = voice.speed + SPEED_SHIFT[voicedLabel(affect)] * voicedIntensity(affect.intensity);
    return Math.round(Math.min(MAX_SPEED, Math.max(MIN_SPEED, shifted)) * 100) / 100;
  },
};
