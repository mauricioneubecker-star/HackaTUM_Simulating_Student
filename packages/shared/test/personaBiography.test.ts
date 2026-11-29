import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

/** Minimal persona shape needed for the biography-vs-dataset lint. */
interface LintPersona {
  id: string;
  person: { biography: string; occupation: string; employmentStatus: string; householdType: string };
  factOverrides?: Record<string, { lay?: string }>;
}
interface LintCase { caseId: string; personas: LintPersona[] }

const casesDir = join(import.meta.dirname, "../../../cases");
const cases = readdirSync(casesDir)
  .filter((name) => name.endsWith(".case.json"))
  .map((name) => JSON.parse(readFileSync(join(casesDir, name), "utf8")) as LintCase);

/**
 * Dataset occupation (Nemotron, German) -> English keyword the biography and F-work text must use (#T-CM64, #131).
 * Add a row when a new occupation enters a case; an unknown occupation fails the test on purpose.
 */
const OCCUPATION_KEYWORD: Record<string, RegExp> = {
  Warendisponent: /dispatcher/i,
  Kindergartenassistentin: /kindergarten/i,
  "Chef de partie": /chef de partie/i,
  Host: /host/i,
  // #200 migraine showcase case: no Nemotron row matched (dataset not available offline), occupation only.
  Projektmanagerin: /project manager/i,
  "Gesundheits- und Krankenpflegerin": /nurse/i,
};

describe.each(cases)("$caseId biography vs dataset demographics", (caseFile) => {
  it.each(caseFile.personas)("$id biography mentions its dataset occupation / status", (persona) => {
    const { biography, occupation, employmentStatus, householdType } = persona.person;
    if (employmentStatus === "Ruhestand") expect(biography).toMatch(/retired/i);
    else {
      const keyword = OCCUPATION_KEYWORD[occupation];
      if (!keyword) throw new Error(`no keyword for occupation "${occupation}"`);
      expect(biography).toMatch(keyword);
      const lay = persona.factOverrides?.["F-work"]?.lay;
      if (lay) expect(lay).toMatch(keyword);
    }
    if (householdType === "Alleinerziehende Elternteile") expect(biography).toMatch(/on (his|her) own|single parent/i);
  });
});
