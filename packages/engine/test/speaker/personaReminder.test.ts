import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import type { BehaviourRules, Fact, MvpCaseFile, Persona, SpeakerContext } from "@vip/shared";
import { personaFactory } from "../../src/persona/index.js";
import { buildSpeakerMessages, personaReminderLines, turnLines } from "../../src/speaker/prompt.js";
import { renderSpeakerPrompt } from "../../src/speaker/renderSpeakerPrompt.js";
import { downplayerMidTurn, downplayerOpening, worrierEnding } from "../fixtures/contexts.js";

const anchors = {
  examplePhrases: ["Let's not make a fuss.", "I'll keep it short.", "Well, there we are."],
  innerMonologue: "I'd rather brush this off with a small joke.",
};

describe("actor persona reminder", () => {
  it.each([downplayerOpening, downplayerMidTurn, worrierEnding])("is last in both actor renderers", (base) => {
    const ctx = { ...base, ...anchors };
    const reminder = personaReminderLines(ctx).join("\n");
    const chat = buildSpeakerMessages(ctx).at(-1)!.content;
    const realtime = renderSpeakerPrompt(ctx);
    for (const rendered of [chat, realtime]) {
      expect(rendered.endsWith(reminder)).toBe(true);
      expect(rendered).not.toContain("Style examples"); // #64: examples moved to the system prompt
      expect(rendered).toContain("Private mood (never say this aloud)");
      expect(rendered.lastIndexOf("Persona reminder:")).toBeGreaterThan(rendered.indexOf(turnLines(ctx, false)[0]!));
      if (ctx.studentUtterance) expect(rendered.lastIndexOf("Persona reminder:")).toBeGreaterThan(rendered.lastIndexOf("The doctor says:"));
    }
  });

  it("keeps the cached system prefix identical across turns with the same anchors, examples only in the system prompt (#64)", () => {
    const prefix = buildSpeakerMessages({ ...downplayerOpening, ...anchors })[0]!;
    expect(buildSpeakerMessages({ ...downplayerMidTurn, ...anchors })[0]).toEqual(prefix);
    expect(prefix.content).not.toContain(anchors.innerMonologue);
    for (const e of anchors.examplePhrases) expect(prefix.content).toContain(e);
    expect(buildSpeakerMessages(downplayerOpening)[0]!.content).not.toContain("Example phrases");
  });

  it("leaves older contexts without anchors unchanged", () => {
    expect(personaReminderLines(downplayerMidTurn)).toEqual([]);
    expect(buildSpeakerMessages(downplayerMidTurn).at(-1)!.content).toBe(turnLines(downplayerMidTurn, true).join("\n"));
    expect(renderSpeakerPrompt(downplayerMidTurn).endsWith(turnLines(downplayerMidTurn, false).join("\n"))).toBe(true);
    expect(renderSpeakerPrompt(downplayerMidTurn)).not.toContain("Persona reminder:");
    expect(personaReminderLines({ ...downplayerMidTurn, examplePhrases: ["", "  "], innerMonologue: " " })).toEqual([]);
  });

  it("keeps the reminder brief and limits examples to three (system prompt, #64)", () => {
    const ctx = { ...downplayerMidTurn, ...anchors, examplePhrases: [...anchors.examplePhrases, "This fourth example is omitted."] };
    const lines = personaReminderLines(ctx);
    expect(lines.filter(Boolean)).toHaveLength(2);
    expect(buildSpeakerMessages(ctx)[0]!.content).not.toContain("fourth example");
    expect(lines.join("\n")).not.toMatch(/\{[FI]-|\[[a-z_ ]+\]/);
    expect(lines.join("\n")).toContain("never medical terms");
    const exOnly = personaReminderLines({ ...downplayerMidTurn, examplePhrases: anchors.examplePhrases });
    expect(exOnly.filter(Boolean)).toHaveLength(1); // #64 review: reminder survives without innerMonologue
    expect(exOnly.join("\n")).toContain("Persona reminder:");
    expect(exOnly.join("\n")).not.toContain("Private mood");
    expect(personaReminderLines({ ...downplayerMidTurn, innerMonologue: anchors.innerMonologue }).filter(Boolean)).toHaveLength(2);
  });
});

const casesDir = join(import.meta.dirname, "../../../../cases");
const cases = readdirSync(casesDir).filter((file) => file.endsWith(".case.json"))
  .map((file) => JSON.parse(readFileSync(join(casesDir, file), "utf8")) as MvpCaseFile);

/** Match whole phrases despite punctuation and case changes. */
function normalize(text: string): string {
  return text.normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim().replace(/\s+/g, " ");
}

describe.each(cases)("$caseId rendered anchors", (caseFile) => {
  it.each(caseFile.personas)("$id reminder contains no protected case wording", (persona) => {
    const profile = personaFactory.build(caseFile, persona.id);
    const ctx: SpeakerContext = {
      ...downplayerMidTurn,
      person: persona.person,
      styleRules: profile.styleRules,
      examplePhrases: (persona.personality.rules as BehaviourRules).examplePhrases,
      innerMonologue: (persona as Pick<Persona, "innerMonologue">).innerMonologue,
    };
    const phrases = caseFile.medical.conditions.map((condition) => condition.label);
    for (const base of caseFile.medical.facts) {
      const fact = { ...base, ...(persona.factOverrides?.[base.id] ?? {}) };
      phrases.push(base.truth, ...((base as Fact).bannedTerms ?? []));
      if (fact.reveal !== "spontaneous") {
        phrases.push(fact.lay, fact.vague ?? "");
        if (fact.untruth?.kind === "contradiction") phrases.push(...fact.untruth.statements);
        else if (fact.untruth) phrases.push(fact.untruth.stated);
      }
    }
    phrases.push(...persona.ice.filter((item) => item.reveal !== "spontaneous").map((item) => item.text));
    for (const rendered of [buildSpeakerMessages(ctx).at(-1)!.content, renderSpeakerPrompt(ctx)]) {
      const reminder = ` ${normalize(rendered.slice(rendered.lastIndexOf("Persona reminder:")))} `;
      expect(rendered).toContain("Persona reminder:");
      for (const phrase of phrases.filter(Boolean)) {
        expect(reminder, `${persona.id}: ${phrase}`).not.toContain(` ${normalize(phrase)} `);
      }
    }
  });
});
