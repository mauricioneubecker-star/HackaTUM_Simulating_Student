/** #57: pure helpers of the brain latency probe + a free end-to-end dry run (replay client, no network). */
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { createLlmClientFor, FileCaseRepository, findRepoRoot } from "@vip/engine";
import type { LlmClient, LlmStreamItem } from "@vip/shared";
import {
  agreement,
  BudgetExceededError,
  meteredClient,
  parseArgs,
  percentile,
  playScript,
  renderTable,
  SCRIPT,
  summarise,
  upperBoundUsd,
  type TurnRecord,
} from "./brain.js";

/** A client that answers with fixed text and usage. */
const fixed: LlmClient = {
  async *stream(): AsyncIterable<LlmStreamItem> {
    yield { type: "delta", text: "{}" };
    yield { type: "usage", inputTokens: 100_000, outputTokens: 10_000, cachedTokens: 40_000 };
  },
};

/**
 * @param over Fields to set.
 * @returns A turn record.
 */
function turn(over: Partial<TurnRecord>): TurnRecord {
  return { model: "m", personaId: "P-a", turn: 1, brainMs: 100, source: "llm", blocked: 0, releases: [], ...over };
}

describe("helpers", () => {
  it("percentile (nearest rank)", () => {
    expect(percentile([5, 1, 4, 2, 3], 50)).toBe(3);
    expect(percentile([1, 2, 3, 4, 5, 6, 7, 8, 9, 10], 95)).toBe(10);
    expect(percentile([], 50)).toBeNaN();
  });

  it("upper-bound cost", () => {
    expect(upperBoundUsd([{ inputTokens: 1_000_000, outputTokens: 1_000_000 }])).toBe(10);
  });

  it("agreement compares released ids per persona and turn", () => {
    const rules = [turn({ turn: 1, releases: ["F-a", "F-b"] }), turn({ turn: 2, releases: [] })];
    expect(agreement([turn({ turn: 1, releases: ["F-b", "F-a"] }), turn({ turn: 2, releases: ["F-c"] })], rules)).toBe(0.5);
  });

  it("summarise counts fallbacks, error codes, blocked releases and turns over the production timeout", () => {
    const turns = [
      turn({ brainMs: 800, blocked: 1 }),
      turn({ turn: 2, brainMs: 1500, source: "fallback", errorCode: "timeout" }),
    ];
    const s = summarise("m", turns, [], []);
    expect(s).toMatchObject({ turns: 2, llmTurns: 1, fallbacks: 1, errorCodes: { timeout: 1 }, blocked: 1, overProdTimeout: 1 });
    expect(renderTable([s])).toContain("| m | 2 |");
  });

  it("parseArgs: dry run by default, max-usd capped at the D-CM17 limit", () => {
    expect(parseArgs([])).toEqual({ live: false, models: ["replay"], maxUsd: 1, record: false, gapMs: 0, reasonings: [undefined] });
    expect(parseArgs(["--live", "--models", "a,b", "--max-usd", "0.5", "--record"])).toEqual({ live: true, models: ["a", "b"], maxUsd: 0.5, record: true, gapMs: 0, reasonings: [undefined] });
    expect(parseArgs(["--gap-ms", "6000"]).gapMs).toBe(6000);
    expect(parseArgs(["--reasoning", "none,low"]).reasonings).toEqual(["none", "low"]); // #105 arm B
    expect(() => parseArgs(["--reasoning", "minimal"])).toThrow(/reasoning/);
    expect(() => parseArgs(["--gap-ms", "-1"])).toThrow(/gap-ms/);
    expect(() => parseArgs(["--max-usd", "5"])).toThrow(/max-usd/);
  });
});

describe("meteredClient", () => {
  it("records usage and refuses calls once the hard stop is reached", async () => {
    const { client, calls } = meteredClient(fixed, 0.5);
    const drain = async () => {
      for await (const _ of client.stream({ model: "m", messages: [] })) void _;
    };
    await drain(); // 100k in + 10k out = $0.28 upper bound
    await drain(); // $0.56 now
    await expect(drain()).rejects.toBeInstanceOf(BudgetExceededError);
    expect(calls).toHaveLength(2);
    expect(calls[0]).toMatchObject({ model: "m", inputTokens: 100_000, cachedTokens: 40_000, outputTokens: 10_000 });
  });
});

describe("dry run (replay, free)", () => {
  it("plays the script through the real engine in both Director modes", async () => {
    const root = findRepoRoot(import.meta.dirname);
    const caseFile = await new FileCaseRepository(join(root, "cases")).get("angina-stable-001");
    if (!caseFile) throw new Error("case missing");
    const meter = meteredClient(createLlmClientFor("replay", { replay: { casesDir: join(root, "cases") } }), 1);
    const rules = await playScript(caseFile, "P-downplayer", meter.client, "rules", "none");
    const llm = await playScript(caseFile, "P-downplayer", meter.client, "llm", "replay");
    expect(rules).toHaveLength(SCRIPT.length);
    expect(llm).toHaveLength(SCRIPT.length);
    expect(llm.every((t) => t.source === "llm" || t.source === "fallback")).toBe(true);
    expect(meter.calls.length).toBe(SCRIPT.length); // one brain call per student turn, none in the rules run
    expect(upperBoundUsd(meter.calls)).toBeLessThan(1);
  });
});
