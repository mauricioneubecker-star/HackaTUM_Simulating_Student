/**
 * Look catalogue (T-CM116, #220): the stock avatars we can show, each annotated by us (the Anam gallery has no sex or
 * age fields). Ids are neutral (`look-<f|m>-<decade>-<nn>`), never a persona or style name. The first eight entries are
 * the avatars that used to live in `apps/agent/src/avatar/anamAvatars.ts` (#93, #106, #131; Cara 4 stock avatars,
 * neutral-expression sources preferred, all support `cara-4.1-express`).
 *
 * The annotations are an agent draft (`reviewedBy: "unreviewed (agent draft)"`): presentation and age ranges follow the
 * old persona picks, `face` is a placeholder derived from age and sex, NOT read off the image, and skin tone is a
 * neutral constant everywhere (never derived from anything). A human has to review them before they count as reviewed.
 */
import type { FaceLook } from "@vip/shared";

/** Presentation of a look; the hard filter of the selector. */
export type LookPresentation = "male" | "female" | "androgynous";
/** What the person wears; compared softly with coarse employment. */
export type LookAttire = "casual" | "home" | "work" | "formal";
/** Facial expression of the source still (neutral preferred: Director Notes cue range). */
export type LookExpression = "neutral" | "slight_smile" | "smile";

/** One selectable look. */
export interface LookEntry {
  /** Neutral id, never a style or persona name. */
  id: string;
  presentation: LookPresentation;
  /** Apparent age range [min, max] in years (what the face looks like, not who it is cast as). */
  apparentAge: [number, number];
  attire: LookAttire;
  expression: LookExpression;
  /** Parametric description (also what the SVG fallback face shows for this look). */
  face: FaceLook;
  /** Portrait path under the web `public/` dir. Neutral served path `looks/<lookId>.webp` (copies of the legacy persona-named stills, which stay for the authored picker). */
  portrait: string;
  /** Per live-provider ids. Never sent to the browser. */
  providers: { anam?: { avatarId: string; name: string; models: string[] } };
  /** Who annotated it and how far it is checked. */
  provenance: { annotatedBy: string; reviewedBy: string; note?: string };
  /** False hides it from selection without deleting it. */
  enabled: boolean;
}

const UNREVIEWED = "unreviewed (agent draft)";
const MODELS = ["cara-4.1-express"];

/**
 * Build one catalogue entry with the shared provenance and model list.
 * @param e Entry without provenance, providers and enabled flag, plus the Anam avatar.
 * @returns The full entry.
 */
function entry(e: Omit<LookEntry, "providers" | "provenance" | "enabled"> & { anam: { avatarId: string; name: string }; note?: string }): LookEntry {
  const { anam, note, ...rest } = e;
  return {
    ...rest,
    providers: { anam: { ...anam, models: MODELS } },
    provenance: { annotatedBy: "agent (T-CM116)", reviewedBy: UNREVIEWED, ...(note ? { note } : {}) },
    enabled: true,
  };
}

/** The catalogue. Grow it from the Anam gallery with reviewed annotations (checkpoint G). */
export const LOOK_CATALOGUE: readonly LookEntry[] = [
  entry({
    id: "look-m-60s-01", presentation: "male", apparentAge: [55, 65], attire: "casual", expression: "neutral",
    face: { hair: "receding", hairTone: "grey", skinTone: 3, ageMarks: 2, glasses: false, facialHair: "none", shirt: 1 },
    portrait: "looks/look-m-60s-01.webp", anam: { avatarId: "a64dd018-7dff-4f86-a623-0230f71fffa6", name: "Harold" },
    note: "Plain shirt, neutral face. The stock set has no working-clothes men over 50.",
  }),
  entry({
    id: "look-f-60s-01", presentation: "female", apparentAge: [56, 66], attire: "casual", expression: "neutral",
    face: { hair: "medium", hairTone: "grey", skinTone: 3, ageMarks: 2, glasses: false, facialHair: "none", shirt: 2 },
    portrait: "looks/look-f-60s-01.webp", anam: { avatarId: "c98240cb-78df-4ddf-a042-000ffa1821e6", name: "Eleanor" },
    note: "Casual cardigan, age-matched (#131).",
  }),
  entry({
    id: "look-f-70s-01", presentation: "female", apparentAge: [66, 78], attire: "home", expression: "neutral",
    face: { hair: "medium", hairTone: "white", skinTone: 3, ageMarks: 3, glasses: false, facialHair: "none", shirt: 3 },
    portrait: "looks/look-f-70s-01.webp", anam: { avatarId: "f1135251-ff04-47c8-b4de-01dd2320513b", name: "Marie (home)" },
    note: "Home setting.",
  }),
  entry({
    id: "look-m-70s-01", presentation: "male", apparentAge: [68, 80], attire: "casual", expression: "neutral",
    face: { hair: "bald", hairTone: "white", skinTone: 3, ageMarks: 3, glasses: false, facialHair: "none", shirt: 0 },
    portrait: "looks/look-m-70s-01.webp", anam: { avatarId: "81b70170-2e80-4e4b-a6fb-e04ac110dc4b", name: "William (lean)" },
    note: "Oldest male stock avatar.",
  }),
  entry({
    id: "look-m-50s-01", presentation: "male", apparentAge: [47, 57], attire: "work", expression: "neutral",
    face: { hair: "short", hairTone: "grey", skinTone: 3, ageMarks: 1, glasses: false, facialHair: "none", shirt: 4 },
    portrait: "looks/look-m-50s-01.webp", anam: { avatarId: "19d18eb0-5346-4d50-a77f-26b3723ed79d", name: "Richard (table)" },
    note: "Front-of-house jacket, youngest-looking 50+ man.",
  }),
  entry({
    id: "look-f-50s-01", presentation: "female", apparentAge: [49, 59], attire: "work", expression: "slight_smile",
    face: { hair: "medium", hairTone: "brown", skinTone: 3, ageMarks: 1, glasses: false, facialHair: "none", shirt: 5 },
    portrait: "looks/look-f-50s-01.webp", anam: { avatarId: "7318f791-ef13-42d5-9d66-a33c50f1513b", name: "Susan" },
    note: "Dark work shirt; a slight smile.",
  }),
  entry({
    id: "look-f-30s-01", presentation: "female", apparentAge: [30, 38], attire: "formal", expression: "neutral",
    face: { hair: "long", hairTone: "brown", skinTone: 3, ageMarks: 0, glasses: false, facialHair: "none", shirt: 6 },
    portrait: "looks/look-f-30s-01.webp", anam: { avatarId: "ae2ea8c1-db28-47e3-b6ea-493e4ed3c554", name: "Layla (home)" },
    note: "Grey blazer, home setting.",
  }),
  entry({
    id: "look-f-20s-01", presentation: "female", apparentAge: [24, 31], attire: "casual", expression: "neutral",
    face: { hair: "long", hairTone: "blond", skinTone: 3, ageMarks: 0, glasses: false, facialHair: "none", shirt: 7 },
    portrait: "looks/look-f-20s-01.webp", anam: { avatarId: "bdaaedfa-00f2-417a-8239-8bb89adec682", name: "Astrid (desk)" },
    note: "Cream cardigan, desk setting.",
  }),
];

/**
 * Find a catalogue entry.
 * @param id Look id.
 * @returns The entry (also when disabled), or undefined.
 */
export function lookById(id: string): LookEntry | undefined {
  return LOOK_CATALOGUE.find((e) => e.id === id);
}
