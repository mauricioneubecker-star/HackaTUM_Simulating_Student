/**
 * Runs the shared PatientEngine contract suite against the fake engine, imported through the
 * public package subpaths (as callers do). The real engine (T-CM2) runs the same suite:
 * `runEngineContract("real engine", createEngineFactory(), …)` in packages/engine/test/.
 */
import { describe, expect, it } from "vitest";
import { MARKUP_PATTERNS } from "@vip/shared";
import { fakeEngineFactory } from "@vip/shared/testing";
import { collectText, loadRepoCase, runEngineContract } from "@vip/shared/testing/contract";

runEngineContract("fake engine", fakeEngineFactory);

describe("fake engine specifics (wording)", () => {
  const caseFile = loadRepoCase("angina-stable-001");

  /**
   * Create a fresh fake engine for the downplayer persona.
   * @returns Engine.
   */
  function engine() {
    return fakeEngineFactory.create({
      caseFile,
      personaId: "P-downplayer",
      llm: { stream: async function* () {} },
      config: { speakerModel: "none" },
      sessionId: "test",
    });
  }

  it("says the persona opener and the vague wording verbatim", async () => {
    const e = engine();
    const r0 = await e.open();
    expect(await collectText(r0)).toBe(caseFile.personas[0].opener);
    e.commit(r0.replyId, { heardText: caseFile.personas[0].opener, interrupted: false });
    expect(await collectText(await e.respond("Do you smoke?"))).toBe("Now and then.");
  });

  it("stops streaming when the signal aborts; done reports aborted", async () => {
    const e = engine();
    const ac = new AbortController();
    const r = await e.open(ac.signal);
    let text = "";
    for await (const d of r.text) {
      text += d;
      ac.abort();
    }
    expect(text.length).toBeGreaterThan(0);
    expect(text.length).toBeLessThan(caseFile.personas[0].opener.length);
    const done = await r.done;
    expect(done.aborted).toBe(true);
    expect(done.clean).toBe(text);
  });

  it("answers an unknown topic with a lay negative", async () => {
    const e = engine();
    expect(await collectText(await e.respond("Have you travelled to the tropics?"))).toBe("Not that I've noticed.");
  });
});

describe("Speaker markup patterns", () => {
  it("finds emotion tags and fact/ICE refs", () => {
    const raw = "[sighs] Twenty a day, for thirty years. {F-smoking} I'm scared. {I-concern}";
    expect([...raw.matchAll(MARKUP_PATTERNS.tag)].map((m) => m[1])).toEqual(["sighs"]);
    expect([...raw.matchAll(MARKUP_PATTERNS.ref)].map((m) => m[1])).toEqual(["F-smoking", "I-concern"]);
  });
});

describe("fake engine externalSpeaker (CONTRACTS §5 0.1.3, T-CM10)", () => {
  const caseFile = loadRepoCase("angina-stable-001");

  /**
   * Create a fresh fake engine with `externalSpeaker` set.
   * @returns Engine.
   */
  function external() {
    return fakeEngineFactory.create({
      caseFile,
      personaId: "P-downplayer",
      llm: { stream: async function* () {} },
      config: { speakerModel: "none", externalSpeaker: true },
      sessionId: "ext",
    });
  }

  it("gives an empty text stream and a 'Say exactly:' speakerPrompt", async () => {
    const e = external();
    const r0 = await e.open();
    expect(r0.speakerPrompt).toBe(`Say exactly: ${caseFile.personas[0].opener}`);
    expect(await collectText(r0)).toBe("");
    e.commit(r0.replyId, { heardText: caseFile.personas[0].opener, interrupted: false });
    const r1 = await e.respond("Do you smoke?");
    expect(r1.speakerPrompt).toBe("Say exactly: Now and then.");
    expect(await collectText(r1)).toBe("");
    expect((await r1.done).aborted).toBe(false);
  });

  it("leaves speakerPrompt unset without externalSpeaker", async () => {
    const e = fakeEngineFactory.create({
      caseFile,
      personaId: "P-downplayer",
      llm: { stream: async function* () {} },
      config: { speakerModel: "none" },
      sessionId: "plain",
    });
    expect((await e.respond("Do you smoke?")).speakerPrompt).toBeUndefined();
  });

  it("commits on the heard transcript without markers: uninterrupted reveals, interrupted miss stays releasable, interrupted match reveals", async () => {
    const e = external();
    const first = await e.respond("Do you smoke?");
    const id = first.plan.releases[0]!.id;
    expect(e.commit(first.replyId, { heardText: "Sometimes, yes.", interrupted: false }).revealed.map((r) => r.id)).toEqual([id]);
    const cut = await e.respond("How many cigarettes a day?");
    const cutId = cut.plan.releases[0]!.id;
    const miss = e.commit(cut.replyId, { heardText: "Well, I", interrupted: true });
    expect(miss.revealed).toEqual([]);
    expect(miss.unheard).toEqual([cutId]);
    const again = await e.respond("How many cigarettes a day?");
    const said = again.speakerPrompt!.replace("Say exactly: ", "");
    expect(e.commit(again.replyId, { heardText: said.toUpperCase(), interrupted: true }).revealed.length).toBe(1);
  });
});
