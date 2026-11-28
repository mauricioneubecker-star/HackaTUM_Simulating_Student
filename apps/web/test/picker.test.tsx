// @vitest-environment jsdom-web
/** Picker (src/components/Picker.tsx): door note, review badge, personas, tutor-only style, Start. */
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { HealthResponse } from "@vip/shared";
import { FIXTURE_CASES } from "@vip/shared/testing";
import { Picker } from "../src/components/Picker.js";

const HEALTH_TUTOR: HealthResponse = { ok: true, engine: "fake", voice: false, debugAllowed: true };
const HEALTH_STUDENT: HealthResponse = { ok: true, engine: "fake", voice: false, debugAllowed: false };

afterEach(cleanup);

/**
 * Render the picker with defaults.
 * @param props Overrides of the picker props.
 * @returns The callbacks passed in.
 */
function renderPicker(props: Partial<Parameters<typeof Picker>[0]> = {}) {
  const onStart = vi.fn();
  const onDebugChange = vi.fn();
  render(
    <Picker
      cases={FIXTURE_CASES}
      health={HEALTH_STUDENT}
      debug={false}
      onDebugChange={onDebugChange}
      onStart={onStart}
      {...props}
    />,
  );
  return { onStart, onDebugChange };
}

describe("Picker", () => {
  it("shows the door note, the review badge and both personas", () => {
    renderPicker();
    expect(screen.getByText(FIXTURE_CASES[0]!.doorNote)).toBeTruthy();
    expect(screen.getByText("unreviewed")).toBeTruthy();
    expect(screen.getByRole("radio", { name: /Frank Miller/ })).toBeTruthy();
    expect(screen.getByRole("radio", { name: /Linda Hoffmann/ })).toBeTruthy();
    expect(screen.getByText(/58/)).toBeTruthy();
  });

  it("labels cases by number and never shows the case id or the persona style in student mode", () => {
    renderPicker();
    expect(screen.getByText("Case 1")).toBeTruthy();
    expect(document.body.textContent).not.toContain("angina-stable-001");
    expect(document.body.textContent).not.toContain("stoic_minimiser");
  });

  it("shows the persona style in tutor mode", () => {
    renderPicker({ health: HEALTH_TUTOR, debug: true });
    expect(screen.getByText("stoic_minimiser")).toBeTruthy();
  });

  it("hides the tutor toggle unless the server allows debug", () => {
    renderPicker({ health: HEALTH_STUDENT });
    expect(screen.queryByRole("checkbox", { name: /tutor view/i })).toBeNull();
    cleanup();
    renderPicker({ health: { ok: true, engine: "fake", voice: false } });
    expect(screen.queryByRole("checkbox", { name: /tutor view/i })).toBeNull();
    cleanup();
    renderPicker({ health: null });
    expect(screen.queryByRole("checkbox", { name: /tutor view/i })).toBeNull();
  });

  it("reports toggle changes when debug is allowed", async () => {
    const { onDebugChange } = renderPicker({ health: HEALTH_TUTOR });
    await userEvent.click(screen.getByRole("checkbox", { name: /tutor view/i }));
    expect(onDebugChange).toHaveBeenCalledWith(true);
  });

  it("starts the chosen persona", async () => {
    const { onStart } = renderPicker();
    await userEvent.click(screen.getByRole("radio", { name: /Frank Miller/ }));
    await userEvent.click(screen.getByRole("button", { name: /start/i }));
    expect(onStart).toHaveBeenCalledWith("angina-stable-001", "P-downplayer");
  });

  it("starts another persona after switching", async () => {
    const { onStart } = renderPicker();
    await userEvent.click(screen.getByRole("radio", { name: /Linda Hoffmann/ }));
    await userEvent.click(screen.getByRole("button", { name: /start/i }));
    expect(onStart).toHaveBeenCalledWith("angina-stable-001", "P-worrier");
  });

  it("disables Start and says the interview is coming when no onStart is given", () => {
    renderPicker({ onStart: undefined });
    const start = screen.getByRole("button", { name: /start/i }) as HTMLButtonElement;
    expect(start.disabled).toBe(true);
    expect(screen.getByText("Interview coming soon")).toBeTruthy();
  });

  it("shows no coming-soon note when Start works", () => {
    renderPicker();
    expect(screen.queryByText("Interview coming soon")).toBeNull();
  });
});
