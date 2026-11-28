// @vitest-environment jsdom-web
/**
 * CallBar (src/components/CallBar.tsx): microphone toggle, agent-state pill (label + icon per state,
 * readable without colour) and the secondary "Use text instead" action. Handlers are props.
 */
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { CallBar, type MicState } from "../src/components/CallBar.js";
import type { Activity } from "../src/state/session.js";

afterEach(cleanup);

/**
 * Render the call bar with defaults.
 * @param props Overrides.
 * @returns The handlers passed in.
 */
function renderBar(props: { activity?: Activity; mic?: MicState } = {}) {
  const onToggleMic = vi.fn();
  const onUseText = vi.fn();
  render(
    <CallBar
      activity={props.activity ?? "listening"}
      mic={props.mic ?? "on"}
      onToggleMic={onToggleMic}
      onUseText={onUseText}
    />,
  );
  return { onToggleMic, onUseText };
}

/**
 * The agent-state pill.
 * @returns The status element.
 */
function pill(): HTMLElement {
  return screen.getByRole("status");
}

const VOICE_STATES: Activity[] = ["joining", "listening", "thinking", "speaking"];

describe("CallBar", () => {
  it("gives every agent state its own label and icon", () => {
    const seen = VOICE_STATES.map((activity) => {
      renderBar({ activity });
      const el = pill();
      const out = {
        activity: el.getAttribute("data-activity"),
        label: el.textContent,
        icon: el.querySelector("[data-icon]")?.getAttribute("data-icon"),
      };
      cleanup();
      return out;
    });
    expect(seen.map((s) => s.activity)).toEqual(VOICE_STATES);
    expect(new Set(seen.map((s) => s.label)).size).toBe(4);
    expect(new Set(seen.map((s) => s.icon)).size).toBe(4);
    expect(seen.every((s) => s.icon)).toBe(true);
  });

  it("names the states in words", () => {
    renderBar({ activity: "joining" });
    expect(pill().textContent).toBe("Patient is joining…");
    cleanup();
    renderBar({ activity: "listening" });
    expect(pill().textContent).toBe("Patient is listening");
    cleanup();
    renderBar({ activity: "thinking" });
    expect(pill().textContent).toBe("Patient is thinking…");
    cleanup();
    renderBar({ activity: "speaking" });
    expect(pill().textContent).toBe("Patient is speaking");
  });

  it("shows a streaming text reply as speaking", () => {
    renderBar({ activity: "streaming" });
    expect(pill().getAttribute("data-activity")).toBe("speaking");
    expect(pill().textContent).toBe("Patient is speaking");
  });

  it("shows the microphone state in text and toggles it", async () => {
    const { onToggleMic } = renderBar({ mic: "on" });
    await userEvent.click(screen.getByRole("button", { name: "Mic on" }));
    expect(onToggleMic).toHaveBeenCalledTimes(1);
    cleanup();
    renderBar({ mic: "off" });
    expect(screen.getByRole("button", { name: "Mic off" })).toBeTruthy();
  });

  it("disables the toggle while the microphone starts", () => {
    renderBar({ mic: "pending" });
    expect((screen.getByRole("button", { name: /mic/i }) as HTMLButtonElement).disabled).toBe(true);
  });

  it("explains a blocked microphone and points to typing", () => {
    renderBar({ mic: "blocked" });
    expect((screen.getByRole("button", { name: /mic blocked/i }) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByText(/allow it in the browser, or type below/i)).toBeTruthy();
  });

  it("offers text mode as a secondary action", async () => {
    const { onUseText } = renderBar();
    const button = screen.getByRole("button", { name: "Use text instead" });
    expect(button.className).toContain("btn--ghost");
    await userEvent.click(button);
    expect(onUseText).toHaveBeenCalledTimes(1);
  });
});
