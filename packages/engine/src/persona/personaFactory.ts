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

/** A pain word in a persona mood ("pain", "painful", "hurts", …; not "painfully shy"). */
const PAIN_WORD = /\b(?:pains?|painful|hurts?|hurting)\b/i;
/** A negation before the pain word ("no pain", "not in pain", "without pain", "doesn't hurt", "denies any pain"). */
const PAIN_NEGATION = /\b(?:no|not|without|never|nor|denies|free\s+(?:of|from))\b|n['’]t\b/i;
/** A word that negates the pain word after it ("pain-free", "painless"). */
const PAIN_FREE = /\bpain[\s-]*free\b|\bpainless\b/i;
/** Clause breaks: a negation does not reach past these ("no fever and chest pain" is pain). */
const CLAUSE_BREAK = /[,;.!?]|\b(?:but|and|though|although|yet)\b/i;
/** How many words before the pain word a negation may stand ("doesn't really hurt much", "not in any pain"). */
const NEGATION_WINDOW_WORDS = 4;
/**
 * A cause before the pain word ends the negation's reach: "doesn't sleep because of pain" is pain. Not "of" alone:
 * "no sign of pain" stays negated.
 */
const CAUSE_BARRIER = /\b(?:because|due\s+to|owing\s+to)\b/gi;

/**
 * Whether a free-text persona mood says the patient is in pain (#167, D-CM65). Negation-aware: the mood is split into
 * clauses (CLAUSE_BREAK), and a clause counts only when it has a pain word with no negation in the
 * NEGATION_WINDOW_WORDS words before it and after the last CAUSE_BARRIER ("chest pain", "it hurts", "doesn't sleep
 * because of pain" → true; "no pain", "not in pain", "without pain", "doesn't hurt", "pain-free" → false). Stage 2 replaces this free-text check with a structured case field.
 * @param mood `persona.mood`.
 * @returns True when some clause states pain without negating it.
 */
export function moodSaysPain(mood: string): boolean {
  return mood.split(CLAUSE_BREAK).some((clause) => {
    const hit = PAIN_WORD.exec(clause);
    if (!hit || PAIN_FREE.test(clause)) return false;
    const head = clause.slice(0, hit.index);
    const cause = [...head.matchAll(CAUSE_BARRIER)].at(-1);
    const reach = cause ? head.slice(cause.index + cause[0].length) : head;
    const before = reach.trim().split(/\s+/).slice(-NEGATION_WINDOW_WORDS).join(" ");
    return !PAIN_NEGATION.test(before);
  });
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

    // Review #2 (finding 2): baseline pain only if the mood explicitly says pain or hurting; #167: "no pain" does not.
    const painful = moodSaysPain(persona.mood);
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
        baselineAffect: { ...dims }, // #166: relative voice rendering against the fixed baseline
      },
      timing: { ...preset.timing },
    };
  },
};
