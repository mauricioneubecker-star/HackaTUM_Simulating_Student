// @vitest-environment jsdom-web
/** #49: tutor turn trail (GuardsPanel), rapport strip with gate lines + ICE meter, emotion strip; parse of the §2 0.3.9 fields. */
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import type { CaseDebug } from "@vip/shared";
import { AffectStrip } from "../src/components/AffectStrip.js";
import { GuardsPanel } from "../src/components/GuardsPanel.js";
import { RapportStrip } from "../src/components/RapportStrip.js";
import { TrendChart, findJumps } from "../src/components/TrendChart.js";
import { toStateEvent } from "../src/protocol/parse.js";
import type { TurnDebugEvent } from "../src/state/session.js";

afterEach(cleanup);

const AFFECT = { anxiety: 0.4, irritation: 0.1, sadness: 0, pain: 0.2, embarrassment: 0.6, label: "concerned", intensity: 0.6 };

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
    rapport: 0.4,
    affect: AFFECT,
    latency: { analyzeMs: 1, planMs: 1 },
    snapshot: { facts: {}, ice: {} },
    ...rest,
  } as unknown as TurnDebugEvent;
}

const CASE = {
  facts: [{ id: "F-a", triggers: ["specific_question:alcohol"], untruth: { kind: "lie", stated: "x", resolveTriggers: ["follow_up:alcohol", "rapport>=0.7"] } }],
  ice: [{ id: "I-1", type: "concern", unlock: ["rapport>=0.6"] }],
} as unknown as CaseDebug;

describe("GuardsPanel (#49 turn trail)", () => {
  it("renders nothing without turn data", () => {
    const { container } = render(<GuardsPanel events={[]} />);
    expect(container.textContent).toBe("");
  });

  it("shows turns newest first, visible without expanding, with all trail lines", () => {
    render(
      <GuardsPanel
        events={[
          ev(1, { acts: ["greeting"] }),
          ev(
            2,
            {
              acts: ["meta_probe"],
              released: [{ id: "F-a", toStage: "full", because: "rule_floor|addressed:alcohol" }],
              blocked: [{ factId: "I-1", rule: "rapport_gate" }],
              flags: [{ kind: "meta_probe", evidence: "what's in your file" }],
              deflections: [{ topic: "chief_complaint", reason: "meta_probe" }],
              source: "fallback",
              events: ["brain_fallback", "brain_error:timeout", "flag:meta_probe"],
            },
            {
              commit: { revealed: [{ id: "F-a", stage: "full" }], iceRevealed: [], unheard: ["F-b"], events: ["missing_ref:F-a"] },
              latency: { analyzeMs: 1, planMs: 1, brainMs: 2600 },
            },
          ),
        ]}
      />,
    );
    const turns = screen.getAllByTestId("trail-turn");
    expect(turns).toHaveLength(2);
    expect(turns[0]!.textContent).toContain("Turn 2");
    expect(turns[1]!.textContent).toContain("Turn 1");
    expect(document.querySelector("details")).toBeNull();
    const t = turns[0]!.textContent ?? "";
    for (const s of ["meta_probe", "F-a → full", "rule floor", "I-1 · rapport_gate", "what's in your file", "chief_complaint · meta_probe", "F-b not heard", "missing_ref:F-a", "brain_fallback", "brain_error:timeout", "2600 / 2500 ms"]) {
      expect(t).toContain(s);
    }
    expect(t).not.toContain("flag:meta_probe");
    expect(screen.getByTestId("trail-source").textContent).toBe("fallback");
    expect(turns[0]!.querySelector(".trail__brain--over")).not.toBeNull();
  });
});

describe("RapportStrip (#49 views 2 + 5)", () => {
  it("draws one gate line per threshold with labels and the ICE meter", () => {
    const events = [ev(1), ev(2, {}, { rapport: 0.65, commit: { revealed: [], iceRevealed: ["I-1"], unheard: [] } })];
    const { container } = render(<RapportStrip events={events} caseDebug={CASE} />);
    expect(screen.getAllByTestId("rapport-gate")).toHaveLength(2);
    expect(container.querySelectorAll(".rapport__gate--open")).toHaveLength(1); // 0.6 reached, 0.7 not
    const text = container.textContent ?? "";
    expect(text).toContain("≥ 0.7 F-a caught");
    expect(text).toContain("≥ 0.6 I-1 unlock");
    expect(text).toContain("0.65");
    expect(screen.getByTestId("ice-meter").textContent).toContain("ICE 1/3");
    expect(container.querySelectorAll(".rapport__ice-pill--heard")).toHaveLength(1);
  });

  it("without case data: the line but no gates", () => {
    render(<RapportStrip events={[ev(1)]} caseDebug={null} />);
    expect(screen.queryAllByTestId("rapport-gate")).toHaveLength(0);
    expect(screen.getByTestId("ice-meter").textContent).toContain("ICE 0/3");
  });
});

describe("AffectStrip (#49 view 4)", () => {
  it("one bar cluster per turn, newest first, with the label", () => {
    const { container } = render(<AffectStrip events={[ev(1), ev(2, {}, { affect: { ...AFFECT, label: "neutral", intensity: 0.1 } })]} />);
    const turns = screen.getAllByTestId("affect-turn");
    expect(turns[0]!.textContent).toContain("T2");
    expect(turns[0]!.textContent).toContain("neutral 0.10");
    expect(turns[1]!.textContent).toContain("concerned 0.60");
    expect(container.querySelectorAll(".affect__bar")).toHaveLength(10);
  });
});

describe("TrendChart (emotion + rapport over time)", () => {
  it("draws six series over the turns, a 0.3 threshold, turn tooltips and a jump marker", () => {
    const events = [
      ev(1, { acts: ["closed_question"], topics: ["smoking"] }),
      ev(2, { acts: ["open_question"], topics: ["pain"] }, { rapport: 0.7, affect: { ...AFFECT, irritation: 0.6, label: "irritated", intensity: 0.5 } }),
    ];
    const { container } = render(<TrendChart events={events} />);
    expect(container.querySelectorAll(".trend__series")).toHaveLength(6);
    expect(container.querySelector(".trend__threshold")).not.toBeNull();
    expect(container.querySelector("svg[role=img]")?.getAttribute("aria-label")).toContain("Irritation 0.60");
    expect(screen.getAllByTestId("trend-turn")).toHaveLength(2);
    expect(container.textContent).toContain("irritated");
    expect(screen.getAllByTestId("trend-jump")).toHaveLength(1);
    expect(findJumps(events).map((j) => j.label)).toContain("Irritation");
    expect([...container.querySelectorAll("title")].some((t) => t.textContent?.includes("Student act: open_question"))).toBe(true);
    expect(container.querySelectorAll(".visually-hidden tbody tr")).toHaveLength(2);
  });
  it("renders nothing without events", () => {
    const { container } = render(<TrendChart events={[]} />);
    expect(container.firstChild).toBeNull();
  });
});

describe("parse turn_debug §2 0.3.9 fields (#49)", () => {
  it("keeps valid source / events and drops malformed ones without dropping the event", () => {
    const warn = () => {};
    const base = ev(1);
    const ok = toStateEvent({ ...base, debug: { ...base.debug, source: "llm", events: ["rule_floor:F-a"] } }, warn);
    expect(ok).toMatchObject({ type: "turn_debug", debug: { source: "llm", events: ["rule_floor:F-a"] } });
    const bad = toStateEvent({ ...base, debug: { ...base.debug, source: "magic", events: [1] } }, warn);
    expect(bad?.type).toBe("turn_debug");
    expect(bad && "debug" in bad ? bad.debug : {}).not.toHaveProperty("source");
    expect(bad && "debug" in bad ? bad.debug : {}).not.toHaveProperty("events");
  });
});
