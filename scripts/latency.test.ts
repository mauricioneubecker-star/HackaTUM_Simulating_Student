/**
 * Tests for scripts/latency.ts on scripts/fixtures/latency-sample.jsonl (T-CM6 S1.1c).
 * Fixture: 5 text turns + opener for P-downplayer (one without brainMs, one marks-only, one line without latency),
 * 3 voice cascade lines for P-worrier (opener + 2 llm-director turns), one malformed line.
 */
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  buildReports,
  formatCsv,
  groupLabel,
  hopValue,
  parseArgs,
  parseLines,
  percentile,
  report,
  unaccounted,
} from "./latency.js";

const FIXTURE = readFileSync(join(dirname(fileURLToPath(import.meta.url)), "fixtures", "latency-sample.jsonl"), "utf8");
const { lines, skipped } = parseLines(FIXTURE);
const turns = lines.filter((l) => l.turn > 0);

describe("percentile (nearest rank)", () => {
  it("picks the value at rank ceil(p/100*n)", () => {
    const v = [50, 10, 40, 20, 30];
    expect(percentile(v, 50)).toBe(30);
    expect(percentile(v, 95)).toBe(50);
    expect(percentile(v, 20)).toBe(10);
  });
  it("n = 1 returns the value for any p", () => {
    expect(percentile([7], 50)).toBe(7);
    expect(percentile([7], 95)).toBe(7);
  });
  it("empty sample gives undefined", () => {
    expect(percentile([], 50)).toBeUndefined();
  });
});

describe("parseLines", () => {
  it("counts malformed lines and lines without latency as skipped", () => {
    expect(skipped).toBe(2);
    expect(lines).toHaveLength(8);
  });
  it("ignores order lines (kind) as first, middle and last line without counting them as skipped (#77)", () => {
    const order = JSON.stringify({ v: "0.2", kind: "order", ts: "2026-11-28T10:00:01.000Z", sessionId: "a", caseId: "c", personaId: "P-x", mode: "text", turn: 1, method: "labs", available: true });
    const rows = FIXTURE.split("\n").filter((l) => l.trim());
    const mid = Math.floor(rows.length / 2);
    const text = [order, ...rows.slice(0, mid), order, ...rows.slice(mid), order].join("\n");
    const parsed = parseLines(text);
    expect(parsed.skipped).toBe(2);
    expect(parsed.lines).toEqual(lines);
  });
});

describe("hop derivation and unaccounted", () => {
  it("derives hops from marks when the fields are absent", () => {
    const lat = lines.find((l) => l.turn === 4)!.latency!;
    expect(hopValue(lat, "handoffMs")).toBe(0);
    expect(hopValue(lat, "brainMs")).toBe(30);
    expect(hopValue(lat, "guardMs")).toBe(10);
    expect(hopValue(lat, "actorFirstTokenMs")).toBe(25);
    expect(hopValue(lat, "firstSentenceMs")).toBe(50);
    expect(hopValue(lat, "ttsFirstAudioMs")).toBeUndefined();
  });
  it("computes unaccounted = firstAudio - chain of hops (text: handoff+brain+guard+actorFirstToken)", () => {
    expect(unaccounted(lines.find((l) => l.turn === 1)!.latency!)).toBe(40 - (0 + 10 + 5 + 20));
    expect(unaccounted(lines.find((l) => l.turn === 4)!.latency!)).toBe(70 - (0 + 30 + 10 + 25));
  });
  it("voice chain uses firstSentence + ttsFirstAudio", () => {
    const l = lines.find((l) => l.turn === 1 && l.personaId === "P-worrier")!.latency!;
    expect(unaccounted(l)).toBe(2400 - (520 + 800 + 10 + 600 + 300));
  });
  it("is undefined without firstAudio", () => {
    expect(unaccounted({ analyzeMs: 0, planMs: 0, brainMs: 1 })).toBeUndefined();
  });
  it("a missing hop leaves its time unaccounted and is not counted in n", () => {
    const [g] = buildReports(turns.filter((l) => l.personaId === "P-downplayer"), ["persona"]);
    expect(g!.stats.brainMs.n).toBe(3);
    expect(g!.stats.guardMs.n).toBe(4);
  });
});

describe("grouping", () => {
  it("default grouping: pipeline defaults to text for text mode, director to rules", () => {
    const labels = buildReports(turns, ["pipeline", "director", "persona", "models"]).map((r) => r.group);
    expect(labels).toEqual([
      "pipeline=cascade director=llm persona=P-worrier models=gpt-x/scribe/eleven",
      "pipeline=text director=rules persona=P-downplayer models=template/-/-",
    ]);
  });
  it("--by picks the dimensions", () => {
    expect(parseArgs(["--by", "persona"]).by).toEqual(["persona"]);
    expect(buildReports(turns, ["persona"]).map((r) => r.group)).toEqual(["persona=P-downplayer", "persona=P-worrier"]);
    expect(() => parseArgs(["--by", "bogus"])).toThrow();
  });
  it("pipeline is ? for voice lines without pipeline", () => {
    const l = { ...lines[0]!, mode: "voice" as const, pipeline: undefined };
    expect(groupLabel(l, ["pipeline"])).toBe("pipeline=?");
  });
  it("computes p50 / p95 / max / n", () => {
    const [g] = buildReports(turns, ["persona"]);
    expect(g!.stats.firstAudioMs).toEqual({ n: 4, p50: 50, p95: 70, max: 70 });
  });
});

describe("report", () => {
  const files = new Map([["logs/2026-11-28/s.jsonl", FIXTURE]]);
  it("keeps turn 0 in a separate table and prints the skipped count", () => {
    const out = report(files, { by: ["persona"], csv: false });
    expect(out).toContain("skipped(malformed or no latency)=2");
    expect(out).toContain("turns=6 turn0=2");
    const [main, opener] = out.split("== Turn 0 (opener) ==");
    expect(main).toContain("turns=4");
    expect(opener).toContain("[persona=P-worrier] turns=1");
  });
  it("CSV has a header with the grouping columns", () => {
    const csv = report(files, { by: ["pipeline", "persona"], csv: true });
    expect(csv.split("\n")[0]).toBe("set,pipeline,persona,metric,n,p50,p95,max");
    expect(csv).toContain("turn0,cascade,P-worrier,firstAudioMs,1,1500,1500,1500");
  });
  it("formatCsv of nothing is just the header", () => {
    expect(formatCsv([], ["persona"])).toBe("set,persona,metric,n,p50,p95,max");
  });
  it("--since filters by ts", () => {
    const out = report(files, { by: ["persona"], csv: false, since: "2026-11-29" });
    expect(out).toContain("turns=0 turn0=0");
  });
});

describe("session / order lines (#103)", () => {
  it("parseLines skips lines with a kind without counting them as malformed", () => {
    const text = [
      JSON.stringify({ v: "0.2", kind: "session", phase: "start", sessionId: "s" }),
      JSON.stringify({ v: "0.2", kind: "order", turn: 1 }),
      JSON.stringify({ ts: "t", turn: 1, personaId: "P", mode: "text", models: {}, latency: { totalMs: 5 } }),
    ].join("\n");
    const { lines, skipped } = parseLines(text);
    expect(lines).toHaveLength(1);
    expect(skipped).toBe(0);
  });
});
