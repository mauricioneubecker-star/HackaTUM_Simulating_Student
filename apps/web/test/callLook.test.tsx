// @vitest-environment jsdom-web
/** Call look (#141): look flag + preference, CallLook controls, drawers, captions. */
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { CallLook, formatTimer, type CallLookProps } from "../src/components/call/CallLook.js";
import { PatientView } from "../src/components/PatientView.js";
import { loadLookPref, resolveLook, saveLookPref } from "../src/state/prefs.js";
import type { TranscriptLine } from "../src/state/session.js";

afterEach(cleanup);

/**
 * Map-backed Storage.
 * @returns Storage in memory.
 */
function memoryStorage(): Storage {
  const map = new Map<string, string>();
  return {
    get length() {
      return map.size;
    },
    clear: () => map.clear(),
    getItem: (k) => map.get(k) ?? null,
    key: (i) => [...map.keys()][i] ?? null,
    removeItem: (k) => void map.delete(k),
    setItem: (k, v) => void map.set(k, v),
  };
}

/**
 * Storage whose every method throws.
 * @returns A throwing Storage.
 */
function throwingStorage(): Storage {
  const fail = () => {
    throw new Error("blocked");
  };
  return { length: 0, clear: fail, getItem: fail, key: fail, removeItem: fail, setItem: fail };
}

describe("look preference", () => {
  it("defaults to classic", () => {
    expect(resolveLook("", memoryStorage())).toBe("classic");
    expect(loadLookPref(memoryStorage())).toBe("classic");
  });

  it("?look=call wins, is remembered, and ?look=classic switches back", () => {
    const st = memoryStorage();
    expect(resolveLook("?look=call", st)).toBe("call");
    expect(resolveLook("", st)).toBe("call");
    expect(resolveLook("?look=classic", st)).toBe("classic");
    expect(resolveLook("", st)).toBe("classic");
  });

  it("ignores unknown values and survives throwing storage", () => {
    const st = memoryStorage();
    saveLookPref("call", st);
    expect(resolveLook("?look=banana", st)).toBe("call");
    expect(resolveLook("?look=call", throwingStorage())).toBe("call");
    expect(resolveLook("", throwingStorage())).toBe("classic");
    expect(() => saveLookPref("call", throwingStorage())).not.toThrow();
  });
});

const LINES: TranscriptLine[] = [
  { id: "s-0", role: "student", text: "What brings you in?", final: true },
  { id: "p-1", role: "patient", text: "My chest feels tight.", final: true },
  { id: "p-2", role: "patient", text: "Mostly when I climb stairs.", final: true },
  { id: "seg:x", role: "student", text: "And how long", final: false },
];

/**
 * Render the call look.
 * @param over Prop overrides.
 * @returns The handlers.
 */
function renderCall(over: Partial<CallLookProps> = {}) {
  const h = { onToggleMic: vi.fn(), onUseText: vi.fn(), onEnd: vi.fn() };
  render(
    <CallLook
      patientName="Frank Miller"
      status="In progress · History-taking"
      active
      activity="listening"
      mic="on"
      lines={LINES}
      patient={<PatientView emotion={null} speaking={false} />}
      side={<p>door note</p>}
      composer={<p>composer</p>}
      {...h}
      {...over}
    />,
  );
  return h;
}

describe("CallLook", () => {
  it("shows the face, name, status and timer", () => {
    renderCall();
    expect(screen.getByRole("img", { name: "Patient" })).toBeTruthy();
    expect(screen.getByRole("heading", { level: 1, name: "Frank Miller" })).toBeTruthy();
    expect(screen.getByText("In progress · History-taking")).toBeTruthy();
    expect(screen.getByLabelText("Call duration").textContent).toBe("00:00");
    expect(formatTimer(187)).toBe("03:07");
  });

  it("labels the mic button by state and toggles it", () => {
    const h = renderCall();
    const mic = screen.getByRole("button", { name: "Mute microphone" });
    expect(mic.getAttribute("aria-pressed")).toBe("false");
    fireEvent.click(mic);
    expect(h.onToggleMic).toHaveBeenCalledTimes(1);
    cleanup();
    renderCall({ mic: "off" });
    expect(screen.getByRole("button", { name: "Unmute microphone" }).getAttribute("aria-pressed")).toBe("true");
    cleanup();
    renderCall({ mic: "blocked" });
    expect(screen.getByRole("button", { name: /Microphone blocked/ })).toBeTruthy();
  });

  it("round controls have tooltips and visible labels", () => {
    renderCall();
    const container = document.body;
    const labels = [...container.querySelectorAll(".call-look__label")].map((e) => e.textContent);
    expect(labels).toEqual(["Mute", "Chat", "Info", "End"]);
    for (const b of container.querySelectorAll(".call-look__controls button")) expect(b.getAttribute("title")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Info" }).getAttribute("title")).toBe("Patient information");
    cleanup();
    renderCall({ mic: "off" });
    expect(document.querySelector(".call-look__label")?.textContent).toBe("Unmute");
  });

  it("End calls onEnd", () => {
    const h = renderCall();
    fireEvent.click(screen.getByRole("button", { name: "End" }));
    expect(h.onEnd).toHaveBeenCalledTimes(1);
  });

  it("captions show the last patient line and the student's interim line", () => {
    renderCall();
    const caps = screen.getByTestId("call-captions");
    expect(caps.textContent).toContain("Mostly when I climb stairs.");
    expect(caps.textContent).not.toContain("My chest feels tight.");
    expect(caps.textContent).toContain("And how long");
  });

  it("toggles the conversation and info drawers; Escape closes", () => {
    const h = renderCall();
    const conv = screen.getByRole("button", { name: "Conversation" });
    const info = screen.getByRole("button", { name: "Info" });
    expect(conv.getAttribute("aria-expanded")).toBe("false");
    expect(screen.queryByRole("dialog", { name: "Conversation" })).toBeNull();
    fireEvent.click(conv);
    expect(conv.getAttribute("aria-expanded")).toBe("true");
    expect(screen.getByRole("dialog", { name: "Conversation" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /Use text instead/ }));
    expect(h.onUseText).toHaveBeenCalledTimes(1);
    fireEvent.keyDown(document, { key: "Escape" });
    expect(conv.getAttribute("aria-expanded")).toBe("false");
    fireEvent.click(info);
    expect(screen.getByRole("dialog", { name: "Patient information" })).toBeTruthy();
    expect(screen.getByText("door note")).toBeTruthy();
    fireEvent.click(info);
    expect(info.getAttribute("aria-expanded")).toBe("false");
  });
});
