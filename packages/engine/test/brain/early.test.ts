/**
 * #83 lever 3: early resolution of the brain decision on the streamed JSON prefix (scanner, createBrain wiring,
 * usage drain, equality with the full parse on the labelled student lines). Fakes and the replay client only.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import type { BrainDecision, BrainInput, EngineConfig, LlmClient, LlmRequest, LlmStreamItem, MvpCaseFile, PersonaId, UsageEntry, UsageRecorder } from "@vip/shared";
import { loadRepoCase } from "@vip/shared/testing/contract";
import { createBrain } from "../../src/brain/createBrain.js";
import {
  BRAIN_EARLY_EVENT,
  BRAIN_EARLY_MISMATCH,
  earlyDecisionText,
  earlyMismatch,
  earlyResolveFromEnv,
} from "../../src/brain/early.js";
import { OUTPUT_KEYS } from "../../src/brain/prompt.js";
import { BrainError, parseBrainDecision } from "../../src/brain/schema.js";
import { FakeLlmClient, createReplayLlmClient } from "../../src/llm/index.js";
import { withUsageRecording } from "../../src/usage/llmUsage.js";
import { brainInput, freshState, fullDecision, STRAY_LIE } from "./fixtures.js";

const ANGINA = loadRepoCase("angina-stable-001");
const CASES_DIR = join(import.meta.dirname, "../../../../cases");
const CONFIG: EngineConfig = { speakerModel: "none", brainModel: "fake-model", director: "llm", llmMode: "fake" };

/**
 * @param d A decision object.
 * @returns JSON text with the keys in the prompt's order (OUTPUT_KEYS), `reason` last.
 */
function ordered(d: object): string {
  const rec = d as Record<string, unknown>;
  const out: Record<string, unknown> = {};
  for (const k of OUTPUT_KEYS) if (rec[k] !== undefined) out[k] = rec[k];
  return JSON.stringify(out);
}

/** The fixture decision in prompt order. */
const ORDERED = ordered(fullDecision());
/** The same decision without `reason`, as the early parse sees it. */
const WITHOUT_REASON = (() => {
  const { reason, ...rest } = fullDecision();
  void reason;
  return { ...rest, reason: "" };
})();

/**
 * A client that streams `text` in chunks and then waits for `release()` before ending (with a usage item).
 * @param text Full answer.
 * @param size Chunk size in characters.
 * @returns The client, a release function and a flag that tells whether the stream has ended.
 */
function gatedClient(text: string, size = 7): { llm: LlmClient & { requests: LlmRequest[] }; release: () => void; ended: () => boolean } {
  let open: () => void = () => undefined;
  const gate = new Promise<void>((r) => (open = r));
  let done = false;
  const requests: LlmRequest[] = [];
  const llm = {
    requests,
    async *stream(req: LlmRequest): AsyncIterable<LlmStreamItem> {
      requests.push(req);
      const cut = text.lastIndexOf('"reason"');
      for (let i = 0; i < cut + 9; i += size) {
        yield { type: "delta", text: text.slice(i, Math.min(i + size, cut + 9)) };
        await new Promise((r) => setTimeout(r, 0));
      }
      await gate; // the rest of `reason` is still "being generated"
      if (cut + 9 < text.length) yield { type: "delta", text: text.slice(cut + 9) };
      done = true;
      yield { type: "usage", inputTokens: 100, outputTokens: 42 };
    },
  };
  return { llm, release: open, ended: () => done };
}

/** @returns A turn-1 input of the angina downplayer. */
function input(): BrainInput {
  return brainInput(ANGINA, "P-downplayer", { utterance: "Do you smoke at all?" });
}

describe("earlyResolveFromEnv", () => {
  it("is on by default and off for 0 / false / off / no", () => {
    expect(earlyResolveFromEnv({})).toBe(true);
    for (const v of ["0", "false", "Off", "no"]) expect(earlyResolveFromEnv({ BRAIN_EARLY_RESOLVE: v })).toBe(false);
  });
});

describe("earlyDecisionText", () => {
  const prefixAt = (n: number): string => ORDERED.slice(0, n);
  const reasonKeyEnd = ORDERED.lastIndexOf('"reason"') + '"reason"'.length;

  it("returns nothing until the top-level reason key has closed, then all keys before it", () => {
    for (let n = 0; n < reasonKeyEnd; n += 1) expect(earlyDecisionText(prefixAt(n)), String(n)).toBeUndefined();
    const text = earlyDecisionText(prefixAt(reasonKeyEnd));
    expect(text).toBeDefined();
    expect(parseBrainDecision(text!)).toEqual(WITHOUT_REASON);
    expect(earlyDecisionText(`${prefixAt(reasonKeyEnd)}:"asked about`)).toBe(text);
  });

  it("returns nothing once the whole object is there (the full parse keeps reason)", () => {
    expect(earlyDecisionText(ORDERED)).toBeUndefined();
    expect(earlyDecisionText(`${ORDERED}\n`)).toBeUndefined();
  });

  it("ignores nested reason keys and look-alikes inside strings", () => {
    const tricky = JSON.stringify({
      analysis: { topics: [{ topic: "smoking", evidence: 'say "reason": {x} \\ ok' }], acts: [] },
      deflections: [{ topic: "alcohol", reason: "rapport_too_low" }],
      appraisal: { deltas: {}, reason: "nested" },
      reason: "top",
    });
    const cut = tricky.lastIndexOf('"reason"') + 8;
    const text = earlyDecisionText(tricky.slice(0, cut));
    expect(text).toBe(`${tricky.slice(0, tricky.lastIndexOf(',"reason"'))}}`);
    for (let n = 0; n < cut; n += 1) expect(earlyDecisionText(tricky.slice(0, n)), String(n)).toBeUndefined();
  });

  it("accepts whitespace and an opening code fence", () => {
    const pretty = `\`\`\`json\n${JSON.stringify(JSON.parse(ORDERED), null, 2)}`;
    const cut = pretty.lastIndexOf('"reason"') + 8;
    expect(parseBrainDecision(earlyDecisionText(pretty.slice(0, cut))!)).toEqual(WITHOUT_REASON);
  });

  it("does not qualify keys out of order, unknown keys, duplicates, reason first or no analysis", () => {
    const cases = [
      JSON.stringify(fullDecision()), // appraisal before direction
      '{"analysis":{"topics":[],"acts":[]},"extra":1,"reason":"x"}',
      '{"analysis":{"topics":[],"acts":[]},"releases":[],"releases":[],"reason":"x"}',
      '{"reason":"x","analysis":{"topics":[],"acts":[]}}',
      '{"releases":[],"reason":"x"}',
    ];
    for (const c of cases) expect(earlyDecisionText(c.slice(0, c.indexOf('"reason"') + 8)), c).toBeUndefined();
  });
});

describe("earlyMismatch", () => {
  it("ignores reason, events and key order; names differing keys", () => {
    const a = parseBrainDecision(ORDERED);
    expect(earlyMismatch(a, { ...JSON.parse(JSON.stringify(a)), reason: "other", events: ["x"] })).toEqual([]);
    expect(earlyMismatch({ ...a, end: undefined }, { ...a, end: true })).toEqual(["end"]);
  });
});

describe("createBrain early resolve", () => {
  it("resolves before the stream ends, with the full decision minus reason and a brain_early event", async () => {
    const { llm, release, ended } = gatedClient(ORDERED);
    const d = await createBrain(ANGINA, CONFIG, llm).decide(input(), new AbortController().signal);
    expect(ended()).toBe(false);
    expect(d).toEqual({ ...WITHOUT_REASON, events: [BRAIN_EARLY_EVENT], raw: expect.any(String) });
    release();
  });

  it("keeps draining after the caller aborts (as decideWithTimeout does), so usage is still recorded", async () => {
    const { llm, release, ended } = gatedClient(ORDERED);
    const records: UsageEntry[] = [];
    const recorder: UsageRecorder = { record: (r) => void records.push(r), flush: async () => undefined };
    const recorded = withUsageRecording(llm, recorder);
    const controller = new AbortController();
    await createBrain(ANGINA, CONFIG, recorded).decide(input(), controller.signal);
    controller.abort(); // the engine aborts its signal once it has the outcome
    expect(llm.requests[0]?.signal?.aborted).toBe(false);
    release();
    // #159 / #105 rebase note 4: poll instead of a fixed 5 ms sleep, which flaked under a loaded full-suite run.
    await vi.waitFor(() => {
      expect(ended()).toBe(true);
      expect(records).toHaveLength(1);
    }, { timeout: 2000, interval: 5 });
    expect(records.map((r) => [r.kind, r.outputTokens])).toEqual([["brain", 42]]);
  });

  it("an abort before the early result still aborts the client and rejects aborted", async () => {
    const { llm, release } = gatedClient(`${ORDERED.slice(0, 20)}`); // never reaches reason
    const controller = new AbortController();
    const pending = createBrain(ANGINA, CONFIG, llm).decide(input(), controller.signal);
    setTimeout(() => controller.abort(new Error("timeout")), 5);
    await expect(pending).rejects.toMatchObject({ code: "aborted" });
    expect(llm.requests[0]?.signal?.aborted).toBe(true);
    release();
  });

  it("reports keys the model wrote after reason (telemetry; the early decision stands)", async () => {
    const late = `${ORDERED.slice(0, -1)},"end":true}`.replace('"end":false,', "");
    const { llm, release } = gatedClient(late);
    const events: string[] = [];
    const d = await createBrain(ANGINA, CONFIG, llm, { onEarlyMismatch: (e) => events.push(e) }).decide(input(), new AbortController().signal);
    expect(d.end).toBeUndefined();
    release();
    await new Promise((r) => setTimeout(r, 5));
    expect(events).toEqual([`${BRAIN_EARLY_MISMATCH}end`]);
  });

  it("a malformed prefix falls back to the full text: the error comes only after the whole stream", async () => {
    // #91 R4: a bad release item is dropped leniently now, so the strict defect is a release list that is no list
    const bad = ordered({ ...fullDecision(), releases: { factId: "F-smoking", toStage: "nope", addressedBy: "direct", evidence: "x" } });
    const { llm, release, ended } = gatedClient(bad);
    let settled = false;
    const pending = createBrain(ANGINA, CONFIG, llm)
      .decide(input(), new AbortController().signal)
      .finally(() => (settled = true));
    await new Promise((r) => setTimeout(r, 20));
    expect(settled).toBe(false); // the failed prefix did not reject early
    release();
    const err = await pending.catch((e: unknown) => e);
    expect(ended()).toBe(true);
    expect(err).toBeInstanceOf(BrainError);
    expect((err as BrainError).code).toBe("schema");
  });

  it("off by option: waits for the full text and keeps reason", async () => {
    const { llm, release } = gatedClient(ORDERED);
    const pending = createBrain(ANGINA, CONFIG, llm, { earlyResolve: false }).decide(input(), new AbortController().signal);
    setTimeout(release, 10);
    expect(await pending).toEqual({ ...fullDecision(), raw: expect.any(String) });
  });

  it("off in replay mode (the replay_miss marker sits in reason)", async () => {
    const { llm, release } = gatedClient(ORDERED);
    const pending = createBrain(ANGINA, { ...CONFIG, llmMode: "replay" }, llm).decide(input(), new AbortController().signal);
    setTimeout(release, 10);
    expect((await pending).reason).toBe(fullDecision().reason);
  });
});

describe("early resolve equals the full parse on the labelled student lines (3 cases x 2 personas)", () => {
  const replay = createReplayLlmClient({ casesDir: CASES_DIR });

  /**
   * The replay client's brain answer text for one line.
   * @param input Brain input.
   * @returns The JSON text it streams.
   */
  async function answer(input: BrainInput): Promise<string> {
    const req: LlmRequest = { model: "replay", messages: [], meta: { kind: "brain", personaId: input.personaId, brain: input } };
    let text = "";
    for await (const item of replay.stream(req)) if (item.type === "delta") text += item.text;
    return text;
  }

  it("same decision except reason, resolved early on every line", async () => {
    let early = 0;
    for (const caseId of ["angina-stable-001", "pneumonia-cap-001", "t2dm-newonset-001"]) {
      const caseFile: MvpCaseFile = loadRepoCase(caseId);
      const lines = (JSON.parse(readFileSync(join(CASES_DIR, `student-lines/${caseId}.lines.json`), "utf8")) as { lines: { id: string; text: string }[] }).lines;
      for (const persona of caseFile.personas.map((p) => p.id as PersonaId)) {
        for (const [i, line] of lines.entries()) {
          const brainIn = brainInput(caseFile, persona, { state: freshState(caseFile, persona), utterance: line.text, turn: i + 1 });
          const text = ordered(JSON.parse(await answer(brainIn)) as object);
          const full = parseBrainDecision(text);
          const llm = new FakeLlmClient(text.match(/[\s\S]{1,6}/g) ?? []); // token-sized deltas (compact JSON has no spaces)
          const d: BrainDecision = await createBrain(caseFile, CONFIG, llm).decide(brainIn, new AbortController().signal);
          expect(earlyMismatch(d, full), `${caseId} ${persona} ${line.id}`).toEqual([]);
          if (d.events?.includes(BRAIN_EARLY_EVENT)) early += 1;
        }
      }
    }
    expect(early).toBeGreaterThan(100);
  });
});

describe("early resolve with diagnostic orders (#135)", () => {
  const withOrders = { ...fullDecision(), orders: [{ method: "xray", region: "chest", evidence: "order a chest X-ray" }] };

  it("orders sits after deflections and before direction in OUTPUT_KEYS; lie is no longer a key (#104)", () => {
    const i = OUTPUT_KEYS.indexOf("orders" as (typeof OUTPUT_KEYS)[number]);
    expect(i).toBe(OUTPUT_KEYS.indexOf("deflections") + 1);
    expect(i).toBe(OUTPUT_KEYS.indexOf("direction") - 1);
    expect(OUTPUT_KEYS).not.toContain("lie");
    expect(OUTPUT_KEYS.at(-1)).toBe("reason");
  });

  it("a decision with orders in prompt order resolves early and keeps the orders", () => {
    const text = ordered(withOrders);
    const early = earlyDecisionText(text.slice(0, text.lastIndexOf('"reason"') + 8));
    expect(early).toBeDefined();
    expect(parseBrainDecision(early!).orders).toEqual(withOrders.orders);
    expect(earlyMismatch(parseBrainDecision(early!), parseBrainDecision(text))).toEqual([]);
  });

  it("orders written after lie (out of the prompted order) does not qualify", () => {
    const { orders, ...rest } = withOrders;
    const text = JSON.stringify({ analysis: rest.analysis, lie: STRAY_LIE, orders, reason: "x" });
    expect(earlyDecisionText(text.slice(0, text.lastIndexOf('"reason"') + 8))).toBeUndefined();
  });
});

describe("early resolve with a stray legacy `lie` key (#104, D-CM69)", () => {
  /**
   * @param d A decision object.
   * @returns JSON text in the old prompt order: `lie` after `orders` / `deflections`, before `direction`.
   */
  function withStrayLie(d: object): string {
    const rec = d as Record<string, unknown>;
    const out: Record<string, unknown> = {};
    for (const k of OUTPUT_KEYS) {
      if (k === "direction") out.lie = STRAY_LIE;
      if (rec[k] !== undefined) out[k] = rec[k];
    }
    return JSON.stringify(out);
  }

  it("a stray lie in its old place still resolves early, and the decision has no lie", () => {
    const text = withStrayLie(fullDecision());
    expect(text).toContain('"lie":');
    const early = earlyDecisionText(text.slice(0, text.lastIndexOf('"reason"') + 8));
    expect(early).toBeDefined();
    const decision = parseBrainDecision(early!);
    expect(decision).toEqual(WITHOUT_REASON);
    expect("lie" in decision).toBe(false);
    expect(decision.events).toBeUndefined();
    expect(earlyMismatch(decision, parseBrainDecision(text))).toEqual([]);
  });

  it("createBrain resolves early on a recorded answer with a stray lie (event brain_early, no fallback)", async () => {
    const text = withStrayLie(fullDecision());
    const { llm, release } = gatedClient(text);
    const d = await createBrain(ANGINA, CONFIG, llm).decide(input(), new AbortController().signal);
    release();
    expect(d).toEqual({ ...WITHOUT_REASON, events: [BRAIN_EARLY_EVENT], raw: expect.any(String) });
    expect("lie" in d).toBe(false);
  });

  it("a stray lie after direction (out of its old place) does not qualify; the full parse still works", () => {
    const { reason, ...rest } = fullDecision();
    const text = JSON.stringify({ ...rest, lie: STRAY_LIE, reason });
    expect(earlyDecisionText(text.slice(0, text.lastIndexOf('"reason"') + 8))).toBeUndefined();
    expect(parseBrainDecision(text)).toEqual(fullDecision());
  });
});
