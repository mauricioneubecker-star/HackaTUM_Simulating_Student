/**
 * VoiceStyler (T-CM3 S1.2): affect to OpenAI TTS `instructions`. Deterministic, at most 400 characters,
 * no origin, no accent beyond the persona's "no accent" base line.
 */
import type { AffectState, EmotionLabel, EmotionTag, VoiceProfile, VoiceStyler } from "@vip/shared";

/** Hard length cap of the instruction text. */
export const MAX_INSTRUCTION_CHARS = 400;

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

/** Tone line per label and band. */
export const TONE: Readonly<Record<EmotionLabel, Record<Band, string>>> = {
  calm: {
    low: "Sound relaxed and even.",
    mid: "Sound calm and steady.",
    high: "Sound very calm, almost flat.",
  },
  anxious: {
    low: "Sound slightly worried.",
    mid: "Sound clearly worried, a little tense.",
    high: "Sound very anxious, breathy and unsteady.",
  },
  irritated: {
    low: "Sound a little annoyed.",
    mid: "Sound visibly irritated, clipped.",
    high: "Sound openly angry and curt.",
  },
  sad: {
    low: "Sound a bit low.",
    mid: "Sound sad and subdued.",
    high: "Sound heavy-hearted, close to tears.",
  },
  in_pain: {
    low: "Sound slightly uncomfortable.",
    mid: "Sound pained, with short strained breaths.",
    high: "Sound in considerable pain, strained and halting.",
  },
  embarrassed: {
    low: "Sound a little sheepish.",
    mid: "Sound embarrassed, hesitant, quieter.",
    high: "Sound deeply ashamed, mumbling and halting.",
  },
  relieved: {
    low: "Sound a touch lighter.",
    mid: "Sound relieved, easing up.",
    high: "Sound very relieved, exhaling.",
  },
  guarded: {
    low: "Sound a little reserved.",
    mid: "Sound guarded and wary.",
    high: "Sound closed off and distrustful.",
  },
};

/** Pacing line per label and band (short pauses etc.). */
const PACE: Readonly<Record<EmotionLabel, Record<Band, string>>> = {
  calm: { low: "Even pace.", mid: "Even pace.", high: "Slow, even pace." },
  anxious: { low: "Slightly quick.", mid: "Quick, with small pauses.", high: "Rushed, with shaky pauses." },
  irritated: { low: "Brisk.", mid: "Brisk, short sentences.", high: "Sharp and fast." },
  sad: { low: "Slightly slow.", mid: "Slow, soft.", high: "Very slow, soft, long pauses." },
  in_pain: { low: "Occasional pauses.", mid: "Short pauses to breathe.", high: "Frequent pauses to breathe." },
  embarrassed: { low: "Small hesitations.", mid: "Hesitant, trailing off.", high: "Halting, trailing off." },
  relieved: { low: "Natural pace.", mid: "Slightly slower, softer.", high: "Slow, soft, exhaling." },
  guarded: { low: "Measured.", mid: "Measured, minimal.", high: "Terse, minimal." },
};

/** Hint per emotion tag. */
const TAG_HINT: Readonly<Record<EmotionTag, string>> = {
  sighs: "a sigh",
  hesitates: "a hesitation",
  laughs: "a short laugh",
  laughs_nervously: "a nervous laugh",
  clears_throat: "clearing the throat",
  coughs: "a cough",
  winces: "a wince of pain",
  breath: "an audible breath",
  voice_shaky: "a shaky voice",
  pause: "a pause",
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

/** Builds TTS instructions from persona voice and current affect. */
export const voiceStyler: VoiceStyler = {
  /**
   * @param voice Persona voice profile.
   * @param affect Current affect.
   * @param tags Optional tags of the current sentence.
   * @returns At most 400 characters: base line, tone, pacing, optional tag hint.
   */
  instructions(voice: VoiceProfile, affect: AffectState, tags: EmotionTag[] = []): string {
    const band = bandOf(affect.intensity);
    // Review #2 (finding 2): never sound pained without any pain.
    const label: EmotionLabel = affect.label === "in_pain" && !(affect.pain > 0) ? "calm" : affect.label;
    const parts = [TONE[label][band], PACE[label][band]];
    const hints = [...new Set(tags)].map((t) => TAG_HINT[t]).filter(Boolean);
    if (hints.length) parts.push(`Include ${hints.join(" and ")}.`);
    const tail = parts.join(" ");
    const base = fit(voice.baseInstructions.trim(), MAX_INSTRUCTION_CHARS - tail.length - 1);
    return fit(`${base} ${tail}`.trim(), MAX_INSTRUCTION_CHARS);
  },
};
