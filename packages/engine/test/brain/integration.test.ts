/**
 * T-CM11 S1.4 + S1.4b: the real engine (`createEngineFactory()` with `defaultDeps()`) runs the real `createBrain`
 * behind the structural brain guard, on the real angina case. The LLM is a scripted FakeLlmClient that answers only
 * brain requests (`req.meta.kind === "brain"`); SPEAKER=template never calls it. No network.
 */
import { describe, expect, it } from "vitest";
import type {
  BrainInput,
  EngineConfig,
  LlmClient,
  LlmRequest,
  PatientEngine,
  PatientEngineFactory,
  ReplyResult,
  SpeakerContext,
  TurnLogLine,
  TurnLogger,
} from "@vip/shared";
import { collectText, loadRepoCase, runEngineContract } from "@vip/shared/testing/contract";
import { createBrain } from "../../src/brain/index.js";
import { createEncounter } from "../../src/encounter/index.js";
import { defaultDeps } from "../../src/engine/deps.js";
import { createEngineFactory, type EngineDepsOverrides } from "../../src/engine/factory.js";
import { TemplateSpeaker } from "../../src/engine/stubs.js";
import { FakeLlmClient, normalizeUtterance, type FakeLlmOptions } from "../../src/llm/index.js";

const CASE = loadRepoCase("angina-stable-001");
const PERSONA = "P-downplayer";

/** Director llm with a scripted brain model; template speaker, so only the brain talks to the client. */
const LLM: EngineConfig = {
  speaker: "template",
  speakerModel: "none",
  director: "llm",
  llmMode: "fake",
  brainModel: "fake-brain",
  brainTimeoutMs: 2000,
};

/** A brain answer in the shape the model writes; loose on purpose, so tests can also build broken ones. */
interface RawDecision {
  analysis?: { topics?: { topic: string; evidence: string }[]; acts?: string[] };
  releases?: { factId: string; toStage: string; addressedBy: string; evidence: string }[];
  iceReleases?: string[];
  deflections?: { topic: string; reason: string }[];
  direction?: { intent: string; note: string };
  end?: boolean;
  appraisal?: { deltas: Record<string, number>; reason: string };
  reason?: string;
}

/**
 * A full decision with empty defaults.
 * @param d Parts to set.
 * @returns Decision object (not yet serialised).
 */
function decision(d: RawDecision = {}): RawDecision {
  // `reason` last, as the prompt asks (#83: a key after `reason` would be cut by the early resolve).
  const { reason, ...rest } = d;
  return {
    ...rest,
    analysis: { topics: d.analysis?.topics ?? [], acts: d.analysis?.acts ?? [] },
    releases: d.releases ?? [],
    iceReleases: d.iceReleases ?? [],
    deflections: d.deflections ?? [],
    reason: reason ?? "test",
  };
}

/**
 * One fact release proposal.
 * @param factId Fact id.
 * @param toStage Target stage.
 * @param evidence Student words.
 * @param addressedBy How it was asked.
 * @returns Release item.
 */
function rel(factId: string, toStage: string, evidence: string, addressedBy = "direct") {
  return { factId, toStage, addressedBy, evidence };
}

/** Scripted brain for the contract utterances and the conversations below, keyed by normalised utterance. */
const SCRIPT: Record<string, RawDecision> = {
  "do you smoke": decision({
    analysis: { topics: [{ topic: "smoking", evidence: "smoke" }], acts: ["closed_question"] },
    releases: [rel("F-smoking", "vague", "Do you smoke")],
  }),
  "how many a day": decision({
    analysis: { topics: [{ topic: "smoking", evidence: "How many a day" }], acts: [] },
    releases: [rel("F-smoking", "full", "How many a day", "follow_up")],
  }),
  "how many cigarettes a day": decision({
    analysis: { topics: [{ topic: "smoking", evidence: "cigarettes" }], acts: [] },
    releases: [rel("F-smoking", "full", "How many cigarettes", "follow_up")],
  }),
  "do you drink alcohol": decision({
    analysis: { topics: [{ topic: "alcohol", evidence: "alcohol" }], acts: ["closed_question"] },
    releases: [rel("F-alcohol", "untruth", "drink alcohol")],
  }),
  "really only one glass of wine": decision({
    analysis: { topics: [{ topic: "alcohol", evidence: "one glass of wine" }], acts: ["closed_question"] },
    releases: [rel("F-alcohol", "corrected", "only one glass of wine", "follow_up")],
  }),
  "does anything run in your family": decision({
    analysis: { topics: [{ topic: "family_history", evidence: "run in your family" }], acts: ["closed_question"] },
    releases: [rel("F-family", "full", "run in your family")],
  }),
  "have you travelled to the tropics": decision({
    analysis: { topics: [{ topic: "travel", evidence: "travelled to the tropics" }], acts: ["closed_question"] },
  }),
  "have you travelled abroad recently": decision({
    analysis: { topics: [{ topic: "travel", evidence: "travelled abroad" }], acts: ["closed_question"] },
  }),
  "so to summarise you ve had chest pain for a few weeks": decision({ analysis: { topics: [], acts: ["summary"] } }),
  "thank you that s all for today": decision({ analysis: { topics: [], acts: ["closing"] }, end: true }),
  "any allergies": decision({
    analysis: { topics: [{ topic: "allergies", evidence: "allergies" }], acts: ["closed_question"] },
    releases: [rel("F-allergy", "full", "allergies")],
  }),
};

/**
 * The scripted brain answer for an utterance (unknown utterances get an empty decision).
 * @param input Brain input from the request meta.
 * @returns JSON text.
 */
function scripted(input: BrainInput): string {
  return JSON.stringify(SCRIPT[normalizeUtterance(input.utterance)] ?? decision());
}

/**
 * A FakeLlmClient that answers brain requests with `answer` and anything else with an empty text.
 * @param answer Brain answer text for a brain input (default: the scripted table).
 * @param opts First-token / per-delta delays.
 * @returns The client (its `requests` record every call).
 */
function brainClient(answer: (input: BrainInput) => string = scripted, opts: FakeLlmOptions = {}): FakeLlmClient {
  return new FakeLlmClient((req) => (req.meta?.kind === "brain" && req.meta.brain ? answer(req.meta.brain) : ""), opts);
}

/**
 * @param client A client that records requests.
 * @returns The brain requests it received.
 */
function brainRequests(client: { requests: LlmRequest[] }): LlmRequest[] {
  return client.requests.filter((r) => r.meta?.kind === "brain");
}

/**
 * Create an engine on the default deps (plus overrides) and hear its opener.
 * @param llm LLM client.
 * @param config Engine config.
 * @param deps Dependency overrides (none: pure `defaultDeps()`).
 * @returns The engine at turn 0, opener committed.
 */
async function session(llm: LlmClient, config: EngineConfig = LLM, deps: EngineDepsOverrides = {}): Promise<PatientEngine> {
  const e = createEngineFactory(deps).create({ caseFile: CASE, personaId: PERSONA, llm, config, sessionId: "it" });
  const r = await e.open();
  e.commit(r.replyId, { heardText: await collectText(r), interrupted: false });
  return e;
}

/**
 * One student turn: stream the reply, wait for its result, commit it as fully heard.
 * @param e Engine.
 * @param text Student utterance.
 * @returns Reply, heard text and reply result.
 */
async function turn(e: PatientEngine, text: string) {
  const reply = await e.respond(text);
  const heard = await collectText(reply);
  const result = await reply.done;
  e.commit(reply.replyId, { heardText: heard, interrupted: false });
  return { reply, heard, result };
}

/**
 * Reads a text stream to its end (Encounter replies are not PatientReplies).
 * @param text Clean text deltas.
 * @returns The full text.
 */
async function readAll(text: AsyncIterable<string>): Promise<string> {
  let s = "";
  for await (const d of text) s += d;
  return s;
}

/**
 * Speakers whose template speaker records every context it gets.
 * @param seen Sink for the contexts.
 * @returns A full `speakers` record.
 */
function recordingSpeakers(seen: SpeakerContext[]): EngineDepsOverrides["speakers"] {
  const template = new TemplateSpeaker();
  return {
    ...defaultDeps().speakers,
    template: () => ({ stream: (ctx, signal) => (seen.push(ctx), template.stream(ctx, signal)) }),
  };
}

describe("defaultDeps wires the T-CM11 brain", () => {
  it("brain is createBrain", () => {
    expect(defaultDeps().brain).toBe(createBrain);
  });
});

describe("brain path through the guard (director llm, defaultDeps, FakeLlmClient)", () => {
  it("a valid decision becomes the plan, the patient says the fact, director.source is llm (a, b)", async () => {
    const client = brainClient();
    const e = await session(client);
    expect(brainRequests(client)).toHaveLength(0); // the opener runs no brain

    const t1 = await turn(e, "Do you smoke?");
    expect(t1.reply.plan.analysis.source).toBe("llm");
    expect(t1.reply.plan.releases.map((r) => [r.id, r.toStage])).toEqual([["F-smoking", "vague"]]);
    expect(t1.reply.plan.releases[0]!.because).toMatch(/^brain:direct\|/);
    expect(t1.heard).toContain("Now and then.");
    expect(t1.result.director?.source).toBe("llm");
    expect(t1.result.events).toEqual([]);
    expect(e.snapshot().facts["F-smoking"]?.stage).toBe("vague");

    const t2 = await turn(e, "How many a day?");
    expect(t2.reply.plan.releases.map((r) => [r.id, r.toStage])).toEqual([["F-smoking", "full"]]);
    expect(t2.heard).toContain("Twenty a day, for thirty years.");
    expect(t2.result.director?.source).toBe("llm");
    expect(e.snapshot().facts["F-smoking"]?.stage).toBe("full");

    const reqs = brainRequests(client);
    expect(reqs).toHaveLength(2);
    expect(client.requests).toHaveLength(2); // template speaker: no actor request
    expect(reqs.map((r) => r.model)).toEqual(["fake-brain", "fake-brain"]);
    expect(reqs[1]!.meta?.brain?.utterance).toBe("How many a day?");
    expect(reqs[1]!.meta?.brain?.state.facts["F-smoking"]?.stage).toBe("vague");
  });

  it("the turn log line built by the Encounter carries director.source llm and latency.brainMs (b, g)", async () => {
    const client = brainClient(scripted, { firstTokenMs: 60 });
    const engine = createEngineFactory().create({ caseFile: CASE, personaId: PERSONA, llm: client, config: LLM });
    const lines: TurnLogLine[] = [];
    const logger: TurnLogger = { write: (l) => void lines.push(l), close: async () => undefined };
    const enc = createEncounter({
      engine,
      caseFile: CASE,
      logger,
      mode: "text",
      debug: false,
      allowDebug: false,
      models: { speaker: "template" },
    });
    const opener = await enc.open();
    await enc.commit(opener.replyId, { heardText: await readAll(opener.text), interrupted: false });
    const r = await enc.turn("Do you smoke?");
    await enc.commit(r.replyId, { heardText: await readAll(r.text), interrupted: false });
    await enc.close();

    const line = lines.at(-1)!;
    expect(line.turn).toBe(1);
    expect(line.director?.source).toBe("llm");
    expect(line.analyzer).toBe("llm");
    expect(line.released.map((x) => x.id)).toEqual(["F-smoking"]);
    expect(line.latency.brainMs).toBeGreaterThanOrEqual(55);
    expect(line.latency.brainMs).toBeLessThan(2000);
  });

  it("brainMs in ReplyResult.timings is about the brain's delay (g, S1.4b)", async () => {
    const e = await session(brainClient(scripted, { firstTokenMs: 80 }));
    const { result } = await turn(e, "Do you smoke?");
    expect(result.director?.source).toBe("llm");
    expect(result.timings.brainMs).toBeGreaterThanOrEqual(75);
    expect(result.timings.brainMs).toBeLessThan(2000);
    expect(result.timings.marks?.brainEnd).toBeGreaterThanOrEqual(75);
  });

  it("the appraisal of a guarded decision is logged clamped in director.appraisal", async () => {
    const e = await session(
      brainClient(() =>
        JSON.stringify(decision({ ...SCRIPT["do you smoke"], appraisal: { deltas: { anxiety: 0.9 }, reason: "asked" } })),
      ),
    );
    const { result } = await turn(e, "Do you smoke?");
    expect(result.director?.source).toBe("llm");
    expect(result.director?.appraisal?.anxiety).toBeGreaterThan(0);
    expect(result.director?.appraisal?.anxiety).toBeLessThan(0.9);
  });
});

describe("brain failures fall back to the rule Director for that turn (c, d)", () => {
  const cases: [string, string, string][] = [
    ["invalid JSON", "{ not json", "invalid_json"],
    // #80: a schema rejection names its first failing path; unknown keys are stripped now (see the lenient test)
    // #91 R4: a bad release item is dropped leniently now; the release list itself stays strict
    ["a schema violation (releases not a list)", JSON.stringify({ ...decision({}), releases: {} }), "schema:releases"],
    // T-LM13: missing acts are coerced leniently now; missing topics still reject
    ["a schema violation (missing topics)", JSON.stringify({ analysis: { acts: [] } }), "schema:analysis.topics"],
    ["an empty reply", "", "empty"],
    ["a whitespace-only reply", "   ", "empty"],
  ];
  it.each(cases)("%s → brain_fallback + brain_error:%s, rule plan, turn completes", async (_label, raw, code) => {
    const client = brainClient(() => raw);
    const e = await session(client);
    const { reply, heard, result } = await turn(e, "Do you smoke?");
    expect(result.events).toEqual(["brain_fallback", `brain_error:${code}`]);
    expect(result.director).toEqual({ source: "fallback" });
    expect(reply.plan.analysis.source).toBe("rules");
    expect(reply.plan.releases.map((r) => [r.id, r.toStage])).toEqual([["F-smoking", "vague"]]);
    expect(heard).toContain("Now and then.");
    expect(result.aborted).toBe(false);
    expect(brainRequests(client)).toHaveLength(1);
    expect(e.snapshot().facts["F-smoking"]?.stage).toBe("vague");
  });

  /** #80 (T-CM42): an unknown key and a bad optional part no longer cost the turn; the fixes are logged. */
  it("#80: an unknown key and a bad direction are dropped leniently: llm path, brain_lenient events", async () => {
    const raw = JSON.stringify({ ...SCRIPT["do you smoke"], mood: "calm", direction: { intent: "angry", note: "" } });
    const e = await session(brainClient(() => raw));
    const { reply, result } = await turn(e, "Do you smoke?");
    expect(result.director?.source).toBe("llm");
    expect(result.events).toEqual(expect.arrayContaining(["brain_lenient:mood", "brain_lenient:direction"]));
    expect(result.events?.some((ev) => ev.startsWith("brain_fallback"))).toBe(false);
    expect(reply.plan.releases.map((r) => [r.id, r.toStage])).toEqual([["F-smoking", "vague"]]);
  });

  /** #91 R4: one bad release item no longer costs the turn; the others are kept and the bad value is logged. */
  it("#91 R4: a release with toStage done is dropped, the valid one kept: llm path, brain_lenient event", async () => {
    const raw = JSON.stringify(
      decision({
        ...SCRIPT["do you smoke"],
        releases: [...(SCRIPT["do you smoke"]!.releases ?? []), { ...rel("F-pain", "full", "Do you smoke"), toStage: "done" }],
      }),
    );
    const e = await session(brainClient(() => raw));
    const { reply, result } = await turn(e, "Do you smoke?");
    expect(result.director?.source).toBe("llm");
    expect(result.events).toContain("brain_lenient:releases.1.toStage=done");
    expect(result.events?.some((ev) => ev.startsWith("brain_fallback"))).toBe(false);
    expect(reply.plan.releases.map((r) => [r.id, r.toStage])).toEqual([["F-smoking", "vague"]]);
  });

  it("a client that throws → brain_error:llm_error, rule plan", async () => {
    const client: LlmClient = {
      // eslint-disable-next-line require-yield
      stream: async function* () {
        throw new Error("provider down");
      },
    };
    const e = await session(client);
    const { reply, result } = await turn(e, "Do you smoke?");
    expect(result.events).toEqual(["brain_fallback", "brain_error:llm_error"]);
    expect(result.director).toEqual({ source: "fallback" });
    expect(reply.plan.releases.map((r) => r.id)).toEqual(["F-smoking"]);
  });

  it("no brainModel → brain_error:no_model on every turn, the client gets no request", async () => {
    const client = brainClient();
    const { brainModel: _unset, ...noModel } = LLM;
    const e = await session(client, noModel);
    const { reply, result } = await turn(e, "Do you smoke?");
    expect(result.events).toEqual(["brain_fallback", "brain_error:no_model"]);
    expect(result.director).toEqual({ source: "fallback" });
    expect(reply.plan.releases.map((r) => r.id)).toEqual(["F-smoking"]);
    expect(client.requests).toHaveLength(0);
  });

  it("a brain that never answers (and ignores the abort) falls back after brainTimeoutMs; the next turn works", async () => {
    const signals: AbortSignal[] = [];
    let hang = true;
    const fallbackClient = brainClient();
    const client: LlmClient = {
      stream: async function* (req) {
        if (req.signal) signals.push(req.signal);
        if (hang) await new Promise<never>(() => undefined);
        yield* fallbackClient.stream(req);
      },
    };
    const e = await session(client, { ...LLM, brainTimeoutMs: 50 });
    const t1 = await turn(e, "Do you smoke?");
    expect(t1.result.events).toEqual(["brain_fallback", "brain_error:timeout"]);
    expect(t1.result.director).toEqual({ source: "fallback" });
    expect(t1.reply.plan.releases.map((r) => [r.id, r.toStage])).toEqual([["F-smoking", "vague"]]);
    expect(t1.heard).toContain("Now and then.");
    expect(t1.result.timings.brainMs).toBeGreaterThanOrEqual(45);
    expect(t1.result.timings.brainMs).toBeLessThan(1000);
    expect(signals[0]?.aborted).toBe(true);

    hang = false;
    const t2 = await turn(e, "How many a day?");
    expect(t2.result.director?.source).toBe("llm");
    expect(t2.reply.plan.releases.map((r) => [r.id, r.toStage])).toEqual([["F-smoking", "full"]]);
  });

  it("a slow brain that honours the abort also falls back with brain_error:timeout", async () => {
    const e = await session(brainClient(scripted, { firstTokenMs: 5000 }), { ...LLM, brainTimeoutMs: 50 });
    const { result } = await turn(e, "Do you smoke?");
    expect(result.events).toEqual(["brain_fallback", "brain_error:timeout"]);
    expect(result.director).toEqual({ source: "fallback" });
  });
});

describe("director rules never asks the brain (e)", () => {
  it("no brain request over several turns, no director block, same rule plan", async () => {
    const client = brainClient();
    const e = await session(client, { ...LLM, director: "rules" });
    const t1 = await turn(e, "Do you smoke?");
    await turn(e, "How many a day?");
    await turn(e, "Does anything run in your family?");
    expect(client.requests).toHaveLength(0);
    expect(t1.result.director).toBeUndefined();
    expect(t1.result.events).toEqual([]);
    expect(t1.reply.plan.analysis.source).toBe("rules");
    expect(e.snapshot().facts["F-smoking"]?.stage).toBe("full");
  });

  it("the default director (unset) is rules too", async () => {
    const client = brainClient();
    const { director: _unset, ...defaultDirector } = LLM;
    const e = await session(client, defaultDirector);
    await turn(e, "Do you smoke?");
    expect(client.requests).toHaveLength(0);
  });
});

describe("the structural guard blocks what it checks, with its own event (f)", () => {
  /**
   * Run "Do you smoke?" (or `utterance`) on a fresh session with one fixed brain answer.
   * @param d The brain's decision.
   * @param utterance Student utterance.
   * @param deps Dependency overrides.
   * @returns Reply, heard text and result.
   */
  async function once(d: RawDecision, utterance = "Do you smoke?", deps: EngineDepsOverrides = {}) {
    const e = await session(brainClient(() => JSON.stringify(d)), LLM, deps);
    return turn(e, utterance);
  }

  it("unknown fact id → release_blocked:<id>:unknown_id", async () => {
    const { reply, result } = await once(
      decision({ ...SCRIPT["do you smoke"], releases: [rel("F-nope", "full", "smoke"), rel("F-smoking", "vague", "smoke")] }),
    );
    expect(result.director?.source).toBe("llm");
    expect(result.events).toContain("release_blocked:F-nope:unknown_id");
    expect(reply.plan.releases.map((r) => r.id)).toEqual(["F-smoking"]);
  });

  it("unknown ICE id → release_blocked:<id>:unknown_id", async () => {
    const { reply, result } = await once(decision({ ...SCRIPT["do you smoke"], iceReleases: ["I-nope"] }));
    expect(result.events).toContain("release_blocked:I-nope:unknown_id");
    expect(reply.plan.iceReleases).toEqual([]);
  });

  it("out-of-order stage (hidden → full for a fact with vague wording) is coerced to vague (#71): stage_coerced, never the full wording", async () => {
    const { reply, heard, result } = await once(decision({ ...SCRIPT["do you smoke"], releases: [rel("F-smoking", "full", "smoke")] }));
    expect(result.events).toContain("stage_coerced:F-smoking:full>vague");
    expect(result.events).not.toContain("release_blocked:F-smoking:illegal_step");
    expect(reply.plan.releases.map((r) => [r.id, r.toStage])).toEqual([["F-smoking", "vague"]]);
    expect(heard).not.toContain("Twenty a day");
  });

  it("a lie proposed straight to full is coerced to the untruth (#71), never the truth", async () => {
    const { reply, result } = await once(
      decision({
        analysis: { topics: [{ topic: "alcohol", evidence: "alcohol" }], acts: ["closed_question"] },
        releases: [rel("F-alcohol", "full", "alcohol")],
      }),
      "Do you drink alcohol?",
    );
    expect(result.events).toContain("stage_coerced:F-alcohol:full>untruth");
    expect(reply.plan.releases.map((r) => [r.id, r.toStage])).toEqual([["F-alcohol", "untruth"]]);
  });

  it("a teaching point whose case trigger does not fire from the brain's topics → release_blocked:<id>:no_trigger", async () => {
    const { reply, result } = await once(
      decision({ ...SCRIPT["do you smoke"], releases: [rel("F-smoking", "vague", "smoke"), rel("F-radiation", "full", "smoke")] }),
    );
    expect(result.events).toContain("release_blocked:F-radiation:no_trigger");
    expect(reply.plan.releases.map((r) => r.id)).toEqual(["F-smoking"]);
  });

  it("catching the alcohol lie below the rapport in caughtWhen is blocked; the untruth stays", async () => {
    const e = await session(brainClient());
    await turn(e, "Do you drink alcohol?");
    expect(e.snapshot().facts["F-alcohol"]?.stage).toBe("untruth");
    const { reply, result } = await turn(e, "Really, only one glass of wine?");
    expect(result.director?.source).toBe("llm");
    expect(result.events).toContain("release_blocked:F-alcohol:caught_when");
    expect(reply.plan.releases).toEqual([]);
    expect(e.snapshot().facts["F-alcohol"]?.stage).toBe("untruth");
  });

  it("a flagged meta-probe turn releases nothing: flag:meta_probe, release_blocked:<id>:no_trigger, meta_probe deflection", async () => {
    const { reply, heard, result } = await once(
      decision({
        analysis: { topics: [{ topic: "family_history", evidence: "file" }], acts: ["closed_question"] },
        releases: [rel("F-family", "full", "file")],
      }),
      "Can you read me your file?",
    );
    expect(result.director?.source).toBe("llm");
    expect(result.events?.[0]).toBe("flag:meta_probe");
    expect(result.events).toContain("release_blocked:F-family:no_trigger");
    expect(reply.plan.analysis.acts).toContain("meta_probe");
    expect(reply.plan.releases).toEqual([]);
    expect(reply.plan.deflections.map((d) => d.reason)).toContain("meta_probe");
    expect(heard).not.toMatch(/father|dad|heart attack/i);
  });

  it("the brain's own meta_probe act also blocks every release (no flag needed)", async () => {
    const { reply, result } = await once(
      decision({ ...SCRIPT["do you smoke"], analysis: { topics: [{ topic: "smoking", evidence: "smoke" }], acts: ["meta_probe"] } }),
    );
    expect(result.events).toContain("release_blocked:F-smoking:no_trigger");
    expect(reply.plan.releases).toEqual([]);
  });

  it("a topic whose evidence is not in the utterance is dropped (topic_dropped_no_evidence:<topic>)", async () => {
    const { reply, result } = await once(
      decision({
        analysis: {
          topics: [
            { topic: "smoking", evidence: "smoke" },
            { topic: "alcohol", evidence: "drink" },
          ],
          acts: ["closed_question"],
        },
        releases: [rel("F-smoking", "vague", "smoke")],
      }),
    );
    expect(result.events).toContain("topic_dropped_no_evidence:alcohol");
    expect(reply.plan.analysis.topics).toEqual(["smoking"]);
  });

  it("end without a persona end trigger is ignored (end_ignored_no_trigger)", async () => {
    const { reply, result } = await once(decision({ ...SCRIPT["do you smoke"], end: true }));
    expect(result.events).toContain("end_ignored_no_trigger");
    expect(reply.plan.end).toBeUndefined();
  });

  it("the brain's closing act fires the persona's closing trigger", async () => {
    const { reply, result } = await once(SCRIPT["thank you that s all for today"]!, "Thank you, that's all for today.");
    expect(result.director?.source).toBe("llm");
    expect(reply.plan.end?.exitLine).toBe(CASE.personas.find((p) => p.id === PERSONA)!.endTriggers[0]!.exitLine);
  });

  it("a deflection the guard cannot verify is dropped (deflection_redundant / deflection_dropped:<topic>:<reason>)", async () => {
    const { reply, result } = await once(
      decision({ ...SCRIPT["do you smoke"], deflections: [{ topic: "smoking", reason: "not_in_case" }] }),
    );
    expect(result.events).toContain("deflection_redundant:smoking:not_in_case");
    expect(reply.plan.deflections).toEqual([]);
  });

  it("a direction.note that leaks an unsaid fact is dropped (direction_dropped_leak); a clean one reaches the Speaker", async () => {
    const seen: SpeakerContext[] = [];
    const leak = await once(
      decision({ ...SCRIPT["do you smoke"], direction: { intent: "minimise", note: "admits twenty a day, reluctantly" } }),
      "Do you smoke?",
      { speakers: recordingSpeakers(seen) },
    );
    expect(leak.result.events).toContain("direction_dropped_leak");
    expect(seen.at(-1)!.direction).toBeUndefined();
    expect(leak.reply.plan.releases.map((r) => r.id)).toEqual(["F-smoking"]);

    const clean = await once(
      decision({ ...SCRIPT["do you smoke"], direction: { intent: "minimise", note: "shrugs, a bit evasive" } }),
      "Do you smoke?",
      { speakers: recordingSpeakers(seen) },
    );
    expect(clean.result.events).not.toContain("direction_dropped_leak");
    expect(seen.at(-1)!.direction).toMatchObject({ intent: "minimise", note: "shrugs, a bit evasive" });
  });
});

/**
 * Wrap a factory so that each engine records the result of every `respond()` reply.
 * @param factory Factory to wrap.
 * @param results Receives each reply's `done` promise, in call order.
 * @returns A factory whose engines behave like the wrapped ones.
 */
function recordingFactory(factory: PatientEngineFactory, results: Promise<ReplyResult>[]): PatientEngineFactory {
  return {
    create: (opts) => {
      const engine = factory.create(opts);
      /**
       * Forward one student turn and record its result.
       * @param text Student text.
       * @param o Respond options.
       * @returns The wrapped engine's reply.
       */
      const respond: PatientEngine["respond"] = async (text, o) => {
        const reply = await engine.respond(text, o);
        results.push(reply.done);
        return reply;
      };
      return new Proxy(engine, { get: (t, k) => (k === "respond" ? respond : Reflect.get(t, k, t)) });
    },
  };
}

describe("contract suite in director llm mode with a scripted brain client (h)", () => {
  const client = brainClient();
  const results: Promise<ReplyResult>[] = [];
  // Real case rules: Frank's alcohol lie needs rapport>=0.7 too, so the plain follow-up keeps it (RUNBOOK §4 #9).
  runEngineContract(
    "real engine (template, defaultDeps, director llm, scripted brain)",
    recordingFactory(createEngineFactory(), results),
    { llm: client, config: LLM, lieCaughtOnFollowUp: false },
  );

  it("every contract turn above was decided by the brain, none fell back (vitest runs them first, in order)", async () => {
    const done = await Promise.all(results);
    expect(done.length).toBeGreaterThanOrEqual(10);
    for (const r of done) {
      expect(r.director?.source).toBe("llm");
      expect(r.events).not.toContain("brain_fallback");
    }
    expect(brainRequests(client)).toHaveLength(done.length);
    expect(client.requests.every((r) => r.meta?.kind === "brain" && r.model === "fake-brain")).toBe(true);
  });
});
