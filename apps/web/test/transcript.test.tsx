// @vitest-environment jsdom-web
/**
 * Transcript (src/components/Transcript.tsx): stays scrolled to the newest line when lines change
 * in place (voice subtitles) and when its area shrinks, unless the reader scrolled up. jsdom has
 * no layout, so the list's scroll metrics and ResizeObserver are stubbed.
 */
import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Transcript } from "../src/components/Transcript.js";
import type { TranscriptLine } from "../src/state/session.js";

/** The callbacks of every ResizeObserver created during a test. */
let resizeCallbacks: (() => void)[] = [];

beforeEach(() => {
  resizeCallbacks = [];
  vi.stubGlobal(
    "ResizeObserver",
    class {
      /** @param cb Resize callback. */
      constructor(cb: () => void) {
        resizeCallbacks.push(cb);
      }
      /** Start observing (no-op). @returns Nothing. */
      observe(): void {}
      /** Stop observing (no-op). @returns Nothing. */
      disconnect(): void {}
    },
  );
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const LINES: TranscriptLine[] = [
  { id: "seg:SG_1", role: "student", text: "Do you", final: false },
  { id: "seg:SG_p1", role: "patient", text: "Now and then.", final: true },
];

/**
 * Give the list fake scroll metrics: a content height and a settable scroll position.
 * @param list The list element.
 * @param metrics Content and visible height.
 * @returns Accessors for the scroll position.
 */
function fakeScroll(list: HTMLElement, metrics: { scrollHeight: number; clientHeight: number }) {
  let top = 0;
  Object.defineProperty(list, "scrollHeight", { configurable: true, get: () => metrics.scrollHeight });
  Object.defineProperty(list, "clientHeight", { configurable: true, get: () => metrics.clientHeight });
  Object.defineProperty(list, "scrollTop", {
    configurable: true,
    get: () => top,
    set: (v: number) => (top = Math.min(v, metrics.scrollHeight - metrics.clientHeight)),
  });
  return { get top() { return top; }, set top(v: number) { top = v; } };
}

describe("Transcript", () => {
  it("scrolls to the end when a line other than the last changes in place", () => {
    const view = render(<Transcript lines={LINES} patientName="Frank Miller" />);
    const list = screen.getByRole("list", { name: "Conversation" });
    const scroll = fakeScroll(list, { scrollHeight: 600, clientHeight: 200 });
    scroll.top = 0;
    view.rerender(<Transcript lines={[{ ...LINES[0]!, text: "Do you smoke?", final: true }, LINES[1]!]} patientName="Frank Miller" />);
    expect(scroll.top).toBe(400);
  });

  it("keeps the newest line in view when the area shrinks, unless the reader scrolled up", () => {
    render(<Transcript lines={LINES} patientName="Frank Miller" />);
    const list = screen.getByRole("list", { name: "Conversation" });
    const metrics = { scrollHeight: 600, clientHeight: 200 };
    const scroll = fakeScroll(list, metrics);
    scroll.top = 400;
    act(() => list.dispatchEvent(new Event("scroll")));
    // A hint appears above: the area gets 60 px lower, the end moves out of view.
    metrics.clientHeight = 140;
    act(() => resizeCallbacks.forEach((cb) => cb()));
    expect(scroll.top).toBe(460);

    // The reader scrolls up to read: a resize leaves the position alone.
    scroll.top = 100;
    act(() => list.dispatchEvent(new Event("scroll")));
    metrics.clientHeight = 120;
    act(() => resizeCallbacks.forEach((cb) => cb()));
    expect(scroll.top).toBe(100);
  });
});

describe("typing dots (T-CM109)", () => {
  it("shows subtle dots as the last row only while thinking", () => {
    const { rerender } = render(<Transcript lines={LINES} patientName="Frau Keller" />);
    expect(screen.queryByTestId("typing")).toBeNull();
    rerender(<Transcript lines={LINES} patientName="Frau Keller" thinking />);
    const dots = screen.getByTestId("typing");
    expect(dots.getAttribute("aria-hidden")).toBe("true");
    expect(dots.parentElement?.lastElementChild).toBe(dots);
    rerender(<Transcript lines={LINES} patientName="Frau Keller" />);
    expect(screen.queryByTestId("typing")).toBeNull();
  });
});
