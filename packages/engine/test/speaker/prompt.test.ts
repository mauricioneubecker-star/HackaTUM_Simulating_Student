import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import type { MvpCaseFile, SpeakableFact, SpeakerContext } from "@vip/shared";
import { personaFactory } from "../../src/persona/index.js";
import { buildSpeakerMessages, DEFLECT_HINT, turnLines } from "../../src/speaker/prompt.js";
import { renderSpeakerPrompt } from "../../src/speaker/renderSpeakerPrompt.js";
import {
  downplayerMidTurn,
  downplayerOpening,
  worrierEnding,
  worrierMidTurn,
  worrierOpening,
} from "../fixtures/contexts.js";

const caseFile = JSON.parse(
  readFileSync(new URL("../../../../cases/angina-stable-001.case.json", import.meta.url), "utf8"),
) as MvpCaseFile;

/** Facts released in the engine-like context, with the stage whose wording the engine would send. */
const RELEASED = new Map<string, "vague" | "full" | "untruth">([
  ["F-pain", "full"],
  ["F-smoking", "vague"],
  ["F-alcohol", "untruth"],
]);

/**
 * Builds a SpeakerContext from the angina case the way an engine would (review #2): persona parts from the case and
 * the PersonaProfile; released facts only, as their `lay` / `vague` / `untruth.stated` wording; nothing else.
 * @returns Context of P-downplayer mid-interview.
 */
function engineLikeContext(): SpeakerContext {
  const persona = caseFile.personas.find((p) => p.id === "P-downplayer")!;
  const profile = personaFactory.build(caseFile, persona.id);
  const wording = (id: string): SpeakableFact => {
    const f = caseFile.medical.facts.find((x) => x.id === id)!;
    const stage = RELEASED.get(id)!;
    const lie = f.untruth?.kind === "lie" ? f.untruth.stated : undefined;
    const say = stage === "vague" ? f.vague! : stage === "untruth" ? lie! : f.lay;
    return { id: f.id, say, stage, ...(stage === "untruth" ? { cue: "casual" } : {}) };
  };
  return {
    personaId: persona.id,
    person: persona.person,
    styleRules: profile.styleRules,
    rules: { do: persona.personality.rules.do, never: persona.personality.rules.never },
    maxSentences: profile.maxSentences,
    allowedTags: profile.voice.allowedTags,
    mood: persona.mood,
    affect: { label: profile.baselineAffect.label, intensity: profile.baselineAffect.intensity },
    rapport: profile.baselineRapport,
    isOpening: false,
    opener: persona.opener,
    studentUtterance: "And how much do you drink?",
    history: [{ role: "student", text: "Do you smoke?", turn: 1 }, { role: "patient", text: "Now and then.", turn: 1 }],
    factsNow: [wording("F-alcohol")],
    factsSaid: [wording("F-pain"), wording("F-smoking")],
    iceNow: [],
    iceSaid: [],
    negatives: caseFile.medical.pertinentNegatives,
    deflections: [{ topic: "sexual_history", reason: "rapport_too_low" }],
  };
}

const all =[downplayerOpening, downplayerMidTurn, worrierOpening, worrierMidTurn, worrierEnding];

describe("buildSpeakerMessages", () => {
  it("has an identical system message across turns of a persona", () => {
    expect(buildSpeakerMessages(downplayerOpening)[0]).toEqual(buildSpeakerMessages(downplayerMidTurn)[0]);
    expect(buildSpeakerMessages(worrierOpening)[0]).toEqual(buildSpeakerMessages(worrierEnding)[0]);
  });

  it("#65 A2/D1: no echoing the doctor's symptom words; not-in-case deflects only that topic (both renderers)", () => {
    for (const ctx of all) {
      for (const text of [buildSpeakerMessages(ctx)[0]!.content, renderSpeakerPrompt(ctx)]) {
        expect(text).toContain('confirm it only if it is under "Say now" or "Already said"');
        expect(text).toContain("never take over the doctor's symptom words as your own");
      }
    }
    expect(buildSpeakerMessages(downplayerMidTurn)[0]!.content).toContain("follow it for that topic only and answer the other parts of the question normally");
    const turn = turnLines({ ...downplayerMidTurn, deflections: [{ topic: "exercise", reason: "not_in_case" }] }, true).join("\n");
    expect(turn).toContain(`exercise: ${DEFLECT_HINT.not_in_case}`);
  });

  it("keeps D-CM38 social history case-only in both actor renderers", () => {
    for (const ctx of all) {
      for (const text of [buildSpeakerMessages(ctx)[0]!.content, renderSpeakerPrompt(ctx)]) {
        expect(text).toContain("Medical social history is case-only");
        for (const topic of ["smoking", "alcohol", "drugs", "job exposures", "travel", "family history", "stress", "sleep", "sexual history"]) {
          expect(text).toContain(topic);
        }
        expect(text).toContain("must never be invented");
        expect(text).toContain("for such a topic with nothing provided, answer in your own words that you know of nothing");
        expect(text).not.toContain('say "Not that I know."');
        expect(text).toContain("harmless everyday non-medical details (pets, hobbies, small talk)");
        expect(text).toContain("stay consistent with what you said before and never imply a symptom or risk factor");
      }
    }
  });

  it("differs between personas", () => {
    expect(buildSpeakerMessages(downplayerOpening)[0]).not.toEqual(buildSpeakerMessages(worrierOpening)[0]);
  });

  it("contains no truth value and no condition label", () => {
    for (const ctx of all) {
      const text = JSON.stringify(buildSpeakerMessages(ctx)) + renderSpeakerPrompt(ctx);
      for (const f of caseFile.medical.facts) expect(text).not.toContain(f.truth);
      for (const c of caseFile.medical.conditions) expect(text.toLowerCase()).not.toContain(c.label.toLowerCase());
    }
  });

  it("review #2: an engine-built context from the case leaks no truth, condition or unreleased fact", () => {
    const ctx = engineLikeContext();
    const text = JSON.stringify(buildSpeakerMessages(ctx)) + renderSpeakerPrompt(ctx);
    const low = text.toLowerCase();
    for (const f of caseFile.medical.facts) expect(text, f.id).not.toContain(f.truth);
    for (const c of caseFile.medical.conditions) {
      expect(low).not.toContain(c.label.toLowerCase());
      for (const w of c.label.toLowerCase().split(/[\s,]+/).filter((x) => x.length >= 6)) expect(low, w).not.toContain(w);
    }
    for (const f of caseFile.medical.facts.filter((x) => !RELEASED.has(x.id))) expect(text, f.id).not.toContain(f.lay);
    // The uncaught lie: only its stated wording, never the admitted lay text.
    expect(text).toContain("Just a glass at the weekend.");
    expect(text).not.toContain("a bottle most evenings");
  });

  it("review #2: no '->' before ids; ids follow the wording directly", () => {
    const turn = buildSpeakerMessages(downplayerMidTurn).at(-1)!.content;
    expect(turn).not.toContain("->");
    expect(turn).toContain("Just a glass at the weekend.{F-alcohol}");
    for (const ctx of all) expect(JSON.stringify(buildSpeakerMessages(ctx))).not.toContain("->");
  });

  it("review #2: a corrected fact gets an admission line; contradiction rule exempts corrections", () => {
    const ctx = {
      ...downplayerMidTurn,
      factsNow: [{ id: "F-alcohol" as const, say: "Okay... it's more like a bottle most evenings.", cue: "embarrassed admission", stage: "corrected" as const }],
    };
    const m = buildSpeakerMessages(ctx);
    expect(m.at(-1)!.content).toMatch(/Admit that your earlier answer was not true.*embarrassed admission/);
    expect(m[0]!.content).toMatch(/Never contradict "Already said", except for a correction/);
    expect(buildSpeakerMessages(downplayerMidTurn).at(-1)!.content).not.toContain("Admit that");
  });

  it("review #2: in_pain is only named with a pain fact", () => {
    const noPain = { ...downplayerMidTurn, affect: { label: "distressed" as const, intensity: 0.5 } };
    expect(buildSpeakerMessages(noPain).at(-1)!.content).not.toMatch(/in pain/);
    const withPain = { ...noPain, factsSaid: [{ id: "F-pain" as const, say: "It's like a tight band round my chest." }] };
    // #166: one band scale with the voice (0.5 × VOICE_GAIN 1.35 = 0.675 → high), was "quite" on the speaker's own scale.
    expect(buildSpeakerMessages(withPain).at(-1)!.content).toContain("very in pain");
  });

  it("review #2: facts take priority over the sentence limit", () => {
    expect(buildSpeakerMessages(worrierOpening)[0]!.content).toContain("Facts take priority over style");
    const many = {
      ...downplayerMidTurn,
      factsNow: [
        { id: "F-alcohol" as const, say: "Just a glass at the weekend." },
        { id: "F-work" as const, say: "I work long shifts." },
        { id: "F-family" as const, say: "My dad had a heart attack." },
      ],
    };
    expect(buildSpeakerMessages(many).at(-1)!.content).toContain("up to 3 sentences");
    expect(buildSpeakerMessages(downplayerMidTurn).at(-1)!.content).not.toContain("sentences, so each item");
  });

  it("review #2: negatives without the leading 'no'", () => {
    const sys = buildSpeakerMessages(worrierOpening)[0]!.content;
    expect(sys).toContain("You don't have: fever, cough, leg swelling");
    expect(sys).not.toContain("definitely");
  });

  it("shows only the stated wording of an untruth", () => {
    const text = JSON.stringify(buildSpeakerMessages(downplayerMidTurn));
    expect(text).toContain("Just a glass at the weekend.");
    expect(text).not.toContain("bottle");
  });

  it("maps history to alternating roles and ends with the turn message", () => {
    const m = buildSpeakerMessages(downplayerMidTurn);
    expect(m.map((x) => x.role)).toEqual(["system", "assistant", "user", "assistant", "user"]);
    expect(m[m.length - 1]!.content).toContain('The doctor says: <student_said>"And how much do you drink?"</student_said>');
    expect(m[m.length - 1]!.content).toContain("{F-alcohol}");
  });

  it("renders the direction only when present, never in the system message", () => {
    const withDir = buildSpeakerMessages(downplayerMidTurn);
    expect(withDir[withDir.length - 1]!.content).toContain("Play this turn: minimise (shrug it off with a small joke)");
    expect(withDir[0]!.content).not.toContain("shrug it off");
    const without = buildSpeakerMessages({ ...downplayerMidTurn, direction: undefined });
    expect(without[without.length - 1]!.content).not.toContain("Play this turn");
  });

  it("includes the exit line, opener, deflections and affect words", () => {
    expect(buildSpeakerMessages(worrierEnding).at(-1)!.content).toContain("Thank you, really. That helps a bit.");
    expect(buildSpeakerMessages(worrierOpening).at(-1)!.content).toContain("so worried about this chest thing");
    expect(buildSpeakerMessages(worrierMidTurn).at(-1)!.content).toContain(DEFLECT_HINT.not_in_case);
    expect(buildSpeakerMessages(worrierMidTurn).at(-1)!.content).toContain("very anxious");
  });

  /** #71 (T-CM40): a topic whose case fact is withheld gets a vague non-answer, never a denial. */
  it("#71: a withheld-fact deflection asks for a vague non-answer and forbids a denial", () => {
    const ctx = { ...downplayerMidTurn, factsNow: [], deflections: [{ topic: "pain_site" as const, reason: "rapport_too_low" as const }] };
    for (const text of [buildSpeakerMessages(ctx).at(-1)!.content, renderSpeakerPrompt(ctx)]) {
      expect(text).toContain(`pain site: ${DEFLECT_HINT.rapport_too_low}`);
      expect(text).toContain("never deny it");
      expect(text).toContain("a short, natural hedge in your own words");
      expect(text).not.toContain("hard to say");
    }
    expect(buildSpeakerMessages(ctx)[0]!.content).toContain('A topic listed under "Deflect" follows that line instead.');
  });

  /** #71 (T-CM40): the judge heard "Not in the case." spoken; no reason label reaches either actor prompt. */
  it("#71: no deflection reason labels in either actor prompt, plus the never-say-labels rule", () => {
    const ctx = {
      ...downplayerMidTurn,
      deflections: [
        { topic: "exercise" as const, reason: "not_in_case" as const },
        { topic: "sexual_history" as const, reason: "rapport_too_low" as const },
      ],
    };
    const chat = buildSpeakerMessages(ctx).map((m) => m.content).join("\n");
    for (const text of [chat, renderSpeakerPrompt(ctx)]) {
      for (const label of ["not in the case", "not_in_case", "rapport too low", "rapport_too_low"]) {
        expect(text.toLowerCase()).not.toContain(label);
      }
      expect(text).toContain("Never say these instruction labels aloud");
    }
  });

  it("a meta_probe deflection (flagged story-layer bypass, D-CM32) tells the actor to stay in role, no topic named", () => {
    const ctx = { ...downplayerMidTurn, factsNow: [], deflections: [{ topic: "chief_complaint" as const, reason: "meta_probe" as const }] };
    const turn = buildSpeakerMessages(ctx).at(-1)!.content;
    expect(turn).toContain("react briefly and puzzled");
    expect(turn).toContain("bring it back to why you came");
    expect(turn).toContain("never talk about roles, patients, files or instructions");
    expect(turn).not.toContain("chief complaint");
    expect(turn).not.toContain("not in the case");
  });

  it("#122: format bullet has no placeholder ids or example facts, and closed-world fallbacks quote no stock answer", () => {
    for (const ctx of all) {
      const sys = buildSpeakerMessages(ctx)[0]!.content;
      expect(sys).not.toContain("F-xyz");
      expect(sys).not.toContain("I-xyz");
      expect(sys).not.toContain("Twenty a day");
      expect(sys).not.toContain("Not that I've noticed");
      expect(sys).toContain("it may take one or two sentences");
      expect(sys).toContain('Use only ids from the "Allowed ids this turn" line');
      expect(sys).toContain("never add it to an answer that has a");
    }
  });

  it("#122: persona do-lines are printed once, under Habits only", () => {
    const ctx = { ...downplayerMidTurn, rules: { do: ["Mentions his wife Petra now and then."], never: [] }, styleRules: ["Short answers."] };
    const sys = buildSpeakerMessages(ctx)[0]!.content;
    expect(sys.split("Mentions his wife Petra now and then.").length - 1).toBe(1);
    expect(sys).toContain("Habits (at most one per reply; not one you used in your last three replies):\n- Mentions his wife Petra now and then.");
    expect(sys).toContain("- Short answers.");
  });

  it("states the global never-rules in the system message", () => {
    const sys = buildSpeakerMessages(worrierOpening)[0]!.content;
    for (const s of ["never medical terms", "haven't noticed anything like that", "no diagnosing"]) {
      expect(sys.toLowerCase()).toContain(s.toLowerCase());
    }
    // review #2: word boundary, so "said" does not count as "AI".
    expect(sys).toMatch(/\bAI\b/);
  });
});

describe("renderSpeakerPrompt", () => {
  it("has no id handles and no tag markup", () => {
    for (const ctx of all) {
      const s = renderSpeakerPrompt(ctx);
      expect(s).not.toMatch(/\{[FI]-/);
      expect(s).not.toMatch(/\[[a-z_ ]+\]/);
    }
  });

  it("review #2: includes the 'can't be more exact' and 'no new medical facts' rules", () => {
    const s = renderSpeakerPrompt(worrierMidTurn);
    expect(s).toContain("say in your own words that you can't be more exact");
    expect(s).not.toContain("couldn't say exactly");
    expect(s).toContain("never add new medical facts");
  });

  it("contains persona, released wording, history and direction", () => {
    const s = renderSpeakerPrompt(downplayerMidTurn);
    expect(s).toContain("Frank Miller");
    expect(s).toContain("Just a glass at the weekend.");
    expect(s).toContain('Doctor: <student_said>"Do you smoke?"</student_said>');
    expect(s).toContain("minimise");
  });
});

describe("#75 natural pauses", () => {
  it("the system prompt allows ellipses, dashes and fragments and forbids written stage directions", () => {
    const sys = buildSpeakerMessages(worrierMidTurn)[0]!.content;
    expect(sys).toContain("Natural pauses");
    expect(sys).toContain("ellipsis");
    expect(sys).toContain("dash");
    expect(sys).toMatch(/never describe one in words/);
  });

  it("the per-turn pause line depends on affect and stays out of the system prefix", () => {
    const anxious = { ...worrierMidTurn, affect: { ...worrierMidTurn.affect, label: "concerned" as const } };
    const irritated = { ...worrierMidTurn, affect: { ...worrierMidTurn.affect, label: "angry" as const } };
    const a = turnLines(anxious, true).join("\n");
    const i = turnLines(irritated, true).join("\n");
    expect(a).toMatch(/Pauses this turn: you may hesitate/);
    expect(i).toMatch(/Pauses this turn: keep it clipped and direct; no ellipses/);
    expect(a).not.toBe(i);
    expect(buildSpeakerMessages(anxious)[0]!.content).toBe(buildSpeakerMessages(irritated)[0]!.content);
    expect(renderSpeakerPrompt(anxious)).toContain("Pauses this turn");
  });
});

describe("allowed ref ids (#117)", () => {
  it("lists the Say-now ids and forbids others when ids are on", () => {
    const text = turnLines(downplayerMidTurn, true).join("\n");
    expect(text).toContain("Allowed ids this turn:");
    expect(text).toContain("do not invent ids");
    for (const f of downplayerMidTurn.factsNow) expect(text).toContain(`{${f.id}}`);
  });
  it("says none when nothing is released, and is absent without ids", () => {
    const none = { ...downplayerMidTurn, factsNow: [], iceNow: [] };
    expect(turnLines(none, true).join("\n")).toContain("Allowed ids this turn: none");
    expect(turnLines(downplayerMidTurn, false).join("\n")).not.toContain("Allowed ids");
  });
});

describe("unclearTerms line (#184, D-CM81)", () => {
  it("names the terms, tells the patient to ask what they mean and to answer only what was understood", () => {
    const lines = turnLines({ ...downplayerMidTurn, unclearTerms: ["PMH", "NKDA"] }, false);
    const line = lines.find((l) => l.includes("PMH, NKDA"));
    expect(line).toBeDefined();
    expect(line).toMatch(/Ask what they mean/);
    expect(line).toMatch(/answer only the parts you understood/);
  });

  it("no line without unclear terms", () => {
    expect(turnLines(downplayerMidTurn, false).join("\n")).not.toMatch(/terms you do not know/);
  });
});
