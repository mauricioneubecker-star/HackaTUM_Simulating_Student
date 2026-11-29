/**
 * Still portraits of the personas' Anam avatars (public/personas/<personaId>.webp, 640 px square), shown in the picker
 * and, without a live avatar video, in the patient view. Generated personas have none (the SVG face is the fallback).
 */

/** Personas with a portrait file (keep in step with apps/web/public/personas and apps/agent anamAvatars.ts). */
export const PORTRAIT_PERSONAS: readonly string[] = [
  "P-downplayer",
  "P-worrier",
  "P-chatty",
  "P-withdrawn",
  "P-impatient",
  "P-distrustful",
  "P-overthinker",
  "P-pragmatic",
];

/**
 * @param personaId Persona id.
 * @returns The portrait URL (respects the Vite base), or null for an unknown or generated persona.
 */
export function personaPortrait(personaId: string | undefined | null): string | null {
  if (!personaId || !PORTRAIT_PERSONAS.includes(personaId)) return null;
  return `${import.meta.env.BASE_URL}personas/${personaId}.webp`;
}
