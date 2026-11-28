/** T-CM93 (#179): pertinent negatives asked in other words count on the score card. */
import { resolve } from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import type { MvpCaseFile } from "@vip/shared";
import { FileCaseRepository } from "../../src/index.js";
import { negativeAsked } from "../../src/debrief/negativeMatch.js";
import { pertinentNegativeTerms } from "../../src/director/pertinentNegatives.js";

const CASES_DIR = resolve(import.meta.dirname, "../../../../cases");

describe("negativeAsked (#179)", () => {
  it.each([
    ["no coughing up blood", "Have you coughed up any blood?"],
    ["no fresh red blood in the phlegm", "coughed up any actual blood"],
    ["no recent hospital stay", "or been in hospital before?"],
    ["no trouble drinking fluids", "Are you able to drink and eat normally?"],
    ["no night sweats or weight loss", "Any haemoptysis, weight loss, night sweats?"],
    ["no antibiotics in the last 3 months", "Any recent antibiotics, steroids, hospital admissions"],
    ["no calf pain", "unilateral leg swelling or calf pain"],
    ["no abdominal pain", "Any fever, cough, pain when you pass water, or tummy pain?"],
    ["no tingling in feet", "numbness or tingling in your feet"],
    ["no pain in jaw or neck", "like your arm, jaw or neck?"],
    ["no pain in jaw or neck", "jaw or back?"],
    ["no sweating or nausea with the pain", "breathlessness, sweating, nausea or dizziness"],
    ["no dizziness", "breathlessness, sweating, nausea or dizziness"],
    ["no weight loss", "Any weight change or cough?"],
    ["no pain on pressing the chest or on deep breath", "Does it hurt when I press on your chest?"],
    ["no trouble swallowing", "Any trouble swallowing?"],
    ["no difficulty swallowing", "Any trouble swallowing?"],
    ["no heat intolerance", "Do you feel too hot a lot?"],
    ["no heartburn or reflux", "Any stomach acid?"],
    ["no sweating or nausea with the pain", "Do you feel sick?"],
  ])("%s is asked by %j", (negative, text) => {
    expect(negativeAsked(negative, text)).toBe(true);
  });

  it.each([
    ["no trouble drinking fluids", "Do you drink alcohol?"],
    ["no pain in jaw or neck", "Where is the pain?"],
    ["no palpitations or racing heart", "Any fever?"],
    ["no pain on pressing the chest or on deep breath", "Do you have high blood pressure?"],
    ["no pain on pressing the chest or on deep breath", "Any chest pressure?"],
    ["no nausea", "Do you need a sick note?"],
    ["no nausea", "Any sick contacts at home?"],
    ["no heartburn or reflux", "Do you take folic acid or uric acid tablets?"],
    ["no trouble drinking fluids", "How much alcohol have you been drinking?"],
    ["no heat intolerance", "Is it hot at home?"],
    ["no weight loss", "What's your weight?"],
  ])("%s is not asked by %j", (negative, text) => {
    expect(negativeAsked(negative, text)).toBe(false);
  });

  describe("every negative of every shipped case", () => {
    let cases: MvpCaseFile[] = [];
    beforeAll(async () => {
      const repo = new FileCaseRepository(CASES_DIR);
      const got = await Promise.all(["angina-stable-001", "pneumonia-cap-001", "t2dm-newonset-001"].map((id) => repo.get(id)));
      cases = got.filter((c): c is MvpCaseFile => c !== undefined);
    });

    it("matches 'Any <term>?' for at least one of its parts", () => {
      expect(cases.length).toBeGreaterThan(0);
      for (const c of cases) {
        for (const n of c.medical.pertinentNegatives) {
          const terms = pertinentNegativeTerms([n]);
          expect(terms.some((t) => negativeAsked(n, `Any ${t}?`)), `${c.caseId}: ${n}`).toBe(true);
        }
      }
    });
  });
});
