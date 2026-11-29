// @vitest-environment jsdom-web
/**
 * Picker (src/components/Picker.tsx): door note, review badge, personas, tutor-only style, Start,
 * and the Voice / Text mode choice with its default (src/state/mode.ts).
 */
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { HealthResponse } from "@vip/shared";
import { FIXTURE_CASES } from "@vip/shared/testing";
import type { CaseLabApi } from "../src/api/client.js";
import { Picker } from "../src/components/Picker.js";
import { defaultMode, voiceOffer } from "../src/state/mode.js";
import { createInitialState, sessionReducer } from "../src/state/session.js";
import { VOICE_UI_ENABLED } from "../src/voice/flags.js";

const HEALTH_TUTOR: HealthResponse = { ok: true, engine: "fake", voice: false, debugAllowed: true };
const HEALTH_STUDENT: HealthResponse = { ok: true, engine: "fake", voice: false, debugAllowed: false };
const HEALTH_VOICE: HealthResponse = { ok: true, engine: "fake", voice: true, debugAllowed: false };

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
    expect(screen.getByRole("group", { name: "Case 1" })).toBeTruthy();
    expect(screen.getAllByText("Case 1")).toHaveLength(2); // hidden legend + visible title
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

describe("Picker mode choice", () => {
  it("shows no mode choice and no hint while the voice UI is off", () => {
    renderPicker({ health: HEALTH_VOICE, voiceOffer: "hidden", mode: "text", onModeChange: vi.fn() });
    expect(screen.queryByRole("radio", { name: "Voice" })).toBeNull();
    expect(screen.queryByRole("radio", { name: "Text" })).toBeNull();
    expect(screen.queryByText(/voice is not available/i)).toBeNull();
  });

  it("offers Voice and Text when voice is available and reports the choice", async () => {
    const onModeChange = vi.fn();
    renderPicker({ health: HEALTH_VOICE, voiceOffer: "available", mode: "voice", onModeChange });
    const voice = screen.getByRole("radio", { name: "Voice" }) as HTMLInputElement;
    const text = screen.getByRole("radio", { name: "Text" }) as HTMLInputElement;
    expect(voice.checked).toBe(true);
    expect(text.checked).toBe(false);
    await userEvent.click(text);
    expect(onModeChange).toHaveBeenCalledWith("text");
  });

  it("keeps persona and mode choice apart (separate radio groups)", async () => {
    const onModeChange = vi.fn();
    renderPicker({ health: HEALTH_VOICE, voiceOffer: "available", mode: "voice", onModeChange });
    await userEvent.click(screen.getByRole("radio", { name: /Linda Hoffmann/ }));
    expect((screen.getByRole("radio", { name: "Voice" }) as HTMLInputElement).checked).toBe(true);
  });

  it("runs text with one hint line when the server cannot do voice", () => {
    renderPicker({ health: HEALTH_STUDENT, voiceOffer: "unavailable", mode: "text", onModeChange: vi.fn() });
    expect(screen.queryByRole("radio", { name: "Voice" })).toBeNull();
    expect(screen.getAllByText(/voice is not available/i)).toHaveLength(1);
  });
});

describe("Picker pipeline choice (tutor view)", () => {
  it("is shown only in tutor view with voice chosen", () => {
    renderPicker({ health: HEALTH_TUTOR, debug: true, voiceOffer: "available", mode: "voice", onModeChange: vi.fn() });
    expect(screen.getByRole("combobox", { name: "Voice pipeline" })).toBeTruthy();
    cleanup();
    renderPicker({ health: HEALTH_VOICE, debug: false, voiceOffer: "available", mode: "voice", onModeChange: vi.fn() });
    expect(screen.queryByRole("combobox", { name: "Voice pipeline" })).toBeNull();
    cleanup();
    renderPicker({ health: HEALTH_TUTOR, debug: true, voiceOffer: "available", mode: "text", onModeChange: vi.fn() });
    expect(screen.queryByRole("combobox", { name: "Voice pipeline" })).toBeNull();
    cleanup();
    renderPicker({ health: HEALTH_TUTOR, debug: true, voiceOffer: "unavailable", mode: "text" });
    expect(screen.queryByRole("combobox", { name: "Voice pipeline" })).toBeNull();
  });

  it("reports the chosen pipeline, and the server default as null", async () => {
    const onPipelineChange = vi.fn();
    renderPicker({
      health: HEALTH_TUTOR,
      debug: true,
      voiceOffer: "available",
      mode: "voice",
      pipeline: null,
      onPipelineChange,
    });
    const select = screen.getByRole("combobox", { name: "Voice pipeline" }) as HTMLSelectElement;
    expect(select.value).toBe("");
    await userEvent.selectOptions(select, "realtime");
    expect(onPipelineChange).toHaveBeenLastCalledWith("realtime");
    cleanup();
    renderPicker({ health: HEALTH_TUTOR, debug: true, voiceOffer: "available", mode: "voice", pipeline: "cascade", onPipelineChange });
    await userEvent.selectOptions(screen.getByRole("combobox", { name: "Voice pipeline" }), "");
    expect(onPipelineChange).toHaveBeenLastCalledWith(null);
  });
});

describe("mode default (state/mode.ts)", () => {
  it("has the voice UI on: voice is offered and the default when the server can run it", () => {
    expect(VOICE_UI_ENABLED).toBe(true);
    expect(voiceOffer(HEALTH_VOICE)).toBe("available");
    expect(defaultMode(HEALTH_VOICE, false)).toBe("voice");
    expect(voiceOffer(HEALTH_VOICE, false)).toBe("hidden");
    expect(defaultMode(HEALTH_VOICE, false, false)).toBe("text");
  });

  it("prefers voice when it is enabled and the server can run it", () => {
    expect(voiceOffer(HEALTH_VOICE, true)).toBe("available");
    expect(defaultMode(HEALTH_VOICE, false, true)).toBe("voice");
  });

  it("falls back to text when the server cannot run voice or health is unknown", () => {
    expect(voiceOffer(HEALTH_STUDENT, true)).toBe("unavailable");
    expect(voiceOffer(null, true)).toBe("unavailable");
    expect(defaultMode(HEALTH_STUDENT, false, true)).toBe("text");
    expect(defaultMode(null, false, true)).toBe("text");
  });

  it("is preset when the cases arrive and changed by the picker (reducer)", () => {
    let state = sessionReducer(createInitialState(false), { type: "cases_requested" });
    expect(state.mode).toBe("text");
    state = sessionReducer(state, { type: "cases_loaded", cases: FIXTURE_CASES, health: HEALTH_VOICE });
    expect(state.mode).toBe(defaultMode(HEALTH_VOICE, false));
    state = sessionReducer(state, { type: "mode_selected", mode: "voice" });
    expect(state.mode).toBe("voice");
    // New session keeps the choice.
    state = sessionReducer(state, { type: "new_session" });
    expect(state.mode).toBe("voice");
  });

    it("always picks voice for the dev voice replay", () => {
    expect(defaultMode(null, true, false)).toBe("voice");
    expect(defaultMode(HEALTH_STUDENT, true, true)).toBe("voice");
  });
});

describe("Picker with the tutor builder strip (T-LM16, #211)", () => {
  /** A lab client whose lists are empty (the builder still renders). */
  const lab = {
    getDiseases: vi.fn(async () => ({ diseases: [] })),
    getPersonas: vi.fn(async () => ({ rows: [] })),
    getCached: vi.fn(async () => ({ combos: [] })),
    getPersonOptions: vi.fn(async (caseId: string, personaId: string) => ({ caseId, personaId, options: [] })),
  } as unknown as CaseLabApi;

  it("marks the picker as scrolling (picker--builder) only while the builder strip shows", async () => {
    renderPicker({ health: HEALTH_TUTOR, debug: true, lab, onLabPlay: vi.fn() });
    expect(await screen.findByLabelText("Tutor: build from the chosen patient")).toBeTruthy();
    expect(screen.getByRole("region", { name: "Choose a patient" }).className).toContain("picker--builder");
    cleanup();
    renderPicker({ health: HEALTH_TUTOR, debug: true });
    expect(screen.getByRole("region", { name: "Choose a patient" }).className).not.toContain("picker--builder");
  });
});
