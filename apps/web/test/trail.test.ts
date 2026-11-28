/** #49: pure turn-trail helpers (src/debug/trail.ts) for the tutor Guards view. */
import { describe, expect, it } from "vitest";
import type { CaseDebug } from "@vip/shared";
import {
  affectBars,
  eventTone,
  gateThresholds,
  iceMeter,
  rapportSeries,
  rapportThreshold,
  releaseSource,
  trailRows,
} from "../src/debug/trail.js";
import type { TurnDebugEvent } from "../src/state/session.js";

const AFFECT = { anxiety: 0.4, irritation: 0.1, sadness: 0, pain: 1.5, embarrassment: 0.2, label: "concerned", intensity: 0.4 };

/**
 * A `turn_debug` event with defaults.
 * @param turn Turn number.
 * @param debug Extra `debug` fields.
 * @param rest Extra top-level fields.
 * @returns The event.
 */
function ev(turn: number, debug: Record<string, unknown> = {}, rest: Record<string, unknown> = {}): TurnDebugEvent {
  return {
    type: "turn_debug",
    debug: { turn, topics: [], acts: [], released: [], iceReleased: [], deflections: [], ...debug },
    commit: { revealed: [], iceRevealed: [], unheard: [] },
    rapport: 0.3,
    affect: AFFECT,
    latency: { analyzeMs: 1, planMs: 1 },
    snapshot: { facts: {}, ice: {} },
    ...rest,
  } as unknown as TurnDebugEvent;
}

const CASE = {
  facts: [
    { id: "F-a", triggers: ["specific_question:alcohol", "rapport>=0.6"], untruth: { kind: "lie", stated: "x", resolveTriggers: ["follow_up:alcohol", "rapport>=0.7"] } },
    { id: "F-b", triggers: ["rapport>=0.6"], untruth: { kind: "honest_error", stated: "y", resolveTriggers: ["rapport>=0.5"] } },
    { id: "F-c" },
  ],
  ice: [
    { id: "I-1", type: "idea", unlock: ["rapport>=0.7"] },
    { id: "I-2", type: "concern" },
    { id: "I-3", type: "expectation", unlock: ["open_question"] },
  ],
} as unknown as CaseDebug;

describe("releaseSource (#49)", () => {
  it("brain:<addressedBy>| and brain| = brain, rule_floor| = rule floor, anything else = rules", () => {
    expect(releaseSource("brain:direct|teaching point")).toBe("brain");
    expect(releaseSource("brain|ice")).toBe("brain");
    expect(releaseSource("rule_floor|addressed:alcohol")).toBe("rule_floor");
    expect(releaseSource("addressed:smoking")).toBe("rules");
    expect(releaseSource("brainstorm")).toBe("rules");
    expect(releaseSource(undefined)).toBe("rules");
  });
});

describe("eventTone (#49 view 3)", () => {
  it("classifies the notable events and ignores the rest", () => {
    expect(eventTone("brain_fallback")).toBe("warn");
    expect(eventTone("brain_error:timeout")).toBe("warn");
    expect(eventTone("canary_leak")).toBe("warn");
    expect(eventTone("out_of_role")).toBe("warn");
    expect(eventTone("leak_suspect:F-x")).toBe("warn");
    expect(eventTone("rule_floor:F-x")).toBe("info");
    expect(eventTone("brain_lenient:analysis.acts.0")).toBe("info");
    expect(eventTone("stage_coerced:F-x:full>vague")).toBe("info");
    expect(eventTone("release_blocked:F-x:cap")).toBeUndefined();
    expect(eventTone("flag:meta_probe")).toBeUndefined();
    expect(eventTone("autocommit")).toBeUndefined();
  });
});

describe("trailRows (#49)", () => {
  it("newest first; releases with source, blocked, flags, deflections, heard / unheard, source and brain time", () => {
    const rows = trailRows([
      ev(1),
      ev(
        2,
        {
          acts: ["points_out_discrepancy"],
          topics: ["alcohol"],
          released: [
            { id: "F-a", toStage: "corrected", because: "brain:direct|caught" },
            { id: "F-b", toStage: "full", because: "rule_floor|addressed:alcohol" },
          ],
          iceReleased: [{ id: "I-2", type: "concern", because: "rapport>=0.6" }],
          blocked: [{ factId: "F-c", rule: "rapport_gate" }],
          flags: [{ kind: "meta_probe", evidence: "your file" }],
          deflections: [{ topic: "alcohol", reason: "rapport_too_low" }],
          source: "llm",
          events: ["rule_floor:F-b", "release_blocked:F-c:rapport_gate", "missing_ref:F-b", "rule_floor:F-b", "autocommit"],
        },
        {
          commit: { revealed: [{ id: "F-a", stage: "corrected" }], iceRevealed: ["I-2"], unheard: ["F-b"], events: ["missing_ref:F-b"] },
          latency: { analyzeMs: 1, planMs: 1, brainMs: 812 },
        },
      ),
    ]);
    expect(rows.map((r) => r.turn)).toEqual([2, 1]);
    const r = rows[0]!;
    expect(r.acts).toEqual(["points_out_discrepancy"]);
    expect(r.topics).toEqual(["alcohol"]);
    expect(r.source).toBe("llm");
    expect(r.brainMs).toBe(812);
    expect(r.releases).toEqual([
      { id: "F-a", stage: "corrected", source: "brain" },
      { id: "F-b", stage: "full", source: "rule_floor" },
      { id: "I-2", iceType: "concern", source: "rules" },
    ]);
    expect(r.blocked).toEqual([{ factId: "F-c", rule: "rapport_gate" }]);
    expect(r.flags).toEqual([{ kind: "meta_probe", evidence: "your file" }]);
    expect(r.deflections).toEqual([{ topic: "alcohol", reason: "rapport_too_low" }]);
    expect(r.heard).toEqual([{ id: "F-a", stage: "corrected" }, { id: "I-2" }]);
    expect(r.unheard).toEqual(["F-b"]);
    expect(r.commitEvents).toEqual(["missing_ref:F-b"]);
    // Deduplicated, commit events and release_blocked not repeated, unknown events dropped.
    expect(r.events).toEqual([{ text: "rule_floor:F-b", tone: "info" }]);
    expect(rows[1]).toMatchObject({ releases: [], blocked: [], flags: [], events: [] });
    expect(rows[1]).not.toHaveProperty("source");
    expect(rows[1]).not.toHaveProperty("brainMs");
  });

  it("reads malformed optional fields as empty", () => {
    const [r] = trailRows([ev(3, { flags: "x", blocked: 1, events: [1, "brain_fallback"], source: "weird", acts: null })]);
    expect(r).toMatchObject({ flags: [], blocked: [], acts: [], events: [{ text: "brain_fallback", tone: "warn" }] });
    expect(r).not.toHaveProperty("source");
  });
});

describe("gateThresholds (#49 view 2)", () => {
  it("collects every rapport>= gate of fact triggers, untruth resolve triggers and ICE unlocks, ascending", () => {
    expect(gateThresholds(CASE)).toEqual([
      { value: 0.5, labels: ["F-b resolved"] },
      { value: 0.6, labels: ["F-a", "F-b"] },
      { value: 0.7, labels: ["F-a caught", "I-1 unlock"] },
    ]);
  });

  it("is empty without case data", () => {
    expect(gateThresholds(null)).toEqual([]);
  });

  it("rapportThreshold parses only rapport>=x in 0..1", () => {
    expect(rapportThreshold("rapport>=0.65")).toBe(0.65);
    expect(rapportThreshold("rapport >= .5")).toBe(0.5);
    expect(rapportThreshold("rapport>=2")).toBeUndefined();
    expect(rapportThreshold("open_question")).toBeUndefined();
  });
});

describe("iceMeter (#49 view 5)", () => {
  it("counts types heard from commits and the latest snapshot, types from case_debug", () => {
    const events = [
      ev(1, {}, { commit: { revealed: [], iceRevealed: ["I-2"], unheard: [] } }),
      ev(2, {}, { snapshot: { facts: {}, ice: { "I-1": { released: true }, "I-3": { released: false } } } }),
    ];
    const m = iceMeter(events, CASE);
    expect(m).toEqual({
      items: [
        { type: "idea", heard: true },
        { type: "concern", heard: true },
        { type: "expectation", heard: false },
      ],
      heard: 2,
      total: 3,
    });
  });

  it("without case_debug, takes the type from the turn's ICE release", () => {
    const events = [
      ev(1, { iceReleased: [{ id: "I-9", type: "expectation", because: "x" }] }, { commit: { revealed: [], iceRevealed: ["I-9"], unheard: [] } }),
    ];
    expect(iceMeter(events, null).heard).toBe(1);
    expect(iceMeter(events, null).items[2]).toEqual({ type: "expectation", heard: true });
    expect(iceMeter([], null).heard).toBe(0);
  });
});

describe("rapportSeries / affectBars (#49 views 2 + 4)", () => {
  it("one rapport point per turn, non-finite skipped", () => {
    expect(rapportSeries([ev(1), ev(2, {}, { rapport: 0.55 }), ev(3, {}, { rapport: Number.NaN })])).toEqual([
      { turn: 1, rapport: 0.3 },
      { turn: 2, rapport: 0.55 },
    ]);
  });

  it("five affect bars clamped to 0..1", () => {
    expect(affectBars(AFFECT as never).map((b) => [b.key, b.value])).toEqual([
      ["anxiety", 0.4],
      ["irritation", 0.1],
      ["sadness", 0],
      ["pain", 1],
      ["embarrassment", 0.2],
    ]);
    expect(affectBars(undefined).every((b) => b.value === 0)).toBe(true);
  });
});
