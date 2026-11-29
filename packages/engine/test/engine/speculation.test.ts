/**
 * #218 (T-CM114): the speculative speaker. Units of `engine/speculate.ts` and the LLM speaker's fingerprint
 * (checkpoint 2). Fakes only; no network.
 */
import { describe, expect, it } from "vitest";
import type { LlmStreamItem, Speaker, SpeakerContext } from "@vip/shared";
import { createLlmSpeaker } from "../../src/speaker/llmSpeaker.js";
import {
  normaliseForSpec,
  SpecBreaker,
  specDiff,
  SpeculativeSpeech,
  startSpeculation,
} from "../../src/engine/speculate.js";

/** A minimal context (only what the prompt renderer reads). */
const CTX = {
  personaId: "P-worrier",
  person: { name: "Linda", age: 58, biography: "Teacher." },
  styleRules: [],
  rules: { do: [], never: [] },
  maxSentences: 2,
  allowedTags: [],
  mood: "worried",
  affect: { label: "neutral", intensity: 0.1, anxiety: 0.2, irritation: 0, sadness: 0, pain: 0, embarrassment: 0 },
  baselineAffect: { anxiety: 0.2, irritation: 0, sadness: 0, pain: 0, embarrassment: 0 },
  rapport: 0.5,
  isOpening: false,
  studentUtterance: "Do you smoke?",
  history: [],
  factsNow: [{ id: "F-smoking", say: "Ten a day.", stage: "full" }],
  factsSaid: [],
  iceNow: [],
  iceSaid: [],
  negatives: [],
  deflections: [],
} as unknown as SpeakerContext;

/**
 * A Speaker that streams the given deltas with a pause per item and records its calls.
 * @param deltas Raw deltas.
 * @param opts Delay per item, an error to throw after the deltas.
 * @param opts.delayMs Pause before each item.
 * @param opts.fail Throw this after the deltas.
 * @returns Speaker and its call log.
 */
function slowSpeaker(deltas: string[], opts: { delayMs?: number; fail?: Error } = {}): Speaker & { calls: SpeakerContext[]; signals: AbortSignal[] } {
  const calls: SpeakerContext[] = [];
  const signals: AbortSignal[] = [];
  return {
    calls,
    signals,
    fingerprint: (ctx) => JSON.stringify(ctx),
    async *stream(ctx, signal): AsyncIterable<LlmStreamItem> {
      calls.push(ctx);
      signals.push(signal);
      for (const text of deltas) {
        await new Promise((r) => setTimeout(r, opts.delayMs ?? 1));
        if (signal.aborted) return;
        yield { type: "delta", text };
      }
      if (opts.fail) throw opts.fail;
      yield { type: "usage", inputTokens: 100, outputTokens: deltas.length };
    },
  };
}

/**
 * Read a Speaker stream to the end.
 * @param s Speaker.
 * @returns Joined delta text.
 */
async function drain(s: Speaker): Promise<string> {
  let out = "";
  for await (const item of s.stream(CTX, new AbortController().signal)) if (item.type === "delta") out += item.text;
  return out;
}

describe("speculate.ts units (#218)", () => {
  it("normaliseForSpec drops only a neutral direction, and only when not strict; never adds", () => {
    const neutral = { ...CTX, direction: { intent: "neutral", note: "calm" } } as SpeakerContext;
    const worry = { ...CTX, direction: { intent: "worry" } } as SpeakerContext;
    expect(normaliseForSpec(neutral, "neutral-direction-ignored")).not.toHaveProperty("direction");
    expect(normaliseForSpec(neutral, "strict")).toBe(neutral);
    expect(normaliseForSpec(worry, "neutral-direction-ignored")).toBe(worry);
    expect(normaliseForSpec(CTX, "neutral-direction-ignored")).toBe(CTX);
  });

  it("specDiff names the differing fields only (no values)", () => {
    expect(specDiff(CTX, { ...CTX, factsNow: [] })).toEqual(["releases"]);
    expect(specDiff(CTX, { ...CTX, deflections: [{ topic: "travel", reason: "not_in_case" }] } as SpeakerContext)).toEqual(["deflections"]);
    expect(specDiff(CTX, { ...CTX, end: { exitLine: "Bye." } } as SpeakerContext)).toEqual(["end"]);
    expect(specDiff(CTX, { ...CTX, iceNow: [{ id: "I-1", text: "x" }] } as SpeakerContext)).toEqual(["ice"]);
    expect(specDiff(CTX, { ...CTX, orders: [{ method: "ecg" }] } as SpeakerContext)).toEqual(["orders"]);
    expect(specDiff(CTX, { ...CTX, direction: { intent: "worry" } } as SpeakerContext)).toEqual(["direction"]);
    expect(specDiff(CTX, { ...CTX, affect: { ...CTX.affect, anxiety: 0.9, label: "concerned", intensity: 0.9 } })).toEqual(["affect"]);
    // same band: no affect difference
    expect(specDiff(CTX, { ...CTX, affect: { ...CTX.affect, anxiety: 0.21 } })).toEqual(["other"]);
    const text = specDiff(CTX, { ...CTX, factsNow: [{ id: "F-smoking", say: "SECRET WORDING", stage: "full" }] }).join(" ");
    expect(text).not.toContain("SECRET");
  });

  it("a speculation hands out nothing until adopt(); adopt yields the buffered then the live items", async () => {
    const speaker = slowSpeaker(["Ten ", "a day. ", "Since school."]);
    const spec = startSpeculation({ speaker, ctx: CTX, strictness: "neutral-direction-ignored", now: () => performance.now(), t0: performance.now() })!;
    expect(spec).toBeInstanceOf(SpeculativeSpeech);
    await new Promise((r) => setTimeout(r, 3));
    expect(spec.adoptable()).toBe(true);
    const adopted = spec.adopt(new AbortController().signal);
    expect(await drain(adopted)).toBe("Ten a day. Since school.");
    expect(speaker.calls).toHaveLength(1);
    const t = spec.timings();
    expect(t.specFirstToken).toBeGreaterThanOrEqual(t.specRequest);
    expect(t.specFirstSentence).toBeGreaterThanOrEqual(t.specFirstToken!);
  });

  it("drop() discards the text, drains the call for its usage, and adopt() is no longer possible", async () => {
    const speaker = slowSpeaker(["Ten ", "a day."]);
    const spec = startSpeculation({ speaker, ctx: CTX, strictness: "strict", now: () => 0, t0: 0 })!;
    spec.drop();
    expect(spec.adoptable()).toBe(false);
    expect(() => spec.adopt(new AbortController().signal)).toThrow();
    expect(await spec.wasted(1000)).toEqual({ inputTokens: 100, outputTokens: 2 });
    expect(speaker.signals[0]!.aborted).toBe(false); // drained, not aborted
  });

  it("the turn signal aborts the call: state aborted, not adoptable", async () => {
    const ac = new AbortController();
    const speaker = slowSpeaker(["a ", "b ", "c "], { delayMs: 5 });
    const spec = startSpeculation({ speaker, ctx: CTX, strictness: "strict", signal: ac.signal, now: () => 0, t0: 0 })!;
    ac.abort();
    await spec.wasted(200);
    expect(spec.state).toBe("aborted");
    expect(spec.adoptable()).toBe(false);
  });

  it("a failing call is not adoptable (state error)", async () => {
    const spec = startSpeculation({ speaker: slowSpeaker(["a "], { fail: new Error("boom") }), ctx: CTX, strictness: "strict", now: () => 0, t0: 0 })!;
    await spec.wasted(200);
    expect(spec.state).toBe("error");
    expect(spec.adoptable()).toBe(false);
  });

  it("after adoption the reply's abort stops the call", async () => {
    const speaker = slowSpeaker(["a ", "b ", "c ", "d "], { delayMs: 5 });
    const spec = startSpeculation({ speaker, ctx: CTX, strictness: "strict", now: () => 0, t0: 0 })!;
    const reply = new AbortController();
    const adopted = spec.adopt(reply.signal);
    const it = adopted.stream(CTX, reply.signal)[Symbol.asyncIterator]();
    await it.next();
    reply.abort();
    expect(speaker.signals[0]!.aborted).toBe(true);
  });

  it("no fingerprint, no speculation", () => {
    const plain: Speaker = { stream: async function* () {} };
    expect(startSpeculation({ speaker: plain, ctx: CTX, strictness: "strict", now: () => 0, t0: 0 })).toBeUndefined();
  });

  it("SpecBreaker: off after a full window with fewer than 3 hits, once; open while hits suffice", () => {
    const b = new SpecBreaker(8, 3);
    for (const hit of [true, false, true, false, false, true, false, false]) expect(b.record(hit)).toBe(false);
    expect(b.open).toBe(true);
    expect(b.record(false)).toBe(true); // window now: F T F F T F F F = 2 hits
    expect(b.open).toBe(false);
    expect(b.record(false)).toBe(false);
    const fresh = new SpecBreaker(8, 3);
    for (let i = 0; i < 7; i++) fresh.record(false);
    expect(fresh.open).toBe(true); // window not full yet
  });

  it("LLM speaker fingerprint: equal for the same rendered request, different when a release differs, signal-free", () => {
    const sp = createLlmSpeaker({ stream: async function* () {} }, { speakerModel: "gpt-5.4-mini" });
    expect(sp.fingerprint!(CTX)).toBe(sp.fingerprint!({ ...CTX }));
    expect(sp.fingerprint!(CTX)).not.toBe(sp.fingerprint!({ ...CTX, factsNow: [] }));
    expect(sp.fingerprint!(CTX)).not.toContain("signal");
    // affect numbers inside the same rendered band do not change the request
    expect(sp.fingerprint!(CTX)).toBe(sp.fingerprint!({ ...CTX, affect: { ...CTX.affect, anxiety: 0.21 } }));
  });
});
