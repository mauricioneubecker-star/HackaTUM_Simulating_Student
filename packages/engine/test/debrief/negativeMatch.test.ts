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

/** D-CM104 F7 (#214): natural paraphrases of the migraine red flags credit, and known false hits do not. */
describe("negativeAsked paraphrases and false hits (#214)", () => {
  const WAKE = "no new kind of headache waking her from sleep";
  const COUGH = "not worse on coughing, sneezing or straining";
  it.each([
    ["no sudden worst-ever headache", "Is this the worst headache of your life?"],
    ["no sudden worst-ever headache", "Did it come on suddenly, like a thunderclap?"],
    ["no weakness, numbness or trouble speaking", "Any slurred speech?"],
    ["no weakness, numbness or trouble speaking", "Have you felt numb anywhere?"],
    ["no weakness, numbness or trouble speaking", "Any weakness in your arms or legs?"],
    ["no head injury", "Did you hit your head recently?"],
    ["no head injury", "Any recent falls or knocks to the head?"],
    [WAKE, "Does it wake you up at night?"],
    [WAKE, "Is it a different kind of headache from your usual ones?"],
    ["no flickering lights or zigzag lines before or during the headache", "Do you see flashing lights before it starts?"],
    ["no flickering lights or zigzag lines before or during the headache", "Any visual disturbance or aura?"],
    ["no fainting or seizures", "Any fits or seizures?"],
    ["no fainting or seizures", "Have you passed out?"],
    ["no neck stiffness", "Is your neck stiff?"],
    [COUGH, "Is it worse when you cough or sneeze?"],
    [COUGH, "Does straining make it worse?"],
    ["not worse on lying down or standing up", "Does it change when you lie down or stand up?"],
    ["no loss of vision or double vision", "Any blurred or double vision?"],
    ["no red or watery eye, runny nose or drooping eyelid with the pain", "Is your eye red or watering, or is your nose runny?"],
    ["not pregnant", "Could you be pregnant?"],
    ["no confusion or change in personality", "Have you noticed any change in your personality?"],
  ])("%s is asked by %j", (negative, text) => {
    expect(negativeAsked(negative, text)).toBe(true);
  });

  it.each([
    [COUGH, "Do you have a cough?"],
    ["no fainting or seizures", "Do you feel dizzy?"],
    ["no fainting", "Any dizziness or light-headedness?"],
    ["no neck stiffness", "Do you have any neck pain?"],
    ["no sudden worst-ever headache", "How bad is the pain?"],
    ["no head injury", "Where is the headache?"],
  ])("%s is NOT asked by %j", (negative, text) => {
    expect(negativeAsked(negative, text)).toBe(false);
  });
});
