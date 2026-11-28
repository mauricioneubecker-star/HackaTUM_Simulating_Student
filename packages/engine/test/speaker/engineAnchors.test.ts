/**
 * #29: real engine/context/persona/affect mechanics, using the existing test analyzer/policy and TemplateSpeaker.
 * This is not live actor quality evidence or validation of the production disclosure policy/default wiring.
 */
import { describe, expect, it, vi } from "vitest";
import type { PatientReply, Speaker, SpeakerContext } from "@vip/shared";
import { collectText, loadRepoCase } from "@vip/shared/testing/contract";
import { defaultDeps } from "../../src/engine/deps.js";
import { createEngineFactory } from "../../src/engine/factory.js";
import { TemplateSpeaker } from "../../src/engine/stubs.js";
import { buildSpeakerMessages, personaReminderLines } from "../../src/speaker/prompt.js";
import { renderSpeakerPrompt } from "../../src/speaker/renderSpeakerPrompt.js";
import { fakeDirectorDeps, scriptedLlm } from "../engine/fakes.js";

const CASE = loadRepoCase("angina-stable-001");
const QUESTIONS = [
  "Do you smoke?",
  "How many a day?",
  "Do you drink alcohol?",
  "Really, how many?",
  "Does anything run in your family?",
  "What medication do you take?",
  "Does the pain spread?",
  "That sounds hard.",
  "Have you travelled abroad?",
  "Thank you, that's all.",
];

describe("engine-built persona anchors over ten student turns (test director, template speaker)", () => {
  it.each(CASE.personas)("$id keeps its own anchors through the closing turn", async (persona) => {
    const seen: SpeakerContext[] = [];
    const template = new TemplateSpeaker();
    const recording: Speaker = {
      stream(ctx, signal) {
        seen.push(structuredClone(ctx));
        return template.stream(ctx, signal);
      },
    };
    const llm = scriptedLlm([]);
    const stream = vi.spyOn(llm, "stream");
    const engine = createEngineFactory({
      ...fakeDirectorDeps,
      speakers: { ...defaultDeps().speakers, template: () => recording },
    }).create({
      caseFile: CASE,
      personaId: persona.id,
      llm,
      config: { director: "rules", speaker: "template", speakerModel: "none" },
      sessionId: `anchors-${persona.id}`,
    });
    const replies: string[] = [];

    /** Consume and explicitly commit each real engine reply before the next student turn. */
    async function hear(reply: PatientReply): Promise<void> {
      const text = await collectText(reply);
      expect((await reply.done).usage).toMatchObject({ inputTokens: 0, outputTokens: 0 });
      engine.commit(reply.replyId, { heardText: text, interrupted: false });
      replies.push(text);
    }

    await hear(await engine.open());
    for (const question of QUESTIONS) await hear(await engine.respond(question));

    expect(QUESTIONS).toHaveLength(10);
    expect(seen).toHaveLength(11); // opening plus ten student turns
    expect(engine.snapshot()).toMatchObject({ turn: 10, ended: true });
    expect(replies[0]).toContain(persona.opener);
    expect(replies.at(-1)).toContain(persona.endTriggers.find((trigger) => trigger.if === "closing")!.exitLine);
    expect(seen.at(-1)!.studentUtterance).toBe(QUESTIONS.at(-1));
    expect(seen.at(-1)!.history.length).toBeGreaterThan(0);
    expect(stream).not.toHaveBeenCalled();

    const examples = persona.personality.rules.examplePhrases!;
    const other = CASE.personas.find((candidate) => candidate.id !== persona.id)!;
    const prefix = buildSpeakerMessages(seen[0]!)[0]!;
    expect(prefix.content).toContain("at most once per conversation"); // #64: examples live in the system prompt
    expect(examples.length).toBeGreaterThan(0);
    expect(persona.innerMonologue).toBeTruthy();
    expect(prefix.role).toBe("system");
    for (const ctx of seen) {
      expect(ctx.personaId).toBe(persona.id);
      expect(ctx.person).toEqual(persona.person);
      expect(ctx.examplePhrases).toEqual(examples);
      expect(ctx.innerMonologue).toBe(persona.innerMonologue);
      const messages = buildSpeakerMessages(ctx);
      // #64: only "mention ..." do-lines drop after the first reply; the rest of the prefix is stable
      const mention = (l: string): boolean => /^\s*mention\b/i.test(l);
      const strip = (t: string): string => t.split("\n").filter((l) => !mention(l.replace(/^- /, ""))).join("\n");
      expect(strip(messages[0]!.content)).toBe(strip(prefix.content));
      const reminder = personaReminderLines(ctx).join("\n");
      expect(reminder).toContain(`Persona reminder: ${persona.person.name}.`);
      for (const rendered of [messages.at(-1)!.content, renderSpeakerPrompt(ctx)]) {
        expect(rendered.endsWith(reminder)).toBe(true);
        expect(rendered).toContain(persona.innerMonologue!);
        for (const anchor of [...other.personality.rules.examplePhrases!, other.innerMonologue!]) {
          expect(rendered).not.toContain(anchor);
        }
        // #140: learning objectives are post-session only, never in a Speaker prompt.
        for (const o of CASE.medical.scenario.learningObjectives ?? []) {
          expect(rendered).not.toContain(typeof o === "string" ? o : o.text);
          expect(messages[0]!.content).not.toContain(typeof o === "string" ? o : o.text);
        }
      }
      for (const anchor of examples) expect(prefix.content).toContain(anchor);
      expect(prefix.content).not.toContain(persona.innerMonologue!);
    }
  });
});

describe("unclearTerms from the engine (#184, D-CM81)", () => {
  it("the SpeakerContext names the unexplained abbreviations of the student's turn; none for a spelled-out one", async () => {
    const seen: SpeakerContext[] = [];
    const template = new TemplateSpeaker();
    const recording: Speaker = {
      stream(ctx, signal) {
        seen.push(structuredClone(ctx));
        return template.stream(ctx, signal);
      },
    };
    const engine = createEngineFactory({
      ...fakeDirectorDeps,
      speakers: { ...defaultDeps().speakers, template: () => recording },
    }).create({
      caseFile: CASE,
      personaId: CASE.personas[0]!.id,
      llm: scriptedLlm([]),
      config: { director: "rules", speaker: "template", speakerModel: "none" },
      sessionId: "unclear-terms",
    });
    for (const text of ["PMH? DH and NKDA?", "PMH (past medical history)?"]) {
      const reply = await engine.respond(text);
      const heard = await collectText(reply);
      engine.commit(reply.replyId, { heardText: heard, interrupted: false });
    }
    expect(seen[0]!.unclearTerms).toEqual(["PMH", "DH", "NKDA"]);
    expect(seen[1]!.unclearTerms).toBeUndefined();
  });
});
