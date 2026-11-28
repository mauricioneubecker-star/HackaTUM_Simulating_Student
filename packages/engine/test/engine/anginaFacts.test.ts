/**
 * #124 (angina): the split pain facts and the infection negatives, through the real engine with `defaultDeps()`
 * (RuleAnalyzer, rules policy, free TemplateSpeaker; no paid calls). Each question releases exactly its own fact.
 */
import { describe, expect, it } from "vitest";
import type { MvpCaseFile, PatientEngine, PatientReply, PersonaId } from "@vip/shared";
import { collectText, loadRepoCase } from "@vip/shared/testing/contract";
import { createEngineFactory } from "../../src/engine/factory.js";

const CASE: MvpCaseFile = loadRepoCase("angina-stable-001");

/**
 * A free engine with the default deps (DIRECTOR=rules, TemplateSpeaker).
 * @param personaId Persona.
 * @returns A fresh engine.
 */
function freeEngine(personaId: PersonaId): PatientEngine {
  return createEngineFactory({}).create({
    caseFile: CASE,
    personaId,
    llm: { stream: async function* () {} },
    config: { speaker: "template", speakerModel: "none", director: "rules" },
    sessionId: "angina-124",
  });
}

/**
 * Stream a reply to the end and commit it as fully heard.
 * @param e Engine.
 * @param r Reply.
 * @returns The clean reply text.
 */
async function hear(e: PatientEngine, r: PatientReply): Promise<string> {
  const text = await collectText(r);
  e.commit(r.replyId, { heardText: text, interrupted: false });
  return text;
}

/**
 * Open a Frank session and ask one question.
 * @param question The student's words.
 * @returns The released fact ids and the reply text.
 */
async function askFrank(question: string): Promise<{ ids: string[]; text: string }> {
  const e = freeEngine("P-downplayer");
  await hear(e, await e.open());
  const reply = await e.respond(question);
  const text = await hear(e, reply);
  return { ids: reply.plan.releases.map((r) => r.id), text };
}

describe("#124 angina: one question, one fact (Frank)", () => {
  it.each([
    ["How bad is it, out of ten?", "F-severity", /five out of ten/i],
    ["How long does one episode last?", "F-duration", /ten minutes at most/i],
    ["When did this start?", "F-onset", /four months|few months/i],
    ["Does anything make it better?", "F-relief", /stand still/i],
    ["Does it ever come on when you're resting, or at night?", "F-rest", /only when I'm moving/i],
  ] as const)("%s releases only %s", async (question, id, wording) => {
    const { ids, text } = await askFrank(question);
    expect(ids).toEqual([id]);
    expect(text).toMatch(wording);
  });

  it.each([
    ["How often does it happen?"],
    ["Is it getting worse?"],
    ["How long has this been going on?"],
  ] as const)("%s releases F-onset, not F-duration", async (question) => {
    const { ids } = await askFrank(question);
    expect(ids).toEqual(["F-onset"]);
  });

  it.each([
    ["Does the cold or weather affect it?"],
    ["Does the cold make it worse?"],
    ["Is it worse when it's cold outside?"],
    ["What does the weather do to it?"],
  ] as const)("%s releases only F-cold (D-CM71, #170)", async (question) => {
    const { ids, text } = await askFrank(question);
    expect(ids).toEqual(["F-cold"]);
    expect(text).toMatch(/cold/i);
  });

  it.each([["Nice weather today, isn't it?"], ["It's freezing out there, isn't it?"], ["Lovely frosty morning, isn't it?"]])(
    "%s is small talk: no fact is released (D-CM71)",
    async (q) => {
      expect((await askFrank(q)).ids).toEqual([]);
    },
  );

  it("'Did this start in winter?' is an onset question: F-onset only, not F-cold (D-CM71)", async () => {
    expect((await askFrank("Did this start in winter?")).ids).toEqual(["F-onset"]);
  });

  it("'Does anything help?' releases F-relief only", async () => {
    expect((await askFrank("Does anything help?")).ids).toEqual(["F-relief"]);
  });

  it("'at night' beside a trigger question is not a timing question (F-duration stays hidden)", async () => {
    const e = freeEngine("P-downplayer");
    await hear(e, await e.open());
    await hear(e, await e.respond("Does it ever come on when you're resting, or at night?"));
    expect(e.snapshot().facts["F-duration"]?.stage).toBe("hidden");
  });

  it("'Any fever or cough lately?' gets one flat no (F-neg-infection), never F-breath", async () => {
    const { ids, text } = await askFrank("Any fever or cough lately?");
    expect(ids).toEqual(["F-neg-infection"]);
    expect(text).toMatch(/no fever or cough/i);
    expect(text).not.toMatch(/breath|puff/i);
  });

  it("F-pain no longer carries the relief or the severity", async () => {
    const { ids, text } = await askFrank("What brings you in today?");
    expect(ids).toEqual(["F-pain"]);
    expect(text).not.toMatch(/stand still|out of ten/i);
  });
});

describe("#124 angina: the openers", () => {
  it("Frank's opener holds no headache and releases nothing; F-headache needs a question", async () => {
    const e = freeEngine("P-downplayer");
    const opener = await e.open();
    const text = await hear(e, opener);
    expect(opener.plan.releases).toEqual([]);
    expect(text).not.toMatch(/head/i);
    const reply = await e.respond("Have you been under a lot of stress lately?");
    expect(reply.plan.releases.map((r) => r.id)).toEqual(["F-headache"]);
  });

  it("Linda's opener still carries the headache", async () => {
    const e = freeEngine("P-worrier");
    const opener = await e.open();
    const text = await hear(e, opener);
    expect(opener.plan.releases.map((r) => r.id)).toEqual(["F-headache"]);
    expect(text).toMatch(/head/i);
  });
});

describe("angina-stable-001 history is stable (#138, D-CM60)", () => {
  /**
   * #138 regression: F-onset described crescendo angina ("6 weeks ago, more often lately"), which reads as
   * unstable angina. The history must be long-standing and unchanged: no new-onset or worsening wording.
   */
  it("F-onset truth and lay carry no new-onset or worsening wording", () => {
    const f = CASE.medical.facts.find((x) => x.id === "F-onset");
    expect(f).toBeDefined();
    const text = `${f!.truth} ${f!.lay}`;
    expect(text).not.toMatch(/weeks? ago|six weeks|6 weeks|more often|more frequent|worse|worsen|getting|increas|lately|couple of weeks/i);
    expect(text).toMatch(/month/i);
    expect(text).toMatch(/same|unchanged/i);
  });
});

describe("D-CM71 (#170): cold questions in cases without a cold fact get a plain non-answer", () => {
  it.each([
    ["pneumonia-cap-001", "P-chatty"],
    ["t2dm-newonset-001", "P-impatient"],
  ] as const)("%s: 'Is it worse when it's cold outside?' releases nothing and answers in role", async (caseId, personaId) => {
    const e = createEngineFactory({}).create({
      caseFile: loadRepoCase(caseId),
      personaId: personaId as PersonaId,
      llm: { stream: async function* () {} },
      config: { speaker: "template", speakerModel: "none", director: "rules" },
      sessionId: `cold-${caseId}`,
    });
    await hear(e, await e.open());
    const reply = await e.respond("Is it worse when it's cold outside?");
    const text = await hear(e, reply);
    expect(reply.plan.releases).toEqual([]);
    expect(text.trim().length).toBeGreaterThan(0);
    expect(text).not.toMatch(/\{F-/);
  });
});
