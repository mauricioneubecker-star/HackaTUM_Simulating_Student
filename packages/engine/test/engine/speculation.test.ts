/**
 * #218 (T-CM114): the speculative speaker. Units of `engine/speculate.ts` and the LLM speaker's fingerprint
 * (checkpoint 2); the engine wiring (checkpoint 3): disclosure (a withheld fact is never said), a property test against
 * the engine without speculation, hit / miss per field, fallback, aborts, rollback, a failing call, the breaker.
 * Fakes only; no network.
 */
import { describe, expect, it, vi } from "vitest";
import type {
  BrainDecision,
  CommitResult,
  Deflection,
  EngineConfig,
  FactId,
  FactRelease,
  LlmClient,
  LlmRequest,
  LlmStreamItem,
  PatientEngine,
  PatientReply,
  PersonaId,
  ReplyResult,
  SessionLogLine,
  Speaker,
  SpeakerContext,
  StageIntent,
  TurnLogger,
  TurnLogLine,
  TurnPlan,
} from "@vip/shared";
import { collectText, loadRepoCase } from "@vip/shared/testing/contract";
import { effectiveFacts, getPersona } from "../../src/director/caseView.js";
import { createEncounter } from "../../src/encounter/createEncounter.js";
import { pickSwitches } from "../../src/encounter/switches.js";
import { defaultDeps } from "../../src/engine/deps.js";
import { loadEngineConfig } from "../../src/engine/config.js";
import { createEngineFactory, type EngineDepsOverrides } from "../../src/engine/factory.js";
import { TemplateSpeaker } from "../../src/engine/stubs.js";
import type { BrainGuardFactory } from "../../src/engine/types.js";
import { createLlmSpeaker } from "../../src/speaker/llmSpeaker.js";
import { fakeDirectorDeps, fakePolicy } from "./fakes.js";
import {
  normaliseForSpec,
  SpecBreaker,
  specDiff,
  SpeculativeSpeech,
  startSpeculation,
} from "../../src/engine/speculate.js";

/** #218 cold review: lets one test make `startReply` throw after the verdict (pass-through otherwise). */
const replyHooks = vi.hoisted(() => ({ failStartReply: false }));
vi.mock("../../src/engine/replyStream.js", async (importOriginal) => {
  const orig = await importOriginal<typeof import("../../src/engine/replyStream.js")>();
  return {
    ...orig,
    startReply: (...args: Parameters<typeof orig.startReply>) => {
      if (replyHooks.failStartReply) {
        replyHooks.failStartReply = false;
        throw new Error("startReply bug");
      }
      return orig.startReply(...args);
    },
  };
});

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

  /** #218 cold review: the adopted stream is one-shot; a second read from item 0 would replay the text twice. */
  it("adopt() returns a one-shot stream: a second read throws", async () => {
    const spec = startSpeculation({ speaker: slowSpeaker(["Ten ", "a day."]), ctx: CTX, strictness: "strict", now: () => 0, t0: 0 })!;
    const adopted = spec.adopt(new AbortController().signal);
    expect(await drain(adopted)).toBe("Ten a day.");
    expect(() => adopted.stream(CTX, new AbortController().signal)).toThrow(/once/);
  });

  /** #218 cold review: a sentence end followed by markup (`.{F-x} `) is a sentence end for `specFirstSentence`. */
  it("specFirstSentence: a sentence end followed by a fact marker or a tag counts", async () => {
    for (const marker of ["{F-smoking}", "{F-smoking}[sigh]", "[sigh]"]) {
      let clock = 0;
      const deltas = ["Ten a day.", `${marker} `, "Since school ", "and more"];
      const speaker: Speaker = {
        fingerprint: () => "x",
        async *stream(): AsyncIterable<LlmStreamItem> {
          for (const [i, text] of deltas.entries()) {
            clock = (i + 1) * 10;
            yield { type: "delta", text };
          }
          clock = 100;
          yield { type: "usage", inputTokens: 1, outputTokens: 1 };
        },
      };
      const spec = startSpeculation({ speaker, ctx: CTX, strictness: "strict", now: () => clock, t0: 0 })!;
      await spec.wasted(200);
      expect(spec.timings()).toMatchObject({ specFirstToken: 10, specFirstSentence: 20 });
    }
  });

  it("SpecBreaker.wouldTrip predicts record() without recording", () => {
    const b = new SpecBreaker(2, 1);
    expect(b.wouldTrip(false)).toBe(false);
    b.record(false);
    expect(b.wouldTrip(true)).toBe(false);
    expect(b.wouldTrip(false)).toBe(true);
    expect(b.open).toBe(true);
    expect(b.record(false)).toBe(true);
    expect(b.wouldTrip(false)).toBe(false); // already off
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

// ─────────────────────────────────────────────────────────────────────────────
// Engine wiring (checkpoint 3): fake brain, scripted guard, the real LLM speaker on a composing fake LLM client.
// ─────────────────────────────────────────────────────────────────────────────

const CASE = loadRepoCase("angina-stable-001");
const PERSONA = "P-downplayer" as PersonaId;

/** What the scripted guard does with the rule plan on one turn (the "brain's" final plan). */
interface BrainScript {
  /** Facts the brain withholds (removed from the rule plan's releases). */
  drop?: string[];
  /** Hidden facts the brain adds (released in full). */
  add?: string[];
  deflections?: Deflection[];
  /** ICE items the brain releases instead of the rule plan's. */
  ice?: string[];
  end?: string;
  orders?: TurnPlan["orders"];
  direction?: { intent: StageIntent; note?: string };
  appraisal?: Record<string, number>;
}

/** A fixed decision (the scripted guard ignores it). */
const DECISION: BrainDecision = { analysis: { topics: [], acts: [] }, releases: [], iceReleases: [], deflections: [], reason: "t" };

/**
 * Guard factory that plans with the fake policy and then applies the current script.
 * @param current Holder of the script for the next turn.
 * @param current.script The script.
 * @returns BrainGuardFactory.
 */
function scriptedGuard(current: { script: BrainScript }): BrainGuardFactory {
  return (caseFile, personaId) => {
    const policy = fakePolicy(caseFile, personaId);
    const facts = new Map(effectiveFacts(caseFile, personaId).map((f) => [f.id as string, f]));
    const persona = getPersona(caseFile, personaId);
    return {
      analysis: ({ ruleAnalysis }) => ({
        analysis: {
          ...ruleAnalysis,
          source: "llm",
          ...(current.script.appraisal ? { appraisal: { deltas: current.script.appraisal, reason: "t" } } : {}),
        },
        events: [],
      }),
      plan: ({ state, analysis, rapport }) => {
        const s = current.script;
        const base = policy.plan(state, analysis, rapport);
        const releases: FactRelease[] = base.releases.filter((r) => !(s.drop ?? []).includes(r.id));
        for (const id of s.add ?? []) {
          const f = facts.get(id);
          if (f && state.facts[f.id]?.stage === "hidden" && !releases.some((r) => r.id === f.id)) {
            releases.push({ id: f.id, toStage: "full", say: f.lay, because: "brain_add" });
          }
        }
        const iceReleases = s.ice
          ? persona.ice.filter((i) => s.ice!.includes(i.id) && !state.ice[i.id]?.released).map((i) => ({ id: i.id, type: i.type, text: i.text, because: "t" }))
          : base.iceReleases;
        return {
          plan: {
            ...base,
            releases,
            iceReleases,
            ...(s.deflections ? { deflections: s.deflections } : {}),
            ...(s.end ? { end: { exitLine: s.end } } : {}),
            ...(s.orders ? { orders: s.orders } : {}),
          },
          ...(s.direction ? { direction: { intent: s.direction.intent, note: s.direction.note ?? "", refs: [] } } : {}),
          events: [],
        };
      },
    };
  };
}

/** A fake LLM client that answers the actor with `TemplateSpeaker.compose` of the request's context, word by word. */
interface ComposingLlm extends LlmClient {
  calls: LlmRequest[];
  /** Fail the next call after its first delta. */
  failNext: boolean;
}

/**
 * @param delayMs Pause before each word.
 * @returns The client.
 */
function composingLlm(delayMs = 1): ComposingLlm {
  const llm: ComposingLlm = {
    calls: [],
    failNext: false,
    async *stream(req: LlmRequest): AsyncIterable<LlmStreamItem> {
      llm.calls.push(req);
      const fail = llm.failNext;
      llm.failNext = false;
      const words = TemplateSpeaker.compose(req.meta!.ctx!).split(/(?<= )/);
      for (const [i, text] of words.entries()) {
        await new Promise((r) => setTimeout(r, delayMs));
        if (req.signal?.aborted) return;
        if (fail && i === 1) throw new Error("provider down");
        yield { type: "delta", text };
      }
      yield { type: "usage", inputTokens: 2200, outputTokens: words.length };
    },
  };
  return llm;
}

/** One session under test. */
interface Rig {
  engine: PatientEngine;
  llm: ComposingLlm;
  current: { script: BrainScript };
}

/**
 * Engine with the scripted brain and the composing LLM speaker, opener committed.
 * @param opts Switch, strictness, brain delay or failure, LLM delay, extra deps.
 * @param opts.spec Speculative speaker on.
 * @param opts.strictness Predicate strictness.
 * @param opts.brainMs Brain decision delay.
 * @param opts.brainFails The brain rejects (after `brainMs`).
 * @param opts.llmDelayMs LLM delay per word.
 * @param opts.extra Extra dep overrides.
 * @param opts.director Director mode (default llm).
 * @returns The rig.
 */
async function rig(
  opts: {
    spec?: boolean;
    strictness?: "strict" | "neutral-direction-ignored";
    brainMs?: number;
    brainFails?: boolean;
    llmDelayMs?: number;
    extra?: EngineDepsOverrides;
    director?: "llm" | "rules";
  } = {},
): Promise<Rig> {
  const current = { script: {} as BrainScript };
  const llm = composingLlm(opts.llmDelayMs ?? 1);
  const brainMs = opts.brainMs ?? 25;
  const config: EngineConfig = {
    speaker: "llm",
    speakerModel: "fake-actor",
    llmMode: "fake",
    director: opts.director ?? "llm",
    brainTimeoutMs: 1000,
    ...(opts.spec ? { speculativeSpeaker: { enabled: true, ...(opts.strictness ? { strictness: opts.strictness } : {}) } } : {}),
  };
  const engine = createEngineFactory({
    ...fakeDirectorDeps,
    brainGuard: scriptedGuard(current),
    brain: () => ({
      decide: () =>
        new Promise<BrainDecision>((resolve, reject) =>
          setTimeout(() => (opts.brainFails ? reject(Object.assign(new Error("x"), { code: "schema" })) : resolve(DECISION)), brainMs),
        ),
    }),
    ...opts.extra,
  }).create({ caseFile: CASE, personaId: PERSONA, llm, config, sessionId: "spec" });
  const r = await engine.open();
  engine.commit(r.replyId, { heardText: await collectText(r), interrupted: false });
  return { engine, llm, current };
}

/** One answered turn. */
interface Asked {
  reply: PatientReply;
  text: string;
  segments: string[];
  result: ReplyResult;
  commit: CommitResult;
}

/**
 * Ask one question with a brain script, read text and segments, commit as fully heard.
 * @param r Rig.
 * @param q Student text.
 * @param script The brain's script for this turn.
 * @param signal Optional abort signal.
 * @returns Reply, text, segments, result and commit.
 */
async function ask(r: Rig, q: string, script: BrainScript = {}, signal?: AbortSignal): Promise<Asked> {
  r.current.script = script;
  const reply = await r.engine.respond(q, signal ? { signal } : {});
  const text = await collectText(reply);
  const result = await reply.done;
  const segments: string[] = [];
  for await (const s of reply.segments ?? []) segments.push(s.text);
  const commit = r.engine.commit(reply.replyId, { heardText: text, interrupted: false });
  return { reply, text, segments, result, commit };
}

/**
 * The session breaker's recorded window (test access to the engine's private field).
 * @param r Rig.
 * @returns Recorded hits (true) and misses (false).
 */
function breakerOf(r: Rig): boolean[] {
  return [...(r.engine as unknown as { specBreaker: { recent: boolean[] } }).specBreaker.recent];
}

/**
 * The wording of a fact as the speculated (first) actor call of a turn had it.
 * @param req The request.
 * @param id Fact id.
 * @returns The `say` text, or undefined.
 */
function sayIn(req: LlmRequest | undefined, id: string): string | undefined {
  return req?.meta?.ctx?.factsNow.find((f) => f.id === id)?.say;
}

describe("speculative speaker in the engine (#218)", () => {
  it("a fact the brain withholds never appears in reply text, segments, raw, history or commit", async () => {
    const r = await rig({ spec: true, brainMs: 40 });
    const before = r.llm.calls.length;
    const a = await ask(r, "Do you smoke?", { drop: ["F-smoking"] });
    const specReq = r.llm.calls[before];
    const withheld = sayIn(specReq, "F-smoking");
    expect(withheld).toBeTruthy(); // the speculation did start on a plan that released it
    expect(r.llm.calls.length - before).toBe(2);
    for (const said of [a.text, a.segments.join(" "), a.result.raw, a.result.clean]) expect(said).not.toContain(withheld);
    expect(a.result.raw).not.toContain("{F-smoking}");
    expect(a.reply.plan.releases.map((x) => x.id)).not.toContain("F-smoking");
    expect(a.commit.revealed.map((x) => x.id)).not.toContain("F-smoking");
    expect(r.engine.snapshot().facts["F-smoking" as FactId]?.stage).toBe("hidden");
    // History: the next turn's actor request carries the dialogue so far; the withheld wording is not in it.
    await ask(r, "Any allergies?", { drop: ["F-smoking"] });
    const history = r.llm.calls.at(-1)!.meta!.ctx!.history;
    expect(history.some((t) => t.role === "patient" && t.turn === 1)).toBe(true);
    expect(history.map((t) => t.text).join(" ")).not.toContain(withheld);
    expect(a.result.speculation).toMatchObject({ outcome: "mismatch", strictness: "neutral-direction-ignored", diff: ["releases"] });
    expect(a.result.events).toContain("spec_mismatch");
  });

  it("property: with random brain drops / additions, every reply equals the one without speculation", async () => {
    const UTTERANCES = ["Do you smoke?", "Any family history?", "Do you drink alcohol?", "Any allergies?", "Does it spread?", "Any medication?", "How many really?", "Do you have a fever?"];
    const HIDDEN_CANDIDATES = ["F-family", "F-alcohol", "F-allergy", "F-radiation", "F-med-bp", "F-work", "F-cold"];
    let kept = 0;
    let missed = 0;
    for (const seed of [1, 2, 3, 4]) {
      let x = seed * 2654435761;
      const rnd = (): number => ((x = (x * 1103515245 + 12345) % 2147483648) / 2147483648);
      const turns = Array.from({ length: 10 }, () => {
        const q = UTTERANCES[Math.floor(rnd() * UTTERANCES.length)]!;
        const roll = rnd();
        const pick = HIDDEN_CANDIDATES[Math.floor(rnd() * HIDDEN_CANDIDATES.length)]!;
        const script: BrainScript = roll < 0.3 ? { drop: ["F-smoking", "F-family", "F-alcohol", "F-allergy", "F-radiation", "F-med-bp"].filter(() => rnd() < 0.5) } : roll < 0.5 ? { add: [pick] } : {};
        return { q, script };
      });
      const on = await rig({ spec: true, brainMs: 15 });
      const off = await rig({ spec: false, brainMs: 15 });
      for (const t of turns) {
        const a = await ask(on, t.q, t.script);
        const b = await ask(off, t.q, t.script);
        expect(a.text).toBe(b.text);
        expect(a.result.raw).toBe(b.result.raw);
        expect(a.reply.plan.releases).toEqual(b.reply.plan.releases);
        expect(a.commit.revealed).toEqual(b.commit.revealed);
        const refs = [...a.result.raw.matchAll(/\{(F-[\w-]+)\}/g)].map((m) => m[1]);
        for (const id of refs) expect(a.reply.plan.releases.map((x) => x.id)).toContain(id);
        if (a.result.speculation?.outcome === "kept") kept++;
        if (a.result.speculation?.outcome === "mismatch") missed++;
      }
      expect(on.engine.snapshot()).toEqual({ ...off.engine.snapshot(), sessionId: on.engine.snapshot().sessionId });
    }
    expect(kept).toBeGreaterThan(0);
    expect(missed).toBeGreaterThan(0);
  });

  it("hit: one speaker call, the same text as without speculation, spec marks before actorRequest", async () => {
    const on = await rig({ spec: true, brainMs: 30 });
    const off = await rig({ spec: false, brainMs: 30 });
    const before = on.llm.calls.length;
    const a = await ask(on, "Do you smoke?");
    const b = await ask(off, "Do you smoke?");
    expect(on.llm.calls.length - before).toBe(1);
    expect(a.text).toBe(b.text);
    expect(a.result.speculation).toEqual({ outcome: "kept", strictness: "neutral-direction-ignored" });
    expect(a.result.events).toContain("spec_kept");
    expect(a.result.usage).toEqual({ inputTokens: 2200, outputTokens: b.result.usage.outputTokens });
    const m = a.result.timings.marks!;
    expect(m.specRequest).toBeLessThanOrEqual(m.actorRequest!);
    expect(m.specFirstToken).toBeGreaterThanOrEqual(m.specRequest!);
    expect(m.guardEnd).toBeLessThanOrEqual(m.actorRequest!);
  });

  const FIELD_CASES: [string, string, BrainScript][] = [
    ["releases", "Do you smoke?", { drop: ["F-smoking"] }],
    ["deflections", "Do you smoke?", { deflections: [{ topic: "travel", reason: "not_in_case" }] }],
    ["ice", "Do you smoke?", { ice: ["I-concern"] }],
    ["end", "Do you smoke?", { end: "Right, thanks." }],
    ["orders", "Do you smoke?", { orders: [{ method: "ecg" }] }],
    ["affect", "Do you smoke?", { appraisal: { anxiety: 0.2, irritation: 0.2, sadness: 0.2 } }],
    ["direction", "Do you smoke?", { direction: { intent: "worry", note: "tense" } }],
  ];
  it.each(FIELD_CASES)("mismatch on %s: dropped, the Speaker runs again, the text is the final plan's", async (field, q, script) => {
    const on = await rig({ spec: true, brainMs: 30 });
    const off = await rig({ spec: false, brainMs: 30 });
    const before = on.llm.calls.length;
    const a = await ask(on, q, script);
    const b = await ask(off, q, script);
    expect(a.result.speculation?.outcome).toBe("mismatch");
    expect(a.result.speculation?.diff).toContain(field);
    expect(a.result.speculation?.wasted?.inputTokens).toBe(2200);
    expect(on.llm.calls.length - before).toBe(2);
    expect(a.text).toBe(b.text);
  });

  it("a neutral direction is ignored by default and a miss under strict", async () => {
    const neutral: BrainScript = { direction: { intent: "neutral", note: "plain" } };
    const lax = await rig({ spec: true, brainMs: 30 });
    // #218 cold review: the kept line says the actor did not see the (neutral) direction.
    expect((await ask(lax, "Do you smoke?", neutral)).result.speculation).toEqual({ outcome: "kept", strictness: "neutral-direction-ignored", directionIgnored: true });
    const strict = await rig({ spec: true, strictness: "strict", brainMs: 30 });
    const s = await ask(strict, "Do you smoke?", neutral);
    expect(s.result.speculation).toMatchObject({ outcome: "mismatch", strictness: "strict", diff: ["direction"] });
  });

  it("a brain failure falls back to the rule plan and keeps the speculation", async () => {
    const r = await rig({ spec: true, brainMs: 20, brainFails: true });
    const before = r.llm.calls.length;
    const a = await ask(r, "Do you smoke?");
    expect(a.result.events).toEqual(expect.arrayContaining(["brain_fallback", "brain_error:schema", "spec_kept"]));
    expect(r.llm.calls.length - before).toBe(1);
    expect(a.result.speculation?.outcome).toBe("kept");
  });

  it("abort before the verdict: nothing is said, outcome aborted, the speculative call is aborted", async () => {
    const r = await rig({ spec: true, brainMs: 60, llmDelayMs: 5 });
    const before = r.llm.calls.length;
    const ac = new AbortController();
    setTimeout(() => ac.abort(), 10);
    const reply = await r.engine.respond("Do you smoke?", { signal: ac.signal });
    const text = await collectText(reply);
    const result = await reply.done;
    expect(text).toBe("");
    expect(result.aborted).toBe(true);
    expect(result.speculation?.outcome).toBe("aborted");
    expect(r.llm.calls[before]!.signal?.aborted).toBe(true);
    expect(r.llm.calls.length - before).toBe(1);
  });

  it("abort after adoption stops the adopted call", async () => {
    const r = await rig({ spec: true, brainMs: 5, llmDelayMs: 8 });
    const before = r.llm.calls.length;
    const ac = new AbortController();
    const reply = await r.engine.respond("Do you smoke and drink alcohol?", { signal: ac.signal }); // two sentences
    const it = reply.text[Symbol.asyncIterator]();
    await it.next();
    ac.abort();
    const result = await reply.done;
    expect(result.speculation?.outcome).toBe("kept");
    expect(result.aborted).toBe(true);
    expect(r.llm.calls[before]!.signal?.aborted).toBe(true);
  });

  it("a turn that throws after the speculation started rolls back the state and never speaks the speculation", async () => {
    let failOnce = false;
    const base = defaultDeps().voiceStyler;
    const voiceStyler: typeof base = {
      ...base,
      instructions: (...args: Parameters<typeof base.instructions>) => {
        if (failOnce) {
          failOnce = false;
          throw new Error("styler bug");
        }
        return base.instructions(...args);
      },
    };
    const r = await rig({ spec: true, brainMs: 30, extra: { voiceStyler } });
    failOnce = true;
    const snapBefore = r.engine.snapshot();
    await expect(r.engine.respond("Do you smoke?")).rejects.toThrow("styler bug");
    expect(r.engine.snapshot()).toEqual(snapBefore);
    const again = await ask(r, "Do you smoke?");
    expect(again.reply.turn).toBe(1);
    expect(again.result.speculation?.outcome).toBe("kept");
  });

  it("a failing speculative call is replaced by a normal call (outcome error)", async () => {
    const r = await rig({ spec: true, brainMs: 30 });
    const off = await rig({ spec: false, brainMs: 30 });
    r.llm.failNext = true;
    const before = r.llm.calls.length;
    const a = await ask(r, "Do you smoke?");
    expect(a.result.speculation?.outcome).toBe("error");
    expect(r.llm.calls.length - before).toBe(2);
    expect(a.text).toBe((await ask(off, "Do you smoke?")).text);
    expect(a.result.events).not.toContain("speaker_error");
  });

  /** #218 cold review: a failed speculation whose request also differed is a miss (diff logged, breaker counts it). */
  it("a failing speculative call with a different final request: outcome error with diff, a miss for the breaker", async () => {
    const r = await rig({ spec: true, brainMs: 30 });
    r.llm.failNext = true;
    const a = await ask(r, "Do you smoke?", { drop: ["F-smoking"] });
    expect(a.result.speculation).toMatchObject({ outcome: "error", diff: ["releases"] });
    expect(breakerOf(r)).toEqual([false]);
    const same = await rig({ spec: true, brainMs: 30 });
    same.llm.failNext = true;
    const b = await ask(same, "Do you smoke?");
    expect(b.result.speculation).toEqual({ outcome: "error", strictness: "neutral-direction-ignored" });
    expect(breakerOf(same)).toEqual([]);
  });

  /** #218 cold review: when the reply fails to start after a kept verdict, the turn is rolled back, the adopted call is
   * aborted, and the breaker has not recorded the turn. */
  it("startReply throwing after a kept verdict: rolled back, adopted call aborted, breaker untouched", async () => {
    const r = await rig({ spec: true, brainMs: 30, llmDelayMs: 5 });
    const before = r.llm.calls.length;
    const snapBefore = r.engine.snapshot();
    replyHooks.failStartReply = true;
    await expect(r.engine.respond("Do you smoke and drink alcohol?")).rejects.toThrow("startReply bug");
    expect(r.llm.calls.length - before).toBe(1);
    expect(r.llm.calls[before]!.signal?.aborted).toBe(true);
    expect(breakerOf(r)).toEqual([]);
    expect(r.engine.snapshot()).toEqual(snapBefore);
    const again = await ask(r, "Do you smoke?");
    expect(again.reply.turn).toBe(1);
    expect(again.result.speculation?.outcome).toBe("kept");
    expect(breakerOf(r)).toEqual([true]);
  });

  it("breaker: after 8 speculated turns with fewer than 3 hits, spec_off:low_hit_rate once, then no speculation", async () => {
    const r = await rig({ spec: true, brainMs: 10 });
    const miss: BrainScript = { direction: { intent: "worry", note: "tense" } };
    const outcomes: (string | undefined)[] = [];
    const offEvents: number[] = [];
    for (let i = 0; i < 10; i++) {
      const a = await ask(r, "Any allergies?", miss);
      outcomes.push(a.result.speculation?.outcome);
      if (a.result.events?.includes("spec_off:low_hit_rate")) offEvents.push(i);
    }
    expect(outcomes.slice(0, 8)).toEqual(Array(8).fill("mismatch"));
    expect(offEvents).toEqual([7]);
    expect(outcomes.slice(8)).toEqual([undefined, undefined]);
  });

  it("no speculation on the rules path, without the switch, or for the opener", async () => {
    for (const r of [await rig({ spec: true, director: "rules" }), await rig({ spec: false })]) {
      const before = r.llm.calls.length;
      const a = await ask(r, "Do you smoke?");
      expect(a.result.speculation).toBeUndefined();
      expect(r.llm.calls.length - before).toBe(1);
      expect(a.result.events?.some((e) => e.startsWith("spec_"))).toBe(false);
    }
  });
});

/**
 * Log lines without `iceReleased` (§3 0.3.7, added after the golden's base commit), key order otherwise unchanged.
 * @param lines JSON lines.
 * @returns The lines re-serialised without that key.
 */
function withoutIceReleased(lines: readonly string[]): string[] {
  return lines.map((l) => {
    const { iceReleased: _ice, ...rest } = JSON.parse(l) as Record<string, unknown>;
    return JSON.stringify(rest);
  });
}

describe("speculative speaker switch off (#218)", () => {
  /**
   * A full text-mode Encounter session with the scripted brain (one turn falls back), constant clocks.
   * @param speculativeSpeaker The config value under test (absent = the field left out).
   * @returns The JSON log lines and the Speaker's fingerprint call count.
   */
  async function session(speculativeSpeaker?: EngineConfig["speculativeSpeaker"]): Promise<{ lines: string[]; fingerprints: number }> {
    const current = { script: {} as BrainScript };
    const llm = composingLlm(0);
    let fingerprints = 0;
    let call = 0;
    const engine = createEngineFactory({
      ...fakeDirectorDeps,
      brainGuard: scriptedGuard(current),
      brain: () => ({
        decide: () => {
          call += 1;
          const fails = call === 3;
          return new Promise<BrainDecision>((resolve, reject) =>
            setTimeout(() => (fails ? reject(Object.assign(new Error("x"), { code: "schema" })) : resolve(DECISION)), 5),
          );
        },
      }),
      speakers: {
        ...defaultDeps().speakers,
        llm: (client, cfg) => {
          const inner = createLlmSpeaker(client, cfg);
          return { stream: (c, s) => inner.stream(c, s), fingerprint: (c) => (fingerprints++, inner.fingerprint!(c)) };
        },
      },
      now: () => 1000,
    }).create({
      caseFile: CASE,
      personaId: PERSONA,
      llm,
      config: {
        speaker: "llm",
        speakerModel: "fake-actor",
        llmMode: "fake",
        director: "llm",
        brainTimeoutMs: 1000,
        ...(speculativeSpeaker ? { speculativeSpeaker } : {}),
      },
      sessionId: "switch-off",
    });
    const lines: string[] = [];
    const logger: TurnLogger = {
      write: (l: TurnLogLine) => void lines.push(JSON.stringify(l)),
      writeSession: (l: SessionLogLine) => void lines.push(JSON.stringify(l)),
      close: async () => undefined,
    };
    const enc = createEncounter({
      engine,
      caseFile: CASE,
      logger,
      mode: "text",
      debug: false,
      allowDebug: false,
      models: { speaker: "fake-actor" },
      engineLabel: "engine@test",
      now: () => 5000,
    });
    const play = async (r: { replyId: string; text: AsyncIterable<string> }): Promise<void> => {
      let text = "";
      for await (const d of r.text) text += d;
      await enc.commit(r.replyId, { heardText: text, interrupted: false });
    };
    await play(await enc.open());
    const turns: [string, BrainScript][] = [
      ["Do you smoke?", {}],
      ["Any family history?", { drop: ["F-family"] }],
      ["Do you drink alcohol?", {}], // the brain fails on this one
      ["Does it spread anywhere?", { direction: { intent: "worry", note: "tense" } }],
      ["Thank you, that's all.", { end: "Right. Thanks, doctor." }],
    ];
    for (const [q, script] of turns) {
      current.script = script;
      await play(await enc.turn(q));
    }
    enc.end("user");
    await enc.close();
    return { lines, fingerprints };
  }

  it("log lines are byte-identical to the engine before the feature (golden), with the field unset or disabled", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-11-29T12:00:00.000Z"));
    try {
      const unset = await session();
      const disabled = await session({ enabled: false });
      expect(disabled.lines).toEqual(unset.lines);
      expect(unset.fingerprints).toBe(0);
      expect(disabled.fingerprints).toBe(0);
      expect(unset.lines.join("\n")).not.toMatch(/spec_|speculation|specRequest/);
      // Golden: written by this test at the commit before the engine wiring (8520b0b), where the switch did not exist.
      // `iceReleased` (§3 0.3.7) is the one field added since, on every line whatever the switch: left out here.
      expect(withoutIceReleased(unset.lines).join("\n")).toMatchSnapshot();
    } finally {
      vi.useRealTimers();
    }
  });

  it("switch on: the turn log lines carry `speculation` and the spec marks", async () => {
    const on = await session({ enabled: true });
    const turns = on.lines.map((l) => JSON.parse(l) as Partial<TurnLogLine> & { kind?: string }).filter((l) => l.kind !== "session" && (l.turn ?? 0) >= 1);
    expect(turns.map((l) => l.speculation?.outcome)).toEqual(["kept", "mismatch", "kept", "mismatch", "mismatch"]);
    expect(turns[1]!.speculation?.diff).toEqual(["releases"]);
    expect(turns[1]!.events).toContain("spec_mismatch");
    expect(turns[0]!.latency?.marks?.specRequest).toBeTypeOf("number");
    expect(on.fingerprints).toBeGreaterThanOrEqual(10);
  });
});

describe("SPECULATIVE_SPEAKER env (#218)", () => {
  it("on → speculativeSpeaker with the default strictness; strictness settable; off / unset → absent; invalid throws", () => {
    const root = { repoRoot: "/tmp/vip" };
    expect(loadEngineConfig({ SPECULATIVE_SPEAKER: "on" }, root).speculativeSpeaker).toEqual({ enabled: true, strictness: "neutral-direction-ignored" });
    expect(loadEngineConfig({ SPECULATIVE_SPEAKER: "on", SPECULATIVE_SPEAKER_STRICTNESS: "strict" }, root).speculativeSpeaker).toEqual({ enabled: true, strictness: "strict" });
    expect(loadEngineConfig({ SPECULATIVE_SPEAKER: "off" }, root)).not.toHaveProperty("speculativeSpeaker");
    expect(loadEngineConfig({}, root)).not.toHaveProperty("speculativeSpeaker");
    expect(() => loadEngineConfig({ SPECULATIVE_SPEAKER: "yes" }, root)).toThrow(/SPECULATIVE_SPEAKER/);
    expect(() => loadEngineConfig({ SPECULATIVE_SPEAKER: "on", SPECULATIVE_SPEAKER_STRICTNESS: "loose" }, root)).toThrow(/SPECULATIVE_SPEAKER_STRICTNESS/);
  });
});

describe("SPECULATIVE_SPEAKER in the session switches (#218)", () => {
  it("both names are allowlisted, so the session start line records them", () => {
    expect(pickSwitches({ SPECULATIVE_SPEAKER: "on", SPECULATIVE_SPEAKER_STRICTNESS: "strict", OPENAI_API_KEY: "sk-x" })).toEqual({
      SPECULATIVE_SPEAKER: "on",
      SPECULATIVE_SPEAKER_STRICTNESS: "strict",
    });
  });
});
