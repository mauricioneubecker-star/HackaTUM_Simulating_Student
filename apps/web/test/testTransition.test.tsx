// @vitest-environment jsdom-web
/** Black-screen transition when a test result arrives (Mauricio 2026-11-29). */
import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { DiagnosticResult } from "@vip/shared";
import { TEST_TRANSITION_MS, TestTransition, transitionCaption } from "../src/components/TestTransition.js";

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const XRAY: DiagnosticResult = { method: "xray", region: "chest", available: true };
const LABS: DiagnosticResult = { method: "labs", available: true };

describe("TestTransition", () => {
  it("captions: Chest X-ray, Blood tests, MRI without region", () => {
    expect(transitionCaption(XRAY)).toBe("Chest X-ray in progress…");
    expect(transitionCaption(LABS)).toBe("Blood tests in progress…");
    expect(transitionCaption({ method: "mri", available: false })).toBe("MRI in progress…");
  });

  it("nothing for results that were there on mount; a new result shows the black screen, which goes away", () => {
    vi.useFakeTimers();
    const { rerender } = render(<TestTransition results={{ labs: LABS }} />);
    expect(screen.queryByTestId("test-transition")).toBeNull();
    rerender(<TestTransition results={{ labs: LABS, xray: XRAY }} />);
    expect(screen.getByTestId("test-transition").textContent).toBe("Chest X-ray in progress…");
    act(() => vi.advanceTimersByTime(TEST_TRANSITION_MS + 10));
    expect(screen.queryByTestId("test-transition")).toBeNull();
  });

  it("a repeated result object (same order again) shows it again", () => {
    vi.useFakeTimers();
    const { rerender } = render(<TestTransition results={{}} />);
    rerender(<TestTransition results={{ labs: LABS }} />);
    act(() => vi.advanceTimersByTime(TEST_TRANSITION_MS + 10));
    rerender(<TestTransition results={{ labs: { ...LABS } }} />);
    expect(screen.getByTestId("test-transition")).toBeTruthy();
  });
});
