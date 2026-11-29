/**
 * Public case summary for the case picker (T-CM2 S1.0b). Only what the browser may see: no facts, truth, rules,
 * conditions or biography (protocol.ts `CaseSummary`; `style` is tutor-only in the web app).
 */
import type { CaseSummary, MvpCaseFile } from "@vip/shared";
import { resolveAppearance } from "../appearance/select.js";

/**
 * Strip a case to its public summary.
 * @param c Validated case.
 * @returns Summary for `GET /api/cases`.
 */
export function toCaseSummary(c: MvpCaseFile): CaseSummary {
  return {
    caseId: c.caseId,
    setting: c.medical.scenario.setting,
    doorNote: c.medical.scenario.doorNote,
    review: c.review,
    personas: c.personas.map((p) => ({
      personaId: p.id,
      name: p.person.name,
      age: p.person.age,
      sex: p.person.sex,
      style: p.personality.behaviour.style,
      appearance: resolveAppearance(c, p.id).look, // #220: look only, never provider ids
    })),
  };
}
