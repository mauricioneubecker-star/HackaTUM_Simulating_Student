/**
 * The appearance selector (T-CM116, #220): one pure function from demographics (age, sex, coarse employment) plus a
 * seed to a look, a voice and a match quality. Disease, personality, name and `migrationBackground` are not inputs
 * (enforced by the `AppearanceDemographics` type and an invariance test). Deterministic: same input, same output.
 *
 * Scoring: hard filter on presentation (`intersex` has no androgynous look yet: seeded pick over all looks, never
 * coerced to male); cost = years the age lies outside the look's `apparentAge`, plus small soft costs (attire vs
 * employment, non-neutral expression, look already taken by another persona of the case); `good` <= 5 y,
 * `approximate` <= 12 y, else `fallback`; ties go to the lowest hash of seed and look id.
 * Skin tone is never derived from anything: the parametric fallback face uses a neutral constant.
 */
import { createHash } from "node:crypto";
import type { AppearanceDemographics, FaceLook, MatchQuality, MvpCaseFile, MvpPerson, PersonaId, PersonaLook, Sex } from "@vip/shared";
import { LOOK_CATALOGUE, lookById, type LookAttire, type LookEntry } from "./catalogue.js";
import { VOICES, voiceById, type VoiceEntry } from "./voices.js";

/** Largest age cost (years) still rated `good`. */
export const GOOD_MAX_YEARS = 5;
/** Largest age cost (years) still rated `approximate`; beyond it the result is a fallback. */
export const APPROXIMATE_MAX_YEARS = 12;
/** Soft cost of a look that does not fit the coarse employment. */
const ATTIRE_COST = 0.3;
/** Soft cost of a non-neutral expression (Director Notes cue range). */
const EXPRESSION_COST = 0.2;
/** Soft cost (years) of a look another persona of the same case already has. */
const TAKEN_COST = 3;

/** Options of the selector. */
export interface SelectOptions {
  /** Beyond the 12-year threshold: `fallback` (no look, parametric face; default, unconfirmed by CM) or `nearest`. */
  noMatch?: "fallback" | "nearest";
  /** Look ids already used by other personas of the case (soft penalty). */
  takenLooks?: readonly string[];
  /** Voice ids already used by other personas of the case (excluded while another voice fits). */
  takenVoices?: readonly string[];
}

/** What the selector returns. */
export interface AppearanceResult {
  /** What the browser may see (never provider ids). */
  look: PersonaLook;
  /** The catalogue entry (with provider ids, for the agent); null for a fallback. */
  entry: LookEntry | null;
  /** Voice for `ttsVoiceId`. */
  voiceId: string;
  /** Age cost plus soft costs of the chosen look (lower is better); NaN for a fallback. */
  score: number;
  /** Human-readable reasons (pin ignored, voice kept, threshold hit ...). */
  notes: string[];
}

/**
 * Deterministic tie-break key.
 * @param seed Seed string.
 * @param id Candidate id.
 * @returns A number in [0, 1).
 */
function draw(seed: string, id: string): number {
  return createHash("sha256").update(`${seed}\0${id}`).digest().readUInt32BE(0) / 0x1_0000_0000;
}

/**
 * Years `age` lies outside `[lo, hi]`.
 * @param age Age in years.
 * @param range Apparent age range.
 * @returns 0 inside the range.
 */
function ageCost(age: number, range: [number, number]): number {
  return age < range[0] ? range[0] - age : age > range[1] ? age - range[1] : 0;
}

/**
 * Pick the smallest-cost candidate; ties by seeded hash.
 * @param items Candidates with their cost.
 * @param seed Seed.
 * @returns The winner, or undefined without candidates.
 */
function pickBest<T extends { id: string }>(items: { item: T; cost: number }[], seed: string): { item: T; cost: number } | undefined {
  let best: { item: T; cost: number } | undefined;
  for (const c of items) {
    if (!best || c.cost < best.cost - 1e-9 || (Math.abs(c.cost - best.cost) <= 1e-9 && draw(seed, c.item.id) < draw(seed, best.item.id))) best = c;
  }
  return best;
}

/**
 * Attires that fit the coarse employment status.
 * @param d Demographics.
 * @returns The fitting attires, or undefined when nothing is known.
 */
function fittingAttire(d: AppearanceDemographics): LookAttire[] | undefined {
  if (d.employmentStatus === "Erwerbstätig") return ["work", "formal", "casual"];
  if (d.employmentStatus === "Ruhestand") return ["casual", "home"];
  return undefined;
}

/**
 * Parametric face for a fallback look. Hair tone and marks follow age, the rest is a seeded pick; skin tone is the
 * neutral constant 3 (never derived from anything).
 * @param d Demographics.
 * @param seed Seed.
 * @returns A face description for the SVG face.
 */
export function parametricFace(d: AppearanceDemographics, seed: string): FaceLook {
  const r = (k: string): number => draw(seed, `face:${k}`);
  const old = d.age >= 60;
  const male = d.sex === "male" || (d.sex === "intersex" && r("sex") < 0.5);
  const hair: FaceLook["hair"] = male ? (old ? (r("hair") < 0.5 ? "receding" : "bald") : "short") : r("hair") < 0.5 ? "medium" : "long";
  const tones: FaceLook["hairTone"][] = d.age < 40 ? ["dark", "brown", "blond"] : d.age < 60 ? ["dark", "brown", "grey"] : d.age < 75 ? ["grey"] : ["white"];
  return {
    hair,
    hairTone: tones[Math.floor(r("tone") * tones.length)]!,
    skinTone: 3,
    ageMarks: d.age < 35 ? 0 : d.age < 55 ? 1 : d.age < 70 ? 2 : 3,
    glasses: d.age >= 45 && r("glasses") < 0.3,
    facialHair: male && r("facial") < 0.25 ? "moustache" : "none",
    shirt: Math.floor(r("shirt") * 8),
  };
}

/**
 * Choose the voice: same presentation as the sex (intersex: any), closest apparent age, seeded tie-break; voices of
 * other personas of the case are skipped while another voice is left.
 * @param d Demographics.
 * @param seed Seed.
 * @param taken Voice ids already used in the case.
 * @returns The voice entry.
 */
function chooseVoice(d: AppearanceDemographics, seed: string, taken: readonly string[]): VoiceEntry {
  const sexOk = (v: VoiceEntry): boolean => d.sex === "intersex" || v.presentation === d.sex;
  let pool = VOICES.filter(sexOk);
  const free = pool.filter((v) => !taken.includes(v.id));
  if (free.length > 0) pool = free;
  return pickBest(pool.map((v) => ({ item: v, cost: ageCost(d.age, v.apparentAge) })), `${seed}\0voice`)!.item;
}

/**
 * Select a look and a voice for a person.
 * @param d Demographics (age, sex, coarse employment only).
 * @param seed Seed of the person (`appearanceSeed`).
 * @param opts Options (no-match policy, looks and voices already taken in the case).
 * @returns The look, catalogue entry, voice, score and notes.
 */
export function selectAppearance(d: AppearanceDemographics, seed: string, opts: SelectOptions = {}): AppearanceResult {
  const notes: string[] = [];
  const taken = opts.takenLooks ?? [];
  const voiceId = chooseVoice(d, seed, opts.takenVoices ?? []).id;
  const enabled = LOOK_CATALOGUE.filter((e) => e.enabled);
  let pool = enabled.filter((e) => (d.sex === "intersex" ? true : e.presentation === d.sex));
  if (d.sex === "intersex") {
    const andro = enabled.filter((e) => e.presentation === "androgynous");
    if (andro.length > 0) pool = andro;
    else notes.push("intersex: no androgynous look in the catalogue, seeded pick over all looks");
  }
  const fit = fittingAttire(d);
  const scored = Number.isFinite(d.age)
    ? pool.map((e) => {
        const years = ageCost(d.age, e.apparentAge);
        const soft = (fit && !fit.includes(e.attire) ? ATTIRE_COST : 0) + (e.expression === "neutral" ? 0 : EXPRESSION_COST) + (taken.includes(e.id) ? TAKEN_COST : 0);
        return { item: e, cost: years + soft, years };
      })
    : [];
  const best = pickBest(scored, seed) as ({ item: LookEntry; cost: number; years: number }) | undefined;
  const fallback = (why: string): AppearanceResult => {
    notes.push(why);
    return { look: { lookId: null, face: parametricFace(d, seed), quality: "fallback" }, entry: null, voiceId, score: Number.NaN, notes };
  };
  if (!best) return fallback("no catalogue look for this sex and age");
  const quality: MatchQuality = best.years <= GOOD_MAX_YEARS ? "good" : best.years <= APPROXIMATE_MAX_YEARS ? "approximate" : "fallback";
  if (quality === "fallback") {
    if ((opts.noMatch ?? "fallback") === "fallback") return fallback(`nearest look is ${best.years} y off (limit ${APPROXIMATE_MAX_YEARS}): parametric face, no live avatar`);
    notes.push(`nearest look is ${best.years} y off (limit ${APPROXIMATE_MAX_YEARS}): used anyway (noMatch "nearest")`);
  }
  const e = best.item;
  return {
    look: { lookId: e.id, portrait: e.portrait, face: e.face, quality: quality === "fallback" ? "approximate" : quality },
    entry: e,
    voiceId,
    score: best.cost,
    notes,
  };
}

/**
 * Seed of a person: the person, not the case, so the same patient keeps the same face across diseases. Uses the
 * dataset row id when there is one, else the demographics the selector reads anyway; never the name.
 * @param person The persona's person.
 * @returns Seed string.
 */
export function appearanceSeed(person: Pick<MvpPerson, "age" | "sex" | "employmentStatus" | "industry" | "occupation" | "personaSource">): string {
  if (person.personaSource?.rowId) return `row:${person.personaSource.rowId}`;
  return ["demo", person.age, person.sex, person.employmentStatus ?? "", person.industry ?? "", person.occupation ?? ""].join("|");
}

/**
 * Whether a voice may be kept for a person of this sex.
 * @param voiceId Voice id from the case file.
 * @param sex Sex of the person.
 * @returns The voice entry when it is in the table and fits the sex (intersex: any), else undefined.
 */
function keepableVoice(voiceId: string | undefined, sex: Sex): VoiceEntry | undefined {
  const v = voiceId ? voiceById(voiceId) : undefined;
  return v && (sex === "intersex" || v.presentation === sex) ? v : undefined;
}

/**
 * Resolve the look and voice of one persona of a case: honours a pin (`appearance.lookId`), else selects. Personas
 * before it in the case are resolved first so that two personas of one case get different looks and voices. A voice
 * already in the case file stays when it is in the voice table, fits the sex and no earlier persona of the case has
 * it, so authored cases keep their voice.
 * @param caseFile The case.
 * @param personaId Persona to resolve.
 * @param opts Selector options.
 * @returns Same shape as `selectAppearance`.
 * @throws Error for a persona id not in the case.
 */
export function resolveAppearance(caseFile: MvpCaseFile, personaId: PersonaId, opts: Omit<SelectOptions, "takenLooks" | "takenVoices"> = {}): AppearanceResult {
  const takenLooks: string[] = [];
  const takenVoices: string[] = [];
  for (const p of caseFile.personas) {
    const d: AppearanceDemographics = {
      age: p.person.age,
      sex: p.person.sex,
      ...(p.person.employmentStatus ? { employmentStatus: p.person.employmentStatus } : {}),
      ...(p.person.industry ? { industry: p.person.industry } : {}),
      ...(p.person.occupation ? { occupation: p.person.occupation } : {}),
    };
    const seed = appearanceSeed(p.person);
    const pinned = p.appearance?.lookId ? lookById(p.appearance.lookId) : undefined;
    const kept = keepableVoice(p.personality.voice.ttsVoiceId, p.person.sex);
    const picked = selectAppearance(d, seed, { ...opts, takenLooks, takenVoices });
    let result = picked;
    if (pinned) {
      const years = ageCost(d.age, pinned.apparentAge);
      result = {
        look: { lookId: pinned.id, portrait: pinned.portrait, face: pinned.face, quality: "pinned" },
        entry: pinned,
        voiceId: picked.voiceId,
        score: years,
        notes: years > APPROXIMATE_MAX_YEARS ? [`pinned look is ${years} y off the age`] : [],
      };
    } else if (p.appearance?.lookId) {
      picked.notes.push(`pinned look ${p.appearance.lookId} is not in the catalogue: selected instead`);
    }
    if (kept && !takenVoices.includes(kept.id)) {
      result = { ...result, voiceId: kept.id };
      if (kept.id !== picked.voiceId) result.notes = [...result.notes, `voice ${kept.id} kept from the case file`];
    }
    if (p.id === personaId) return result;
    if (result.look.lookId) takenLooks.push(result.look.lookId);
    takenVoices.push(result.voiceId);
  }
  throw new Error(`persona ${personaId} not in case ${caseFile.caseId}`);
}
