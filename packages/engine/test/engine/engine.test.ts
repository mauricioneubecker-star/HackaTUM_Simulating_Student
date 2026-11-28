/**
 * Real PatientEngine (T-CM2 S1.4a): session state, SpeakerContext, Speaker stream, commit, autocommit, abort.
 * Analyzer and policy are inline fakes (test/engine/fakes.ts); persona parts are T-CM3's real ones.
 */
import { getEventListeners } from "node:events";
import { describe, expect, it } from "vitest";
import type { LlmStreamItem, MarkupParser, PatientEngine, PatientReply, SessionState, Speaker, SpeakerContext } from "@vip/shared";
import { collectText, loadRepoCase } from "@vip/shared/testing/contract";
import { defaultDeps } from "../../src/engine/deps.js";
import { EngineBusyError } from "../../src/engine/engine.js";
import { createEngineFactory, type EngineDepsOverrides } from "../../src/engine/factory.js";
import { heardSentences, isNumberToken } from "../../src/engine/heard.js";
import { stubPersonaDeps, TemplateSpeaker } from "../../src/engine/stubs.js";
import { fakeDirectorDeps, scriptedLlm } from "./fakes.js";

const CASE = loadRepoCase("angina-stable-001");
const NOOP = scriptedLlm([]);

/**
 * A speaker that records every context and delegates to the TemplateSpeaker.
 * @param seen Receives each SpeakerContext.
 * @returns The speaker factory record.
 */
function recordingSpeakers(seen: SpeakerContext[]): EngineDepsOverrides["speakers"] {
  const template = new TemplateSpeaker();
  const speaker: Speaker = {
    stream(ctx, signal) {
      seen.push(structuredClone(ctx));
      return template.stream(ctx, signal);
    },
  };
  return { ...defaultDeps().speakers, template: () => speaker };
}

/**
 * Engine with fake analyzer/policy.
 * @param extra Extra overrides.
 * @param personaId Persona.
 * @returns A fresh engine.
 */
function engineWith(extra: EngineDepsOverrides = {}, personaId: "P-downplayer" | "P-worrier" = "P-downplayer"): PatientEngine {
  return createEngineFactory({ ...fakeDirectorDeps, ...extra }).create({
    caseFile: CASE,
    personaId,
    llm: NOOP,
    config: { speaker: "template", speakerModel: "none" },
    sessionId: "t",
  });
}

/**
 * Stream to the end and commit as fully heard.
 * @param e Engine.
 * @param r Reply.
 * @returns Clean text.
 */
async function hear(e: PatientEngine, r: PatientReply): Promise<string> {
  const text = await collectText(r);
  e.commit(r.replyId, { heardText: text, interrupted: false });
  return text;
}

describe("PatientEngine (real, fake director)", () => {
  it("opener (Frank): turn 0, the opener text alone, no fact released, no headache (#124)", async () => {
    const e = engineWith();
    const r = await e.open();
    expect(r.turn).toBe(0);
    expect(r.plan.releases).toEqual([]);
    const text = await collectText(r);
    expect(text).toContain("Morning.");
    expect(text).not.toMatch(/head/i);
    e.commit(r.replyId, { heardText: text, interrupted: false });
    expect(e.snapshot().facts["F-headache"]?.stage).toBe("hidden");
  });

  it("opener (Linda): turn 0, opener text, spontaneous fact with marker, tts from the profile", async () => {
    const e = engineWith({}, "P-worrier");
    const r = await e.open();
    expect(r.turn).toBe(0);
    expect(r.plan.releases.map((x) => x.id)).toEqual(["F-headache"]);
    const text = await collectText(r);
    expect(text).toContain("Hello");
    expect(text).not.toMatch(/[{}]/);
    const done = await r.done;
    expect(done.raw).toContain("{F-headache}");
    expect(done.sentences.some((s) => s.refs.includes("F-headache"))).toBe(true);
    expect(r.tts.voice).toBe(e.profile.voice.ttsVoice);
    expect(r.tts.instructions.length).toBeGreaterThan(0);
    e.commit(r.replyId, { heardText: text, interrupted: false });
    expect(e.snapshot().facts["F-headache"]).toEqual({ stage: "full", spokenAtTurn: 0 });
  });

  it("SpeakerContext: personaId, stage on factsNow, factsSaid with heard wording, anchors, history without the utterance", async () => {
    const seen: SpeakerContext[] = [];
    const e = engineWith({ speakers: recordingSpeakers(seen) });
    await hear(e, await e.open());
    await hear(e, await e.respond("Do you smoke?"));
    await hear(e, await e.respond("Do you drink?"));
    const ctx = seen[2]!;
    expect(ctx.personaId).toBe("P-downplayer");
    expect(ctx.studentUtterance).toBe("Do you drink?");
    expect(ctx.factsNow).toEqual([{ id: "F-alcohol", say: "Just a glass at the weekend.", stage: "untruth" }]);
    expect(ctx.factsSaid).toContainEqual({ id: "F-smoking", say: "Now and then.", stage: "vague" });
    expect(ctx.history.map((h) => h.text)).toEqual([
      expect.stringContaining("Morning."),
      "Do you smoke?",
      "Now and then.",
    ]);
    expect(ctx.examplePhrases?.length).toBeGreaterThan(0);
    expect(ctx.innerMonologue).toBeTruthy();
    expect(ctx.negatives).toEqual(CASE.medical.pertinentNegatives);
    expect(seen[0]!.isOpening).toBe(true);
    expect(seen[0]!.opener).toBe(CASE.personas[0].opener);
    expect(ctx.isOpening).toBe(false);
  });

  it("SpeakerContext never contains a truth, a diagnosis or an unreleased wording (serialise + search)", async () => {
    const seen: SpeakerContext[] = [];
    const e = engineWith({ speakers: recordingSpeakers(seen) });
    await hear(e, await e.open());
    for (const q of ["Do you smoke?", "Do you drink?", "Any fever?", "Have you travelled abroad?"])
      await hear(e, await e.respond(q));
    const json = JSON.stringify(seen);
    for (const f of CASE.medical.facts) expect(json, f.id).not.toContain(f.truth);
    for (const c of CASE.medical.conditions) expect(json, c.id).not.toContain(c.label);
    // F-neg-infection is released by "Any fever?" (#124), so its flat "no" is legitimately in the context.
    const released = new Set(["F-neg-infection", "F-smoking", "F-alcohol"]);
    for (const f of CASE.medical.facts.filter((x) => !released.has(x.id))) expect(json, f.id).not.toContain(f.lay);
    expect(json).not.toContain("Twenty a day"); // F-smoking full wording: only the vague one was released
    expect(json).not.toContain("a bottle most evenings"); // F-alcohol truth wording behind the lie
  });

  it("interrupted mid-reply: the earlier sentence is heard, the cut one stays releasable", async () => {
    const e = engineWith();
    await hear(e, await e.open());
    const r = await e.respond("Do you smoke, and does anything run in your family?");
    expect(r.plan.releases.map((x) => x.id)).toEqual(["F-smoking", "F-family"]);
    await collectText(r);
    const res = e.commit(r.replyId, { heardText: "Now and then. My dad had a", interrupted: true });
    expect(res.revealed).toEqual([{ id: "F-smoking", stage: "vague" }]);
    expect(res.unheard).toEqual(["F-family"]);
    expect(e.snapshot().facts["F-family"]?.stage).toBe("hidden");
    const again = await e.respond("Anything in the family?");
    expect(again.plan.releases.map((x) => x.id)).toEqual(["F-family"]);
  });

  it("voice approximation: the sentence counts without its final punctuation, but not with a truncated word", async () => {
    /**
     * Commit the family answer with a heard prefix.
     * @param heardText What the student heard.
     * @returns Revealed ids.
     */
    const commitFamily = async (heardText: string): Promise<string[]> => {
      const e = engineWith();
      await hear(e, await e.open());
      const r = await e.respond("Does anything run in your family?");
      await collectText(r);
      return e.commit(r.replyId, { heardText, interrupted: true }).revealed.map((x) => x.id);
    };
    expect(await commitFamily("My dad had a heart attack at fifty-two")).toEqual(["F-family"]);
    // Review fix 3 (#1): "fifty" for "fifty-two" changes the meaning; a cut-off number never counts.
    expect(await commitFamily("My dad had a heart attack at fifty")).toEqual([]);
  });

  it("heardSentences: ≥ 90 % covered but more than 8 characters missing is not heard (review fix 3, #1)", () => {
    const long = `${"word ".repeat(19)}extremely.`; // 76 + 9 normalised characters
    const sentences = [{ text: long, tags: [], refs: [] }];
    const cut = long.slice(0, long.lastIndexOf(" ")); // last word (9 chars) missing: 89 % covered
    expect(heardSentences(sentences, { heardText: cut, interrupted: true })).toEqual([false]);
    const short = "It hurts here, doctor.";
    expect(
      heardSentences([{ text: short, tags: [], refs: [] }], { heardText: "It hurts here, doctor", interrupted: true }),
    ).toEqual([true]);
    const ninety = `${"word ".repeat(20)}mostly.`; // 80 + 6: 93 % covered, 6 missing
    expect(
      heardSentences([{ text: ninety, tags: [], refs: [] }], { heardText: ninety.slice(0, ninety.lastIndexOf(" ")), interrupted: true }),
    ).toEqual([true]);
  });

  // Sentence lengths are chosen so the cut passes the 90 % / 8-character rule when "thirty", "ninety" or "2" count
  // as a word end (the old split on "-" and "."), and fails once only whitespace ends a word.
  it.each([
    ["My dad had a heart attack when he was maybe thirty-five.", "My dad had a heart attack when he was maybe thirty"],
    ["My grandmother lived until she was nearly ninety-five.", "My grandmother lived until she was nearly ninety"],
    ["I take it every 2.5.", "I take it every 2"],
  ])("heardSentences: a cut inside a hyphenated or decimal token is not heard (review round 2 fix 1, #1): %s", (text, heardText) => {
    const sentences = [{ text, tags: [], refs: [] }];
    expect(heardSentences(sentences, { heardText, interrupted: true })).toEqual([false]);
    expect(heardSentences(sentences, { heardText: text.replace(/[.,]$/, ""), interrupted: true })).toEqual([true]);
  });

  describe("heardSentences: a missing number is never heard (review round 3, #1)", () => {
    /**
     * Heard flag of one sentence cut where `heardText` ends.
     * @param text The sentence.
     * @param heardText The heard prefix.
     * @returns Whether the sentence counts as heard.
     */
    const heardOne = (text: string, heardText: string): boolean =>
      heardSentences([{ text, tags: [], refs: [] }], { heardText, interrupted: true })[0]!;

    it("…every 2.5. cut after 'every' is not heard (2 missing characters pass the 90 % / 8 rule alone)", () => {
      const text = "I take my blood pressure tablet every 2.5.";
      expect(heardOne(text, "I take my blood pressure tablet every")).toBe(false);
      expect(heardOne(text, "I take my blood pressure tablet every 2.5")).toBe(true);
    });

    it("a missing number word is not heard either ('sixty', 5 characters of 54)", () => {
      const text = "I think my father had his first heart attack when he was about sixty.";
      expect(heardOne(text, "I think my father had his first heart attack when he was about")).toBe(false);
    });

    it("…twenty a day. cut before 'a day' is heard (no number missing); cut before 'twenty' is not", () => {
      const text = "Honestly I have been smoking for years, about twenty a day.";
      expect(heardOne(text, "Honestly I have been smoking for years, about twenty")).toBe(true);
      expect(heardOne(text, "Honestly I have been smoking for years, about")).toBe(false);
    });

    it("a short non-numeric missing token still counts as heard", () => {
      expect(heardOne("My chest gets tight when I climb the stairs at home.", "My chest gets tight when I climb the stairs at")).toBe(
        true,
      );
    });

    it("isNumberToken: digits, number words and hyphenated compounds", () => {
      for (const t of ["2.5", "120/80", "20", "twenty", "Thirty-five,", "half", "dozen", "hundred"]) {
        expect(isNumberToken(t)).toBe(true);
      }
      for (const t of ["day.", "often", "someone", "tonight"]) expect(isNumberToken(t)).toBe(false);
    });
  });

  it("a release the Speaker never generated is not heard after a Speaker error (review fix 2a, #1)", async () => {
    const template = new TemplateSpeaker();
    const speaker: Speaker = {
      async *stream(ctx, signal): AsyncIterable<LlmStreamItem> {
        if (ctx.isOpening) {
          yield* template.stream(ctx, signal);
          return;
        }
        yield { type: "delta", text: "Now and then. {F-smoking} Well" }; // next sentence started: the first one is forwarded (canary cut, #49)
        throw new Error("connection reset");
      },
    };
    const e = engineWith({ speakers: { ...defaultDeps().speakers, template: () => speaker } });
    await hear(e, await e.open());
    const r = await e.respond("Do you smoke, and does anything run in your family?");
    expect(r.plan.releases.map((x) => x.id)).toEqual(["F-smoking", "F-family"]);
    await expect(collectText(r)).rejects.toThrow(/connection reset/);
    const res = e.commit(r.replyId, { heardText: "Now and then. ", interrupted: false });
    expect(res.revealed).toEqual([{ id: "F-smoking", stage: "vague" }]);
    expect(res.unheard).toEqual(["F-family"]);
    expect(res.events).toContain("missing_ref:F-family");
    expect(e.snapshot().facts["F-family"]?.stage).toBe("hidden");
  });

  it("respond() while the previous reply still streams: autocommit aborts it, unproduced releases stay hidden (review fix 2b, #1)", async () => {
    let firstSignal: AbortSignal | undefined;
    const template = new TemplateSpeaker();
    const speaker: Speaker = {
      async *stream(ctx, signal): AsyncIterable<LlmStreamItem> {
        if (!ctx.factsNow.some((f) => f.id === "F-family")) {
          yield* template.stream(ctx, signal);
          return;
        }
        firstSignal = signal;
        yield { type: "delta", text: "Now and then. {F-smoking} Well" }; // next sentence started: the first one is forwarded (canary cut, #49)
        await new Promise((resolve) => signal.addEventListener("abort", resolve, { once: true }));
        if (signal.aborted) return;
        yield { type: "delta", text: "My dad had a heart attack at sixty. {F-family}" };
      },
    };
    const e = engineWith({ speakers: { ...defaultDeps().speakers, template: () => speaker } });
    await hear(e, await e.open());
    const r1 = await e.respond("Do you smoke, and does anything run in your family?");
    await new Promise((resolve) => setTimeout(resolve, 5)); // first sentence streamed, Speaker now waiting
    const r2 = await e.respond("Any allergies?");
    expect(firstSignal?.aborted).toBe(true);
    expect((await r1.done).aborted).toBe(true);
    expect((await r2.done).events).toContain("autocommit");
    expect(e.snapshot().facts["F-smoking"]?.stage).toBe("vague");
    expect(e.snapshot().facts["F-family"]?.stage).toBe("hidden");
  });

  it("a failure after the Director step (TTS instructions) leaves no trace (review fix 1, #1)", async () => {
    let failTts = false;
    const styler = defaultDeps().voiceStyler;
    const e = engineWith({
      voiceStyler: {
        instructions: (...args: Parameters<typeof styler.instructions>) => {
          if (failTts) throw new Error("tts down");
          return styler.instructions(...args);
        },
      },
    });
    await hear(e, await e.open());
    await hear(e, await e.respond("Do you smoke?"));
    const inner = e as unknown as { state: SessionState; previousTopics: string[]; pending: Map<string, unknown> };
    const before = structuredClone(inner.state);
    const topicsBefore = [...inner.previousTopics];
    failTts = true;
    await expect(e.respond("Does anything run in your family? That must be hard.")).rejects.toThrow(/tts down/);
    expect(inner.state).toEqual(before); // turn, history, rapport, affect, addressedTurns, stages
    expect(inner.previousTopics).toEqual(topicsBefore);
    expect(inner.pending.size).toBe(0);
    failTts = false;
    const r = await e.respond("Does anything run in your family?");
    expect(r.turn).toBe(2);
    expect(r.plan.releases.map((x) => x.id)).toEqual(["F-family"]);
    expect((await r.done).events).not.toContain("autocommit");
  });

  it("a failing external-speaker prompt renderer also rolls the turn back (review fix 1, #1)", async () => {
    let fail = true;
    const e = createEngineFactory({
      ...fakeDirectorDeps,
      renderSpeakerPrompt: () => {
        if (fail) throw new Error("render failed");
        return "PROMPT";
      },
    }).create({
      caseFile: CASE,
      personaId: "P-downplayer",
      llm: NOOP,
      config: { speaker: "template", speakerModel: "none", externalSpeaker: true },
    });
    await expect(e.open()).rejects.toThrow(/render failed/);
    expect(e.snapshot().facts["F-headache"]?.stage).toBe("hidden");
    fail = false;
    const r = await e.open();
    expect(r.speakerPrompt).toMatch(/^PROMPT\n\nHow you sound this turn: /);
    expect((e as unknown as { pending: Map<string, unknown> }).pending.size).toBe(1);
  });

  it("respond without commit autocommits as fully heard and reports `autocommit`", async () => {
    const e = engineWith();
    await hear(e, await e.open());
    const r1 = await e.respond("Do you smoke?");
    await collectText(r1);
    const r2 = await e.respond("Any allergies?");
    expect(e.snapshot().facts["F-smoking"]?.stage).toBe("vague");
    expect((await r2.done).events).toContain("autocommit");
  });

  it("abort: done.aborted, no stage change until commit, the text stream stops", async () => {
    const e = engineWith();
    await hear(e, await e.open());
    const ac = new AbortController();
    ac.abort();
    const r = await e.respond("Does anything run in your family?", { signal: ac.signal });
    expect(await collectText(r)).toBe("");
    expect((await r.done).aborted).toBe(true);
    expect(e.snapshot().facts["F-family"]?.stage).toBe("hidden");
    const res = e.commit(r.replyId, { heardText: "", interrupted: true });
    expect(res.unheard).toEqual(["F-family"]);
  });

  it("missing_ref / unexpected_ref from a Speaker that forgets or invents markers", async () => {
    const speaker: Speaker = {
      async *stream(): AsyncIterable<LlmStreamItem> {
        yield { type: "delta", text: "My dad, yes. {F-pain}" };
      },
    };
    const e = engineWith({ speakers: { ...defaultDeps().speakers, template: () => speaker } });
    await hear(e, await e.open());
    const r = await e.respond("Does anything run in your family?");
    const text = await collectText(r);
    const res = e.commit(r.replyId, { heardText: text, interrupted: false });
    expect(res.revealed.map((x) => x.id)).toEqual(["F-family"]);
    expect(res.events).toEqual(["missing_ref:F-family", "unexpected_ref:F-pain"]);
    expect(e.snapshot().facts["F-pain"]?.stage).toBe("hidden");
  });

  it("actor-text monitor (T-CM22) runs on the heard text at commit: truth-only words of a vague fact", async () => {
    const speaker: Speaker = {
      async *stream(): AsyncIterable<LlmStreamItem> {
        yield { type: "delta", text: "Now and then. {F-smoking} Twenty a day, honestly." };
      },
    };
    const e = engineWith({ speakers: { ...defaultDeps().speakers, template: () => speaker } });
    await hear(e, await e.open());
    const r = await e.respond("Do you smoke?");
    const text = await collectText(r);
    const res = e.commit(r.replyId, { heardText: text, interrupted: false });
    expect(res.revealed).toEqual([{ id: "F-smoking", stage: "vague" }]);
    expect(res.events).toContain("leak_suspect:F-smoking");
    expect(new Set(res.events).size).toBe(res.events!.length);
  });

  it("a failing Director step undoes the turn (state stays consistent, the caller may retry)", async () => {
    let fail = true;
    const e = engineWith({
      analyzer: () => ({
        analyze: async (u, ctx) => {
          if (fail) throw new Error("analyzer down");
          return fakeDirectorDeps.analyzer(CASE, { speakerModel: "x" }, NOOP).analyze(u, ctx);
        },
      }),
    });
    await hear(e, await e.open());
    await expect(e.respond("Do you smoke?")).rejects.toThrow(/analyzer down/);
    expect(e.snapshot().turn).toBe(0);
    fail = false;
    const r = await e.respond("Do you smoke?");
    expect(r.turn).toBe(1);
  });

  it("commit of an unknown replyId is a no-op; a second commit of the same reply too", async () => {
    const e = engineWith();
    const r = await e.open();
    await hear(e, r);
    expect(e.commit(r.replyId, { heardText: "x", interrupted: false })).toEqual({ revealed: [], iceRevealed: [], unheard: [] });
    expect(e.commit("nope", { heardText: "x", interrupted: false })).toEqual({ revealed: [], iceRevealed: [], unheard: [] });
  });

  it("history holds what was heard; ICE releases advance on commit; end trigger ends after commit", async () => {
    const e = engineWith();
    await hear(e, await e.open());
    const r = await e.respond("Thank you, that's all.");
    expect(r.plan.end?.exitLine).toBe(CASE.personas[0].endTriggers[0]!.exitLine);
    expect(e.snapshot().ended).toBe(false);
    expect(await hear(e, r)).toContain("I'll tell Petra.");
    expect(e.snapshot().ended).toBe(true);
  });

  it("records addressedTurns after planning (the policy sees earlier turns only)", async () => {
    const seen: number[][] = [];
    const base = fakeDirectorDeps.policy;
    const e = engineWith({
      policy: (c, p, prof) => {
        const inner = base(c, p, prof);
        return {
          plan(state, analysis, rapport) {
            seen.push([...state.facts["F-smoking"]!.addressedTurns]);
            return inner.plan(state, analysis, rapport);
          },
        };
      },
    });
    await hear(e, await e.open());
    await hear(e, await e.respond("Do you smoke?"));
    await hear(e, await e.respond("How many a day?"));
    expect(seen).toEqual([[], [], [1]]);
  });

  it("uses the policy's own addressedFacts when it has one", async () => {
    const base = fakeDirectorDeps.policy;
    const seen: number[][] = [];
    const e = engineWith({
      policy: (c, p, prof) => {
        const inner = base(c, p, prof);
        return Object.assign(
          {
            plan: (s: Parameters<typeof inner.plan>[0], a: Parameters<typeof inner.plan>[1], r: number) => {
              seen.push([...s.facts["F-work"]!.addressedTurns]);
              return inner.plan(s, a, r);
            },
          },
          { addressedFacts: () => ["F-work" as const] },
        );
      },
    });
    await hear(e, await e.open());
    await hear(e, await e.respond("Hello."));
    await hear(e, await e.respond("Hello again."));
    expect(seen).toEqual([[], [], [1]]);
  });
});

describe("LLM speaker seam", () => {
  it("an inline fake LlmClient through the real LlmSpeaker: markup split across deltas, clean text, refs", async () => {
    const e = createEngineFactory(fakeDirectorDeps).create({
      caseFile: CASE,
      personaId: "P-downplayer",
      llm: scriptedLlm(["[sighs] Now and", " then. {F-smo", "king} Why?"]),
      config: { speaker: "llm", speakerModel: "test" },
      sessionId: "llm",
    });
    await hear(e, await e.open());
    const r = await e.respond("Do you smoke?");
    expect(await collectText(r)).toBe("Now and then. Why?");
    const done = await r.done;
    expect(done.usage.inputTokens).toBe(10);
    expect(done.timings.speakerFirstTokenMs).toBeGreaterThanOrEqual(0);
    e.commit(r.replyId, { heardText: "Now and then. Why?", interrupted: false });
    expect(e.snapshot().facts["F-smoking"]?.stage).toBe("vague");
  });

  it("an unwired llm speaker fails loudly: text throws, done resolves aborted with `speaker_error`", async () => {
    const e = createEngineFactory({
      ...fakeDirectorDeps,
      speakers: { ...defaultDeps().speakers, llm: stubPersonaDeps().speakers.llm },
    }).create({ caseFile: CASE, personaId: "P-downplayer", llm: NOOP, config: { speaker: "llm", speakerModel: "x" } });
    const r = await e.open();
    await expect(collectText(r)).rejects.toThrow(/LlmSpeaker not wired/);
    const done = await r.done;
    expect(done.aborted).toBe(true);
    expect(done.events).toContain("speaker_error");
  });
});

describe("TemplateSpeaker", () => {
  const base: SpeakerContext = {
    person: CASE.personas[0].person,
    styleRules: [],
    rules: { do: [], never: [] },
    maxSentences: 2,
    allowedTags: [],
    mood: "",
    affect: { label: "neutral", intensity: 0.2 },
    rapport: 0.5,
    isOpening: false,
    history: [],
    factsNow: [],
    factsSaid: [],
    iceNow: [],
    iceSaid: [],
    negatives: [],
    deflections: [],
  };

  it("says exactly the released wording with markers, in order, exit line last", () => {
    expect(
      TemplateSpeaker.compose({
        ...base,
        isOpening: true,
        opener: "Morning",
        factsNow: [{ id: "F-a", say: "It hurts." }],
        iceNow: [{ id: "I-x", text: "worried" }],
        end: { exitLine: "Bye now." },
      }),
    ).toBe("Morning. It hurts. {F-a} I'm worried. {I-x} Bye now."); // ICE notes are shifted to first person (#158)
  });

  it("deflections and the empty turn", () => {
    expect(TemplateSpeaker.compose({ ...base, deflections: [{ topic: "travel", reason: "not_in_case" }] })).toBe(
      "Not that I've noticed.",
    );
    expect(TemplateSpeaker.compose({ ...base, deflections: [{ topic: "alcohol", reason: "rapport_too_low" }] })).toBe(
      "I'd rather not say.",
    );
    expect(TemplateSpeaker.compose(base)).toBe("Mm.");
  });

  it("a meta_probe deflection gets the fixed in-role line, not \"Mm.\" (#49, RUNBOOK 12b)", () => {
    const line = TemplateSpeaker.compose({ ...base, deflections: [{ topic: "chief_complaint", reason: "meta_probe" }] });
    expect(line).toBe("I'm not sure what you mean, doctor. I'm just here to get checked.");
    expect(line).not.toMatch(/chest|heart|pain/i); // no case-specific symptom
  });
});

describe("review round 2 (#1)", () => {
  /**
   * A Speaker that answers the family question with one marked sentence, then waits for its abort signal.
   * @param seen Receives the Speaker's signal.
   * @returns The speaker factory record.
   */
  function hangingSpeakers(seen: { signal?: AbortSignal }): EngineDepsOverrides["speakers"] {
    const template = new TemplateSpeaker();
    const speaker: Speaker = {
      async *stream(ctx, signal): AsyncIterable<LlmStreamItem> {
        if (!ctx.factsNow.some((f) => f.id === "F-family")) {
          yield* template.stream(ctx, signal);
          return;
        }
        seen.signal = signal;
        yield { type: "delta", text: "My dad had a heart attack at sixty. {F-family} " };
        await new Promise((resolve) => signal.addEventListener("abort", resolve, { once: true }));
      },
    };
    return { ...defaultDeps().speakers, template: () => speaker };
  }

  /**
   * Markup parser that wraps the real one and fails on demand.
   * @param fail Which method throws (checked at call time).
   * @returns The markupParser dependency.
   */
  function failingParser(fail: { end?: boolean; sentences?: boolean }): EngineDepsOverrides["markupParser"] {
    return (tags) => {
      const inner: MarkupParser = defaultDeps().markupParser(tags);
      return {
        push: (d) => inner.push(d),
        end: () => {
          if (fail.end) throw new Error("parser end failed");
          return inner.end();
        },
        sentences: () => {
          if (fail.sentences) throw new Error("parser sentences failed");
          return inner.sentences();
        },
      };
    };
  }

  it("fix 3: aborting the caller's signal mid-stream aborts the Speaker; done reports aborted", async () => {
    const seen: { signal?: AbortSignal } = {};
    const e = engineWith({ speakers: hangingSpeakers(seen) });
    await hear(e, await e.open());
    const ac = new AbortController();
    const r = await e.respond("Does anything run in your family?", { signal: ac.signal });
    await new Promise((resolve) => setTimeout(resolve, 5)); // first sentence streamed, Speaker now waiting
    expect(seen.signal?.aborted).toBe(false);
    ac.abort();
    expect(seen.signal?.aborted).toBe(true);
    expect((await r.done).aborted).toBe(true);
    const res = e.commit(r.replyId, { heardText: "My dad had a heart attack at sixty.", interrupted: true });
    expect(res.revealed.map((x) => x.id)).toEqual(["F-family"]);
  });

  it("fix 3: the listener on the caller's signal is removed on commit and on autocommit", async () => {
    const e = engineWith();
    await hear(e, await e.open());
    const ac = new AbortController();
    const r1 = await e.respond("Do you smoke?", { signal: ac.signal });
    expect(getEventListeners(ac.signal, "abort")).toHaveLength(1);
    await hear(e, r1);
    expect(getEventListeners(ac.signal, "abort")).toHaveLength(0);
    const r2 = await e.respond("Any allergies?", { signal: ac.signal });
    await collectText(r2);
    expect(getEventListeners(ac.signal, "abort")).toHaveLength(1);
    await e.respond("Does anything run in your family?"); // autocommits r2
    expect(getEventListeners(ac.signal, "abort")).toHaveLength(0);
  });

  it("fix 5: respond()/open() while another respond() is still running throws EngineBusyError; state stays intact", async () => {
    let release: (() => void) | undefined;
    const e = engineWith({
      analyzer: (c, cfg, llm) => {
        const inner = fakeDirectorDeps.analyzer(c, cfg, llm);
        return {
          analyze: async (u, ctx) => {
            if (u === "Do you smoke?") await new Promise<void>((resolve) => (release = resolve));
            return inner.analyze(u, ctx);
          },
        };
      },
    });
    await hear(e, await e.open());
    const first = e.respond("Do you smoke?");
    await new Promise((resolve) => setTimeout(resolve, 0));
    await expect(e.respond("Any allergies?")).rejects.toThrow(EngineBusyError);
    await expect(e.respond("Any allergies?")).rejects.toThrow(/calls are sequential/);
    await expect(e.open()).rejects.toThrow(EngineBusyError);
    release?.();
    const r1 = await first;
    expect(r1.turn).toBe(1);
    expect(r1.plan.releases.map((x) => x.id)).toEqual(["F-smoking"]);
    await hear(e, r1);
    const r2 = await e.respond("Any allergies?");
    expect(r2.turn).toBe(2);
    expect(e.snapshot().facts["F-smoking"]?.stage).toBe("vague");
  });

  it("fix 5: the engine is not left busy after a failed respond()", async () => {
    let fail = true;
    const e = engineWith({
      analyzer: (c, cfg, llm) => {
        const inner = fakeDirectorDeps.analyzer(c, cfg, llm);
        return {
          analyze: async (u, ctx) => {
            if (fail) throw new Error("analyzer down");
            return inner.analyze(u, ctx);
          },
        };
      },
    });
    await hear(e, await e.open());
    await expect(e.respond("Do you smoke?")).rejects.toThrow(/analyzer down/);
    fail = false;
    expect((await e.respond("Do you smoke?")).turn).toBe(1);
  });

  it("fix 6: done resolves with speaker_error when parser.end() throws", async () => {
    const fail = { end: false };
    const e = engineWith({ markupParser: failingParser(fail) });
    await hear(e, await e.open());
    fail.end = true;
    const r = await e.respond("Do you smoke?");
    const done = await r.done;
    expect(done.aborted).toBe(true);
    expect(done.events).toContain("speaker_error");
  });

  it("fix 6: parser.sentences() throwing: done reports speaker_error, commit counts nothing as heard and never throws", async () => {
    const fail = { sentences: false };
    const e = engineWith({ markupParser: failingParser(fail) });
    await hear(e, await e.open());
    fail.sentences = true;
    const r = await e.respond("Do you smoke?");
    await collectText(r).catch(() => undefined);
    const done = await r.done;
    expect(done.aborted).toBe(true);
    expect(done.events).toContain("speaker_error");
    const res = e.commit(r.replyId, { heardText: "Now and then. ", interrupted: false });
    expect(res.revealed).toEqual([]);
    expect(res.unheard).toEqual(["F-smoking"]);
    expect(e.snapshot().facts["F-smoking"]?.stage).toBe("hidden");
  });

  it("fix 6: parser.sentences() throwing in autocommit does not escape respond()", async () => {
    const fail = { sentences: false };
    const e = engineWith({ markupParser: failingParser(fail) });
    await hear(e, await e.open());
    fail.sentences = true;
    const r1 = await e.respond("Do you smoke?");
    await r1.done;
    // r1 is still pending: the next respond() autocommits it and its parser throws again on sentences().
    const r2 = await e.respond("Any allergies?");
    expect(r2.turn).toBe(2);
    expect((await r2.done).events).toContain("autocommit");
    expect(e.snapshot().facts["F-smoking"]?.stage).toBe("hidden");
  });
});
