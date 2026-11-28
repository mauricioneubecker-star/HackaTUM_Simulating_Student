/**
 * Contract tests for the PatientEngine interface, run against the fake engine.
 * The real engine (T-CM2) must pass the same behaviours (copy into its suite).
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import type { MvpCaseFile } from "../src/case.js";
import type { PatientReply } from "../src/runtime.js";
import { MARKUP_PATTERNS } from "../src/runtime.js";
import { fakeEngineFactory } from "../src/testing/fakeEngine.js";

const caseFile = JSON.parse(
  readFileSync(join(import.meta.dirname, "../../../cases/angina-stable-001.case.json"), "utf8"),
) as MvpCaseFile;

/**
 * Collect a reply's streamed text.
 * @param reply Reply in flight.
 * @returns Full clean text.
 */
async function collect(reply: PatientReply): Promise<string> {
  let s = "";
  for await (const d of reply.text) s += d;
  return s;
}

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

describe("PatientEngine contract (fake engine)", () => {
  it("opens with the persona opener at turn 0", async () => {
    const e = engine();
    const r = await e.open();
    expect(r.turn).toBe(0);
    expect(await collect(r)).toBe(caseFile.personas[0].opener);
    expect(r.tts.voice).toBe("onyx");
  });

  it("vague_then_full: vague first, full on the second ask", async () => {
    const e = engine();
    e.commit((await e.open()).replyId, { heardText: "", interrupted: false });
    const r1 = await e.respond("Do you smoke?");
    const t1 = await collect(r1);
    expect(t1).toBe("Now and then.");
    expect(e.commit(r1.replyId, { heardText: t1, interrupted: false }).revealed).toEqual([
      { id: "F-smoking", stage: "vague" },
    ]);
    const r2 = await e.respond("How many cigarettes a day?");
    const t2 = await collect(r2);
    e.commit(r2.replyId, { heardText: t2, interrupted: false });
    expect(e.snapshot().facts["F-smoking"]?.stage).toBe("full");
  });

  it("lie: stated first, corrected on follow-up", async () => {
    const e = engine();
    const r1 = await e.respond("Do you drink alcohol?");
    expect(await collect(r1)).toBe("Just a glass at the weekend.");
    e.commit(r1.replyId, { heardText: "Just a glass at the weekend.", interrupted: false });
    expect(e.snapshot().facts["F-alcohol"]?.stage).toBe("untruth");
    const r2 = await e.respond("Really, only one glass of wine?");
    await collect(r2);
    e.commit(r2.replyId, { heardText: "", interrupted: false });
    expect(e.snapshot().facts["F-alcohol"]?.stage).toBe("corrected");
  });

  it("interrupted reply: released fact stays unheard and hidden", async () => {
    const e = engine();
    const r = await e.respond("Does anything run in your family?");
    await collect(r);
    const res = e.commit(r.replyId, { heardText: "My", interrupted: true });
    expect(res.unheard).toEqual(["F-family"]);
    expect(e.snapshot().facts["F-family"]?.stage).toBe("hidden");
  });

  it("closed world: unknown topic gets a lay negative and releases nothing", async () => {
    const e = engine();
    const r = await e.respond("Have you travelled to the tropics?");
    expect(await collect(r)).toBe("Not that I've noticed.");
    expect(r.plan.releases).toEqual([]);
  });
});

describe("Speaker markup patterns", () => {
  it("finds emotion tags and fact/ICE refs", () => {
    const raw = "[sighs] Twenty a day, for thirty years. {F-smoking} I'm scared. {I-concern}";
    expect([...raw.matchAll(MARKUP_PATTERNS.tag)].map((m) => m[1])).toEqual(["sighs"]);
    expect([...raw.matchAll(MARKUP_PATTERNS.ref)].map((m) => m[1])).toEqual(["F-smoking", "I-concern"]);
  });
});
