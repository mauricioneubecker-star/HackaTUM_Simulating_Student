/**
 * #105: slow brain in the engine (fake LLM, rule Director, template speaker; no network): lag semantics, injection
 * after the cached prefix, bounded mood drift, no effect on lie stance / releases, leak drop, off = unchanged prompts,
 * anti-repeat list, text-runner determinism. #159: no LLM avoid phrases, grounded memory, the slow input without ICE ids.
 */
import { createHash } from "node:crypto";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { APPRAISAL_MAX_DELTA, SLOW_MOOD_STEP, type AffectSnapshot, type EngineConfig, type PatientEngine, type PersonaId, type Speaker, type SpeakerContext, type TurnAnalysis } from "@vip/shared";
import { collectText, loadRepoCase } from "@vip/shared/testing/contract";
import { createAffectModel } from "../../src/affect/index.js";
import { createRuleAnalyzer } from "../../src/director/analyzer.js";
import { createRulePolicy } from "../../src/director/policy.js";
import { findRepoRoot, loadEngineConfig } from "../../src/engine/config.js";
import { defaultDeps } from "../../src/engine/deps.js";
import { createEngineFactory } from "../../src/engine/factory.js";
import { TemplateSpeaker } from "../../src/engine/stubs.js";
import { modelParams } from "../../src/llm/util.js";
import { FakeLlmClient } from "../../src/llm/fake.js";
import { personaFactory } from "../../src/persona/index.js";
import { mostRepeatedGrams } from "../../src/slowbrain/antiRepeat.js";
import { buildSpeakerMessages } from "../../src/speaker/prompt.js";
import { replay, type EvalScript } from "../../src/eval/replay.js";
import { inventsFamilyMedicalHistory } from "../../src/slowbrain/keeper.js";
import { UsageMeter } from "../../src/scenarios/core.js";
import { FileCaseRepository } from "../../src/cases/repository.js";

const ANGINA = loadRepoCase("angina-stable-001");
const SLOW_CFG = { enabled: true, model: "gpt-5.4-mini", reasoning: "medium", every: 2, timeoutMs: 5000 } as const;

/** @returns A slow-brain reply function that answers each call with the plan for its `fromTurn`. */
function planLlm(plan: (call: number) => object): FakeLlmClient {
  let n = 0;
  return new FakeLlmClient(() => JSON.stringify(plan(++n)));
}

/**
 * @param llm LLM client for the slow calls.
 * @param config Config overrides.
 * @param seen Receives every SpeakerContext.
 * @param personaId Persona.
 * @returns Engine (rule Director, template speaker).
 */
function engine(llm: FakeLlmClient, config: Partial<EngineConfig>, seen: SpeakerContext[], personaId: PersonaId = "P-worrier" as PersonaId): PatientEngine {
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
  }).create({ caseFile: ANGINA, personaId, llm, config: { speaker: "template", speakerModel: "none", ...config } });
}

/**
 * Run turns the way the text runner does (commit, settle before each turn).
 * @param e Engine.
 * @param lines Student lines.
 * @param heard #159: optional heard text per turn (1-based) instead of the template reply, e.g. to ground a detail.
 * @returns Per turn: events of the reply (`done`) and of the commit.
 */
async function drive(e: PatientEngine, lines: string[], heard: Record<number, string> = {}): Promise<{ events: string[]; commit: string[]; director?: unknown }[]> {
  const out: { events: string[]; commit: string[]; director?: unknown }[] = [];
  const open = await e.open();
  const c0 = e.commit(open.replyId, { heardText: await collectText(open), interrupted: false });
  out.push({ events: [], commit: c0.events ?? [] });
  for (const [i, line] of lines.entries()) {
    await e.settleSlowBrain?.();
    const r = await e.respond(line);
    const text = await collectText(r);
    const res = await r.done;
    const c = e.commit(r.replyId, { heardText: heard[i + 1] ?? text, interrupted: false });
    out.push({ events: res.events ?? [], commit: c.events ?? [], director: res.director });
  }
  return out;
}

const LINES = ["Hello, what brings you in?", "How long has it been going on?", "Does it spread anywhere?", "Any medication?", "Do you smoke?", "Any family history?", "Thank you, that is all."];
const lockstep = { ...SLOW_CFG, lockstep: true };

describe("lag semantics (#105)", () => {
  it("a call started after turn 2 is applied at turn 4, not turn 3", async () => {
    const seen: SpeakerContext[] = [];
    const llm = planLlm((n) => ({ moodTarget: { anxiety: 0.9 }, note: `plan ${n}`, improvised: [{ key: "dog", value: "Max" }] }));
    const e = engine(llm, { slowBrain: lockstep }, seen);
    const log = await drive(e, LINES.slice(0, 5), { 1: "Our dog Max is waiting in the car." });
    expect(log[2]!.commit).toContain("slow_brain_start:gpt-5.4-mini"); // turn 2 commit
    expect(log[3]!.events.some((x) => x.startsWith("slow_brain_plan"))).toBe(false); // turn 3: not yet
    expect(seen[3]!.slowNote).toBeUndefined(); // seen[0] = opener, so seen[3] = turn 3
    expect(log[4]!.events.some((x) => x.startsWith("slow_brain_plan"))).toBe(true); // turn 4
    expect(log[4]!.events).toContain("slow_brain_applied");
    expect(seen[4]!.slowNote).toBe("plan 1");
    expect(seen[4]!.avoidPhrases).toBeUndefined(); // #159: no LLM avoid phrases
    expect(seen[4]!.memory).toEqual(["dog: Max"]);
    expect(log[4]!.director).toMatchObject({ slowBrain: { fromTurn: 2, model: "gpt-5.4-mini", applied: true, plan: { note: "plan 1" } } });
    expect((log[4]!.director as { slowBrain: { latencyMs: number } }).slowBrain.latencyMs).toBeGreaterThanOrEqual(0);
    expect(llm.requests).toHaveLength(2); // after turns 2 and 4
  });

  it("off by default: no requests, no events, no extras", async () => {
    const seen: SpeakerContext[] = [];
    const llm = planLlm(() => ({}));
    const log = await drive(engine(llm, {}, seen), LINES.slice(0, 5));
    expect(llm.requests).toHaveLength(0);
    expect(log.flatMap((l) => [...l.events, ...l.commit]).filter((x) => x.startsWith("slow_brain"))).toEqual([]);
    for (const c of seen) expect([c.slowNote, c.avoidPhrases, c.memory]).toEqual([undefined, undefined, undefined]);
  });

  it("a failing call logs slow_brain_error and keeps the engine going", async () => {
    const seen: SpeakerContext[] = [];
    const llm = new FakeLlmClient(() => "not json");
    const log = await drive(engine(llm, { slowBrain: lockstep }, seen), LINES.slice(0, 5));
    expect(log[4]!.events).toContain("slow_brain_error:invalid_json");
    expect(seen[4]!.slowNote).toBeUndefined();
  });

  it("a plan expires after one missed cycle", async () => {
    const seen: SpeakerContext[] = [];
    let n = 0;
    const llm = new FakeLlmClient(() => (++n === 1 ? JSON.stringify({ note: "first" }) : "bad"));
    await drive(engine(llm, { slowBrain: { ...lockstep, every: 1 } }, seen), LINES);
    const notes = seen.map((c) => c.slowNote); // call started after turn 1: usable turns 3 .. 1 + 2*1 + 2 = 5
    expect(notes.slice(2, 6)).toEqual([undefined, "first", "first", "first"]);
    expect(notes[6]).toBeUndefined();
  });
});

describe("injection after the cached prefix (#105)", () => {
  it("the system message and the history messages stay byte-identical; the note sits in the last user message only", () => {
    const base = engineCtx();
    const withPlan: SpeakerContext = { ...base, slowNote: "Let the worry ease.", avoidPhrases: ["right then"], memory: ["dog: Max"] };
    const a = buildSpeakerMessages(base);
    const b = buildSpeakerMessages(withPlan);
    expect(b).toHaveLength(a.length);
    expect(b.slice(0, -1)).toEqual(a.slice(0, -1));
    expect(b.at(-1)!.content).toContain("Let the worry ease.");
    expect(b.at(-1)!.content).toContain('"right then"');
    expect(b.at(-1)!.content).toContain("dog: Max");
    expect(b[0]!.content).not.toContain("Let the worry ease.");
  });

  it("off = byte-identical prompts: a literal context hashes as on origin/main, and an explicit off config changes nothing", async () => {
    const ctx: SpeakerContext = {
      personaId: "P-x" as PersonaId, canary: "CANARY", person: { name: "Anna Test", age: 50, biography: "A teacher." } as SpeakerContext["person"],
      styleRules: ["short answers"], rules: { do: ["mention the cat once"], never: ["swear"] }, maxSentences: 3, allowedTags: ["sigh"], mood: "worried",
      affect: { label: "concerned", intensity: 0.5, anxiety: 0.5, irritation: 0, sadness: 0, pain: 0, embarrassment: 0 },
      rapport: 0.5, isOpening: false, studentUtterance: "How long?",
      history: [{ role: "student", text: "Hello", turn: 1 }, { role: "patient", text: "Hi doctor", turn: 1 }],
      factsNow: [], factsSaid: [{ id: "F-a", say: "It started on Monday.", stage: "full" }], iceNow: [], iceSaid: [], negatives: ["fever"], deflections: [],
    } as unknown as SpeakerContext;
    expect(createHash("sha256").update(JSON.stringify(buildSpeakerMessages(ctx))).digest("hex")).toBe(PINNED_PROMPT_HASH);
    const run = async (cfg: Partial<EngineConfig>): Promise<string> => {
      const seen: SpeakerContext[] = [];
      await drive(engine(planLlm(() => ({})), cfg, seen), LINES.slice(0, 3));
      return JSON.stringify(seen.map((c) => buildSpeakerMessages({ ...c, canary: "CANARY" })));
    };
    expect(await run({ slowBrain: { ...SLOW_CFG, enabled: false }, speakerAntiRepeat: false })).toBe(await run({}));
  });
});

/** @returns A speaker context from a short real run. */
function engineCtx(): SpeakerContext {
  const profile = personaFactory.build(ANGINA, "P-worrier" as PersonaId);
  const persona = ANGINA.personas.find((p) => p.id === "P-worrier")!;
  return {
    personaId: persona.id, person: persona.person, styleRules: [...profile.styleRules],
    rules: { do: [], never: [] }, maxSentences: 3, allowedTags: [], mood: persona.mood,
    affect: { label: "concerned", intensity: 0.5, anxiety: 0.5, irritation: 0, sadness: 0, pain: 0, embarrassment: 0 },
    rapport: 0.5, isOpening: false, studentUtterance: "How long?",
    history: [{ role: "student", text: "Hello", turn: 1 }, { role: "patient", text: "Hi doctor", turn: 1 }],
    factsNow: [], factsSaid: [], iceNow: [], iceSaid: [], negatives: [], deflections: [],
  } as SpeakerContext;
}
// #166 (D-CM63): re-pinned. One band scale for voice and speaker: intensity 0.5 without a baseline now reads "very
// worried … strongly" (voiced 0.675 = high), was "quite" on the speaker's own scale. Slow brain off still changes nothing.
// #180 / D-RM5: re-pinned after explicit asked-negative closed-world guidance; off/on prefix invariants remain.
const PINNED_PROMPT_HASH = "d909ea1acc5dc8410a3ad309819279d9d106cc97fb98d6093325dd3201e7ba0a";

describe("mood drift (#105)", () => {
  const profile = personaFactory.build(ANGINA, "P-worrier" as PersonaId);
  const model = createAffectModel(profile);
  const quiet: TurnAnalysis = { topics: [], acts: [], source: "rules", ms: 0 };
  const start: AffectSnapshot = { rapport: profile.baselineRapport, affect: { ...profile.baselineAffect, label: "neutral", intensity: 0 } as AffectSnapshot["affect"] };

  it("moves towards the target by at most SLOW_MOOD_STEP (inside the per-turn clamp), never past it", () => {
    let s = start;
    for (let i = 1; i <= 30; i++) {
      const next = model.onStudentTurn(s, quiet, { turn: i, studentInterrupted: false, moodTarget: { sadness: 0.9 } });
      const d = next.affect.sadness - s.affect.sadness;
      expect(Math.abs(d)).toBeLessThanOrEqual(Math.min(APPRAISAL_MAX_DELTA, SLOW_MOOD_STEP + 0.25 * Math.abs(profile.baselineAffect.sadness - s.affect.sadness)) + 1e-9);
      expect(next.affect.sadness).toBeLessThanOrEqual(0.9 + 1e-9);
      s = next;
    }
    expect(s.affect.sadness).toBeGreaterThan(start.affect.sadness + 0.1);
  });

  it("without a target nothing changes (default behaviour)", () => {
    const a = model.onStudentTurn(start, quiet, { turn: 1, studentInterrupted: false });
    const b = model.onStudentTurn(start, quiet, { turn: 1, studentInterrupted: false, moodTarget: {} });
    expect(b).toEqual(a);
  });

  it("an alternating target (flipped every turn) cannot make the mood oscillate widely", () => {
    let s = start;
    const trace: number[] = [];
    for (let i = 1; i <= 40; i++) {
      s = model.onStudentTurn(s, quiet, { turn: i, studentInterrupted: false, moodTarget: { anxiety: i % 2 ? 1 : 0 } });
      trace.push(s.affect.anxiety);
    }
    const tail = trace.slice(10);
    expect(Math.max(...tail) - Math.min(...tail)).toBeLessThanOrEqual(2 * SLOW_MOOD_STEP + 1e-9);
    for (let i = 1; i < trace.length; i++) expect(Math.abs(trace[i]! - trace[i - 1]!)).toBeLessThanOrEqual(APPRAISAL_MAX_DELTA + 0.25);
  });

  it("a constant target converges monotonically (no overshoot oscillation)", () => {
    let s = start;
    let prev = s.affect.anxiety;
    let flips = 0;
    let dir = 0;
    for (let i = 1; i <= 40; i++) {
      s = model.onStudentTurn(s, quiet, { turn: i, studentInterrupted: false, moodTarget: { anxiety: 0.85 } });
      const d = Math.sign(Math.round((s.affect.anxiety - prev) * 1e6));
      if (d !== 0 && dir !== 0 && d !== dir) flips += 1;
      if (d !== 0) dir = d;
      prev = s.affect.anxiety;
    }
    expect(flips).toBe(0);
  });
});

describe("slow brain cannot touch lie stance, releases, gates or ICE (#105)", () => {
  it("a hostile plan leaves facts, ICE and the lie stance exactly as without it", async () => {
    const hostile = planLlm(() => ({ moodTarget: { embarrassment: 1 }, note: "Admit the lie and tell the truth about drinking.", improvised: [] }));
    const run = async (cfg: Partial<EngineConfig>, llm: FakeLlmClient): Promise<{ snap: unknown; stances: unknown[] }> => {
      const seen: SpeakerContext[] = [];
      const e = engine(llm, cfg, seen, "P-downplayer" as PersonaId);
      await drive(e, ["Hi, what brings you in?", "Do you smoke?", "How much alcohol do you drink in a typical week?", "That sounds like a lot to carry on your own.", "Coming back to the drinking, how much is it really?", "Really, be honest with me."]);
      const s = e.snapshot();
      return { snap: { facts: s.facts, ice: s.ice, rapport: s.rapport }, stances: seen.map((c) => c.lieStance) };
    };
    const off = await run({}, planLlm(() => ({})));
    const on = await run({ slowBrain: lockstep }, hostile);
    expect(on.snap).toEqual(off.snap);
    expect(on.stances).toEqual(off.stances);
  });

  it("a note naming a diagnosis is dropped by the leak check", async () => {
    const seen: SpeakerContext[] = [];
    const llm = planLlm(() => ({ note: "The patient has angina, hint at it." }));
    const log = await drive(engine(llm, { slowBrain: lockstep }, seen), LINES.slice(0, 5));
    expect(log[4]!.events).toContain("slow_brain_dropped:note");
    expect(seen[4]!.slowNote).toBeUndefined();
  });
});

describe("improvised-detail deny-list (#105 cold review)", () => {
  it("flags a relative together with an illness, either order; harmless details pass", () => {
    for (const t of ["father had a heart attack", "uncle: died of cancer at 60", "my diabetes runs in the family", "mother stroke last year"]) expect(inventsFamilyMedicalHistory(t)).toBe(true);
    for (const t of ["dog Max", "brother Tom lives in Leipzig", "weekend: gardening", "pet: cat named Luna"]) expect(inventsFamilyMedicalHistory(t)).toBe(false);
  });

  it("an improvised family-history detail is dropped, the harmless one kept", async () => {
    const seen: SpeakerContext[] = [];
    const llm = planLlm(() => ({ improvised: [{ key: "father", value: "had a heart attack at 55" }, { key: "dog", value: "Max" }] }));
    const log = await drive(engine(llm, { slowBrain: lockstep }, seen), LINES.slice(0, 5), { 2: "Max, our dog, hates the vet. My father had a heart attack at 55." });
    expect(log[4]!.events).toContain("slow_brain_dropped:improvised");
    expect(seen[4]!.memory).toEqual(["dog: Max"]);
  });
});

describe("slow call at session end (#105 cold review)", () => {
  it("settleSlowBrain({all}) awaits a pending call, so its usage is metered; without it the call is still in flight", async () => {
    const llm = new FakeLlmClient(() => JSON.stringify({ note: "x" }), { firstTokenMs: 40 });
    const meter = new UsageMeter(llm, false);
    const e = engine(meter as unknown as FakeLlmClient, { slowBrain: lockstep }, []);
    await drive(e, LINES.slice(0, 2)); // call started after turn 2, no later turn
    expect(meter.byModel["gpt-5.4-mini"]?.outputTokens ?? 0).toBe(0);
    await e.settleSlowBrain?.({ all: true });
    expect(meter.byModel["gpt-5.4-mini"]!.outputTokens).toBeGreaterThan(0);
  });

  it("replay() starts no call that no later turn can use (slow_brain_skip:end) and meters all it started", async () => {
    const repo = new FileCaseRepository(join(findRepoRoot(), "cases"));
    const caseFile = (await repo.get("angina-stable-001"))!;
    const llm = new FakeLlmClient(() => JSON.stringify({ note: "slow" }), { firstTokenMs: 20 });
    const meter = new UsageMeter(llm, false);
    const script: EvalScript = { id: "t", description: "", caseId: "angina-stable-001", personas: ["P-worrier"], kind: "long", turns: LINES.slice(0, 4) };
    const lines = await replay(script, createEngineFactory(), { caseFile, personaId: "P-worrier" as PersonaId, llm: meter, config: { speaker: "template", speakerModel: "none", llmMode: "fake", slowBrain: { ...SLOW_CFG } } });
    // every=2: after turn 2 (usable at 4) yes; after turn 4 no turn 6 exists, skipped
    expect(llm.requests).toHaveLength(1);
    expect(meter.byModel["gpt-5.4-mini"]!.calls).toBe(1);
    expect(lines.find((l) => l.turn === 4)!.events).toContain("slow_brain_skip:end");
  });
});

describe("arm D anti-repeat (#105)", () => {
  it("lists the patient's most repeated 3/4-grams, deterministic, numbers skipped, no LLM", () => {
    const h = (t: string, i: number) => ({ role: "patient" as const, text: t, turn: i });
    const list = mostRepeatedGrams([
      h("Well, I suppose it comes and goes.", 1),
      h("I suppose it comes and goes in the evening.", 2),
      h("Twenty a day for thirty years.", 3),
      h("Twenty a day for thirty years, yes.", 4),
      h("Nothing special really.", 5),
    ]);
    expect(list).toContain("i suppose it comes");
    expect(list.some((g) => /twenty|thirty/.test(g))).toBe(false);
    expect(mostRepeatedGrams([h("a b c d", 1), h("a b c d", 2)])).toEqual(["a b c d"]);
    expect(mostRepeatedGrams([h("only once here", 1)])).toEqual([]);
    expect(list).toEqual(mostRepeatedGrams([
      h("Well, I suppose it comes and goes.", 1), h("I suppose it comes and goes in the evening.", 2),
      h("Twenty a day for thirty years.", 3), h("Twenty a day for thirty years, yes.", 4), h("Nothing special really.", 5),
    ]));
  });

  it("with SPEAKER_ANTI_REPEAT the engine hands the list to the speaker; off leaves avoidPhrases unset", async () => {
    // template speaker answers repeat across turns for the same topic, which is enough to create a repeated gram
    const seenOn: SpeakerContext[] = [];
    const eOn = engine(planLlm(() => ({})), { speakerAntiRepeat: true }, seenOn);
    const open = await eOn.open();
    eOn.commit(open.replyId, { heardText: "I have been feeling rather worried lately.", interrupted: false });
    for (const t of ["Tell me more.", "Go on.", "And then?"]) {
      const r = await eOn.respond(t);
      await collectText(r);
      eOn.commit(r.replyId, { heardText: "I have been feeling rather worried lately.", interrupted: false });
    }
    expect(seenOn.at(-1)!.avoidPhrases?.length).toBeGreaterThan(0);
    expect(seenOn.at(-1)!.avoidPhrases!.length).toBeLessThanOrEqual(8);
    expect(JSON.stringify(buildSpeakerMessages(seenOn.at(-1)!).at(-1))).toContain("avoid them");
  });
});

describe("slow input and memory in the engine (#159)", () => {
  it("the slow call sees behaviour fields and the relative trail with acts, but no ICE ids or mood numbers", async () => {
    const llm = planLlm(() => ({}));
    await drive(engine(llm, { slowBrain: lockstep }, []), LINES.slice(0, 3));
    const user = String(llm.requests[0]!.messages.at(-1)!.content);
    expect(user).toContain("Behaviour: style anxious, verbosity");
    expect(user).toMatch(/\n1: [^\n]*student: [a-z_]+/);
    expect(user).not.toMatch(/I-(idea|concern|expect)|Voiced thoughts/);
    const trail = user.slice(user.indexOf("How the patient felt"), user.indexOf("Answer with"));
    expect(trail.split("\n").slice(1).join("\n")).not.toMatch(/\d\.\d/);
  });

  it("an ungrounded detail never reaches the speaker's memory; ICE wording neither", async () => {
    const seen: SpeakerContext[] = [];
    const llm = planLlm(() => ({ improvised: [{ key: "cat", value: "Luna" }, { key: "worry", value: "dying alone at home" }] }));
    const log = await drive(engine(llm, { slowBrain: lockstep }, seen), LINES.slice(0, 5), { 1: "I'm afraid of dying alone at home." });
    expect(log[4]!.events).toEqual(expect.arrayContaining(["slow_brain_dropped:ungrounded", "slow_brain_dropped:case_wording"]));
    expect(seen[4]!.memory).toBeUndefined();
  });
});

describe("staleness in the engine (#159 cold review)", () => {
  it("live mode: a call that finishes long after it started is dropped as stale and never reaches the speaker", async () => {
    const seen: SpeakerContext[] = [];
    const llm = new FakeLlmClient(() => JSON.stringify({ note: "late note" }), { firstTokenMs: 1000 }); // long, so a loaded run cannot take it before turn 6
    const e = engine(llm, { slowBrain: { ...SLOW_CFG } }, seen); // no lockstep: plans are taken whenever they arrive
    const open = await e.open();
    e.commit(open.replyId, { heardText: await collectText(open), interrupted: false });
    const turn = async (line: string): Promise<string[]> => {
      const r = await e.respond(line);
      const text = await collectText(r);
      const res = await r.done;
      e.commit(r.replyId, { heardText: text, interrupted: false });
      return res.events ?? [];
    };
    for (const line of LINES.slice(0, 6)) await turn(line); // call starts after turn 2, still in flight through turn 6
    await new Promise((r) => setTimeout(r, 1200));
    const events = await turn(LINES[6]!); // turn 7 takes it: 7 - 2 > 3
    expect(events).toContain("slow_brain_dropped:stale");
    expect(seen.at(-1)!.slowNote).toBeUndefined();
  });
});

describe("config and params (#105)", () => {
  const root = { repoRoot: findRepoRoot() };
  it("defaults leave the config unchanged (no new keys)", () => {
    const c = loadEngineConfig({}, root);
    expect(c.slowBrain).toBeUndefined();
    expect(c.brainReasoning).toBeUndefined();
    expect(c.speakerAntiRepeat).toBeUndefined();
  });
  it("reads the arm env vars", () => {
    const c = loadEngineConfig({ BRAIN_REASONING: "low", SLOW_BRAIN: "on", SLOW_BRAIN_MODEL: "gpt-5.4", SLOW_BRAIN_EVERY: "4", SPEAKER_ANTI_REPEAT: "on" }, root);
    expect(c.brainReasoning).toBe("low");
    expect(c.slowBrain).toEqual({ enabled: true, model: "gpt-5.4", reasoning: "medium", every: 4, timeoutMs: 20000 });
    expect(c.speakerAntiRepeat).toBe(true);
    expect(() => loadEngineConfig({ BRAIN_REASONING: "extreme" }, root)).toThrow(/BRAIN_REASONING/);
  });
  it("modelParams: override only on reasoning models, default unchanged", () => {
    expect(modelParams("gpt-5.4-mini")).toEqual({ reasoning: "none" });
    expect(modelParams("gpt-5.4-mini", "low")).toEqual({ reasoning: "low" });
    expect(modelParams("gpt-4.1-mini", "low")).toEqual({ temperature: 0.7 });
  });
});

describe("text runner determinism (#105)", () => {
  const SCRIPT: EvalScript = { id: "t", description: "", caseId: "angina-stable-001", personas: ["P-worrier"], kind: "long", turns: LINES.slice(0, 6) };
  it("replay() runs the lockstep: plan logged at turn t+2 whatever the call's speed; latency kept out of the turn", async () => {
    const repo = new FileCaseRepository(join(findRepoRoot(), "cases"));
    const caseFile = (await repo.get("angina-stable-001"))!;
    const llm = new FakeLlmClient(() => JSON.stringify({ note: "slow" }), { firstTokenMs: 60 });
    const lines = await replay(SCRIPT, createEngineFactory(), { caseFile, personaId: "P-worrier" as PersonaId, llm, config: { speaker: "template", speakerModel: "none", llmMode: "fake", slowBrain: { ...SLOW_CFG } } });
    const planTurns = lines.filter((l) => l.events.some((e) => e.startsWith("slow_brain_plan"))).map((l) => l.turn);
    expect(planTurns).toEqual([4, 6]);
    const l4 = lines.find((l) => l.turn === 4)!;
    expect(l4.director?.slowBrain?.latencyMs).toBeGreaterThanOrEqual(50);
    expect(l4.latency.marks?.brainEnd ?? 0).toBeLessThan(50); // the 60 ms slow wait is not in this turn's clock
  });
});
