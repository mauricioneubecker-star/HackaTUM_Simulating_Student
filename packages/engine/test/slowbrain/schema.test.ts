/**
 * #105: strict validation of the slow brain's plan, the free replay answer and the runner's outcomes (fake LLM, no
 * network). #159: no `avoidPhrases` in the plan; the prompt input without ICE ids, with behaviour fields, and the
 * trail as words relative to the persona's normal mood.
 */
import { describe, expect, it } from "vitest";
import { FakeLlmClient } from "../../src/llm/fake.js";
import { EMPTY_PLAN_JSON, parseSlowPlan, SlowBrainError } from "../../src/slowbrain/schema.js";
import { SlowBrain } from "../../src/slowbrain/slowBrain.js";
import type { SlowBrainInput } from "../../src/slowbrain/prompt.js";
import { zone, ZONE_RELIEVED, ZONE_STIRRED, ZONE_STRONG, ZONE_WORDS } from "../../src/affect/zone.js";
import { buildSlowMessages, relativeMoodWords, relativeTrustWords, SLOW_SYSTEM_PROMPT } from "../../src/slowbrain/prompt.js";

const GOOD = { moodTarget: { anxiety: 0.7, sadness: 0.2 }, note: "Let the worry ease a little.", improvised: [{ key: "dog", value: "Max" }] };

/**
 * @param text Text to parse.
 * @returns The error code the parser threw.
 */
function codeOf(text: string): string {
  try {
    parseSlowPlan(text);
  } catch (e) {
    return (e as SlowBrainError).code;
  }
  return "none";
}

describe("parseSlowPlan (#105)", () => {
  it("accepts a valid plan, also inside a code fence", () => {
    expect(parseSlowPlan(JSON.stringify(GOOD))).toEqual(GOOD);
    expect(parseSlowPlan("```json\n" + JSON.stringify(GOOD) + "\n```")).toEqual(GOOD);
  });
  it("defaults missing parts to empty; the replay answer is a valid empty plan", () => {
    expect(parseSlowPlan("{}")).toEqual({ moodTarget: {}, note: "", improvised: [] });
    expect(parseSlowPlan(EMPTY_PLAN_JSON).note).toBe("");
  });
  it.each([
    ["unknown key", { ...GOOD, lie: "x" }],
    ["unknown mood key (rapport is not steerable)", { ...GOOD, moodTarget: { rapport: 0.5 } }],
    ["mood above 1", { ...GOOD, moodTarget: { anxiety: 1.2 } }],
    ["mood below 0", { ...GOOD, moodTarget: { pain: -0.1 } }],
    ["note over 200 chars", { ...GOOD, note: "x".repeat(201) }],
    ["the dropped avoidPhrases key (#159)", { ...GOOD, avoidPhrases: ["could you tell me"] }],
    ["improvised item without value", { ...GOOD, improvised: [{ key: "dog" }] }],
  ])("rejects %s", (_name, plan) => {
    expect(codeOf(JSON.stringify(plan))).toBe("schema");
  });
  it("rejects empty and non-JSON text", () => {
    expect(codeOf("  ")).toBe("empty");
    expect(codeOf("not json")).toBe("invalid_json");
  });
  it("accepts a note of exactly 200 chars", () => {
    expect(parseSlowPlan(JSON.stringify({ note: "x".repeat(200) })).note).toHaveLength(200);
  });
});

const INPUT: SlowBrainInput = {
  turn: 3,
  person: { name: "Anna", age: 50, biography: "A teacher.", mood: "worried" },
  behaviour: { style: "anxious", verbosity: "high", disclosure: "open" },
  normal: { anxiety: 0.6, irritation: 0.1, sadness: 0.2, pain: 0, embarrassment: 0, rapport: 0.5 },
  history: [{ role: "student", text: "Hello", turn: 1 }, { role: "patient", text: "Hi doctor", turn: 1 }],
  saidFacts: ["It started on Monday."],
  trail: [],
  improvised: [],
};

/**
 * @param script Reply of the fake LLM.
 * @param now Clock.
 * @param timeoutMs Budget.
 * @returns A runner over a fake client, and the client.
 */
function runner(script: string, now = () => 0, timeoutMs = 1000): { slow: SlowBrain; llm: FakeLlmClient } {
  const llm = new FakeLlmClient(() => script);
  return { slow: new SlowBrain({ llm, model: "gpt-5.4-mini", reasoning: "medium", timeoutMs, now }), llm };
}

describe("SlowBrain runner (#105)", () => {
  it("returns a plan with model, usage and latency, and sends medium reasoning with kind slow_brain", async () => {
    let t = 0;
    const { slow, llm } = runner(JSON.stringify(GOOD), () => (t += 40));
    expect(slow.start(INPUT)).toBe(true);
    expect(slow.start(INPUT)).toBe(false); // one call at a time
    await slow.settle(3);
    const r = slow.take();
    expect(r).toMatchObject({ ok: true, fromTurn: 3, model: "gpt-5.4-mini", latencyMs: 40 });
    expect(r?.usage?.outputTokens).toBeGreaterThan(0);
    expect(llm.requests[0]).toMatchObject({ reasoning: "medium", meta: { kind: "slow_brain" } });
    expect(slow.take()).toBeUndefined();
    expect(slow.start(INPUT)).toBe(true); // slot freed
  });
  it("reports schema and invalid_json errors instead of throwing", async () => {
    const a = runner("nope");
    a.slow.start(INPUT);
    await a.slow.settle(9);
    expect(a.slow.take()).toMatchObject({ ok: false, error: "invalid_json" });
    const b = runner('{"note":5}');
    b.slow.start(INPUT);
    await b.slow.settle(9);
    expect(b.slow.take()).toMatchObject({ ok: false, error: "schema" });
  });
  it("times out", async () => {
    const llm = new FakeLlmClient(["{}"], { firstTokenMs: 200 });
    const slow = new SlowBrain({ llm, model: "m", reasoning: "low", timeoutMs: 20, now: () => 0 });
    slow.start(INPUT);
    await slow.settle(9);
    expect(slow.take()).toMatchObject({ ok: false, error: "timeout" });
  });
  it("take() honours the lag: a call started at turn 3 is not usable for turn 4's lag limit", async () => {
    const { slow } = runner(JSON.stringify(GOOD));
    slow.start(INPUT);
    await slow.settle(3);
    expect(slow.take(2)).toBeUndefined(); // limit = turn - 2 with turn 4
    expect(slow.take(3)?.ok).toBe(true);
  });
  it("settle() skips a call that started after the limit", async () => {
    const llm = new FakeLlmClient(["{}"], { firstTokenMs: 30 });
    const slow = new SlowBrain({ llm, model: "m", reasoning: "low", timeoutMs: 1000, now: () => 0 });
    slow.start(INPUT);
    await slow.settle(2); // started at 3: not awaited
    expect(slow.take()).toBeUndefined();
    await slow.settle(3);
    expect(slow.take()?.ok).toBe(true);
  });
});

describe("slow brain prompt (#105, #159)", () => {
  it("has a byte-stable system message and shows only released wording", () => {
    const a = buildSlowMessages(INPUT);
    const b = buildSlowMessages({ ...INPUT, turn: 6, saidFacts: [] });
    expect(a[0]!.content).toBe(SLOW_SYSTEM_PROMPT);
    expect(b[0]!.content).toBe(a[0]!.content);
    expect(a[1]!.content).toContain("It started on Monday.");
    expect(a[1]!.content).not.toMatch(/stage|truth|untruth/i);
  });

  it("#159: no ICE ids, no avoidPhrases; behaviour fields shown", () => {
    const [sys, user] = buildSlowMessages(INPUT);
    expect(user!.content).not.toMatch(/I-[A-Za-z0-9]+|Voiced thoughts/);
    expect(sys!.content).not.toContain("avoidPhrases");
    expect(user!.content).toContain("Behaviour: style anxious, verbosity high, disclosure open.");
  });

  it("#159: the trail is words relative to the persona's normal, with acts and intent, and no numbers", () => {
    const affect = { anxiety: 0.9, irritation: 0.1, sadness: 0.3, pain: 0, embarrassment: 0, label: "concerned", intensity: 0.9 } as const;
    const user = buildSlowMessages({
      ...INPUT,
      trail: [
        { turn: 2, rapport: 0.62, affect, acts: ["open_question", "empathy_statement"], intent: "worry" },
        { turn: 3, rapport: 0.5, affect: { ...affect, anxiety: 0.62, sadness: 0.2 }, acts: [] },
      ],
    })[1]!.content;
    expect(user).toContain("2: strongly stirred (worry well above usual, sadness above usual); trust above start; student: open_question, empathy_statement; played: worry");
    expect(user).toContain("3: as usual; trust as at start; student: none");
    const trail = user.slice(user.indexOf("How the patient felt"), user.indexOf("Answer with"));
    expect(trail.split("\n").slice(1).join("\n")).not.toMatch(/\d\.\d/);
  });

  it("#159 / #166: relative words on the zone scale the voice renders (readZone): usual, stirred, strongly, relieved", () => {
    const n = INPUT.normal;
    expect(relativeMoodWords({ ...n, anxiety: 0.6 + ZONE_STIRRED - 0.001 }, n)).toBe("as usual");
    expect(relativeMoodWords({ ...n, anxiety: 0.6 + ZONE_STIRRED + 0.001 }, n)).toBe("stirred (worry above usual)");
    expect(relativeMoodWords({ ...n, irritation: 0.1 + ZONE_STRONG }, n)).toBe("strongly stirred (irritation well above usual)");
    expect(relativeMoodWords({ ...n, anxiety: 0.6 - ZONE_RELIEVED - 0.001 }, n)).toBe("more at ease than usual (worry below usual)");
    expect(relativeMoodWords({ ...n, anxiety: 0.6 - ZONE_STRONG - 0.001 }, n)).toBe("more at ease than usual (worry well below usual)");
    // A drop next to a rise: the rise decides the zone, both are named.
    expect(relativeMoodWords({ ...n, anxiety: 0.45, sadness: 0.35 }, n)).toBe("stirred (worry below usual, sadness above usual)");
    // The leading words are the zone the voice renders for the same affect.
    for (const a of [{ ...n, anxiety: 0.9 }, { ...n, anxiety: 0.75 }, { ...n, anxiety: 0.3 }]) {
      expect(relativeMoodWords(a, n).startsWith(ZONE_WORDS[zone(a, n)])).toBe(true);
    }
    expect(relativeTrustWords(0.2, 0.5)).toBe("trust well below start");
    expect(relativeTrustWords(0.62, 0.5)).toBe("trust above start");
    expect(relativeTrustWords(0.55, 0.5)).toBe("trust as at start");
  });
});
