/** `npm run usage`: pricing, totals, warning, and usage lines from probe results / turn logs. */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { aggregateRecords, CAP_USD, costOf, parseUsage, renderReport, sumsFromFile, totals, USAGE_FILE, type LoggedRecord, type UsageLine } from "./usage.js";

const base = { date: "2026-11-28 15:00", who: "MN", issue: "#57", what: "x" };

describe("costOf", () => {
  it("prices uncached, cached and output tokens", () => {
    // 1M in of which 0.5M cached: 0.5 × 0.75 + 0.5 × 0.075 = 0.4125; 0.1M out × 4.5 = 0.45
    expect(costOf({ ...base, model: "gpt-5.4-mini", inputTokens: 1e6, cachedTokens: 5e5, outputTokens: 1e5 })).toBeCloseTo(0.8625);
  });
  it("prices STT per minute and TTS audio output tokens", () => {
    expect(costOf({ ...base, model: "gpt-4o-transcribe", audioMinutes: 10 })).toBeCloseTo(0.06);
    expect(costOf({ ...base, model: "gpt-4o-mini-tts", inputTokens: 1e6, audioOutputTokens: 1e5 })).toBeCloseTo(1.8);
  });
  it("an explicit usd wins; an unknown model without usd fails loudly", () => {
    expect(costOf({ ...base, model: "whatever", usd: 0.12 })).toBe(0.12);
    expect(() => costOf({ ...base, model: "gpt-9" })).toThrow(/no price/);
  });
});

describe("totals and report", () => {
  it("adds up per person and model and warns below $10 left", () => {
    const lines: UsageLine[] = [
      { ...base, model: "gpt-4.1-mini", usd: 1 },
      { ...base, who: "CM", model: "gpt-4o-transcribe", usd: 2 },
    ];
    const t = totals(lines);
    expect(t).toMatchObject({ total: 3, remaining: CAP_USD - 3, byWho: { MN: 1, CM: 2 } });
    expect(renderReport(t, 2)).not.toMatch(/WARNING/);
    expect(renderReport(totals([{ ...base, model: "x", usd: 25 }]), 1)).toMatch(/WARNING/);
  });

  it("parses usage.jsonl with comments and blank lines", () => {
    expect(parseUsage(`# header\n\n${JSON.stringify({ ...base, model: "m", usd: 1 })}\n`)).toHaveLength(1);
  });

  it("the committed usage.jsonl parses and every line has a price", () => {
    const lines = parseUsage(readFileSync(join(import.meta.dirname, "..", USAGE_FILE), "utf8"));
    expect(lines.length).toBeGreaterThan(0);
    expect(totals(lines).total).toBeLessThan(CAP_USD);
  });
});

describe("sumsFromFile", () => {
  it("sums a live probe result per model and refuses a replay run", () => {
    const calls = [
      { model: "gpt-5.4-mini", inputTokens: 100, cachedTokens: 40, outputTokens: 10 },
      { model: "gpt-5.4-mini", inputTokens: 100, cachedTokens: 0, outputTokens: 10 },
    ];
    expect(sumsFromFile(JSON.stringify({ live: true, calls }), "p.json").get("gpt-5.4-mini")).toEqual({
      inputTokens: 200,
      cachedTokens: 40,
      outputTokens: 20,
    });
    expect(() => sumsFromFile(JSON.stringify({ live: false, calls }), "p.json")).toThrow(/not a live run/);
  });

  it("sums speaker and analyzer tokens from turn logs and skips free models", () => {
    const line = (speaker: string) =>
      JSON.stringify({ models: { speaker, analyzer: "gpt-4.1-mini" }, tokens: { speakerIn: 10, speakerOut: 5, analyzerIn: 3, analyzerOut: 1 } });
    const sums = sumsFromFile([line("gpt-5.4-mini"), line("template")].join("\n"), "t.jsonl");
    expect(sums.get("gpt-5.4-mini")).toEqual({ inputTokens: 10, cachedTokens: 0, outputTokens: 5 });
    expect(sums.get("gpt-4.1-mini")).toEqual({ inputTokens: 6, cachedTokens: 0, outputTokens: 2 });
    expect(sums.has("template")).toBe(false);
  });

  it("order lines (kind) add nothing as first, middle and last line (#77)", () => {
    const line = JSON.stringify({ models: { speaker: "gpt-5.4-mini" }, tokens: { speakerIn: 10, speakerOut: 5 } });
    const order = JSON.stringify({ v: "0.2", kind: "order", ts: "2026-11-28T10:00:01.000Z", sessionId: "a", caseId: "c", personaId: "P-x", mode: "text", turn: 1, method: "labs", available: true });
    const sums = sumsFromFile([order, line, order, line, order].join("\n"), "t.jsonl");
    expect([...sums.keys()]).toEqual(["gpt-5.4-mini"]);
    expect(sums.get("gpt-5.4-mini")).toEqual({ inputTokens: 20, cachedTokens: 0, outputTokens: 10 });
  });

  it("reads a session log holding a single order line as empty, not as a probe result (#77)", () => {
    const order = JSON.stringify({ v: "0.2", kind: "order", ts: "2026-11-28T10:00:01.000Z", sessionId: "a", caseId: "c", personaId: "P-x", mode: "text", turn: 0, method: "labs", available: true });
    expect(sumsFromFile(`${order}\n`, "t.jsonl").size).toBe(0);
  });
});

describe("--collect aggregation (#72)", () => {
  const rec = (o: Partial<LoggedRecord>): LoggedRecord => ({ ts: "2026-11-28T14:30:00.000Z", source: "agent", kind: "speaker", model: "gpt-5.4-mini", sessionId: "abcdef123456", who: "CM", file: "agent-abcdef123456", ...o });
  const records = [
    rec({ inputTokens: 100, outputTokens: 10 }),
    rec({ inputTokens: 50, cachedTokens: 20, outputTokens: 5, kind: "brain" }),
    rec({ kind: "stt", model: "gpt-4o-transcribe", audioMinutes: 0.5 }),
    rec({ kind: "tts", model: "gpt-4o-mini-tts", inputTokens: 25, audioOutputTokens: 100, note: "estimated" }),
    rec({ model: "template", inputTokens: 5 }),
  ];
  it("makes one ledger line per model per session with a key and an auto 'what'", () => {
    const lines = aggregateRecords(records);
    expect(lines).toHaveLength(3);
    expect(lines.find((l) => l.model === "gpt-5.4-mini")).toMatchObject({
      who: "CM", what: "auto: agent session abcdef12", inputTokens: 150, cachedTokens: 20, outputTokens: 15, key: "abcdef123456|gpt-5.4-mini",
    });
    expect(lines.find((l) => l.model === "gpt-4o-mini-tts")).toMatchObject({ audioOutputTokens: 100, note: "estimated" });
  });
  it("is idempotent: keys already in the ledger are skipped", () => {
    const first = aggregateRecords(records);
    expect(aggregateRecords(records, { existingKeys: new Set(first.map((l) => l.key!)) })).toEqual([]);
  });
  it("applies --since and requires a who", () => {
    expect(aggregateRecords(records, { since: "2026-11-29" })).toEqual([]);
    expect(() => aggregateRecords([rec({ who: undefined })])).toThrow(/who/);
    expect(aggregateRecords([rec({ who: undefined, inputTokens: 1 })], { who: "MN" })[0]?.who).toBe("MN");
  });
});
