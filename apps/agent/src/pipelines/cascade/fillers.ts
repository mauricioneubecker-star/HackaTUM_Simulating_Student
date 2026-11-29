/**
 * Reaction-first thinking sounds (#85, research 06 rec 3/4): right after the student finished, the patient makes a short
 * sound ("Hm.", "Oh—") in its own voice, so the ~2–3 s while the brain and speaker work are not dead air. The sounds
 * are synthesised once at session start with the persona's voice and cached as audio frames; playing one costs nothing
 * and starts at once. They are not part of the conversation (no chat item, no engine fact): pure delivery.
 * Kill switch: `REACTION_FILLERS=off`.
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

/** Thinking sounds per persona style; each style keeps its character (anxious rushes in, stoic barely grunts). */
export const FILLER_PHRASES: Readonly<Record<string, readonly string[]>> = {
  anxious: ["Oh—", "Um…", "Oh, um…", "Oh gosh, um…", "Well, I— um…", "Hmm, let me think…", "Oh dear…"],
  stoic_minimiser: ["Mm.", "Hm.", "Well…", "Hmm, let's see.", "Uh…"],
  verbose: ["Oh, well…", "Ah, now…", "Hmm, let me think…", "Oh, now that you ask…", "Well, you know…", "Ooh, let me see…"],
  impatient: ["Hm.", "Right…", "Uh, look…", "Well…", "Mm, okay…"],
  withdrawn: ["Mm…", "Um…", "Hmm…", "I… um…", "Well…"],
  distrustful: ["Hm.", "Well…", "Hmm. Why…", "Uh…", "Mm, let me think."],
};
/** Fallback for a style without its own list. */
export const DEFAULT_FILLERS: readonly string[] = ["Hmm…", "Um…", "Well…", "Let me think…"];
/** Share of turns that get a sound (every turn would become a tic; Mauricio: "only now and then"). */
export const FILLER_RATE = 0.45;
/** A sound used in the last this-many turns with a sound is not picked again (when there is a choice). */
export const FILLER_NO_REPEAT = 3;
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
 * @returns Its phrases, or DEFAULT_FILLERS.
 */
export function fillerPhrases(style?: string): readonly string[] {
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
  /** Its text (goes to the transcript). */
  text: string;
  /** Its audio. */
  frames: readonly AudioFrame[];
}

/** Synthesises the sounds once and hands one out per turn. */
export class FillerBank {
  private readonly clips = new Map<string, AudioFrame[]>();
  private readonly recent: string[] = [];

  /**
   * @param phrases The persona's sounds.
   * @param opts `rate` (share of turns, default FILLER_RATE), `random` (tests), `log`.
   */
  constructor(
    private readonly phrases: readonly string[],
    private readonly opts: { rate?: number; random?: () => number; log?: (line: string) => void } = {},
  ) {}

  /** Number of sounds ready to play. */
  get ready(): number {
    return this.clips.size;
  }

  /**
   * Synthesise every sound once. A failed one is skipped (logged); the bank then plays the others or none.
   * @param tts The persona's TTS (voice, base instructions + FILLER_INSTRUCTIONS).
   * @returns Resolves when all were tried.
   */
  async prepare(tts: lkTts.TTS): Promise<void> {
    for (const phrase of this.phrases) {
      try {
        const frames: AudioFrame[] = [];
        for await (const a of tts.synthesize(phrase)) frames.push(a.frame);
        if (frames.length) this.clips.set(phrase, frames);
      } catch (err) {
        this.opts.log?.(`filler "${phrase}" not synthesised: ${err instanceof Error ? err.message : String(err)}`);
      }
    }
  }

  /**
   * The sound for this turn, if any: skipped on ~(1 - rate) of turns; none of the last FILLER_NO_REPEAT sounds again
   * (as far as the bank has other sounds ready).
   * @returns A clip or undefined.
   */
  next(): FillerClip | undefined {
    const random = this.opts.random ?? Math.random;
    if (this.clips.size === 0 || random() >= (this.opts.rate ?? FILLER_RATE)) return undefined;
    const all = [...this.clips.keys()];
    const fresh = all.filter((p) => !this.recent.includes(p));
    const choices = fresh.length ? fresh : all.filter((p) => p !== this.recent.at(-1) || all.length === 1);
    const text = choices[Math.min(choices.length - 1, Math.floor(random() * choices.length))]!;
    this.recent.push(text);
    if (this.recent.length > FILLER_NO_REPEAT) this.recent.shift();
    return { text, frames: this.clips.get(text)! };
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
