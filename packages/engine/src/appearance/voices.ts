/**
 * Voice table (T-CM116, #220): the OpenAI TTS voices this repo uses, annotated with the presentation and apparent age
 * they sound like. Agent draft, `reviewedBy: "unreviewed (agent draft)"`: someone has to listen and sign off (open
 * question in the issue). The selector writes the result to `personality.voice.ttsVoiceId`.
 */

/** Voice presentation (OpenAI has no official sex field; this is how the voice is cast). */
export type VoicePresentation = "male" | "female";

/** One voice. */
export interface VoiceEntry {
  /** OpenAI voice id as in `ttsVoiceId`. */
  id: string;
  presentation: VoicePresentation;
  /** Apparent age range [min, max] the voice suits. */
  apparentAge: [number, number];
  provenance: { reviewedBy: string; note?: string };
}

const UNREVIEWED = "unreviewed (agent draft)";

/** Voices already used by the authored cases and the case factory. */
export const VOICES: readonly VoiceEntry[] = [
  { id: "cedar", presentation: "male", apparentAge: [40, 70], provenance: { reviewedBy: UNREVIEWED, note: "Frank (angina); factory default for men." } },
  { id: "ash", presentation: "male", apparentAge: [35, 60], provenance: { reviewedBy: UNREVIEWED, note: "Tom (t2dm)." } },
  { id: "ballad", presentation: "male", apparentAge: [60, 85], provenance: { reviewedBy: UNREVIEWED, note: "Walter (pneumonia)." } },
  { id: "marin", presentation: "female", apparentAge: [40, 70], provenance: { reviewedBy: UNREVIEWED, note: "Linda (angina); factory default for women." } },
  { id: "shimmer", presentation: "female", apparentAge: [55, 80], provenance: { reviewedBy: UNREVIEWED, note: "Margaret (pneumonia)." } },
  { id: "sage", presentation: "female", apparentAge: [40, 65], provenance: { reviewedBy: UNREVIEWED, note: "Sabine (t2dm)." } },
  { id: "coral", presentation: "female", apparentAge: [20, 45], provenance: { reviewedBy: UNREVIEWED, note: "Nina (migraine)." } },
  { id: "nova", presentation: "female", apparentAge: [20, 40], provenance: { reviewedBy: UNREVIEWED, note: "Lea (migraine)." } },
];

/**
 * Find a voice.
 * @param id Voice id.
 * @returns The entry, or undefined for a voice outside the table.
 */
export function voiceById(id: string): VoiceEntry | undefined {
  return VOICES.find((v) => v.id === id);
}
