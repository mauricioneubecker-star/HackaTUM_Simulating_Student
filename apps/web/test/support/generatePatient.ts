/** Fixtures of the Generate patient tests (#219): a catalog and a draw answer shaped like the server's. */
import type { CaseFactoryBehaviour, CaseFactoryCatalogResponse, CaseFactoryDrawResponse, CaseFactoryOcean, CaseFactoryPresetInfo } from "@vip/shared";

const BEHAVIOUR: CaseFactoryBehaviour = { style: "neutral", verbosity: "average", disclosurePolicy: "open", rapportStart: 0.5 };
const OCEAN: CaseFactoryOcean = { O: 50, C: 50, E: 50, A: 50, N: 50 };

/**
 * One preset entry.
 * @param label Display name.
 * @param ocean Scores.
 * @returns The entry.
 */
const preset = (label: string, ocean: CaseFactoryOcean = OCEAN): CaseFactoryPresetInfo => ({ label, hint: "", behaviour: BEHAVIOUR, ocean });

export const CATALOG: CaseFactoryCatalogResponse = {
  diseases: [{ id: "angina-stable", label: "stable angina pectoris" }, { id: "pneumonia-cap", label: "community-acquired pneumonia" }],
  rowCount: 6,
  rowFacets: { ageMin: 52, ageMax: 73, sexes: ["female", "male"] },
  namedPersonas: [{ caseId: "angina-stable-001", personaId: "P-frank", name: "Frank Miller", age: 58, sex: "male", personality: { ocean: { O: 40, C: 60, E: 35, A: 55, N: 30 }, behaviour: BEHAVIOUR, salient: [] } }],
  presets: {
    neutral: preset("Neutral"),
    overanxious: preset("Overanxious", { O: 45, C: 55, E: 55, A: 55, N: 75 }),
    distrustful: preset("Distrustful"),
    stoic_minimiser: preset("Stoic minimiser"),
    chatty: preset("Chatty"),
    impatient: preset("Impatient"),
    withdrawn: preset("Withdrawn"),
  },
  options: { style: ["neutral"], verbosity: ["average"], disclosurePolicy: ["open"] },
  live: true,
  budget: { capUsd: 1, spentUsd: 0.2, remainingUsd: 0.8 },
  recent: [],
};

/**
 * A draw answer; replace fields per test.
 * @param over Replacements.
 * @returns The response.
 */
export function drawn(over: Partial<CaseFactoryDrawResponse> = {}): CaseFactoryDrawResponse {
  return {
    recipe: { seed: 7, disease: "angina-stable", person: { kind: "row", row: 3 }, personality: { kind: "drawn" }, code: "v1:angina-stable:7:r3:drawn" },
    person: { kind: "row", age: 73, sex: "male", occupation: "retired"},
    personality: { ocean: { O: 62, C: 48, E: 30, A: 75, N: 20 }, behaviour: BEHAVIOUR, salient: ["Rather reserved.", "Easygoing and cooperative."] },
    explain: { row: 3, accepted: true, enriched: false, constraints: [{ id: "C-age", status: "pass", message: "person is 73 (hard) → ok" }], text: "" },
    attempts: [],
    caseId: "gen-angina-stable-r3-s7",
    availability: "cached",
    appearance: { lookId: "look-m-70s-01", portrait: "looks/look-m-70s-01.webp", face: { hair: "bald", hairTone: "white", skinTone: 3, ageMarks: 3, glasses: false, facialHair: "none", shirt: 0 }, quality: "good" },
    ...over,
  };
}
