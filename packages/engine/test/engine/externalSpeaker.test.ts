/**
 * T-CM2 S1.5b: external speaker (pipeline A, D-CM14; CONTRACTS §5 0.1.3). No Speaker call, empty text,
 * `speakerPrompt` from `renderSpeakerPrompt` (no hidden truth), marker-free commit by heard-text matching.
 */
import { describe, expect, it } from "vitest";
import type { PatientEngine, Speaker, SpeakerContext } from "@vip/shared";
import { collectText, loadRepoCase } from "@vip/shared/testing/contract";
import { plainSpeakerPrompt } from "../../src/engine/context.js";
import { defaultDeps } from "../../src/engine/deps.js";
import { createEngineFactory, type EngineDepsOverrides } from "../../src/engine/factory.js";
import { fakeDirectorDeps } from "./fakes.js";

const CASE = loadRepoCase("angina-stable-001");

/**
 * External-speaker engine with the opener committed as heard.
 * @param extra Overrides.
 * @returns The engine and the number of Speaker calls so far.
 */
async function opened(extra: EngineDepsOverrides = {}): Promise<{ e: PatientEngine; calls: () => number }> {
  let calls = 0;
  const spy: Speaker = {
    async *stream() {
      calls++;
    },
  };
  const e = createEngineFactory({
    ...fakeDirectorDeps,
    speakers: { ...defaultDeps().speakers, template: () => spy },
    ...extra,
  }).create({
    caseFile: CASE,
    personaId: "P-downplayer",
    llm: { stream: async function* () {} },
    config: { speaker: "template", speakerModel: "none", externalSpeaker: true },
    sessionId: "x",
  });
  const r = await e.open();
  e.commit(r.replyId, { heardText: CASE.personas[0].opener, interrupted: false });
  return { e, calls: () => calls };
}

describe("external speaker", () => {
  it("skips the Speaker: empty text, finished done, speakerPrompt with released wording and no hidden truth", async () => {
    const { e, calls } = await opened();
    const r = await e.respond("Do you smoke?");
    expect(await collectText(r)).toBe("");
    const done = await r.done;
    expect(done).toMatchObject({ raw: "", clean: "", sentences: [], aborted: false });
    expect(typeof done.timings.marks?.replyEnd).toBe("number");
    expect(calls()).toBe(0);
    expect(r.speakerPrompt).toContain("Now and then.");
    for (const f of CASE.medical.facts) expect(r.speakerPrompt, f.id).not.toContain(f.truth);
    expect(r.speakerPrompt).not.toContain("Twenty a day");
    expect(r.speakerPrompt).not.toMatch(/\{F-/);
  });

  it("uses deps.renderSpeakerPrompt with this turn's context", async () => {
    const seen: SpeakerContext[] = [];
    const { e } = await opened({ renderSpeakerPrompt: (ctx) => (seen.push(ctx), "PROMPT") });
    const r = await e.respond("Do you smoke?");
    expect(r.speakerPrompt).toMatch(/^PROMPT\n\nHow you sound this turn: /); // + #75 step 6 delivery line
    expect(seen.at(-1)!.factsNow).toEqual([{ id: "F-smoking", say: "Now and then.", stage: "vague" }]);
  });

  it("#75 step 6: the speakerPrompt carries the VoiceStyler's affect + delivery wording of this turn", async () => {
    const { e } = await opened({
      voiceStyler: { instructions: (_v, a) => `DELIVERY-${a.label}`, speed: () => 1 },
    });
    const r = await e.respond("Do you smoke?");
    expect(r.speakerPrompt).toMatch(/How you sound this turn: DELIVERY-\w+$/);
  });

  it("the stand-in renderer dumps only context wording", () => {
    const text = plainSpeakerPrompt({
      person: CASE.personas[0].person,
      styleRules: [],
      rules: { do: [], never: [] },
      maxSentences: 2,
      allowedTags: [],
      mood: "tired",
      affect: { label: "neutral", intensity: 0.2 },
      rapport: 0.4,
      isOpening: false,
      studentUtterance: "Do you smoke?",
      history: [],
      factsNow: [{ id: "F-smoking", say: "Now and then." }],
      factsSaid: [],
      iceNow: [],
      iceSaid: [],
      negatives: ["no fever"],
      deflections: [],
    });
    expect(text).toContain("Say: Now and then.");
    expect(text).not.toContain("F-smoking");
  });

  it("commit: a matching transcript reveals; the next plan sees the committed stage", async () => {
    const { e } = await opened();
    const r1 = await e.respond("Do you smoke?");
    const c1 = e.commit(r1.replyId, { heardText: "Oh, now and then, you know.", interrupted: false });
    expect(c1).toEqual({ revealed: [{ id: "F-smoking", stage: "vague" }], iceRevealed: [], unheard: [] });
    const r2 = await e.respond("How many a day?");
    expect(r2.plan.releases.map((x) => [x.id, x.toStage])).toEqual([["F-smoking", "full"]]);
  });

  it("commit: a paraphrase without a match counts if not interrupted (unconfirmed_release)", async () => {
    const { e } = await opened();
    const r = await e.respond("Does anything run in your family?");
    const c = e.commit(r.replyId, { heardText: "Yes, heart trouble on my side.", interrupted: false });
    expect(c.revealed.map((x) => x.id)).toEqual(["F-family"]);
    expect(c.events).toEqual(["unconfirmed_release:F-family"]);
  });

  it("commit: interrupted without a match stays unheard and releasable", async () => {
    const { e } = await opened();
    const r = await e.respond("Does anything run in your family?");
    const c = e.commit(r.replyId, { heardText: "Well, I", interrupted: true });
    expect(c.unheard).toEqual(["F-family"]);
    expect(e.snapshot().facts["F-family"]?.stage).toBe("hidden");
    const again = await e.respond("Anything in the family?");
    expect(again.plan.releases.map((x) => x.id)).toEqual(["F-family"]);
  });

  it("commit: a hidden, unreleased fact in the transcript is a leak_suspect and is never revealed", async () => {
    const { e } = await opened();
    const r = await e.respond("Do you smoke?");
    const c = e.commit(r.replyId, {
      heardText: "Now and then. My dad had a heart attack at sixty, you know.",
      interrupted: false,
    });
    expect(c.revealed.map((x) => x.id)).toEqual(["F-smoking"]);
    expect(c.events).toEqual(["leak_suspect:F-family"]);
    expect(e.snapshot().facts["F-family"]?.stage).toBe("hidden");
  });
});
