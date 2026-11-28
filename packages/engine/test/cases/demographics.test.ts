/**
 * #101: Nemotron-Personas-Germany demographics on `person`: schema (valid / invalid), brain prompt line and bias rules,
 * Speaker prompt bias rules (and no demographics there), case data grounded in the committed source rows.
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { loadRepoCase } from "@vip/shared/testing/contract";
import { validateCase } from "../../src/index.js";
import { demographicsLine } from "../../src/brain/demographics.js";
import { BRAIN_BIAS_RULES, buildBrainMessages } from "../../src/brain/prompt.js";
import { SPEAKER_BIAS_RULES, buildSpeakerMessages } from "../../src/speaker/prompt.js";
import { brainInput } from "../brain/fixtures.js";
import { downplayerMidTurn } from "../fixtures/contexts.js";

const REPO = resolve(import.meta.dirname, "../../../..");
const NAMES = ["angina-stable-001", "pneumonia-cap-001", "t2dm-newonset-001"];
/** Loose JSON view for mutating fixtures. */
type J = any; // eslint-disable-line @typescript-eslint/no-explicit-any

/**
 * Validate a copy of the angina case whose first person is mutated.
 * @param mutate Mutation of `personas[0].person`.
 * @returns Validation result.
 */
function withPerson(mutate: (p: J) => void) {
  const c = JSON.parse(JSON.stringify(loadRepoCase("angina-stable-001"))) as J;
  mutate(c.personas[0].person);
  return validateCase(c);
}

describe("demographics schema (#101)", () => {
  it("accepts the repo cases and cases without any demographic field", () => {
    expect(withPerson(() => {}).ok).toBe(true);
    expect(
      withPerson((p) => {
        for (const k of ["maritalStatus", "householdType", "education", "region", "personaSource", "occupation"]) delete p[k];
      }).ok,
    ).toBe(true);
  });

  it("rejects values outside the dataset value set and wrong types", () => {
    expect(withPerson((p) => (p.maritalStatus = "married")).ok).toBe(false);
    expect(withPerson((p) => (p.region = "Bavaria")).ok).toBe(false);
    expect(withPerson((p) => (p.employmentStatus = 3)).ok).toBe(false);
    expect(withPerson((p) => (p.occupation = 5)).ok).toBe(false);
    expect(withPerson((p) => (p.personaSource = { dataset: "x", rowId: "not-a-uuid", licence: "CC BY 4.0" })).ok).toBe(false);
    expect(withPerson((p) => (p.personaSource = { dataset: "x" })).ok).toBe(false);
  });
});

describe("demographics in the case data (#101)", () => {
  const source = JSON.parse(readFileSync(resolve(REPO, "cases/sources/nemotron-personas-germany.rows.json"), "utf8")) as {
    licence: string;
    rows: { persona: string; uuid: string; sex: string; age: number; marital_status: string; bundesland: string }[];
  };

  /**
   * Deliberate deviations from the raw dataset row, by CM's decision (#131): Walter (married to Margaret, Kreis Warendorf)
   * lives in Warendorf / NRW instead of the row's Heilbronn / Baden-Wuerttemberg. kreis and region only.
   */
  const DEVIATIONS: Record<string, { region: string }> = { "pneumonia-cap-001/P-withdrawn": { region: "Nordrhein-Westfalen" } };

  it("every persona is grounded in a committed source row with the same sex and age within 2", () => {
    for (const name of NAMES) {
      for (const persona of loadRepoCase(name).personas) {
        const row = source.rows.find((r) => r.persona === `${name}/${persona.id}`);
        expect(row, `${name}/${persona.id}`).toBeDefined();
        const person = persona.person as J;
        expect(person.personaSource).toEqual({ dataset: "nvidia/Nemotron-Personas-Germany", rowId: row!.uuid, licence: source.licence });
        expect(row!.sex).toBe(person.sex === "male" ? "Männlich" : "Weiblich");
        expect(Math.abs(row!.age - person.age)).toBeLessThanOrEqual(2);
        expect(person.maritalStatus).toBe(row!.marital_status);
        expect(person.region).toBe(DEVIATIONS[row!.persona]?.region ?? row!.bundesland);
      }
    }
  });
});

describe("brain prompt demographics line (#101)", () => {
  const ANGINA = loadRepoCase("angina-stable-001");
  const prefix = (c = ANGINA) => buildBrainMessages(brainInput(c, "P-downplayer"))[0]!.content;

  it("maps German dataset values to one short English line", () => {
    const line = demographicsLine(ANGINA.personas[0]!.person)!;
    expect(line).toBe("Life context: married, couple with children, owns home, technical college diploma, working, employee, North Rhine-Westphalia.");
    expect(prefix()).toContain(line);
  });

  it("is absent when no demographic field is set, and never leaks German raw values or the row id", () => {
    const bare = JSON.parse(JSON.stringify(ANGINA)) as J;
    const p = bare.personas[0].person;
    for (const k of Object.keys(p)) if (!["name", "age", "sex", "biography"].includes(k)) delete p[k];
    expect(demographicsLine(p)).toBeUndefined();
    expect(prefix(bare)).not.toContain("Life context:");
    const full = prefix();
    for (const raw of ["Verheiratet", "Paare mit Kind", "Nordrhein", "Fachschul", "Warendisponent", "Warendorf", "Deutschland"]) {
      expect(full).not.toContain(raw);
    }
    expect(full).not.toContain("55ef73fa");
  });

  it("skips unknown values instead of printing them", () => {
    expect(demographicsLine({ name: "x", age: 1, sex: "male", biography: "", maritalStatus: "Unbekannt" as never })).toBeUndefined();
  });

  it("carries the bias rules; the Speaker prompt carries its own and no demographics", () => {
    for (const r of BRAIN_BIAS_RULES) expect(prefix()).toContain(r);
    const speaker = buildSpeakerMessages(downplayerMidTurn)[0]!.content;
    for (const r of SPEAKER_BIAS_RULES) expect(speaker).toContain(r);
    expect(speaker).not.toContain("Life context:");
    expect(speaker).not.toContain("Verheiratet");
    expect([...BRAIN_BIAS_RULES, ...SPEAKER_BIAS_RULES].join(" ")).not.toMatch(/#\d+/);
  });
});
