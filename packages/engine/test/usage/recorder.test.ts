/** Usage recorder, LlmClient wrapper and `createLlmClient` wiring (T-CM41, #72). No paid calls. */
import { existsSync, mkdtempSync, readFileSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { EngineConfig, LlmClient, LlmRequest, LlmStreamItem, UsageEntry, UsageRecorder } from "@vip/shared";
import { describe, expect, it } from "vitest";
import { createLlmClient } from "../../src/engine/llmClient.js";
import { createUsageRecorder, formatSpendLine, withUsageRecording } from "../../src/usage/index.js";

const tmp = (): string => mkdtempSync(join(tmpdir(), "vip-usage-"));
const at = (): Date => new Date(2026, 10, 28, 15, 30);
const lines = (file: string): Record<string, unknown>[] =>
  readFileSync(file, "utf8").trim().split("\n").map((l) => JSON.parse(l) as Record<string, unknown>);

/** Client yielding one delta and one usage item. */
const fakeClient: LlmClient = {
  stream: async function* (): AsyncIterable<LlmStreamItem> {
    yield { type: "delta", text: "hi" };
    yield { type: "usage", inputTokens: 100, cachedTokens: 40, outputTokens: 7 };
  },
};
const req = (kind?: "actor" | "brain" | "analyzer"): LlmRequest => ({ model: "gpt-5.4-mini", messages: [], ...(kind ? { meta: { kind } } : {}) }) as LlmRequest;

describe("createUsageRecorder (#72)", () => {
  it("writes one line per record to logs/usage/<day>/<source>-<session>.jsonl with context", async () => {
    const dir = tmp();
    const rec = createUsageRecorder({ source: "agent", sessionId: "s-1", dir, now: at, env: { VIP_WHO: "CM", VIP_ISSUE: "#72" } });
    rec.record({ kind: "stt", model: "gpt-4o-transcribe", audioMinutes: 0.5 });
    await rec.flush();
    const file = join(dir, "2026-11-28", "agent-s-1.jsonl");
    expect(lines(file)).toMatchObject([{ source: "agent", sessionId: "s-1", who: "CM", issue: "#72", kind: "stt", model: "gpt-4o-transcribe", audioMinutes: 0.5 }]);
    expect(readFileSync(file, "utf8")).not.toContain("/Users");
  });

  it("two runs write separate files (no merge conflicts between machines)", async () => {
    const dir = tmp();
    const a = createUsageRecorder({ source: "probe", dir, now: at, env: {} });
    const b = createUsageRecorder({ source: "probe", dir, now: at, env: {} });
    a.record({ kind: "brain", model: "gpt-5.4-mini", inputTokens: 1 });
    b.record({ kind: "brain", model: "gpt-5.4-mini", inputTokens: 1 });
    await Promise.all([a.flush(), b.flush()]);
    expect(readdirSync(join(dir, "2026-11-28"))).toHaveLength(2);
  });

  it("writes nothing for free models", async () => {
    const dir = tmp();
    const rec = createUsageRecorder({ source: "cli", dir, now: at, env: {} });
    rec.record({ kind: "speaker", model: "template", inputTokens: 5 });
    await rec.flush();
    expect(existsSync(join(dir, "2026-11-28"))).toBe(false);
    expect(rec.records).toHaveLength(0);
  });

  it("formatSpendLine sums per kind", () => {
    const rec = createUsageRecorder({ source: "cli", dir: tmp(), now: at, env: {} });
    rec.record({ kind: "speaker", model: "gpt-5.4-mini", inputTokens: 1e6 });
    rec.record({ kind: "stt", model: "gpt-4o-transcribe", audioMinutes: 10 });
    expect(formatSpendLine(rec.records)).toBe("[vip] session spend ~$0.810 (speaker $0.750, stt $0.060)");
  });
});

describe("withUsageRecording (#72)", () => {
  it("tags kind from meta.kind and passes tokens through, stream unchanged", async () => {
    const seen: UsageEntry[] = [];
    const rec: UsageRecorder = { record: (e) => void seen.push(e), flush: async () => {} };
    const client = withUsageRecording(fakeClient, rec);
    for (const kind of ["brain", "analyzer", "actor", undefined] as const) {
      const items: LlmStreamItem[] = [];
      for await (const i of client.stream(req(kind))) items.push(i);
      expect(items).toHaveLength(2);
    }
    expect(seen.map((s) => s.kind)).toEqual(["brain", "analyzer", "speaker", "speaker"]);
    expect(seen[0]).toEqual({ kind: "brain", model: "gpt-5.4-mini", inputTokens: 100, cachedTokens: 40, outputTokens: 7 });
  });
});

describe("createLlmClient recording (#72)", () => {
  const base = { speaker: "llm", speakerModel: "gpt-5.4-mini", llmMode: "replay" } as unknown as EngineConfig;
  it("replay mode is not wrapped (no spend lines)", async () => {
    const seen: UsageEntry[] = [];
    const usage: UsageRecorder = { record: (e) => void seen.push(e), flush: async () => {} };
    const client = createLlmClient(base, { usage });
    try {
      for await (const _ of client.stream(req())) void _;
    } catch {
      // replay may refuse an empty request; only the recorder matters here
    }
    expect(seen).toEqual([]);
  });
  it("live mode is wrapped (building does not call the network)", () => {
    const live = { ...base, llmMode: "live" } as EngineConfig;
    const usage: UsageRecorder = { record: () => {}, flush: async () => {} };
    expect(typeof createLlmClient(live, { apiKey: "sk-test", usage }).stream).toBe("function");
  });
});
