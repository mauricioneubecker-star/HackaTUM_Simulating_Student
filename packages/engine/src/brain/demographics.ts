/**
 * #101: the persona's Nemotron-Personas-Germany demographics as one short English line for the brain prompt (life
 * context for social-history questions). The dataset values are German strings; they are mapped to English labels here
 * so no raw German value reaches the prompt. Each map is typed over its value set in `@vip/shared`, so a new dataset
 * value fails to compile until it has a label. Row uuid / source are never part of the line. Not used by the Speaker.
 */
import type {
  Bundesland, EducationLevel, EmploymentStatus, HouseholdType, HousingTenure, JobPosition, MaritalStatus, MigrationBackground,
  MvpPerson,
} from "@vip/shared";

/** `null` = the value says nothing and is left out of the line. */
type Label = string | null;

const MARITAL: Record<MaritalStatus, Label> = {
  Verheiratet: "married",
  Ledig: "single",
  Geschieden: "divorced",
  Verwitwet: "widowed",
  "Ohne Angabe": null,
  "Eingetragene Lebenspartnerschaften": "in a registered partnership",
  "Eingetragene Lebenspartnerschaft aufgehoben": "registered partnership dissolved",
  "Eingetr. Lebenspartner/-in verstorben": "registered partner deceased",
};

const HOUSEHOLD: Record<HouseholdType, Label> = {
  "Paare mit Kind(ern)": "couple with children at home",
  "Paare ohne Kind(er)": "couple without children at home",
  "Einpersonenhaushalte (Singlehaushalte)": "lives alone",
  "Alleinerziehende Elternteile": "single parent",
  "Mehrpersonenhaushalte ohne Kernfamilie": "shared household",
};

const TENURE: Record<HousingTenure, Label> = {
  "Von Eigentümer/-in bewohnt": "owns home",
  "Zu Wohnzwecken vermietet (auch mietfrei)": "rents home",
};

const EDUCATION: Record<EducationLevel, Label> = {
  "Lehre, Berufsausbildung im dualen System": "apprenticeship",
  "Ohne beruflichen Bildungsabschluss": "no vocational qualification",
  "Bachelor, Master, Diplom, Promotion": "university degree",
  Fachschulabschluss: "technical college diploma",
};

const EMPLOYMENT: Record<EmploymentStatus, Label> = {
  Erwerbstätig: "working",
  Ruhestand: "retired",
  "Sonstige Nichterwerbstätigkeit": "not working",
  Erwerbslos: "unemployed",
  "In Ausbildung": "in training",
};

const JOB: Record<JobPosition, Label> = {
  "Angestellte/Arbeiter/-innen": "employee",
  "Nicht zutreffend": null,
  "Beamte/-innen": "civil servant",
  "Selbstständige mit Beschäftigten": "self-employed with staff",
  "Selbstständige ohne Beschäftigte": "self-employed, no staff",
  "Mithelfende Familienangehörige": "helps in the family business",
};

const MIGRATION: Record<MigrationBackground, Label> = {
  "Ohne Einwanderungsgeschichte": null,
  "Mit Einwanderungsgeschichte": "migration background",
};

const REGION: Record<Bundesland, Label> = {
  "Nordrhein-Westfalen": "North Rhine-Westphalia",
  Bayern: "Bavaria",
  "Baden-Württemberg": "Baden-Württemberg",
  Niedersachsen: "Lower Saxony",
  Hessen: "Hesse",
  "Rheinland-Pfalz": "Rhineland-Palatinate",
  Sachsen: "Saxony",
  Berlin: "Berlin",
  "Schleswig-Holstein": "Schleswig-Holstein",
  Brandenburg: "Brandenburg",
  "Sachsen-Anhalt": "Saxony-Anhalt",
  Thüringen: "Thuringia",
  Hamburg: "Hamburg",
  "Mecklenburg-Vorpommern": "Mecklenburg-Western Pomerania",
  Saarland: "Saarland",
  Bremen: "Bremen",
};

/**
 * Map a dataset value through its label table.
 * @param table Label table of the column.
 * @param value The (possibly unset or unknown) value from the case file.
 * @returns The English label, or `undefined` if unset, unknown (never leak the raw string) or label-less.
 */
function label<K extends string>(table: Record<K, Label>, value: K | undefined): string | undefined {
  if (value === undefined) return undefined;
  return table[value] ?? undefined;
}

/**
 * The one-line English life-context summary of a person for the brain prompt.
 * @param person The persona's person block.
 * @returns E.g. `Life context: married, couple with children at home, owns home, technical college diploma, working, employee, Thuringia.`; `undefined` if no demographic field yields a label.
 */
export function demographicsLine(person: MvpPerson): string | undefined {
  const parts = [
    label(MARITAL, person.maritalStatus),
    label(HOUSEHOLD, person.householdType),
    label(TENURE, person.housingTenure),
    label(EDUCATION, person.education),
    label(EMPLOYMENT, person.employmentStatus),
    label(JOB, person.jobPosition),
    label(MIGRATION, person.migrationBackground),
    label(REGION, person.region),
  ].filter((p): p is string => p !== undefined);
  return parts.length ? `Life context: ${parts.join(", ")}.` : undefined;
}
