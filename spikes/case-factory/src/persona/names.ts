/**
 * Persona names drawn in code (#146, research 07 §2.2: names must not come from the LLM). Small hand-picked tables of
 * names that were common in Germany for the birth cohorts of the dataset's age range; they are plausible, not
 * statistically exact (sources for orientation: GfdS "Beliebteste Vornamen" by decade, Knud Bielefeld's Vornamenlexikon;
 * surnames: "Liste häufiger Familiennamen in Deutschland", Wikipedia / Namenskarten). The name depends only on sex and
 * birth cohort plus the seeded stream, never on other demographics (B2).
 */
import type { Rng } from "./prng.js";

/**
 * Version of the name tables; recorded in the lock (`promptVersions.names`). @2 (#163) adds the 1980, 1990 and 2000
 * cohorts (before, anyone born after 1979 got 1970s names); draws for people born before 1980 are unchanged.
 */
export const NAMES_VERSION = "names@2";

/** Reference year for converting age to birth year (the dataset ages were drawn in 2025). */
export const NAME_REFERENCE_YEAR = 2025;

/** First names by sex and birth-decade cohort (lower bound of the cohort; the last cohort not exceeded is used). */
const FIRST_NAMES: Record<"female" | "male", ReadonlyArray<{ from: number; names: readonly string[] }>> = {
  female: [
    { from: 0, names: ["Ursula", "Ingrid", "Helga", "Gisela", "Renate", "Christa", "Brigitte", "Erika", "Hannelore", "Inge"] },
    { from: 1950, names: ["Monika", "Petra", "Sabine", "Gabriele", "Karin", "Ute", "Angelika", "Birgit", "Susanne", "Heike"] },
    { from: 1960, names: ["Andrea", "Claudia", "Martina", "Sabine", "Anja", "Silke", "Katrin", "Birgit", "Susanne", "Kerstin"] },
    { from: 1970, names: ["Nicole", "Stefanie", "Sandra", "Tanja", "Jana", "Melanie", "Manuela", "Anja", "Daniela", "Nadine"] },
    { from: 1980, names: ["Julia", "Katharina", "Sarah", "Christina", "Anna", "Lisa", "Sabrina", "Jennifer", "Kathrin", "Nina"] },
    { from: 1990, names: ["Laura", "Lisa", "Julia", "Sarah", "Lena", "Vanessa", "Jessica", "Michelle", "Jana", "Katharina"] },
    { from: 2000, names: ["Lea", "Hannah", "Anna", "Leonie", "Lena", "Sophie", "Marie", "Lara", "Laura", "Emily"] },
  ],
  male: [
    { from: 0, names: ["Hans", "Günter", "Klaus", "Horst", "Werner", "Karl", "Heinz", "Walter", "Gerhard", "Dieter"] },
    { from: 1950, names: ["Peter", "Wolfgang", "Jürgen", "Manfred", "Dieter", "Uwe", "Bernd", "Klaus", "Rainer", "Gerd"] },
    { from: 1960, names: ["Thomas", "Michael", "Andreas", "Frank", "Stefan", "Uwe", "Jörg", "Ralf", "Detlef", "Holger"] },
    { from: 1970, names: ["Markus", "Thorsten", "Oliver", "Jens", "Sven", "Matthias", "Christian", "Dirk", "Torsten", "Marco"] },
    { from: 1980, names: ["Christian", "Sebastian", "Daniel", "Michael", "Tobias", "Florian", "Dennis", "Patrick", "Jan", "Stefan"] },
    { from: 1990, names: ["Lukas", "Jan", "Tim", "Niklas", "Philipp", "Kevin", "Alexander", "Maximilian", "Marcel", "Dominik"] },
    { from: 2000, names: ["Leon", "Lukas", "Jonas", "Finn", "Paul", "Luca", "Tim", "Felix", "Noah", "Elias"] },
  ],
};

/** Common German surnames (about 60; the old 20-entry list made every case look alike). */
export const SURNAMES: readonly string[] = [
  "Müller", "Schmidt", "Schneider", "Fischer", "Weber", "Meyer", "Wagner", "Becker", "Schulz", "Hoffmann",
  "Schäfer", "Koch", "Bauer", "Richter", "Klein", "Wolf", "Schröder", "Neumann", "Schwarz", "Zimmermann",
  "Braun", "Krüger", "Hofmann", "Hartmann", "Lange", "Schmitt", "Werner", "Schmitz", "Krause", "Meier",
  "Lehmann", "Schmid", "Schulze", "Maier", "Köhler", "Herrmann", "König", "Walter", "Mayer", "Huber",
  "Kaiser", "Fuchs", "Peters", "Lang", "Scholz", "Möller", "Weiß", "Jung", "Hahn", "Schubert",
  "Vogel", "Friedrich", "Keller", "Günther", "Frank", "Berger", "Winkler", "Roth", "Beck", "Lorenz",
];

/**
 * Draw a first name from the sex- and cohort-specific table.
 * @param rng Seeded stream (keyed on seed and row by the caller).
 * @param sex "female" or "male".
 * @param age Age in years (converted to a birth cohort with {@link NAME_REFERENCE_YEAR}).
 * @returns A first name.
 */
export function drawFirstName(rng: Rng, sex: "female" | "male", age: number): string {
  const born = NAME_REFERENCE_YEAR - age;
  const cohorts = FIRST_NAMES[sex];
  const cohort = [...cohorts].reverse().find((c) => born >= c.from) ?? cohorts[0]!;
  return rng.pick(cohort.names);
}

/**
 * Draw a surname.
 * @param rng Seeded stream (keyed on seed and row by the caller).
 * @returns A surname from {@link SURNAMES}.
 */
export function drawSurname(rng: Rng): string {
  return rng.pick(SURNAMES);
}
