/**
 * PersonaProfileFactory (T-CM3 S1.1, brief §4.1). Pure: same case + persona gives the same profile.
 */
import { EMOTION_TAGS } from "@vip/shared";
import type { EmotionTag, MvpCaseFile, PersonaId, PersonaProfile, PersonaProfileFactory } from "@vip/shared";
import { deriveLabel } from "../affect/label.js";
import { oceanTraitLines } from "./ocean.js";
import { MAX_SENTENCES, POLICY_RULES, STYLE_PRESETS } from "./presets.js";

/**
 * Clamps a number.
 * @param x Value.
 * @param lo Lower bound.
 * @param hi Upper bound.
 * @returns Clamped value.
 */
function clamp(x: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, x));
}

/**
 * Person noun for the TTS base instructions.
 * @param sex Person sex.
 * @returns "man", "woman" or "person".
 */
function noun(sex: string): string {
  return sex === "male" ? "man" : sex === "female" ? "woman" : "person";
}

/**
 * Voice identity anchor (Mauricio's listen test 2026-11-28: Linda's marin voice sometimes turned male at strong moods;
 * per-sentence TTS synthesises each sentence on its own, so the identity has to be stated every time).
 * @param sex Persona sex.
 * @returns One sentence that pins the voice's gender and pitch range.
 */
function sameVoice(sex: string): string {
  const who = sex === "male" ? "man's" : sex === "female" ? "woman's" : "person's";
  return `Always the same adult ${who} voice with its natural pitch range, in every sentence.`;
}

/** Builds a PersonaProfile from a case persona. */
export const personaFactory: PersonaProfileFactory = {
  /**
   * @param caseFile The case.
   * @param personaId Persona id within the case.
   * @returns The profile.
   * @throws Error if the persona is not in the case.
   */
  build(caseFile: MvpCaseFile, personaId: PersonaId): PersonaProfile {
    const persona = caseFile.personas.find((p) => p.id === personaId);
    if (!persona) throw new Error(`Unknown personaId ${personaId} in case ${caseFile.caseId}`);
    const { behaviour, voice } = persona.personality;
    const preset = STYLE_PRESETS[behaviour.style];

    // Review #2 (finding 2): baseline pain only if the mood explicitly says pain or hurting.
    const painful = /pain|hurt/i.test(persona.mood);
    const guardedPolicy = behaviour.disclosurePolicy === "guarded" || behaviour.disclosurePolicy === "concealing";
    const dims = {
      anxiety: preset.baseline.anxiety,
      irritation: clamp(preset.baseline.irritation + (guardedPolicy ? 0.05 : 0), 0, 1),
      sadness: preset.baseline.sadness,
      pain: painful ? 0.4 : 0,
      embarrassment: 0,
    };
    const { label, intensity } = deriveLabel(dims, preset.expressiveness);

    // Decision 4: name, age, sex and style only; never origin, occupation or biography.
    const first = persona.person.name.trim().split(/\s+/)[0] ?? "the patient";
    const baseInstructions =
      `Speak as ${first}, a ${persona.person.age}-year-old ${noun(persona.person.sex)}, ` +
      `${preset.delivery}, plain everyday English, no accent. ${sameVoice(persona.person.sex)} ` +
      `${preset.voiceCharacter} ${preset.restingTone} ` +
      "Whatever the mood below, let it come through in this person's own way."; // #75: voice character first

    const tagSet = new Set<string>(EMOTION_TAGS);
    const allowedTags = voice.allowedTags.filter((t): t is EmotionTag => tagSet.has(t));

    const policyRule = POLICY_RULES[behaviour.disclosurePolicy];
    return {
      personaId,
      style: behaviour.style,
      baselineAffect: { ...dims, label, intensity },
      baselineRapport: behaviour.rapportStart,
      styleRules: [...preset.rules, ...(policyRule ? [policyRule] : []), ...oceanTraitLines(persona.personality.ocean)],
      maxSentences: MAX_SENTENCES[behaviour.verbosity] ?? 3,
      voice: {
        ttsVoice: voice.ttsVoiceId,
        baseInstructions,
        allowedTags,
        speed: clamp(preset.speed, 0.8, 1.2),
      },
      timing: { ...preset.timing },
    };
  },
};
