/**
 * Appearance contract (T-CM116, #220; CONTRACTS §1, §2, §4): what the web and the agent may know about how a patient
 * looks. The catalogue and the selector live in `packages/engine/src/appearance/`. Inputs are demographics only; disease,
 * personality, name and `migrationBackground` are deliberately not part of `AppearanceDemographics`.
 */
import type { EmploymentStatus, Industry, Sex } from "./case.js";

/** The only person features that may influence the look. */
export interface AppearanceDemographics {
  age: number;
  sex: Sex;
  employmentStatus?: EmploymentStatus;
  industry?: Industry;
  occupation?: string;
}

/** Parameters of the parametric SVG face (also the annotation of a catalogue entry). */
export interface FaceLook {
  hair: "short" | "medium" | "long" | "receding" | "bald";
  hairTone: "dark" | "brown" | "blond" | "grey" | "white";
  skinTone: 1 | 2 | 3 | 4 | 5;
  ageMarks: 0 | 1 | 2 | 3;
  glasses: boolean;
  facialHair: "none" | "moustache" | "beard";
  shirt: number;
}

/** How well the chosen look fits the person: `pinned` = set in the case file; `fallback` = no catalogue entry fits. */
export type MatchQuality = "pinned" | "good" | "approximate" | "fallback";

/** One patient's look as the browser sees it (never provider ids). `lookId` null = no catalogue entry (`fallback`). */
export interface PersonaLook {
  lookId: string | null;
  portrait?: string;
  face: FaceLook;
  quality: MatchQuality;
}
