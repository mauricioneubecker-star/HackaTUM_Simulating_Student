// @vitest-environment jsdom-web
/** #33: scripted-untruth timeline (tutor view only). */
import { cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { UntruthBadges } from "../src/components/UntruthBadges.js";
import type { TurnDebugEvent } from "../src/state/session.js";
import { scriptedUntruths, untruthText } from "../src/state/untruths.js";

afterEach(cleanup);

/**
 * Minimal turn_debug event: only the fields the timeline reads.
 * @param turn Turn number.
 * @param revealed Facts heard this turn.
 * @returns Event.
 */
function ev(turn: number, revealed: { id: string; stage: string }[]): TurnDebugEvent {
  return {
    type: "turn_debug",
    debug: { turn, topics: [], acts: [], released: [], iceReleased: [], deflections: [] },
    commit: { revealed, iceRevealed: [], unheard: [] },
  } as unknown as TurnDebugEvent;
}

describe("scriptedUntruths", () => {
  it("records the first turn stated and caught; ignores normal facts", () => {
    const events = [
      ev(1, [{ id: "F-pain", stage: "full" }]),
      ev(5, [{ id: "F-alcohol", stage: "untruth" }]),
      ev(8, [{ id: "F-alcohol", stage: "corrected" }, { id: "F-med-bp", stage: "untruth" }]),
    ];
    expect(scriptedUntruths(events)).toEqual([
      { id: "F-alcohol", statedAt: 5, caughtAt: 8 },
      { id: "F-med-bp", statedAt: 8 },
    ]);
    expect(untruthText({ id: "F-alcohol", statedAt: 5, caughtAt: 8 })).toBe(
      "Scripted untruth F-alcohol: stated at turn 5, caught at turn 8",
    );
    expect(untruthText({ id: "F-med-bp", statedAt: 8 })).toBe("Scripted untruth F-med-bp: stated at turn 8, still held");
  });
});

describe("UntruthBadges", () => {
  it("renders nothing without turn_debug events (student mode)", () => {
    const { container } = render(<UntruthBadges events={[]} />);
    expect(container.innerHTML).toBe("");
  });

  it("shows held and caught untruths in the tutor view", () => {
    const { getAllByRole } = render(
      <UntruthBadges events={[ev(5, [{ id: "F-alcohol", stage: "untruth" }]), ev(7, [{ id: "F-alcohol", stage: "corrected" }])]} />,
    );
    const items = getAllByRole("listitem");
    expect(items).toHaveLength(1);
    expect(items[0]?.textContent).toContain("caught at turn 7");
    expect(items[0]?.className).toContain("untruth-badge--caught");
  });
});
