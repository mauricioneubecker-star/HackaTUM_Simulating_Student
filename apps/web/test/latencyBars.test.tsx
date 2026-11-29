// @vitest-environment jsdom-web
/** LatencyBars + DebugPanel (S1.8): all hops, text-mode hops only, nothing without events. */
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { FIXTURE_VOICE_TURN } from "@vip/shared/testing";
import type { TurnLatency } from "@vip/shared";
import { LatencyBars } from "../src/components/LatencyBars.js";
import { DebugPanel } from "../src/components/DebugPanel.js";
import type { TurnDebugEvent } from "../src/state/session.js";

afterEach(cleanup);

const base = FIXTURE_VOICE_TURN.find((e) => e.type === "turn_debug") as TurnDebugEvent;
/**
 * @param latency Latency to put into a fixture event.
 * @returns A turn_debug event.
 */
const withLatency = (latency: TurnLatency): TurnDebugEvent => ({ ...base, latency });

const ALL: TurnLatency = {
  analyzeMs: 2, planMs: 1, endpointingMs: 200, sttMs: 310, brainMs: 800, guardMs: 5,
  actorFirstTokenMs: 380, firstSentenceMs: 600, ttsFirstAudioMs: 450, firstAudioMs: 2100,
};

describe("LatencyBars", () => {
  it("renders every hop, firstAudioMs and the running stats for a full voice turn", () => {
    render(<LatencyBars events={[withLatency(ALL)]} />);
    expect(document.querySelectorAll(".latency__row")).toHaveLength(7);
    expect(screen.getByText(/first audio 2100 ms/)).toBeTruthy();
    expect(document.querySelector('.latency__stats [data-hop="brainMs"]')).not.toBeNull();
  });
  it("draws a column per turn with the 1500 ms target line and flags turns over it", () => {
    render(<LatencyBars events={[withLatency(ALL), withLatency({ ...ALL, firstAudioMs: 900 })]} />);
    expect(document.querySelectorAll('[data-testid="latency-col"]')).toHaveLength(2);
    expect(document.querySelector(".latency__target")).not.toBeNull();
    expect(document.querySelectorAll(".latency__col-bar--over")).toHaveLength(1);
    expect(document.querySelector("svg.latency__svg")?.getAttribute("aria-label")).toContain("target 1500 ms");
  });
  it("renders only the hops a text-mode turn has", () => {
    render(<LatencyBars events={[withLatency({ analyzeMs: 2, planMs: 1, brainMs: 10, actorFirstTokenMs: 40, firstAudioMs: 60 })]} />);
    expect([...document.querySelectorAll(".latency__row")].map((r) => r.getAttribute("data-hop"))).toEqual(["brainMs", "actorFirstTokenMs"]);
    expect(document.querySelector('[data-hop="sttMs"]')).toBeNull();
  });
  it("renders nothing without events", () => {
    const { container } = render(<LatencyBars events={[]} />);
    expect(container.firstChild).toBeNull();
  });
  it("is part of the debug panel", () => {
    render(<DebugPanel events={[withLatency(ALL)]} />);
    expect(screen.getByRole("region", { name: "Latency per hop" })).toBeTruthy();
  });
});
