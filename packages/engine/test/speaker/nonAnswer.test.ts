/**
 * #84 (research 16 rec 2): closed-world per-topic non-answer. A gated (`rapport_too_low`) or absent (`not_in_case`)
 * topic gets an example non-answer in both actor renderers; the example is generic lay speech and never carries hidden
 * case wording (checked with the actor monitor's leak lexicon, all facts hidden, every repo case and persona).
 */
import { describe, expect, it } from "vitest";
import type { PatientEngine, QuestionTopic, Speaker, SpeakerContext } from "@vip/shared";
import { collectText, loadRepoCase } from "@vip/shared/testing/contract";
import { createRuleAnalyzer } from "../../src/director/analyzer.js";
import { createRulePolicy } from "../../src/director/policy.js";
import { defaultDeps } from "../../src/engine/deps.js";
import { createEngineFactory } from "../../src/engine/factory.js";
import { TemplateSpeaker } from "../../src/engine/stubs.js";
import { buildActorMonitorView, checkActorText } from "../../src/speaker/actorMonitor.js";
import { EVASIVE_LINE, evasiveTone, NOT_IN_CASE_LINE, nonAnswerLine, TOPIC_KIND } from "../../src/speaker/nonAnswer.js";
import { buildSpeakerMessages, DEFLECT_HINT } from "../../src/speaker/prompt.js";
import { renderSpeakerPrompt } from "../../src/speaker/renderSpeakerPrompt.js";
import { downplayerMidTurn, worrierMidTurn } from "../fixtures/contexts.js";
import { scriptedLlm } from "../engine/fakes.js";

const CASE_IDS = ["angina-stable-001", "pneumonia-cap-001", "t2dm-newonset-001"];
const TOPICS = Object.keys(TOPIC_KIND) as QuestionTopic[];
/** Affects built from numeric dimensions only (#84: no branching on label names, D-CM51). */
const FLAT: SpeakerContext["affect"] = { label: downplayerMidTurn.affect.label, intensity: 0.1, anxiety: 0.2, irritation: 0.1 };
const AFFECTS: SpeakerContext["affect"][] = [
  FLAT,
  { ...FLAT, anxiety: 0.7 },
  { ...FLAT, irritation: 0.6 },
  { ...FLAT, sadness: 0.5, irritation: 0.45 },
  { ...FLAT, pain: 0.9 },
  { ...FLAT, embarrassment: 0.4 },
  { label: FLAT.label, intensity: 0 },
];
const ALL_LINES = [...Object.values(NOT_IN_CASE_LINE), ...Object.values(EVASIVE_LINE)];

/**
 * Rule-Director engine with the template speaker that records every SpeakerContext.
 * @param caseId Repo case id.
 * @param personaId Persona id.
 * @param seen Receives each context.
 * @returns The engine.
 */
function engine(caseId: string, personaId: string, seen: SpeakerContext[]): PatientEngine {
  const template = new TemplateSpeaker();
  const recording: Speaker = {
    stream(ctx, signal) {
      seen.push(structuredClone(ctx));
      return template.stream(ctx, signal);
    },
  };
  return createEngineFactory({
    analyzer: () => createRuleAnalyzer(),
    policy: createRulePolicy,
    speakers: { ...defaultDeps().speakers, template: () => recording },
  }).create({
    caseFile: loadRepoCase(caseId),
    personaId: personaId as SpeakerContext["personaId"] & string,
    llm: scriptedLlm([]),
    config: { speaker: "template", speakerModel: "none" },
  });
}

/**
 * Open, then say each line and commit every reply as heard.
 * @param e Engine.
 * @param lines Student lines.
 * @param seen Recorded contexts.
 * @returns The last turn's context.
 */
async function run(e: PatientEngine, lines: string[], seen: SpeakerContext[]): Promise<SpeakerContext> {
  const open = await e.open();
  e.commit(open.replyId, { heardText: await collectText(open), interrupted: false });
  for (const line of lines) {
    const r = await e.respond(line);
    e.commit(r.replyId, { heardText: await collectText(r), interrupted: false });
  }
  return seen[seen.length - 1]!;
}

describe("per-topic non-answer table", () => {
  it("not_in_case: a lay negative or a lay don't-know by topic kind; chief complaint and biography topics get no example", () => {
    expect(nonAnswerLine("cough", "not_in_case", FLAT)).toBe("No, not that I've noticed.");
    expect(nonAnswerLine("surgery", "not_in_case", FLAT)).toBe("No, nothing like that.");
    expect(nonAnswerLine("drugs", "not_in_case", FLAT)).toBe("No, I don't.");
    expect(nonAnswerLine("family_history", "not_in_case", FLAT)).toBe("Not that I know of.");
    expect(nonAnswerLine("onset", "not_in_case", FLAT)).toBe("I couldn't really say.");
    expect(nonAnswerLine("concerns", "not_in_case", FLAT)).toBe("I don't really know, to be honest.");
    expect(nonAnswerLine("chief_complaint", "not_in_case", FLAT)).toBeUndefined();
    expect(nonAnswerLine("living_situation", "not_in_case", FLAT)).toBeUndefined(); // biography answers it
    expect(nonAnswerLine("travel", "not_in_case", FLAT)).toBe("Nothing special, really.");
  });

  it("rapport_too_low: an evasive line picked from the affect dimensions, never a denial", () => {
    expect(nonAnswerLine("alcohol", "rapport_too_low", { ...FLAT, anxiety: 0.7 })).toBe(EVASIVE_LINE.flustered);
    expect(nonAnswerLine("alcohol", "rapport_too_low", { ...FLAT, irritation: 0.6 })).toBe(EVASIVE_LINE.curt);
    expect(nonAnswerLine("alcohol", "rapport_too_low", FLAT)).toBe(EVASIVE_LINE.vague);
    for (const line of Object.values(EVASIVE_LINE)) expect(line).not.toMatch(/^no\b|\bnever\b|\bnothing\b|not that|don't (have|do)/i);
  });

  it("evasiveTone reads dimensions only: the label does not matter, missing dimensions count as 0", () => {
    expect(evasiveTone({ label: FLAT.label, intensity: 0.9 })).toBe("vague"); // intensity alone picks nothing
    expect(evasiveTone({ ...FLAT, sadness: 0.5, irritation: 0.45 })).toBe("flustered");
    expect(evasiveTone({ ...FLAT, irritation: 0.5, anxiety: 0.5 })).toBe("curt");
    expect(evasiveTone({ ...FLAT, embarrassment: 0.4 })).toBe("flustered");
  });

  it("no example line triggers the actor monitor (leak, banned or diagnosis term) for any case or persona", () => {
    for (const id of CASE_IDS) {
      const c = loadRepoCase(id);
      for (const p of c.personas) {
        const view = buildActorMonitorView(c, p.id);
        for (const line of ALL_LINES) {
          const events = checkActorText(line, view, { released: {} }).filter((e) => !e.startsWith("social_history_topic:"));
          expect(events, `${id}/${p.id}: ${line}`).toEqual([]);
        }
        for (const f of c.medical.facts) {
          for (const line of ALL_LINES) {
            expect(line).not.toContain(f.lay);
            expect(line.toLowerCase()).not.toContain(f.truth.toLowerCase());
          }
        }
      }
    }
  });

  it("covers every topic for both reasons and a spread of affects (chief complaint and biography topics get no example)", () => {
    for (const topic of TOPICS) {
      for (const affect of AFFECTS) {
        for (const reason of ["not_in_case", "rapport_too_low"] as const) {
          const line = nonAnswerLine(topic, reason, affect);
          if (["chief_complaint", "occupation", "living_situation"].includes(topic)) expect(line).toBeUndefined();
          else expect(ALL_LINES).toContain(line);
        }
      }
    }
  });
});

describe("non-answer instruction in the actor prompts", () => {
  it("renders per topic in both renderers, scoped to that topic, with the reason's hint and no label", () => {
    const ctx: SpeakerContext = {
      ...downplayerMidTurn,
      affect: { ...FLAT, irritation: 0.5 },
      deflections: [
        { topic: "travel", reason: "not_in_case" },
        { topic: "sexual_history", reason: "rapport_too_low" },
      ],
    };
    for (const text of [buildSpeakerMessages(ctx).at(-1)!.content, renderSpeakerPrompt(ctx)]) {
      expect(text).toContain(`- travel: ${DEFLECT_HINT.not_in_case}; on this topic say only something like "Nothing special, really." and never add details`);
      expect(text).toContain(`- sexual history: ${DEFLECT_HINT.rapport_too_low}; on this topic say only something like "${EVASIVE_LINE.curt}" and never add details`);
      expect(text.toLowerCase()).not.toContain("not_in_case");
    }
    const anxious = { ...worrierMidTurn, affect: { ...worrierMidTurn.affect, anxiety: 0.8 }, deflections: [{ topic: "alcohol" as const, reason: "rapport_too_low" as const }] };
    expect(buildSpeakerMessages(anxious).at(-1)!.content).toContain(EVASIVE_LINE.flustered);
  });

  it("engine (rule Director): a gated topic and a topic the case lacks each get their example, without hidden wording", async () => {
    const seen: SpeakerContext[] = [];
    const t2dm = loadRepoCase("t2dm-newonset-001");
    const wound = t2dm.medical.facts.find((f) => f.id === "F-wound")!;
    const e = engine("t2dm-newonset-001", "P-impatient", seen);
    // The first symptom question releases another associated symptom; the second finds only the rapport-gated wound.
    const gated = await run(e, ["Hello, what brings you in?", "Any other symptoms, like a cut or wound on your foot that won't heal?", "Any other symptoms you have noticed?"], seen);
    expect(gated.deflections).toEqual([{ topic: "associated_symptoms", reason: "rapport_too_low" }]);
    const r = await e.respond("Have you travelled abroad recently?");
    await collectText(r);
    const missing = seen[seen.length - 1]!;
    expect(missing.deflections).toEqual([{ topic: "travel", reason: "not_in_case" }]);

    const view = buildActorMonitorView(t2dm, "P-impatient");
    for (const [ctx, example] of [
      [gated, nonAnswerLine("associated_symptoms", "rapport_too_low", gated.affect)!],
      [missing, NOT_IN_CASE_LINE.life],
    ] as const) {
      for (const text of [buildSpeakerMessages(ctx).at(-1)!.content, renderSpeakerPrompt(ctx)]) {
        expect(text).toContain(`on this topic say only something like "${example}" and never add details`);
        expect(text).not.toContain(wound.lay);
        expect(text).not.toContain(wound.truth);
      }
      expect(checkActorText(example, view, { released: {} }).filter((ev) => ev.startsWith("leak_suspect:"))).toEqual([]);
    }
  });
});
