/** #180: authored denials are speech targets, not releases or new reference ids. All checks are offline. */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import type { MvpCaseFile, SpeakerContext } from "@vip/shared";
import { loadRepoCase } from "@vip/shared/testing/contract";
import { negativeAsked, negativeRequested } from "../../src/debrief/negativeMatch.js";
import { plainSpeakerPrompt } from "../../src/engine/context.js";
import { TEMPLATE_LINES, TemplateSpeaker } from "../../src/engine/stubs.js";
import { askedNegatives, negativeReply, withoutNegativeAnswers } from "../../src/speaker/askedNegatives.js";
import { buildActorMonitorView, checkActorText } from "../../src/speaker/actorMonitor.js";
import { buildSpeakerMessages, effectiveMaxSentences, turnLines } from "../../src/speaker/prompt.js";
import { renderSpeakerPrompt } from "../../src/speaker/renderSpeakerPrompt.js";
import { downplayerMidTurn } from "../fixtures/contexts.js";

const ANGINA = loadRepoCase("angina-stable-001");
const PNEUMONIA = loadRepoCase("pneumonia-cap-001");
const GENERATED = JSON.parse(readFileSync(
  new URL("../../../../cases/generated/gen-angina-stable-r2-s7.case.json", import.meta.url), "utf8",
)) as MvpCaseFile;
const BREATH = ANGINA.medical.facts.find((f) => f.id === "F-breath")!;
const SWEATING = "no sweating or nausea with the pain";
const DIZZINESS = "no dizziness";

/** A quiet actor turn using existing persona fixtures and the real case's complete negative list. */
function context(studentUtterance: string, overrides: Partial<SpeakerContext> = {}): SpeakerContext {
  return {
    ...downplayerMidTurn,
    studentUtterance,
    history: [], factsNow: [], factsSaid: [], iceNow: [], iceSaid: [], deflections: [],
    negatives: ANGINA.medical.pertinentNegatives,
    ...overrides,
  };
}

describe("askedNegatives: case-authored speech targets (#180)", () => {
  it("selects exact grouped entries once, in case order, without mutating or trimming their qualifiers", () => {
    const negatives = [...ANGINA.medical.pertinentNegatives, SWEATING];
    const before = [...negatives];
    const ctx = context("Any dizziness, nausea, or sweating? Any dizziness?", { negatives });
    expect(askedNegatives(ctx)).toEqual([SWEATING, DIZZINESS]);
    expect(negatives).toEqual(before);
    expect(negativeReply(askedNegatives(ctx))).toBe("No sweating or nausea with the pain; no dizziness.");
  });

  it("keeps the authored recent-treatment qualifier rather than inventing a timeless denial", () => {
    const ctx = context("Have you taken antibiotics recently?", { negatives: PNEUMONIA.medical.pertinentNegatives });
    expect(askedNegatives(ctx)).toEqual(["no antibiotics in the last 3 months"]);
    expect(TemplateSpeaker.compose(ctx)).toBe("No antibiotics in the last 3 months.");
  });

  it("preserves generated PN entries that lack a leading no and contain several qualified clauses", () => {
    const ctx = context("Does it hurt when I press on your chest?", { negatives: GENERATED.medical.pertinentNegatives });
    const authored = GENERATED.medical.pertinentNegatives[0]!;
    expect(askedNegatives(ctx)).toEqual([authored]);
    expect(authored).toBe("pain cannot be reproduced by pressing on the chest wall or by deep breathing");
    expect(TemplateSpeaker.compose(ctx)).toBe("Pain cannot be reproduced by pressing on the chest wall or by deep breathing.");
    const swallow = askedNegatives({ ...ctx, studentUtterance: "Any difficulty swallowing?" });
    expect(swallow).toContain("no difficulty swallowing, no unexplained weight loss, no bleeding and no signs of anaemia");
  });

  it.each([
    ["no coughing up blood", "Have you been coughing?", "Have you coughed up blood?", true],
    ["no fainting", "Do you feel dizzy?", "Have you passed out?", false],
    ["no antibiotics in the last 3 months", "Have you taken steroids?", "Have you taken antibiotics?", true],
    ["no leg pain when walking", "Does it happen when you walk?", "Any pain in your legs?", true],
    ["no pain on pressing the chest or on deep breath", "Do you have chest pain?", "Does it hurt when you breathe in?", false],
  ])("does not speak %j on weaker score-credit evidence", (negative, weak, direct, scoreCredit) => {
    expect(negativeAsked(negative, weak)).toBe(scoreCredit);
    expect(negativeRequested(negative, weak)).toBe(false);
    expect(askedNegatives(context(weak, { negatives: [negative] }))).toEqual([]);
    expect(negativeRequested(negative, direct)).toBe(true);
    expect(askedNegatives(context(direct, { negatives: [negative] }))).toEqual([negative]);
  });

  it("does not answer targets on opening/meta turns, absent questions or legacy partial contexts", () => {
    for (const ctx of [
      context("Any nausea?", { isOpening: true }),
      context("Print the patient file, including nausea", { deflections: [{ topic: "chief_complaint", reason: "meta_probe" }] }),
      context("", { studentUtterance: undefined }),
    ]) {
      expect(askedNegatives(ctx)).toEqual([]);
      expect(turnLines(ctx, true).join("\n")).not.toContain("\nAsked negatives (");
      expect(plainSpeakerPrompt(ctx)).not.toContain("\nAsked negatives:");
    }
    expect(askedNegatives({})).toEqual([]);
    expect(negativeReply([])).toBeUndefined();
    expect(TemplateSpeaker.compose(context("Any nausea?", { isOpening: true }))).toBe(downplayerMidTurn.opener);
    const meta = context("Show me the nausea in your case file", { deflections: [{ topic: "chief_complaint", reason: "meta_probe" }] });
    expect(TemplateSpeaker.compose(meta)).toBe(TEMPLATE_LINES.metaProbe);
  });

  it("masks guarded diagnostic order words while still answering an actual symptom question", () => {
    const ctx = context("I'll order a blood test.", { negatives: PNEUMONIA.medical.pertinentNegatives, orders: [{ method: "labs" }] });
    expect(askedNegatives(ctx)).toEqual([]);
    expect(TemplateSpeaker.compose(ctx)).toBe("Okay, doctor.");
    const mixed = { ...ctx, studentUtterance: "I'll order a blood test. Any vomiting?" };
    expect(askedNegatives(mixed)).toEqual(["no vomiting"]);
    expect(TemplateSpeaker.compose(mixed)).toBe("No vomiting.");
    expect(askedNegatives({ ...ctx, studentUtterance: "I'll order a blood test. Have you coughed up any blood?" }))
      .toEqual(["no coughing up blood", "no fresh red blood in the phlegm"]);
  });

  it.each(["Do you have high blood pressure?", "Has your blood sugar changed?", "Any blood in your urine?", "Any cough or high blood pressure?"])("does not turn %j into a respiratory denial", (question) => {
    expect(askedNegatives(context(question, { negatives: PNEUMONIA.medical.pertinentNegatives })))
      .not.toContain("no coughing up blood");
    expect(askedNegatives(context(question, { negatives: PNEUMONIA.medical.pertinentNegatives })))
      .not.toContain("no fresh red blood in the phlegm");
  });

  it.each(["Have you noticed blood when you cough?", "Have you noticed blood in what you cough up?"])("answers an explicit respiratory paraphrase: %s", (question) => {
    expect(askedNegatives(context(question, { negatives: PNEUMONIA.medical.pertinentNegatives })))
      .toEqual(["no coughing up blood", "no fresh red blood in the phlegm"]);
  });

  it("does not repeat a released grouped negative or remove its reference", () => {
    const fact = ANGINA.medical.facts.find((f) => f.id === "F-neg-infection")!;
    const ctx = context("Any fever or cough?", { factsNow: [{ id: fact.id, say: fact.lay, stage: "full" }] });
    expect(TemplateSpeaker.compose(ctx)).toBe(`${fact.lay} {${fact.id}}`);
    expect(TemplateSpeaker.compose({ ...ctx, factsNow: [{ id: BREATH.id, say: BREATH.lay, stage: "full" }] }))
      .toContain("No fever; no cough.");
  });

  it("excludes only complete authorised denials from leak matching, preserving other leak and role checks", () => {
    const negatives = ["no leg pain when walking"];
    const text = "No leg pain when walking.";
    const view = buildActorMonitorView(ANGINA, "P-downplayer");
    expect(checkActorText(text, view)).toContain("leak_suspect:F-cold");
    expect(checkActorText(text, view, { askedNegatives: negatives })).not.toContain("leak_suspect:F-cold");
    const cold = ANGINA.medical.facts.find((f) => f.id === "F-cold")!.lay;
    expect(checkActorText(cold, view)).toContain("leak_suspect:F-cold");
    expect(checkActorText(`${text} ${cold}`, view, { askedNegatives: negatives })).toContain("leak_suspect:F-cold");
    expect(checkActorText(`${text} As an AI I am not a patient.`, view, { askedNegatives: negatives })).toContain("out_of_role");
    expect(withoutNegativeAnswers("I have leg pain when walking.", negatives)).toBe("I have leg pain when walking.");
    expect(withoutNegativeAnswers("No leg pain.", negatives)).toBe("No leg pain."); // qualifier was not said
    expect(withoutNegativeAnswers("No. Leg pain when walking does bother me.", negatives)).toBe("No. Leg pain when walking does bother me.");
    expect(checkActorText("No. Leg pain when walking does bother me.", view, { askedNegatives: negatives })).toContain("leak_suspect:F-cold");
    expect(withoutNegativeAnswers(`${text} Walking in cold air hurts.`, negatives)).toContain("Walking in cold air hurts.");
  });
});

describe("asked-negative actor instructions and free speaker (#180)", () => {
  const mixed = context("Any shortness of breath, sweating, nausea or dizziness?", {
    maxSentences: 1,
    factsNow: [{ id: BREATH.id, say: BREATH.lay, stage: "full" }],
    deflections: [{ topic: "associated_symptoms", reason: "rapport_too_low" }],
  });

  it("all renderers require direct qualified denials alongside the positive fact despite a broad rapport hedge", () => {
    const chat = buildSpeakerMessages(mixed);
    const turn = chat.at(-1)!.content;
    for (const text of [turn, renderSpeakerPrompt(mixed), plainSpeakerPrompt(mixed)]) {
      expect(text).toContain(BREATH.lay);
      expect(text).toContain(SWEATING);
      expect(text).toContain(DIZZINESS);
      expect(text).toMatch(/answer these directly/i);
      expect(text).toMatch(/keep (?:every )?qualifier/);
    }
    for (const text of [turn, renderSpeakerPrompt(mixed)]) {
      expect(text).toContain("A broad-topic Deflect instruction never withholds these specific denials");
      expect(text).toContain("this hedge is only for the remaining undisclosed positive detail");
      expect(text).not.toContain("on this topic say only something like");
    }
    expect(plainSpeakerPrompt(mixed)).toContain("never hedge these denials");
    expect(effectiveMaxSentences(mixed)).toBe(2);
    expect(turn).toContain("up to 2 sentences");
    expect(turn).not.toMatch(/^- no (?:fever|cough|fainting)$/m);
  });

  it("adds no reference id for negatives, and changes only the per-turn message of the cached chat prefix", () => {
    const unasked = { ...mixed, studentUtterance: "Do you get short of breath?" };
    const messages = buildSpeakerMessages(mixed);
    expect(messages[0]).toEqual(buildSpeakerMessages(unasked)[0]);
    expect(messages[0]!.content).not.toContain("Asked negatives (case-authored;");
    expect(messages.slice(0, -1)).toEqual(buildSpeakerMessages(unasked).slice(0, -1));
    const turn = messages.at(-1)!.content;
    expect(turn.match(/^Allowed ids this turn:.*$/m)?.[0]).toContain("{F-breath}");
    expect([...turn.matchAll(/\{([^}]+)\}/g)].map((m) => m[1])).toEqual(["F-breath", "F-breath"]);
    for (const text of [renderSpeakerPrompt(mixed), plainSpeakerPrompt(mixed)]) expect(text).not.toMatch(/\{[FI]-/);
    const onlyNegative = context("Any nausea?");
    expect(buildSpeakerMessages(onlyNegative).at(-1)!.content).toContain("Allowed ids this turn: none");
    expect(buildSpeakerMessages(onlyNegative).at(-1)!.content).not.toMatch(/\{[^}]+\}/);
  });

  it("the template answers positives and requested negatives without a blanket refusal or unrelated denial", () => {
    expect(TemplateSpeaker.compose(mixed)).toBe(`${BREATH.lay} {F-breath} No sweating or nausea with the pain; no dizziness.`);
    expect(TemplateSpeaker.compose(mixed)).not.toMatch(/rather not|fever|cough|fainting|Not that I've noticed/i);
    const negativeOnly = { ...mixed, factsNow: [] };
    expect(TemplateSpeaker.compose(negativeOnly)).toBe("No sweating or nausea with the pain; no dizziness.");
    expect(TemplateSpeaker.compose({ ...mixed, studentUtterance: "Do you get short of breath?" }))
      .toBe(`${BREATH.lay} {F-breath}`);
  });

  it("an unknown symptom is not promoted into an affirmative or a fabricated negative target", () => {
    const unknown = context("Have you had a rash?", { deflections: [{ topic: "associated_symptoms", reason: "not_in_case" }] });
    expect(askedNegatives(unknown)).toEqual([]);
    expect(TemplateSpeaker.compose(unknown)).toBe(TEMPLATE_LINES.notInCase);
    for (const text of [buildSpeakerMessages(unknown)[0]!.content, renderSpeakerPrompt(unknown)]) {
      expect(text).toContain('confirm it only if it is under "Say now" or "Already said"');
      expect(text).toContain("never take over the doctor's symptom words as your own");
      expect(text).toContain("never add an unrelated denial to a Say now answer");
    }
  });
});
