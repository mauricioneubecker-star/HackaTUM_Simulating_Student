/**
 * #64 (T-CM35): the actor must not repeat persona example phrases or "mention ..." lines. Prompt rules plus the
 * engine-side per-session filtering (real engine/context, test director, template speaker; no paid calls).
 */
import { describe, expect, it } from "vitest";
import type { PatientReply, Speaker, SpeakerContext } from "@vip/shared";
import { collectText, loadRepoCase } from "@vip/shared/testing/contract";
import { defaultDeps } from "../../src/engine/deps.js";
import { createEngineFactory } from "../../src/engine/factory.js";
import { TemplateSpeaker } from "../../src/engine/stubs.js";
import { AVOID_MAX, buildSpeakerMessages, personaReminderLines, phrasesToAvoid, turnLines } from "../../src/speaker/prompt.js";
import { renderSpeakerPrompt } from "../../src/speaker/renderSpeakerPrompt.js";
import { downplayerMidTurn } from "../fixtures/contexts.js";
import { fakeDirectorDeps, scriptedLlm } from "../engine/fakes.js";

// The shipped angina Frank has one example phrase and no "mention ..." line since #124, so the filtering is tested on a
// copy that carries the original three phrases and the mention line.
const CASE = structuredClone(loadRepoCase("angina-stable-001"));
const PERSONA = CASE.personas.find((p) => p.id === "P-downplayer")!;
PERSONA.personality.rules.examplePhrases = ["Let's not make a fuss.", "I'll keep it short.", "Well, there we are."];
PERSONA.personality.rules.do = ["play symptoms down at first", "make a small joke to deflect when worried", "mention that your wife made you come"];
const EXAMPLES = PERSONA.personality.rules.examplePhrases;
const MENTION = "mention that your wife made you come";

describe("#64 prompt: no repeated openers or example phrases", () => {
  const ctx: SpeakerContext = { ...downplayerMidTurn, examplePhrases: EXAMPLES };

  it("has the never-repeat rule and a non-stock first sentence in both renderers", () => {
    const system = buildSpeakerMessages(ctx)[0]!.content;
    const realtime = renderSpeakerPrompt(ctx);
    for (const text of [system, realtime]) {
      expect(text).toContain("Never open two replies the same way");
      expect(text).toContain("never with a stock or example phrase"); // #74 wording
    }
  });

  it("puts example phrases in the system prompt as style only, at most once", () => {
    const messages = buildSpeakerMessages(ctx);
    for (const e of EXAMPLES) {
      expect(messages[0]!.content).toContain(e);
      expect(messages.at(-1)!.content).not.toContain(e);
    }
    expect(messages[0]!.content).toContain("style only; use each at most once per conversation, never as a fixed opener");
  });
});

/**
 * Runs the real engine, committing the given heard texts in order.
 * @param heard Per turn: the text to commit as heard, and whether the reply was interrupted.
 * @returns The speaker contexts seen per turn (opening first), one more than `heard` (the last is uncommitted).
 */
async function run(heard: { text: string; interrupted?: boolean }[]): Promise<SpeakerContext[]> {
  const seen: SpeakerContext[] = [];
  const template = new TemplateSpeaker();
  const recording: Speaker = {
    stream(c, signal) {
      seen.push(structuredClone(c));
      return template.stream(c, signal);
    },
  };
  const engine = createEngineFactory({ ...fakeDirectorDeps, speakers: { ...defaultDeps().speakers, template: () => recording } }).create({
    caseFile: CASE,
    personaId: PERSONA.id,
    llm: scriptedLlm([]),
    config: { director: "rules", speaker: "template", speakerModel: "none" },
    sessionId: "repetition-64",
  });
  const commit = async (reply: PatientReply, i: number): Promise<void> => {
    await collectText(reply);
    engine.commit(reply.replyId, { heardText: heard[i]!.text, interrupted: heard[i]!.interrupted ?? false });
  };
  await commit(await engine.open(), 0);
  for (let i = 1; i < heard.length; i++) await commit(await engine.respond("Do you smoke?"), i);
  await collectText(await engine.respond("Do you drink alcohol?"));
  return seen;
}

describe("#64 engine: once-only phrases and mention lines", () => {
  it("keeps all examples and the mention line before anything was heard", async () => {
    const seen = await run([{ text: "Good morning." }]);
    expect(seen[0]!.examplePhrases).toEqual(EXAMPLES);
    expect(seen[0]!.rules.do).toContain(MENTION);
  });

  it("drops an example phrase once it was heard (normalised match), keeps the others", async () => {
    const seen = await run([{ text: "LET'S not make a fuss, doctor." }, { text: "No." }]);
    expect(seen[0]!.examplePhrases).toEqual(EXAMPLES);
    expect(seen[1]!.examplePhrases).toEqual(EXAMPLES.slice(1));
    expect(seen[2]!.examplePhrases).toEqual(EXAMPLES.slice(1));
    expect(buildSpeakerMessages(seen[2]!)[0]!.content).not.toContain(EXAMPLES[0]);
  });

  it("keeps an example phrase when the reply was interrupted before it was heard", async () => {
    const seen = await run([{ text: "Hello, I'll keep", interrupted: true }]);
    expect(seen[1]!.examplePhrases).toEqual(EXAMPLES);
  });

  it("drops mention lines after the first heard reply (the opener counts), keeps other do lines", async () => {
    const seen = await run([{ text: "Good morning." }]);
    expect(seen[1]!.rules.do).not.toContain(MENTION);
    expect(seen[1]!.rules.do).toEqual(PERSONA.personality.rules.do.filter((l) => l !== MENTION));
  });

  it("does not count a reply whose heard text is empty for the mention line", async () => {
    const seen = await run([{ text: "", interrupted: true }]);
    expect(seen[1]!.rules.do).toContain(MENTION);
  });
});

describe("#74: tics as traits, reuse list from recent replies", () => {
  const ctx: SpeakerContext = { ...downplayerMidTurn, examplePhrases: EXAMPLES };
  const turn = (role: "student" | "patient", text: string, n: number) => ({ role, text, turn: n });

  it("lists the opening words of recent replies and 4-word sequences used twice", () => {
    const history = [
      turn("patient", "Let's keep it short. My wife made me come.", 1),
      turn("student", "Does it spread?", 2),
      turn("patient", "Let's keep it short. Down the left arm, my wife made me come.", 2),
      turn("patient", "Now and then.", 3),
    ];
    const avoid = phrasesToAvoid(history);
    expect(avoid.slice(0, 2)).toEqual(["let's keep it short", "my wife made me come"]); // tics first, merged
    expect(avoid).toContain("now and then");
    expect(avoid.length).toBeLessThanOrEqual(AVOID_MAX);
    expect(phrasesToAvoid([turn("student", "Hello", 1)])).toEqual([]);
  });

  it("finds a tic that is older than the opening window, merges overlaps, skips facts with numbers (also as openings)", () => {
    const history = [
      turn("patient", "About twenty a day, for thirty years. Could you tell me if it's serious?", 1),
      turn("patient", "Only on the stairs.", 2),
      turn("patient", "No, never at night.", 3),
      turn("patient", "My dad had heart trouble.", 4),
      turn("patient", "I work in an office.", 5),
      turn("patient", "Not that I've noticed.", 6),
      turn("patient", "Twenty a day for thirty years, yes. Sorry, could you tell me if it's bad?", 7),
    ];
    const avoid = phrasesToAvoid(history);
    expect(avoid[0]).toBe("could you tell me if it's");
    expect(avoid.some((p) => p.includes("twenty") || p.includes("thirty"))).toBe(false);
    expect(avoid.filter((p) => p.includes("tell me")).length).toBe(1);
  });

  it("puts the reuse list into the turn lines, and style rules are traits, not per-reply orders", () => {
    const withHistory = { ...ctx, history: [turn("patient", "Let's keep it short. Now and then.", 1)] };
    expect(turnLines(withHistory, true).join("\n")).toContain('Do not reuse from your last replies: "let\'s keep it short"');
    const system = buildSpeakerMessages(withHistory)[0]!.content;
    if (ctx.styleRules.length) expect(system).toContain("put a trait into words at most once every five replies");
    if (ctx.rules.do.length) expect(system).toContain("Habits (at most one per reply; not one you used in your last three replies)");
    expect(personaReminderLines(withHistory).join(" ")).not.toContain(ctx.styleRules[0] ?? "\u0000");
  });
});
