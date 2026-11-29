// @vitest-environment jsdom-web
/** Black-screen transition around a test (Mauricio 2026-11-29): result only appears once the screen is black. */
import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { DiagnosticMethod, DiagnosticResult } from "@vip/shared";
import {
  TEST_TRANSITION_COVER_MS,
  TEST_TRANSITION_HOLD_MS,
  TEST_TRANSITION_MAX_WAIT_MS,
  TEST_TRANSITION_OUT_MS,
  transitionCaption,
  useTestTransition,
  type Results,
} from "../src/components/TestTransition.js";

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const XRAY: DiagnosticResult = { method: "xray", region: "chest", available: true };
const LABS: DiagnosticResult = { method: "labs", available: true };
type Ordered = Partial<Record<DiagnosticMethod, true>>;

/** Shows which methods the student currently sees a result for. */
function Harness({ results, ordered = {} }: { results: Results; ordered?: Ordered }) {
  const { shownResults, overlay } = useTestTransition(results, ordered);
  return (
    <div>
      <p data-testid="shown">{Object.keys(shownResults).join(",")}</p>
      {overlay}
    </div>
  );
}
const shown = () => screen.getByTestId("shown").textContent;
const advance = (ms: number) => act(() => void vi.advanceTimersByTime(ms));

describe("useTestTransition", () => {
  it("captions: Chest X-ray, Blood tests, MRI without region", () => {
    expect(transitionCaption(XRAY)).toBe("Chest X-ray in progress…");
    expect(transitionCaption(LABS)).toBe("Blood tests in progress…");
    expect(transitionCaption({ method: "mri", available: false })).toBe("MRI in progress…");
  });

  it("nothing for results that were there on mount", () => {
    vi.useFakeTimers();
    render(<Harness results={{ labs: LABS }} />);
    expect(screen.queryByTestId("test-transition")).toBeNull();
    expect(shown()).toBe("labs");
  });

  it("a new result: black screen at once, the old results stay until fully black, then swap, then fade out", () => {
    vi.useFakeTimers();
    const { rerender } = render(<Harness results={{ labs: LABS }} />);
    rerender(<Harness results={{ labs: LABS, xray: XRAY }} ordered={{ xray: true }} />);
    expect(screen.getByTestId("test-transition").textContent).toBe("Chest X-ray in progress…");
    expect(screen.getByTestId("test-transition").getAttribute("data-phase")).toBe("in");
    expect(shown()).toBe("labs"); // not yet
    advance(TEST_TRANSITION_COVER_MS - 10);
    expect(shown()).toBe("labs");
    advance(20);
    expect(shown()).toBe("labs,xray"); // black now
    advance(TEST_TRANSITION_HOLD_MS + 10);
    expect(screen.getByTestId("test-transition").getAttribute("data-phase")).toBe("out");
    advance(TEST_TRANSITION_OUT_MS + 10);
    expect(screen.queryByTestId("test-transition")).toBeNull();
    expect(shown()).toBe("labs,xray");
  });

  it("a menu order starts the black screen on the click and keeps it until the result arrives", () => {
    vi.useFakeTimers();
    const { rerender } = render(<Harness results={{}} />);
    rerender(<Harness results={{}} ordered={{ labs: true }} />);
    expect(screen.getByTestId("test-transition").textContent).toBe("Blood tests in progress…");
    advance(3000);
    expect(screen.getByTestId("test-transition").getAttribute("data-phase")).toBe("in");
    rerender(<Harness results={{ labs: LABS }} ordered={{ labs: true }} />);
    expect(shown()).toBe("labs"); // already black: swapped in at once
    advance(TEST_TRANSITION_HOLD_MS + 10);
    expect(screen.getByTestId("test-transition").getAttribute("data-phase")).toBe("out");
    advance(TEST_TRANSITION_OUT_MS + 10);
    expect(screen.queryByTestId("test-transition")).toBeNull();
  });

  it("a result that comes in before the screen is black waits for black", () => {
    vi.useFakeTimers();
    const { rerender } = render(<Harness results={{}} />);
    rerender(<Harness results={{}} ordered={{ labs: true }} />);
    advance(100);
    rerender(<Harness results={{ labs: LABS }} ordered={{ labs: true }} />);
    expect(shown()).toBe("");
    advance(TEST_TRANSITION_COVER_MS);
    expect(shown()).toBe("labs");
  });

  it("no answer to a menu order: the screen goes away after the cap", () => {
    vi.useFakeTimers();
    const { rerender } = render(<Harness results={{}} />);
    rerender(<Harness results={{}} ordered={{ labs: true }} />);
    advance(TEST_TRANSITION_MAX_WAIT_MS + 10);
    advance(TEST_TRANSITION_OUT_MS + 10);
    expect(screen.queryByTestId("test-transition")).toBeNull();
  });

  it("a repeated result object (same order again) shows the screen again", () => {
    vi.useFakeTimers();
    const { rerender } = render(<Harness results={{}} />);
    rerender(<Harness results={{ labs: LABS }} />);
    advance(TEST_TRANSITION_COVER_MS + 10);
    advance(TEST_TRANSITION_HOLD_MS + 10);
    advance(TEST_TRANSITION_OUT_MS + 10);
    expect(screen.queryByTestId("test-transition")).toBeNull();
    rerender(<Harness results={{ labs: { ...LABS } }} />);
    expect(screen.getByTestId("test-transition")).toBeTruthy();
  });

  it("reduced motion: no overlay, results swapped in directly", () => {
    vi.useFakeTimers();
    vi.stubGlobal("matchMedia", () => ({ matches: true }));
    const { rerender } = render(<Harness results={{}} />);
    rerender(<Harness results={{ labs: LABS }} ordered={{ labs: true }} />);
    expect(screen.queryByTestId("test-transition")).toBeNull();
    expect(shown()).toBe("labs");
  });
});
