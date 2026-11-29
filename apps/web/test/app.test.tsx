// @vitest-environment jsdom-web
/**
 * App: picker → text interview → end screen → picker, under StrictMode, with a fake ApiClient that
 * replays the golden fixtures (no network). Student mode must show no tutor data.
 */
import { StrictMode } from "react";
import { act, cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { DiagnosticMethod, DiagnosticResult, HealthResponse, TextTurnEvent } from "@vip/shared";
import {
  FIXTURE_CASES,
  FIXTURE_DIAGNOSTIC_RESULTS,
  FIXTURE_TEXT_OPEN_TURN,
  FIXTURE_TEXT_STUDENT_TURN,
} from "@vip/shared/testing";
import { App } from "../src/App.js";
import { ApiRequestError, type ApiClient } from "../src/api/client.js";
import { createLiveKitTransport } from "../src/voice/livekitTransport.js";
import { createFakeRoom } from "./support/fakeRoom.js";

const HEALTH: HealthResponse = { ok: true, engine: "fake", voice: false, debugAllowed: false };
const HEALTH_TUTOR: HealthResponse = { ...HEALTH, debugAllowed: true };
const OPENER = "Morning. Probably nothing, but my wife made me come.";

afterEach(() => {
  cleanup();
  localStorage.clear();
});

/**
 * Deliver events one per microtask, like a stream.
 * @param events Events to deliver.
 * @param onEvent Receiver.
 * @param signal Stops delivery when aborted.
 * @returns Promise resolved after the last event.
 */
async function replay(events: TextTurnEvent[], onEvent: (e: TextTurnEvent) => void, signal: AbortSignal) {
  for (const event of events) {
    await Promise.resolve();
    if (signal.aborted) return;
    onEvent(event);
  }
}

/**
 * Fake ApiClient that answers from fixtures; aborted requests reject like fetch.
 * @param overrides Replacements for single calls.
 * @returns The fake client.
 */
function fakeApi(overrides: Partial<ApiClient> = {}, health: HealthResponse = HEALTH): ApiClient {
  return {
    getHealth: vi.fn(async () => health),
    getCases: vi.fn(async (signal?: AbortSignal) => {
      await Promise.resolve();
      signal?.throwIfAborted();
      return FIXTURE_CASES;
    }),
    createSession: vi.fn(async () => ({ mode: "text" as const, sessionId: "fixture-session" })),
    // The fake does not strip turn_debug in student mode: the reducer must drop it.
    streamTurn: vi.fn(async (_id, req, onEvent, signal) =>
      replay(req.kind === "open" ? FIXTURE_TEXT_OPEN_TURN : FIXTURE_TEXT_STUDENT_TURN, onEvent, signal),
    ),
    endSession: vi.fn(async () => {}),
    setSessionDebug: vi.fn(async (_id: string, debug: boolean) => ({ debug })),
    getScore: vi.fn(async () => ({ pending: true as const })),
    order: vi.fn(async (_id: string, method: DiagnosticMethod) => FIXTURE_DIAGNOSTIC_RESULTS[method]),
    ...overrides,
  };
}

/**
 * Render the app under StrictMode and wait for the picker.
 * @param api The client.
 * @returns Nothing.
 */
async function renderApp(api: ApiClient): Promise<void> {
  // Voice sessions (only where a test chooses voice) run on the scripted fake room.
  const createVoiceTransport = () => createLiveKitTransport({ createRoom: () => createFakeRoom().room, warn: vi.fn() });
  render(
    <StrictMode>
      <App api={api} voice={{ createVoiceTransport }} />
    </StrictMode>,
  );
  await screen.findByRole("radio", { name: /Frank Miller/ });
}

/**
 * Send one message through the composer.
 * @param text Message.
 * @returns Nothing.
 */
async function ask(text: string): Promise<void> {
  await userEvent.type(screen.getByRole("textbox", { name: "Message to the patient" }), text);
  await userEvent.click(screen.getByRole("button", { name: "Send" }));
}

/**
 * The Send button.
 * @returns The button element.
 */
function sendButton(): HTMLButtonElement {
  return screen.getByRole("button", { name: "Send" }) as HTMLButtonElement;
}

describe("App", () => {
  it("shows the picker after loading, without an error view (StrictMode)", async () => {
    const api = fakeApi();
    await renderApp(api);
    expect(screen.queryByRole("alert")).toBeNull();
    expect(document.body.textContent).not.toContain("angina-stable-001");
    expect(screen.queryByText("Interview coming soon")).toBeNull();
  });

  it("shows an error with Retry when the cases cannot be loaded", async () => {
    let calls = 0;
    const api = fakeApi({
      getCases: async () => {
        calls += 1;
        if (calls === 1) throw new ApiRequestError(502, "Server not reachable (502)");
        return FIXTURE_CASES;
      },
    });
    render(<App api={api} />);
    expect((await screen.findByRole("alert")).textContent).toContain("Server not reachable");
    expect(screen.queryByRole("button", { name: /back/i })).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: /retry/i }));
    expect(await screen.findByRole("radio", { name: /Frank Miller/ })).toBeTruthy();
  });

  it("runs a full text interview: Start → opener → question → answer → End → end screen → New session", async () => {
    const api = fakeApi();
    await renderApp(api);
    await userEvent.click(screen.getByRole("button", { name: /start interview/i }));

    expect(await screen.findByText(OPENER)).toBeTruthy();
    expect(screen.getByText(FIXTURE_CASES[0]!.doorNote)).toBeTruthy();
    expect(screen.getByRole("heading", { name: "Patient Interview" })).toBeTruthy();
    expect(api.createSession).toHaveBeenCalledTimes(1);
    expect(api.createSession).toHaveBeenCalledWith({
      caseId: "angina-stable-001",
      personaId: "P-downplayer",
      mode: "text",
      debug: false,
    });
    expect(api.streamTurn).toHaveBeenCalledTimes(1);
    expect(vi.mocked(api.streamTurn).mock.calls[0]?.[1]).toEqual({ kind: "open" });

    await ask("Do you smoke?");
    expect(await screen.findByText("Now and then.")).toBeTruthy();
    expect(vi.mocked(api.streamTurn).mock.calls[1]?.[1]).toEqual({ kind: "student", text: "Do you smoke?" });
    // The face follows patient_emotion only.
    expect(document.querySelector("[data-emotion]")?.getAttribute("data-emotion")).toBe("concerned");

    // Student mode: no tutor data anywhere in the DOM.
    expect(document.querySelector("pre")).toBeNull();
    expect(document.body.textContent).not.toContain("F-smoking");
    expect(document.body.textContent).not.toContain("because");
    expect(document.body.textContent).not.toContain("angina-stable-001");
    expect(screen.queryByText("Revealed so far")).toBeNull();

    await userEvent.click(screen.getByRole("button", { name: "End Session" }));
    expect(await screen.findByRole("heading", { name: "Session ended" })).toBeTruthy();
    expect(api.endSession).toHaveBeenCalledWith("fixture-session");
    const transcript = screen.getByRole("list", { name: "Conversation" });
    expect(within(transcript).getByText(OPENER)).toBeTruthy();
    expect(within(transcript).getByText("Do you smoke?")).toBeTruthy();
    expect(within(transcript).getByText("Now and then.")).toBeTruthy();

    await userEvent.click(screen.getByRole("button", { name: /new session/i }));
    expect(await screen.findByRole("heading", { name: "Choose a patient" })).toBeTruthy();
    expect(api.getCases).toHaveBeenCalledTimes(2); // StrictMode mount only; New session reuses them
  });

  it("disables sending while a turn is open", async () => {
    let finish: (() => void) | undefined;
    const api = fakeApi({
      streamTurn: vi.fn(async (_id, req, onEvent, signal) => {
        if (req.kind === "open") return replay(FIXTURE_TEXT_OPEN_TURN, onEvent, signal);
        await new Promise<void>((resolve) => (finish = resolve));
        return replay(FIXTURE_TEXT_STUDENT_TURN, onEvent, signal);
      }),
    });
    await renderApp(api);
    await userEvent.click(screen.getByRole("button", { name: /start interview/i }));
    await screen.findByText(OPENER);
    await ask("Do you smoke?");
    await userEvent.type(screen.getByRole("textbox", { name: "Message to the patient" }), "And alcohol?");
    expect(sendButton().disabled).toBe(true);
    await act(async () => finish?.());
    await screen.findByText("Now and then.");
    expect(sendButton().disabled).toBe(false);
  });

  it("student mode: the body callout appears after a patient_body event, still without ids", async () => {
    const felt = "Like a tight band round my chest when I take the stairs";
    const body: TextTurnEvent = {
      type: "state",
      event: { type: "patient_body", turn: 1, points: [{ region: "chest", felt: [felt] }] },
    };
    const api = fakeApi({
      streamTurn: vi.fn(async (_id, req, onEvent, signal) =>
        replay(req.kind === "open" ? FIXTURE_TEXT_OPEN_TURN : [...FIXTURE_TEXT_STUDENT_TURN, body], onEvent, signal),
      ),
    });
    await renderApp(api);
    await userEvent.click(screen.getByRole("button", { name: /start interview/i }));
    await screen.findByText(OPENER);
    expect(screen.queryAllByRole("note")).toHaveLength(0);
    expect(screen.getByText("Findings appear here during the interview.")).toBeTruthy();

    await ask("Do you smoke?");
    const callout = await screen.findByRole("note");
    expect(callout.textContent).toContain("Chest");
    expect(callout.textContent).toContain(felt);
    expect(document.querySelector('[data-point-marker="chest"]')).toBeTruthy();
    expect(screen.queryByText("Findings appear here during the interview.")).toBeNull();
    // Student mode: still no tutor data anywhere in the DOM.
    expect(document.querySelector("pre")).toBeNull();
    expect(document.body.textContent).not.toMatch(/\bF-[A-Za-z]/);
    expect(document.body.textContent).not.toContain("because");
    expect(screen.queryByText("Revealed so far")).toBeNull();

    await userEvent.click(screen.getByRole("button", { name: "End Session" }));
    await userEvent.click(await screen.findByRole("button", { name: /new session/i }));
    await userEvent.click(await screen.findByRole("button", { name: /start interview/i }));
    await screen.findByText(OPENER);
    expect(screen.queryAllByRole("note")).toHaveLength(0);
  });

  it("tutor view: the raw turn JSON and the revealed list are shown", async () => {
    const api = fakeApi({}, HEALTH_TUTOR);
    await renderApp(api);
    await userEvent.click(screen.getByRole("checkbox", { name: /tutor view/i }));
    await userEvent.click(screen.getByRole("button", { name: /start interview/i }));
    await screen.findByText(OPENER);
    expect(api.createSession).toHaveBeenCalledWith(expect.objectContaining({ debug: true }));
    await ask("Do you smoke?");
    await screen.findAllByText("Now and then.");

    const pre = document.querySelector("pre");
    expect(pre?.textContent).toContain("F-smoking");
    expect(pre?.textContent).toContain("because");
    const revealed = screen.getByRole("region", { name: /revealed so far/i });
    expect(within(revealed).getByText("F-smoking")).toBeTruthy();
    expect(within(revealed).getByText("vague")).toBeTruthy();
    expect(within(revealed).getByText("“Now and then.”")).toBeTruthy();
  });

  it("the Tutor view switch works during the session: on shows the panel, off hides it (#129)", async () => {
    const setSessionDebug = vi.fn(async (_id: string, debug: boolean) => ({ debug }));
    const api = fakeApi({ setSessionDebug }, HEALTH_TUTOR);
    await renderApp(api);
    await userEvent.click(screen.getByRole("button", { name: /start interview/i }));
    await screen.findByText(OPENER);
    expect(api.createSession).toHaveBeenCalledWith(expect.objectContaining({ debug: false }));
    expect(screen.queryByRole("region", { name: /revealed so far/i })).toBeNull();

    await userEvent.click(screen.getByRole("checkbox", { name: /tutor view/i }));
    expect(setSessionDebug).toHaveBeenLastCalledWith("fixture-session", true);
    expect(screen.getByText("Tutor data from about turn 2 on.")).toBeTruthy();
    await ask("Do you smoke?");
    await screen.findAllByText("Now and then.");
    expect(screen.getByRole("region", { name: /revealed so far/i })).toBeTruthy();
    expect(document.querySelector("pre")?.textContent).toContain("F-smoking");

    await userEvent.click(screen.getByRole("checkbox", { name: /tutor view/i }));
    expect(setSessionDebug).toHaveBeenLastCalledWith("fixture-session", false);
    expect(screen.queryByRole("region", { name: /revealed so far/i })).toBeNull();
    expect(document.querySelector("pre")).toBeNull();
  });

  it("a rejected switch restores the view and the remembered preference, with a notice (#129)", async () => {
    const setSessionDebug = vi.fn(async () => {
      throw new ApiRequestError(500, "boom");
    });
    await renderApp(fakeApi({ setSessionDebug }, HEALTH_TUTOR));
    await userEvent.click(screen.getByRole("button", { name: /start interview/i }));
    await screen.findByText(OPENER);
    await userEvent.click(screen.getByRole("checkbox", { name: /tutor view/i }));
    expect((await screen.findByRole("status")).textContent).toContain("Could not switch the tutor view");
    expect((screen.getByRole("checkbox", { name: /tutor view/i }) as HTMLInputElement).checked).toBe(false);
    expect(screen.queryByRole("region", { name: /revealed so far/i })).toBeNull();
    expect(localStorage.getItem("vip.debug")).not.toBe("1");
  });

  it("a 409 session_ended on the switch restores the view without a notice (#129)", async () => {
    const setSessionDebug = vi.fn(async () => {
      throw new ApiRequestError(409, "session_ended", "session_ended");
    });
    await renderApp(fakeApi({ setSessionDebug }, HEALTH_TUTOR));
    await userEvent.click(screen.getByRole("button", { name: /start interview/i }));
    await screen.findByText(OPENER);
    await userEvent.click(screen.getByRole("checkbox", { name: /tutor view/i }));
    await act(async () => {});
    expect((screen.getByRole("checkbox", { name: /tutor view/i }) as HTMLInputElement).checked).toBe(false);
    expect(screen.queryByText(/could not switch/i)).toBeNull();
  });

  it("applies the case_debug of the response: the case file panel shows it (#129)", async () => {
    const caseDebug = {
      caseId: "angina-stable-001",
      doorNote: "55-year-old",
      chiefComplaint: "Chest tightness",
      persona: { personaId: "P-downplayer", name: "Frank", age: 55, sex: "male", biography: "Driver", style: "stoic_minimiser", verbosity: "terse", disclosurePolicy: "minimising", rapportStart: 0.3, opener: "Hi.", mood: "tense" },
      facts: [],
      ice: [],
      pertinentNegatives: [],
    } as never;
    const withCase = vi.fn(async () => ({ debug: true, caseDebug }));
    const api = fakeApi({ setSessionDebug: withCase }, HEALTH_TUTOR);
    await renderApp(api);
    await userEvent.click(screen.getByRole("button", { name: /start interview/i }));
    await screen.findByText(OPENER);
    await userEvent.click(screen.getByRole("checkbox", { name: /tutor view/i }));
    await act(async () => {});
    expect((screen.getByRole("checkbox", { name: /tutor view/i }) as HTMLInputElement).checked).toBe(true);
    expect(withCase).toHaveBeenCalledTimes(1);
    expect(document.body.textContent).toContain("Chest tightness");
  });

  it("the server answering debug:false after an optimistic on leaves the student view (#129)", async () => {
    const api = fakeApi({ setSessionDebug: vi.fn(async () => ({ debug: false })) }, HEALTH_TUTOR);
    await renderApp(api);
    await userEvent.click(screen.getByRole("button", { name: /start interview/i }));
    await screen.findByText(OPENER);
    await userEvent.click(screen.getByRole("checkbox", { name: /tutor view/i }));
    await act(async () => {});
    expect((screen.getByRole("checkbox", { name: /tutor view/i }) as HTMLInputElement).checked).toBe(false);
    await ask("Do you smoke?");
    await screen.findAllByText("Now and then.");
    expect(document.querySelector("pre")).toBeNull();
  });

  it("no in-session Tutor view switch when the server does not allow debug (#129)", async () => {
    await renderApp(fakeApi());
    await userEvent.click(screen.getByRole("button", { name: /start interview/i }));
    await screen.findByText(OPENER);
    expect(screen.queryByRole("checkbox", { name: /tutor view/i })).toBeNull();
  });

  it("a failed session start shows the error with Retry and Back", async () => {
    let calls = 0;
    const api = fakeApi({
      createSession: vi.fn(async () => {
        calls += 1;
        if (calls === 1) throw new ApiRequestError(503, "engine_unavailable", "engine_unavailable");
        return { mode: "text" as const, sessionId: "fixture-session" };
      }),
    });
    await renderApp(api);
    await userEvent.click(screen.getByRole("button", { name: /start interview/i }));
    expect((await screen.findByRole("alert")).textContent).toContain("not available");
    expect(screen.getByRole("button", { name: /back/i })).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: /retry/i }));
    expect(await screen.findByText(OPENER)).toBeTruthy();
    expect(api.createSession).toHaveBeenCalledTimes(2);
  });

  it("Back from a session error returns to the picker", async () => {
    const api = fakeApi({
      createSession: vi.fn(async () => {
        throw new ApiRequestError(502, "Server not reachable (502)");
      }),
    });
    await renderApp(api);
    await userEvent.click(screen.getByRole("button", { name: /start interview/i }));
    await screen.findByRole("alert");
    await userEvent.click(screen.getByRole("button", { name: /back/i }));
    expect(await screen.findByRole("heading", { name: "Choose a patient" })).toBeTruthy();
  });

  it("End during a running turn stops the stream and still reaches the end screen", async () => {
    const signals: AbortSignal[] = [];
    const api = fakeApi({
      streamTurn: vi.fn(async (_id, req, onEvent, signal) => {
        signals.push(signal);
        if (req.kind === "open") return replay(FIXTURE_TEXT_OPEN_TURN, onEvent, signal);
        onEvent({ type: "patient_delta", text: "Now " });
        await new Promise<void>((resolve) => signal.addEventListener("abort", () => resolve()));
      }),
    });
    await renderApp(api);
    await userEvent.click(screen.getByRole("button", { name: /start interview/i }));
    await screen.findByText(OPENER);
    await ask("Do you smoke?");
    await screen.findByText("Now");
    await userEvent.click(screen.getByRole("button", { name: "End Session" }));
    expect(await screen.findByRole("heading", { name: "Session ended" })).toBeTruthy();
    expect(signals[1]?.aborted).toBe(true);
  });

  it("End while the session is being created ends that session on the server once it exists", async () => {
    let created: ((value: { mode: "text"; sessionId: string }) => void) | undefined;
    const api = fakeApi({
      createSession: vi.fn(() => new Promise<{ mode: "text"; sessionId: string }>((resolve) => (created = resolve))),
    });
    await renderApp(api);
    await userEvent.click(screen.getByRole("button", { name: /start interview/i }));
    await userEvent.click(screen.getByRole("button", { name: "End Session" }));
    expect(await screen.findByRole("heading", { name: "Session ended" })).toBeTruthy();
    expect(api.endSession).not.toHaveBeenCalled();
    await act(async () => created?.({ mode: "text", sessionId: "fixture-session" }));
    expect(api.endSession).toHaveBeenCalledWith("fixture-session");
    expect(api.streamTurn).not.toHaveBeenCalled();
  });

  it("Back and Retry after a broken stream end the old session on the server", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const api = fakeApi({
      streamTurn: vi.fn(async (_id, req, onEvent, signal) => {
        if (req.kind === "open") return replay(FIXTURE_TEXT_OPEN_TURN, onEvent, signal);
        throw new ApiRequestError(500, "internal", "internal");
      }),
    });
    await renderApp(api);
    await userEvent.click(screen.getByRole("button", { name: /start interview/i }));
    await screen.findByText(OPENER);
    await ask("Do you smoke?");
    await screen.findByRole("alert");
    await userEvent.click(screen.getByRole("button", { name: /retry/i }));
    await screen.findByText(OPENER);
    expect(api.endSession).toHaveBeenCalledTimes(1);
    expect(api.createSession).toHaveBeenCalledTimes(2);

    await ask("Do you smoke?");
    await screen.findByRole("alert");
    await userEvent.click(screen.getByRole("button", { name: /back/i }));
    expect(await screen.findByRole("heading", { name: "Choose a patient" })).toBeTruthy();
    expect(api.endSession).toHaveBeenCalledTimes(2);
    expect(api.endSession).toHaveBeenLastCalledWith("fixture-session");
    expect(warn).not.toHaveBeenCalled();
    warn.mockRestore();
  });

  it("Back after the server ended the session does not end it again", async () => {
    const api = fakeApi({
      streamTurn: vi.fn(async (_id, req, onEvent, signal) => {
        if (req.kind === "open") return replay(FIXTURE_TEXT_OPEN_TURN, onEvent, signal);
        throw new ApiRequestError(409, "session_ended", "session_ended");
      }),
    });
    await renderApp(api);
    await userEvent.click(screen.getByRole("button", { name: /start interview/i }));
    await screen.findByText(OPENER);
    await ask("Do you smoke?");
    await screen.findByRole("heading", { name: "Session ended" });
    await userEvent.click(screen.getByRole("button", { name: /new session/i }));
    await screen.findByRole("heading", { name: "Choose a patient" });
    expect(api.endSession).not.toHaveBeenCalled();
  });

  it("a session ended by the server (409 session_ended) shows the end screen", async () => {
    const api = fakeApi({
      streamTurn: vi.fn(async (_id, req, onEvent, signal) => {
        if (req.kind === "open") return replay(FIXTURE_TEXT_OPEN_TURN, onEvent, signal);
        throw new ApiRequestError(409, "session_ended", "session_ended");
      }),
    });
    await renderApp(api);
    await userEvent.click(screen.getByRole("button", { name: /start interview/i }));
    await screen.findByText(OPENER);
    await ask("Do you smoke?");
    expect(await screen.findByRole("heading", { name: "Session ended" })).toBeTruthy();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("mode default: without voice on the server the interview runs in text, with one hint line", async () => {
    const api = fakeApi();
    await renderApp(api);
    expect(screen.queryByRole("radio", { name: "Voice" })).toBeNull();
    expect(screen.getAllByText(/voice is not available/i)).toHaveLength(1);
    await userEvent.click(screen.getByRole("button", { name: /start interview/i }));
    expect(await screen.findByText(OPENER)).toBeTruthy();
    expect(vi.mocked(api.createSession).mock.calls[0]?.[0]).toMatchObject({ mode: "text" });
  });

  it("mode default: a voice-capable server preselects Voice; choosing Text runs a text interview", async () => {
    const api = fakeApi({}, { ...HEALTH, voice: true });
    await renderApp(api);
    expect((screen.getByRole("radio", { name: "Voice" }) as HTMLInputElement).checked).toBe(true);
    await userEvent.click(screen.getByRole("radio", { name: "Text" }));
    expect((screen.getByRole("radio", { name: "Text" }) as HTMLInputElement).checked).toBe(true);
    await userEvent.click(screen.getByRole("button", { name: /start interview/i }));
    expect(await screen.findByText(OPENER)).toBeTruthy();
    expect(vi.mocked(api.createSession).mock.calls[0]?.[0]).toMatchObject({ mode: "text" });
    // Text mode: the composer is the primary input and there is no call bar.
    expect(screen.queryByRole("button", { name: "Use text instead" })).toBeNull();
    const input = screen.getByRole("textbox", { name: "Message to the patient" }) as HTMLInputElement;
    expect(input.placeholder).toBe("Type your question …");
  });

  it("Retry keeps the mode: a failed text start retries in text on a voice-capable server", async () => {
    let calls = 0;
    const api = fakeApi(
      {
        createSession: vi.fn(async () => {
          calls += 1;
          if (calls === 1) throw new ApiRequestError(502, "Server not reachable (502)");
          return { mode: "text" as const, sessionId: "fixture-session" };
        }),
      },
      { ...HEALTH, voice: true },
    );
    await renderApp(api);
    await userEvent.click(screen.getByRole("radio", { name: "Text" }));
    await userEvent.click(screen.getByRole("button", { name: /start interview/i }));
    await screen.findByRole("alert");
    // A text error offers no text-mode way out.
    expect(screen.queryByRole("button", { name: "Continue in text mode" })).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: /retry/i }));
    expect(await screen.findByText(OPENER)).toBeTruthy();
    expect(vi.mocked(api.createSession).mock.calls.map((c) => c[0].mode)).toEqual(["text", "text"]);
  });

  it("Retry keeps the mode: a failed voice start retries in voice", async () => {
    const api = fakeApi(
      {
        createSession: vi.fn(async () => {
          throw new ApiRequestError(503, "voice_unavailable", "voice_unavailable");
        }),
      },
      { ...HEALTH, voice: true },
    );
    await renderApp(api);
    await userEvent.click(screen.getByRole("button", { name: /start interview/i }));
    expect((await screen.findByRole("alert")).textContent).toContain("Voice is not available.");
    await userEvent.click(screen.getByRole("button", { name: /retry/i }));
    await screen.findByRole("alert");
    expect(vi.mocked(api.createSession).mock.calls.map((c) => c[0].mode)).toEqual(["voice", "voice"]);
    expect(api.endSession).not.toHaveBeenCalled();
  });
  describe("diagnostic orders (#78)", () => {
  beforeEach(() => vi.stubGlobal("matchMedia", () => ({ matches: true }))); // reduced motion: no black screen in order tests
  afterEach(() => vi.unstubAllGlobals());
    it("order shows the result, keeps it after the next turn, and is allowed while a turn runs", async () => {
      let finish: (() => void) | undefined;
      const api = fakeApi({
        streamTurn: vi.fn(async (_id, req, onEvent, signal) => {
          if (req.kind === "open") return replay(FIXTURE_TEXT_OPEN_TURN, onEvent, signal);
          await new Promise<void>((resolve) => (finish = resolve));
          return replay(FIXTURE_TEXT_STUDENT_TURN, onEvent, signal);
        }),
      });
      await renderApp(api);
      await userEvent.click(screen.getByRole("button", { name: /start interview/i }));
      await screen.findByText(OPENER);
      expect(document.querySelectorAll(".orders__result")).toHaveLength(0);

      await userEvent.click(screen.getByRole("button", { name: "Order X-ray" }));
      await userEvent.click(screen.getByRole("button", { name: "Chest" }));
      const xray = await screen.findByRole("region", { name: "X-ray result" });
      expect(xray.textContent).toContain(FIXTURE_DIAGNOSTIC_RESULTS.xray.report!.findings);
      expect(api.order).toHaveBeenCalledWith("fixture-session", "xray", "chest");

      // A running turn does not block an order, and the order does not touch the turn.
      await ask("Do you smoke?");
      expect(sendButton().disabled).toBe(true);
      await userEvent.click(screen.getByRole("button", { name: "Order blood count" }));
      expect(await screen.findByRole("region", { name: "Fixture panel result" })).toBeTruthy();
      expect(sendButton().disabled).toBe(true);
      await act(async () => finish?.());
      await screen.findByText("Now and then.");
      expect(screen.getByRole("region", { name: "X-ray result" })).toBeTruthy();
      expect(screen.getByRole("region", { name: "Fixture panel result" })).toBeTruthy();
      expect(api.streamTurn).toHaveBeenCalledTimes(2);

      // The end screen does not show results; New session starts without them.
      await userEvent.click(screen.getByRole("button", { name: "End Session" }));
      await screen.findByRole("heading", { name: "Session ended" });
      expect(document.querySelectorAll(".orders__result")).toHaveLength(0);
      await userEvent.click(screen.getByRole("button", { name: /new session/i }));
      await userEvent.click(await screen.findByRole("button", { name: /start interview/i }));
      await screen.findByText(OPENER);
      expect(document.querySelectorAll(".orders__result")).toHaveLength(0);
    });

    it("a diagnostic_result in a turn without a menu click shows (#135: ordered by speech or chat)", async () => {
      const unsolicited: TextTurnEvent = {
        type: "state",
        event: { type: "diagnostic_result", result: FIXTURE_DIAGNOSTIC_RESULTS.ecg },
      };
      const api = fakeApi({
        streamTurn: vi.fn(async (_id, req, onEvent, signal) =>
          replay(req.kind === "open" ? [...FIXTURE_TEXT_OPEN_TURN, unsolicited] : FIXTURE_TEXT_STUDENT_TURN, onEvent, signal),
        ),
      });
      await renderApp(api);
      await userEvent.click(screen.getByRole("button", { name: /start interview/i }));
      await screen.findByText(OPENER);
      expect(await screen.findByRole("region", { name: "ECG result" })).toBeTruthy();
      expect(document.body.textContent).toContain(FIXTURE_DIAGNOSTIC_RESULTS.ecg.report!.findings);
    });

    it("an order failure shows a notice and the interview goes on", async () => {
      const api = fakeApi({
        order: vi.fn(async () => {
          throw new ApiRequestError(500, "internal", "internal");
        }),
      });
      await renderApp(api);
      await userEvent.click(screen.getByRole("button", { name: /start interview/i }));
      await screen.findByText(OPENER);
      await userEvent.click(screen.getByRole("button", { name: "Order ECG" }));
      expect((await screen.findByRole("status")).textContent).toBe("The order could not be sent. Please try again.");
      expect(screen.queryByRole("alert")).toBeNull();
      expect(document.querySelectorAll(".orders__result")).toHaveLength(0);
      await ask("Do you smoke?");
      expect(await screen.findByText("Now and then.")).toBeTruthy();
    });

    it("a 409 session_ended answer to an order ends the encounter like a turn would", async () => {
      const api = fakeApi({
        order: vi.fn(async () => {
          throw new ApiRequestError(409, "session_ended", "session_ended");
        }),
      });
      await renderApp(api);
      await userEvent.click(screen.getByRole("button", { name: /start interview/i }));
      await screen.findByText(OPENER);
      await userEvent.click(screen.getByRole("button", { name: "Order ECG" }));
      await screen.findByRole("heading", { name: "Session ended" });
      expect(screen.queryByText("The order could not be sent. Please try again.")).toBeNull();
    });

    it("ordering the same method twice while the first is pending shows one section and no notice", async () => {
      const pending: Array<{ resolve(): void; reject(): void }> = [];
      const api = fakeApi({
        order: vi.fn(
          (_id: string, method: DiagnosticMethod) =>
            new Promise<DiagnosticResult>((resolve, reject) =>
              pending.push({
                resolve: () => resolve(FIXTURE_DIAGNOSTIC_RESULTS[method]),
                reject: () => reject(new ApiRequestError(500, "internal", "internal")),
              }),
            ),
        ),
      });
      await renderApp(api);
      await userEvent.click(screen.getByRole("button", { name: /start interview/i }));
      await screen.findByText(OPENER);
      await userEvent.click(screen.getByRole("button", { name: "Order X-ray" }));
      await userEvent.click(screen.getByRole("button", { name: "Chest" }));
      await userEvent.click(screen.getByRole("button", { name: "Order X-ray" }));
      await userEvent.click(screen.getByRole("button", { name: "Chest" }));
      expect(api.order).toHaveBeenCalledTimes(2);
      expect(document.querySelectorAll(".orders__result")).toHaveLength(0);
      await act(async () => pending[0]!.resolve());
      await act(async () => pending[1]!.resolve());
      expect(screen.getAllByRole("region", { name: "X-ray result" })).toHaveLength(1);
      expect(screen.queryByRole("status")).toBeNull();

      // First fails, second answers: the result shows and the failure notice is gone.
      await userEvent.click(screen.getByRole("button", { name: "Order ECG" }));
      await userEvent.click(screen.getByRole("button", { name: "Order ECG" }));
      await act(async () => pending[2]!.reject());
      expect((await screen.findByRole("status")).textContent).toBe("The order could not be sent. Please try again.");
      await act(async () => pending[3]!.resolve());
      expect(screen.getAllByRole("region", { name: "ECG result" })).toHaveLength(1);
      expect(screen.queryByRole("status")).toBeNull();
    });

    it("a late answer to an order of an earlier encounter never shows in the next one", async () => {
      const pending: Array<(result: DiagnosticResult) => void> = [];
      const api = fakeApi({
        order: vi.fn(() => new Promise<DiagnosticResult>((resolve) => pending.push(resolve))),
      });
      await renderApp(api);
      await userEvent.click(screen.getByRole("button", { name: /start interview/i }));
      await screen.findByText(OPENER);
      await userEvent.click(screen.getByRole("button", { name: "Order X-ray" }));
      await userEvent.click(screen.getByRole("button", { name: "Chest" }));
      await userEvent.click(screen.getByRole("button", { name: "End Session" }));
      await userEvent.click(await screen.findByRole("button", { name: /new session/i }));
      await userEvent.click(await screen.findByRole("button", { name: /start interview/i }));
      await screen.findByText(OPENER);
      await userEvent.click(screen.getByRole("button", { name: "Order X-ray" }));
      await userEvent.click(screen.getByRole("button", { name: "Chest" }));
      expect(pending).toHaveLength(2);

      const old: DiagnosticResult = { method: "xray", available: true, report: { findings: "Old encounter findings." } };
      await act(async () => pending[0]!(old));
      expect(document.querySelectorAll(".orders__result")).toHaveLength(0);
      expect(document.body.textContent).not.toContain("Old encounter findings.");
      await act(async () => pending[1]!(FIXTURE_DIAGNOSTIC_RESULTS.xray));
      const xray = screen.getByRole("region", { name: "X-ray result" });
      expect(xray.textContent).toContain(FIXTURE_DIAGNOSTIC_RESULTS.xray.report!.findings);
    });
  });
});
