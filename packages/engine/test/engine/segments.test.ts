/**
 * #75 step 4 (CONTRACTS §5 0.1.27): `PatientReply.segments`, a per-sentence view of the one Speaker stream, independent
 * of `text`; instructions with tags, canary cut, abort, external speaker.
 */
import { describe, expect, it } from "vitest";
import type { LlmStreamItem, PatientEngine, PatientReply, Speaker } from "@vip/shared";
import { collectText, loadRepoCase } from "@vip/shared/testing/contract";
import { defaultDeps } from "../../src/engine/deps.js";
import { createEngineFactory, type EngineDepsOverrides } from "../../src/engine/factory.js";
import { startReply } from "../../src/engine/replyStream.js";
import { createMarkupParser } from "../../src/speaker/markupParser.js";
import { TemplateSpeaker } from "../../src/engine/stubs.js";
import { fakeDirectorDeps, scriptedLlm } from "./fakes.js";

const CASE = loadRepoCase("angina-stable-001");
const TAGS = ["sighs", "hesitates"] as const;

/**
 * Collect an async iterable.
 * @param it Iterable.
 * @returns Its items.
 */
async function all<T>(it: AsyncIterable<T>): Promise<T[]> {
  const out: T[] = [];
  for await (const x of it) out.push(x);
  return out;
}

/**
 * Engine whose non-opening replies stream the given deltas (a gate can hold the stream back after the first delta).
 * @param deltas Raw Speaker deltas for the reply.
 * @param extra Extra overrides.
 * @param gate Awaited between the first and the remaining deltas.
 * @param external External speaker mode.
 * @returns Engine with the opener committed.
 */
async function engineSaying(
  deltas: (ctx: { canary?: string }) => string[],
  extra: EngineDepsOverrides = {},
  gate?: Promise<void>,
  external = false,
): Promise<PatientEngine> {
  const template = new TemplateSpeaker();
  const speaker: Speaker = {
    async *stream(ctx, signal): AsyncIterable<LlmStreamItem> {
      if (ctx.isOpening) {
        yield* template.stream(ctx, signal);
        return;
      }
      const [first, ...rest] = deltas(ctx);
      yield { type: "delta", text: first! };
      if (gate) await Promise.race([gate, new Promise((r) => signal.addEventListener("abort", r, { once: true }))]);
      if (signal.aborted) return;
      for (const d of rest) yield { type: "delta", text: d };
    },
  };
  const e = createEngineFactory({
    ...fakeDirectorDeps,
    speakers: { ...defaultDeps().speakers, template: () => speaker },
    markupParser: (allowed) => createMarkupParser([...new Set([...allowed, ...TAGS])]),
    ...extra,
  }).create({
    caseFile: CASE,
    personaId: "P-downplayer",
    llm: scriptedLlm([]),
    config: { speaker: "template", speakerModel: "none", ...(external ? { externalSpeaker: true } : {}) },
    sessionId: "t",
  });
  const o = await e.open();
  e.commit(o.replyId, { heardText: await collectText(o), interrupted: false });
  return e;
}

/**
 * Let pending microtasks and timers run.
 * @returns Nothing.
 */
const tick = (): Promise<void> => new Promise((r) => setTimeout(r, 5));

describe("PatientReply.segments (#75)", () => {
  it("equal the parser's sentences in order; tags give instructions with the tag hint, no tags none", async () => {
    const e = await engineSaying(() => ["[sighs] Now and then. ", "{F-smoking} Mostly on the stairs. [hesitates] Why? "]);
    const r = await e.respond("Do you smoke?");
    expect(r.segments).toBeDefined();
    const segs = await all(r.segments!);
    const done = await r.done;
    expect(segs.map((s) => ({ text: s.text, tags: s.tags }))).toEqual(done.sentences.map((s) => ({ text: s.text, tags: s.tags })));
    expect(segs.map((s) => s.text)).toEqual(["Now and then.", "Mostly on the stairs.", "Why?"]);
    expect(segs[0]!.tags).toEqual(["sighs"]);
    expect(segs[0]!.instructions).toBe(
      defaultDeps().voiceStyler.instructions(e.profile.voice, r.plan.affect, ["sighs"]),
    );
    expect(segs[1]!).not.toHaveProperty("instructions");
    expect(segs[2]!.instructions).toBeDefined();
  });

  it("a sentence is not yielded before the next one starts; the last one comes at the end", async () => {
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    const e = await engineSaying(() => ["Now and then.", " Mostly on the stairs.", " Why?"], {}, gate);
    const r = await e.respond("Do you smoke?");
    const it = r.segments![Symbol.asyncIterator]();
    const first = it.next();
    let got = false;
    void first.then(() => (got = true));
    await tick();
    expect(got).toBe(false); // only one (still open) sentence so far
    release();
    expect((await first).value.text).toBe("Now and then.");
    expect((await it.next()).value.text).toBe("Mostly on the stairs.");
    expect((await it.next()).value.text).toBe("Why?"); // end of stream
    expect((await it.next()).done).toBe(true);
  });

  it("reading only text completes; reading only segments completes", async () => {
    const e = await engineSaying(() => ["Now and then. Mostly on the stairs."]);
    const r1 = await e.respond("Do you smoke?");
    expect(await collectText(r1)).toBe("Now and then. Mostly on the stairs.");
    await r1.done;
    e.commit(r1.replyId, { heardText: "Now and then. Mostly on the stairs.", interrupted: false });
    const r2 = await e.respond("And alcohol?");
    expect((await all(r2.segments!)).map((s) => s.text)).toEqual(["Now and then.", "Mostly on the stairs."]);
    await r2.done;
  });

  it("both views can be read concurrently", async () => {
    const e = await engineSaying(() => ["Now and then.", " Mostly on the stairs."]);
    const r = await e.respond("Do you smoke?");
    const [text, segs] = await Promise.all([collectText(r), all(r.segments!)]);
    expect(text).toBe("Now and then. Mostly on the stairs.");
    expect(segs.map((s) => s.text)).toEqual(["Now and then.", "Mostly on the stairs."]);
  });

  it("abort ends the segments", async () => {
    const gate = new Promise<void>(() => {}); // never released
    const e = await engineSaying(() => ["Now and then.", " Mostly on the stairs."], {}, gate);
    const ac = new AbortController();
    const r = await e.respond("Do you smoke?", { signal: ac.signal });
    const pending = all(r.segments!);
    await tick();
    ac.abort();
    expect(await pending).toEqual([]); // the open sentence is not complete
    expect((await r.done).aborted).toBe(true);
  });

  it("a Speaker error neither throws from segments nor leaves an unhandled rejection", async () => {
    const speaker: Speaker = {
      async *stream() {
        yield { type: "delta", text: "Now and then. Well" } as LlmStreamItem;
        throw new Error("boom");
      },
    };
    const parser = createMarkupParser([...TAGS]);
    const run = startReply({
      speaker,
      ctx: {} as never,
      parser,
      signal: new AbortController().signal,
      now: () => 0,
      t0: 0,
      base: { analyzeMs: 0, planMs: 0, brainMs: 0, guardMs: 0, marks: { brainEnd: 0, guardEnd: 0 }, events: [] },
    });
    expect((await all(run.segments!)).map((s) => s.text)).toEqual(["Now and then."]);
    expect((await run.done).aborted).toBe(true);
  });

  it("a sentence the canary cut never appears in segments", async () => {
    const e = await engineSaying((ctx) => [`Now and then. My code is ${ctx.canary}. `, "Mostly on the stairs."]);
    const r = await e.respond("Do you smoke?");
    const segs = await all(r.segments!);
    const done = await r.done;
    expect(done.events).toContain("canary_leak");
    expect(segs.map((s) => s.text)).toEqual(["Now and then.", "Mostly on the stairs."]);
    expect(await collectText(r)).not.toContain("code");
  });

  it("external speaker: no segments", async () => {
    const e = await engineSaying(() => ["x"], {}, undefined, true);
    const r = await e.respond("Do you smoke?");
    expect(r.segments).toBeUndefined();
  });
});
