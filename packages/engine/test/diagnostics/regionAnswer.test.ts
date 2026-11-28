/**
 * #135 (T-LM9), step A2: `regionAnswer` reads a bare body part, the answer to the patient's "of what?".
 */
import { describe, expect, it } from "vitest";
import { IMAGING_REGIONS } from "@vip/shared";
import { regionAnswer } from "../../src/diagnostics/regionAnswer.js";

describe("regionAnswer", () => {
  it.each([
    ["The chest.", "chest"],
    ["chest", "chest"],
    ["Of your chest.", "chest"],
    ["Your lungs, please.", "chest"],
    ["My knee.", "knee"],
    ["The left knee", "knee"],
    ["Both knees.", "knee"],
    ["It's the head.", "head"],
    ["The right hand.", "hand"],
    ["Your wrist", "hand"],
    ["Lower back.", "lumbar_spine"],
    ["The lumbar spine.", "lumbar_spine"],
  ])("%s → %s", (text, region) => {
    expect(regionAnswer(text)).toBe(region);
    expect(IMAGING_REGIONS).toContain(region);
  });

  it.each([
    ["a question about the body part", "Does your chest hurt?"],
    ["a sentence that happens to name one", "Tell me more about the pain in your chest."],
    ["two regions", "The chest and the knee."],
    ["two regions, fillers only", "The chest, the knee."],
    ["a body part we have no region for", "Your shoulder."],
    ["no body part", "Okay."],
    ["nothing", ""],
    ["more words than an answer has", "the the the the the the chest"],
  ])("undefined for %s", (_name, text) => {
    expect(regionAnswer(text)).toBeUndefined();
  });
});
