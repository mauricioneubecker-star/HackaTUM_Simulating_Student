/**
 * Reaction-first thinking sounds (#85, research 06 rec 3/4): right after the student finished, the patient makes a short
 * sound ("Hm.", "Oh—") in its own voice, so the ~2–3 s while the brain and speaker work are not dead air. The sounds
 * are synthesised once at session start with the persona's voice and cached as audio frames; playing one costs nothing
 * and starts at once. They are not part of the conversation (no chat item, no engine fact): pure delivery.
 * Kill switch: `REACTION_FILLERS=off`.
 *
 * Since #213 (D-CM101) which sound plays is chosen by `fillerChoice.ts` (topic / act of the student's final transcript,
 * the patient's mood, the end-of-turn wait, the case's lie-tell opt-in) instead of a random 45% gate; the sounds are
 * grouped by category (hesitant / thinking / quick / emotional) and synthesised in parallel at session start.
 *
 * Modes (#202, `REACTION_FILLERS=off|early|lead-in`; default: `lead-in` with the Anam avatar, else `early`):
 * - `early`: `PatientAgent.onUserTurnCompleted` says the clip at once; the reply (brain ~2 s + TTS) follows later, so
 *   the student hears "Hmm…", a gap, then the answer. Fine for audio only.
 * - `lead-in`: nothing is said early. In `ttsNode` (called once the first reply text exists) the real audio is raced
 *   against FILLER_LEAD_IN_GRACE_MS; if no real frame arrived, the clip's frames go first in the SAME audio stream and
 *   the real frames follow: one continuous speech "Hmm… <answer>" (no second utterance, so the avatar does not stop and
 *   restart). The filler then starts only when the reply text exists, not right after the student stops.
 */
import { ReadableStream } from "node:stream/web";
import type { tts as lkTts } from "@livekit/agents";
import type { AudioFrame } from "@livekit/rtc-node";
import { VOICE_ANCHOR } from "@vip/engine";

/** The kinds of thinking sound (#213, D-CM101); `fillerChoice.ts` picks one per turn. */
export const FILLER_CATEGORIES = ["hesitant", "thinking", "quick", "emotional"] as const;
/** One of {@link FILLER_CATEGORIES}. */
export type FillerCategory = (typeof FILLER_CATEGORIES)[number];
/** Sounds of one persona style by category (at least 4 each, D-CM105). Content-free: no medical words, no facts. */
export type FillerSet = Readonly<Record<FillerCategory, readonly string[]>>;

/**
 * Thinking sounds per persona style and category; each style keeps its character (anxious rushes in, stoic barely
 * grunts). hesitant = unwilling or embarrassed; thinking = working out an answer; quick = a short beat before an easy
 * answer; emotional = the patient is stirred.
 */
export const FILLER_PHRASES: Readonly<Record<string, FillerSet>> = {
  anxious: {
    hesitant: ["Well, um…", "Oh, um…", "Um, well…", "Oh… um, well…"],
    thinking: ["Hmm, let me think…", "Um…", "Hmm, let me see…", "Oh, um, let me think…"],
    quick: ["Oh, um…", "Um, so…", "Oh…", "Um, well…"],
    emotional: ["Oh dear…", "Oh gosh, um…", "Oh no, um…", "Oh, goodness…"],
  },
  stoic_minimiser: {
    hesitant: ["Uh…", "Well… hm.", "Hm… well.", "Uh… well."],
    thinking: ["Hmm, let's see.", "Hm.", "Hm… let me see.", "Mm, let's see."],
    quick: ["Mm.", "Hm.", "Uh…", "Mm… hm."],
    emotional: ["…Hm.", "Mm… well.", "Hm… well.", "…Mm."],
  },
  verbose: {
    hesitant: ["Oh, well…", "Well, you know…", "Oh, well, um…", "Ah, well…"],
    thinking: ["Hmm, let me think…", "Ooh, let me see…", "Hmm, now let me see…", "Ah, let me think…"],
    quick: ["Ah, now…", "Oh, now…", "Ah, well…", "Hmm, now…"],
    emotional: ["Oh, goodness…", "Oh my…", "Oh, my goodness…", "Oh, dear me…"],
  },
  impatient: {
    hesitant: ["Uh, look…", "Well…", "Ugh, well…", "Uh, well…"],
    thinking: ["Hm.", "Mm, let me think…", "Hm, let me see.", "Mm."],
    quick: ["Hm.", "Mm.", "Uh…", "Mm, well…"],
    emotional: ["Ugh, look…", "Honestly…", "Ugh…", "Oh, come on…"],
  },
  withdrawn: {
    hesitant: ["Um…", "Uh… um…", "Mm… um…", "Um, well…"],
    thinking: ["Hmm…", "Mm…", "Mm… let me think.", "Um… hmm."],
    quick: ["Mm.", "Well…", "Um…", "Mm… um."],
    emotional: ["Mm… um…", "Oh… um…", "…Mm.", "Um… oh…"],
  },
  distrustful: {
    hesitant: ["Well…", "Hm… well.", "Uh…", "Mm… well…"],
    thinking: ["Mm, let me think.", "Hm.", "Hm… let me see.", "Mm… let's see."],
    quick: ["Uh…", "Hm.", "Mm.", "Mm… hm."],
    emotional: ["Hm. Look…", "Mm… look…", "Hm… well.", "Mm. Well…"],
  },
};
/** Fallback for a style without its own set. */
export const DEFAULT_FILLERS: FillerSet = {
  hesitant: ["Um…", "Well, um…", "Uh, well…", "Oh, um…"],
  thinking: ["Hmm…", "Let me think…", "Hmm, let me see…", "Um…"],
  quick: ["Mm.", "Um…", "Oh…", "Hm."],
  emotional: ["Oh…", "Oh, um…", "Oh dear…", "Oh, goodness…"],
};
/** Share of turns that get a sound when the transcript could not be classified (the old random gate, kept as fallback only). */
export const FILLER_RATE = 0.45;
/** A sound used in the last this-many turns with a sound is not picked again (when there is a choice). */
export const FILLER_NO_REPEAT = 3;
/** How many clips are synthesised at once at session start. */
export const FILLER_PREPARE_CONCURRENCY = 4;
/** Appended to the persona's base TTS instructions when the sounds are synthesised. */
export const FILLER_INSTRUCTIONS =
  "This is only a brief, quiet thinking sound before an answer, not a sentence: soft, natural, trailing off.";

/**
 * TTS instructions for the thinking sounds: the persona's base instructions, the filler style and the voice anchor
 * (the same one every reply sentence carries). Without the anchor a short, quiet sound could come out in a different
 * timbre than the replies (CM report: the voice changes inside one conversation).
 * @param base The persona's `VoiceProfile.baseInstructions`.
 * @returns The instructions for the filler synthesis.
 */
export function fillerInstructions(base: string): string {
  return `${base.trim()} ${FILLER_INSTRUCTIONS} ${VOICE_ANCHOR}`.trim();
}

/**
 * The sounds of a persona style.
 * @param style Persona behaviour style.
 * @returns Its set, or DEFAULT_FILLERS.
 */
export function fillerPhrases(style?: string): FillerSet {
  return (style && FILLER_PHRASES[style]) || DEFAULT_FILLERS;
}

/** How the thinking sound is played (see the header). */
export type FillerMode = "off" | "early" | "lead-in";
/** Lead-in mode: how long the real audio gets to arrive before the filler is put in front of it. */
export const FILLER_LEAD_IN_GRACE_MS = 150;

/**
 * Resolve the filler mode: `REACTION_FILLERS=early|lead-in` forces one, off/0/false disables, otherwise lead-in with
 * an avatar and early without.
 * @param env Process env.
 * @param avatarActive Whether the avatar joined.
 * @returns The mode.
 */
export function fillerMode(env: Record<string, string | undefined>, avatarActive: boolean): FillerMode {
  if (!fillersEnabled(env)) return "off";
  const v = env.REACTION_FILLERS?.trim().toLowerCase();
  if (v === "early" || v === "lead-in") return v;
  return avatarActive ? "lead-in" : "early";
}

/**
 * Whether thinking sounds are on (default on; `REACTION_FILLERS=off` or `0` turns them off).
 * @param env Process env.
 * @returns True unless switched off.
 */
export function fillersEnabled(env: Record<string, string | undefined>): boolean {
  const v = env.REACTION_FILLERS?.trim().toLowerCase();
  return v !== "off" && v !== "0" && v !== "false";
}

/** One cached sound. */
export interface FillerClip {
  /** Its text (goes to the transcript; also the phrase id in the turn log, fillers are content-free). */
  text: string;
  /** Its category. */
  category: FillerCategory;
  /** Its audio. */
  frames: readonly AudioFrame[];
}

/** Synthesises the sounds once and hands one out per turn. */
export class FillerBank {
  private readonly clips = new Map<string, AudioFrame[]>();
  private readonly recent: string[] = [];

  /**
   * @param set The persona's sounds by category.
   * @param opts `rate` (gate for `gated` choices, default FILLER_RATE), `random` (tests), `log`.
   */
  constructor(
    private readonly set: FillerSet,
    private readonly opts: { rate?: number; random?: () => number; log?: (line: string) => void } = {},
  ) {}

  /** Number of sounds ready to play. */
  get ready(): number {
    return this.clips.size;
  }

  /**
   * Whether the random fallback gate lets this turn through (only used when the transcript could not be classified).
   * @returns True on ~FILLER_RATE of calls.
   */
  passesGate(): boolean {
    return (this.opts.random ?? Math.random)() < (this.opts.rate ?? FILLER_RATE);
  }

  /**
   * Synthesise every distinct sound once, up to FILLER_PREPARE_CONCURRENCY at a time. A failed one is skipped
   * (logged); the bank then plays the others or none.
   * @param tts The persona's TTS (voice, base instructions + FILLER_INSTRUCTIONS).
   * @returns Resolves when all were tried.
   */
  async prepare(tts: lkTts.TTS): Promise<void> {
    const phrases = [...new Set(FILLER_CATEGORIES.flatMap((c) => this.set[c]))];
    let i = 0;
    const worker = async (): Promise<void> => {
      while (i < phrases.length) {
        const phrase = phrases[i++]!;
        try {
          const frames: AudioFrame[] = [];
          for await (const a of tts.synthesize(phrase)) frames.push(a.frame);
          if (frames.length) this.clips.set(phrase, frames);
        } catch (err) {
          this.opts.log?.(`filler "${phrase}" not synthesised: ${err instanceof Error ? err.message : String(err)}`);
        }
      }
    };
    await Promise.all(Array.from({ length: Math.min(FILLER_PREPARE_CONCURRENCY, phrases.length) }, worker));
  }

  /**
   * The sound for this turn in a category: one of its ready phrases, none of the last FILLER_NO_REPEAT sounds again
   * (as far as the category has other sounds ready), chosen at random among the rest.
   * @param category The category the choice rules picked.
   * @returns A clip, or undefined when no sound of that category is ready.
   */
  next(category: FillerCategory): FillerClip | undefined {
    const all = this.set[category].filter((p) => this.clips.has(p));
    if (all.length === 0) return undefined;
    const fresh = all.filter((p) => !this.recent.includes(p));
    const choices = fresh.length ? fresh : all.filter((p) => p !== this.recent.at(-1) || all.length === 1);
    const random = this.opts.random ?? Math.random;
    const text = choices[Math.min(choices.length - 1, Math.floor(random() * choices.length))]!;
    this.recent.push(text);
    if (this.recent.length > FILLER_NO_REPEAT) this.recent.shift();
    return { text, category, frames: this.clips.get(text)! };
  }
}

/**
 * A fresh stream over cached frames (one per playback; a stream can only be read once).
 * @param frames The clip's frames.
 * @returns A readable stream of the frames.
 */
export function framesStream(frames: readonly AudioFrame[]): ReadableStream<AudioFrame> {
  let i = 0;
  return new ReadableStream<AudioFrame>({
    pull(controller) {
      if (i < frames.length) controller.enqueue(frames[i++]!);
      else controller.close();
    },
  });
}
