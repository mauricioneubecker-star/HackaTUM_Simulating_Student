// @vitest-environment jsdom-web
/**
 * App in voice mode (plan S1.7b) under StrictMode: a fake ApiClient and the scripted fake room
 * driven through the REAL LiveKit transport (createLiveKitTransport), fake timers for the join
 * timeout and the agent-left grace. No network, no real room. Student mode shows no tutor data.
 */
import { StrictMode } from "react";
import { act, cleanup, fireEvent, render, renderHook, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { CreateSessionResponse, DiagnosticMethod, HealthResponse, TextTurnEvent } from "@vip/shared";
import {
  FIXTURE_CASES,
  FIXTURE_DIAGNOSTIC_EVENT,
  FIXTURE_DIAGNOSTIC_RESULTS,
  FIXTURE_TEXT_OPEN_TURN,
  FIXTURE_VOICE_TURN,
} from "@vip/shared/testing";
import { App } from "../src/App.js";
import { ApiRequestError, type ApiClient } from "../src/api/client.js";
import { useSessionController } from "../src/state/useSessionController.js";
import { createLiveKitTransport } from "../src/voice/livekitTransport.js";
import { createFakeRoom, type FakeRoom } from "./support/fakeRoom.js";

const HEALTH_VOICE: HealthResponse = { ok: true, engine: "fake", voice: true, debugAllowed: false };
const AGENT = "agent-AJ_1";
const STUDENT = "student-1";
const TRANSCRIPTION = "lk.transcription";
const STATE = "vip.state";
const OPENER = "Morning. Probably nothing, but my wife made me come.";
const VOICE_CREATED: CreateSessionResponse = {
  mode: "voice",
  sessionId: "voice-session-1",
  livekitUrl: "ws://localhost:7880",
  token: "tok-1",
  roomName: "room-1",
};

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  localStorage.clear();
});

/**
 * Let promises, stream reads and React updates run (timers stay where they are).
 * @returns Resolves once settled.
 */
async function settle(): Promise<void> {
  await act(async () => {
    for (let i = 0; i < 20; i++) await vi.advanceTimersByTimeAsync(0);
  });
}

/**
 * Advance the fake clock and settle.
 * @param ms Milliseconds.
 * @returns Resolves once settled.
 */
async function advance(ms: number): Promise<void> {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
  await settle();
}

/**
 * Run a room action (join, stream, …) inside act and settle.
 * @param fn The action.
 * @returns Resolves once settled.
 */
async function room(fn: () => unknown): Promise<void> {
  await act(async () => {
    await fn();
  });
  await settle();
}

/**
 * Click an element inside act.
 * @param el The element.
 * @returns Resolves once settled.
 */
async function click(el: HTMLElement): Promise<void> {
  act(() => {
    fireEvent.click(el);
  });
  await settle();
}

/**
 * Deliver text-turn events one per microtask.
 * @param events Events.
 * @param onEvent Receiver.
 * @param signal Stops delivery.
 * @returns Resolves after the last event.
 */
async function replay(events: TextTurnEvent[], onEvent: (e: TextTurnEvent) => void, signal: AbortSignal) {
  for (const event of events) {
    await Promise.resolve();
    if (signal.aborted) return;
    onEvent(event);
  }
}

/**
 * Render the app with a fake API and fake rooms behind the real transport, and wait for the picker.
 * @param overrides Replacements for single API calls.
 * @param health Health response.
 * @returns The API, the fake rooms (one per voice session) and the transport factory.
 */
async function setup(overrides: Partial<ApiClient> = {}, health: HealthResponse = HEALTH_VOICE) {
  const fakes: FakeRoom[] = [];
  const createVoiceTransport = vi.fn(() => {
    const fake = createFakeRoom(STUDENT);
    fakes.push(fake);
    return createLiveKitTransport({ createRoom: () => fake.room, warn: vi.fn() });
  });
  const api = fakeApi(overrides, health);
  const view = render(
    <StrictMode>
      <App api={api} voice={{ createVoiceTransport }} />
    </StrictMode>,
  );
  await settle();
  expect(screen.getByRole("radio", { name: /Frank Miller/ })).toBeTruthy();
  return { api, fakes, createVoiceTransport, view };
}

/**
 * A fake ApiClient: voice sessions get VOICE_CREATED, text sessions replay the fixture opener.
 * @param overrides Replacements for single API calls.
 * @param health Health response.
 * @returns The client.
 */
function fakeApi(overrides: Partial<ApiClient> = {}, health: HealthResponse = HEALTH_VOICE): ApiClient {
  return {
    getHealth: vi.fn(async () => health),
    getCases: vi.fn(async (signal?: AbortSignal) => {
      await Promise.resolve();
      signal?.throwIfAborted();
      return FIXTURE_CASES;
    }),
    createSession: vi.fn(async (req) =>
      req.mode === "voice" ? VOICE_CREATED : { mode: "text" as const, sessionId: "text-session-1" },
    ),
    streamTurn: vi.fn(async (_id, _req, onEvent, signal) => replay(FIXTURE_TEXT_OPEN_TURN, onEvent, signal)),
    endSession: vi.fn(async () => {}),
    setSessionDebug: vi.fn(async (_id: string, debug: boolean) => ({ debug })),
    getScore: vi.fn(async () => ({ pending: true as const })),
    order: vi.fn(async (_id: string, method: DiagnosticMethod) => FIXTURE_DIAGNOSTIC_RESULTS[method]),
    ...overrides,
  };
}

/**
 * Make the fake room's disconnect wait until released (a slow `room.disconnect()`).
 * @param fake The fake room.
 * @returns Releases the disconnect.
 */
function holdDisconnect(fake: FakeRoom): () => void {
  const original = fake.room.disconnect.bind(fake.room);
  let release: () => void = () => undefined;
  const held = new Promise<void>((resolve) => (release = resolve));
  fake.room.disconnect = async () => {
    await held;
    await original();
  };
  return () => release();
}

/**
 * The session modes the app asked the server for, in order.
 * @param api The fake API.
 * @returns The modes.
 */
function createdModes(api: ApiClient): string[] {
  return vi.mocked(api.createSession).mock.calls.map(([req]) => req.mode ?? "text");
}

/**
 * The call bar's state pill (the call bar is the only `[data-activity]` element).
 * @returns The pill.
 */
function callState(): HTMLElement {
  const el = document.querySelector<HTMLElement>(".call-state[data-activity]");
  if (!el) throw new Error("no call state pill");
  return el;
}

/**
 * Start the interview with the persona shown first (Frank Miller) or the given one.
 * @param persona Persona radio name.
 * @returns Resolves once settled.
 */
async function startInterview(persona: RegExp = /Frank Miller/): Promise<void> {
  await click(screen.getByRole("radio", { name: persona }));
  await click(screen.getByRole("button", { name: /start interview/i }));
}

/**
 * Start, connect and let the agent join in the listening state.
 * @param fake Getter for the session's fake room.
 * @returns Resolves once the call runs.
 */
async function joinCall(fake: () => FakeRoom): Promise<void> {
  await startInterview();
  await room(() => fake().join(AGENT, { "lk.agent.state": "listening" }));
}

/**
 * Student mode must not show tutor data.
 * @returns Nothing.
 */
function expectNoTutorData(): void {
  expect(document.querySelector("pre")).toBeNull();
  expect(document.body.textContent).not.toContain("F-smoking");
  expect(document.body.textContent).not.toContain("because");
  expect(document.body.textContent).not.toContain("angina-stable-001");
  expect(document.body.textContent).not.toContain("stoic_minimiser");
}

describe("App (voice)", () => {
  it("?look=call switches the voice encounter to the full-screen call look; classic is the default", async () => {
    window.history.replaceState(null, "", "/?look=call");
    try {
      const { fakes } = await setup();
      await joinCall(() => fakes[0]!);
      expect(screen.getByRole("navigation", { name: "Call controls" })).toBeTruthy();
      expect(document.querySelector(".call-bar")).toBeNull();
      expect(localStorage.getItem("vip.look")).toBe("call");
    } finally {
      window.history.replaceState(null, "", "/");
    }
  });

  it("without the flag the classic layout shows (no call look)", async () => {
    const { fakes } = await setup();
    await joinCall(() => fakes[0]!);
    expect(document.querySelector(".call-bar")).not.toBeNull();
    expect(screen.queryByRole("navigation", { name: "Call controls" })).toBeNull();
  });

  it("runs a call: audio unlocked in the click → joining → agent state pills → live subtitles → End", async () => {
    let created: ((r: CreateSessionResponse) => void) | undefined;
    const { api, fakes, createVoiceTransport } = await setup({
      createSession: vi.fn(() => new Promise<CreateSessionResponse>((resolve) => (created = resolve))),
    });
    expect((screen.getByRole("radio", { name: "Voice" }) as HTMLInputElement).checked).toBe(true);
    await startInterview();

    // Transport and audio unlock happened inside the click, before the session request answered.
    expect(createVoiceTransport).toHaveBeenCalledTimes(1);
    expect(fakes[0]!.audioStarts).toBe(1);
    expect(api.createSession).toHaveBeenCalledWith({
      caseId: "angina-stable-001",
      personaId: "P-downplayer",
      mode: "voice",
      debug: false,
    });
    expect(callState().textContent).toBe("Patient is joining…");
    expect(screen.getByText("Connecting …")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Mic starting…" })).toBeTruthy();

    await act(async () => created?.(VOICE_CREATED));
    await settle();
    const fake = fakes[0]!;
    expect(fake.connects).toEqual([{ url: VOICE_CREATED.livekitUrl, token: VOICE_CREATED.token }]);
    expect(fake.micEnabled).toBe(true);
    expect(screen.getByRole("button", { name: "Mic on" })).toBeTruthy();
    expect(callState().textContent).toBe("Patient is joining…");

    await room(() => fake.join(AGENT, { "lk.agent.state": "initializing" }));
    expect(screen.getByText("Connecting …")).toBeTruthy();
    expect(callState().textContent).toBe("Patient is joining…");

    const labels: string[] = [];
    for (const s of ["listening", "thinking", "speaking"] as const) {
      await room(() => fake.setAttrs(AGENT, { "lk.agent.state": s }));
      expect(callState().getAttribute("data-activity")).toBe(s);
      labels.push(callState().textContent ?? "");
    }
    expect(new Set(labels).size).toBe(3);
    expect(screen.getByText("In progress · History-taking")).toBeTruthy();
    // The face talks while the agent speaks.
    expect(document.querySelector(".patient-view")?.getAttribute("data-speaking")).toBe("true");
    await room(() => fake.setAttrs(AGENT, { "lk.agent.state": "listening" }));
    expect(document.querySelector(".patient-view")?.getAttribute("data-speaking")).toBe("false");

    // The conversation is folded away in voice mode (call focus); the student opens it.
    expect(screen.queryByRole("list", { name: "Conversation" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Show conversation" }));
    // Subtitles: a student interim is replaced in place by its final.
    await room(() => fake.stream(TRANSCRIPTION, STUDENT, ["Do you"], { "lk.segment_id": "SG_1", "lk.transcription_final": "false" }));
    const conversation = screen.getByRole("list", { name: "Conversation" });
    expect(within(conversation).getByText("Do you")).toBeTruthy();
    await room(() =>
      fake.stream(TRANSCRIPTION, STUDENT, ["Do you smoke?"], { "lk.segment_id": "SG_1", "lk.transcription_final": "true" }),
    );
    expect(within(conversation).queryByText("Do you")).toBeNull();
    expect(within(conversation).getByText("Do you smoke?")).toBeTruthy();

    // A patient delta stream grows one line.
    await room(() => fake.setAttrs(AGENT, { "lk.agent.state": "thinking" }));
    await room(() => fake.stream(TRANSCRIPTION, AGENT, ["Now ", "and then."], { "lk.segment_id": "SG_p1" }));
    expect(within(conversation).getByText("Now and then.")).toBeTruthy();
    expect(conversation.querySelectorAll(".bubble--patient")).toHaveLength(1);
    expect(conversation.querySelectorAll(".bubble--student")).toHaveLength(1);

    // vip.state: emotion reaches the face; turn_debug is dropped in student mode.
    for (const event of FIXTURE_VOICE_TURN.slice(0, 2)) {
      await room(() => fake.stream(STATE, AGENT, [JSON.stringify(event)]));
    }
    expect(document.querySelector("[data-emotion]")?.getAttribute("data-emotion")).toBe("concerned");
    expectNoTutorData();
    expect(document.body.textContent).not.toContain("Voice pipeline");

    const input = screen.getByRole("textbox", { name: "Message to the patient" }) as HTMLInputElement;
    expect(input.placeholder).toBe("Type instead…");
    expect(input.disabled).toBe(false);

    await click(screen.getByRole("button", { name: "End Session" }));
    expect(fake.sent.at(-1)).toEqual({ topic: "vip.control", text: JSON.stringify({ type: "end_session" }) });
    expect(screen.getByText("Ending …")).toBeTruthy();
    await room(() => fake.stream(STATE, AGENT, [JSON.stringify({ type: "session_ended", reason: "user" })]));
    expect(fake.disconnects).toBeGreaterThanOrEqual(1);
    expect(screen.getByRole("heading", { name: "Session ended" })).toBeTruthy();
    const ended = screen.getByRole("list", { name: "Conversation" });
    expect(within(ended).getByText("Do you smoke?")).toBeTruthy();
    expect(within(ended).getByText("Now and then.")).toBeTruthy();
    expect(api.endSession).not.toHaveBeenCalled();
  });

  it("no patient within 15 s → error → Continue in text mode → a text session for the same persona", async () => {
    const { api, fakes } = await setup();
    await startInterview(/Linda Hoffmann/);
    expect(fakes[0]!.connects).toHaveLength(1);
    await advance(14_900);
    expect(screen.queryByRole("alert")).toBeNull();
    await advance(200);
    expect(screen.getByRole("alert").textContent).toContain("The patient did not join.");
    expect(fakes[0]!.disconnects).toBeGreaterThanOrEqual(1);

    await click(screen.getByRole("button", { name: "Continue in text mode" }));
    expect(vi.mocked(api.createSession).mock.calls.at(-1)?.[0]).toEqual({
      caseId: "angina-stable-001",
      personaId: "P-worrier",
      mode: "text",
      debug: false,
    });
    expect(screen.getByText(OPENER)).toBeTruthy();
    expect(document.querySelector(".call-bar")).toBeNull();
    expect(api.endSession).not.toHaveBeenCalledWith(VOICE_CREATED.sessionId);
  });

  it("503 voice_unavailable → 'Voice is not available.' with the text-mode way out", async () => {
    let calls = 0;
    const { api } = await setup({
      createSession: vi.fn(async (req) => {
        calls += 1;
        if (req.mode === "voice") throw new ApiRequestError(503, "voice_unavailable", "voice_unavailable");
        return { mode: "text" as const, sessionId: `text-${calls}` };
      }),
    });
    await startInterview();
    expect(screen.getByRole("alert").textContent).toContain("Voice is not available.");
    expect(screen.getByRole("button", { name: /retry/i })).toBeTruthy();
    await click(screen.getByRole("button", { name: "Continue in text mode" }));
    expect(vi.mocked(api.createSession).mock.calls.at(-1)?.[0]).toMatchObject({ mode: "text", personaId: "P-downplayer" });
    expect(screen.getByText(OPENER)).toBeTruthy();
  });

  it("a failed connect → 'Voice is not available.'; Retry stays in voice", async () => {
    const { api, fakes, createVoiceTransport } = await setup();
    const realFactory = createVoiceTransport.getMockImplementation()!;
    createVoiceTransport.mockImplementationOnce(() => {
      const transport = realFactory();
      fakes.at(-1)!.failConnect = new Error("could not establish signal connection");
      return transport;
    });
    await startInterview();
    expect(screen.getByRole("alert").textContent).toContain("Voice is not available.");
    await click(screen.getByRole("button", { name: /retry/i }));
    expect(vi.mocked(api.createSession).mock.calls.at(-1)?.[0]).toMatchObject({ mode: "voice" });
    expect(createVoiceTransport).toHaveBeenCalledTimes(2);
    expect(callState().textContent).toBe("Patient is joining…");
  });

  it("a refused microphone shows the hint in the call bar and the session keeps running", async () => {
    const { fakes, createVoiceTransport } = await setup();
    const realFactory = createVoiceTransport.getMockImplementation()!;
    createVoiceTransport.mockImplementationOnce(() => {
      const transport = realFactory();
      fakes.at(-1)!.failMic = new Error("Permission denied");
      return transport;
    });
    await joinCall(() => fakes[0]!);
    expect(screen.getByRole("button", { name: "Mic blocked" })).toBeTruthy();
    expect(screen.getByText(/allow it in the browser/i)).toBeTruthy();
    expect(screen.queryByRole("alert")).toBeNull();
    await room(() => fakes[0]!.stream(TRANSCRIPTION, AGENT, ["Hello there."], { "lk.segment_id": "SG_p0" }));
    expect(screen.getByText("Hello there.")).toBeTruthy();
    expect(callState().getAttribute("data-activity")).toBe("listening");

    // Still refused: stays blocked. Allowed in the browser: the mic button turns it on.
    await click(screen.getByRole("button", { name: "Mic blocked" }));
    expect(screen.getByRole("button", { name: "Mic blocked" })).toBeTruthy();
    delete fakes[0]!.failMic;
    await click(screen.getByRole("button", { name: "Mic blocked" }));
    expect(fakes[0]!.micEnabled).toBe(true);
    expect(screen.getByRole("button", { name: "Mic on" })).toBeTruthy();
    expect(screen.queryByText(/allow it in the browser/i)).toBeNull();
  });

  it("the mic toggle mutes and unmutes", async () => {
    const { fakes } = await setup();
    await joinCall(() => fakes[0]!);
    await click(screen.getByRole("button", { name: "Mic on" }));
    expect(fakes[0]!.micEnabled).toBe(false);
    expect(screen.getByRole("button", { name: "Mic off" })).toBeTruthy();
    await click(screen.getByRole("button", { name: "Mic off" }));
    expect(fakes[0]!.micEnabled).toBe(true);
  });

  it("#93: the avatar's video replaces the SVG face while the avatar is in the room", async () => {
    const { fakes } = await setup();
    await joinCall(() => fakes[0]!);
    expect(document.querySelector(".patient-view:not(.patient-view--avatar)")).toBeTruthy();
    const track = { attach: vi.fn((el: HTMLMediaElement) => el), detach: vi.fn((el: HTMLMediaElement) => el) };
    await room(() => {
      fakes[0]!.join("anam-avatar-agent", { "lk.publish_on_behalf": AGENT });
      fakes[0]!.setVideoTrack("anam-avatar-agent", track);
    });
    const video = document.querySelector("video.patient-view__avatar");
    expect(video).toBeTruthy();
    expect(document.querySelector(".patient-view:not(.patient-view--avatar)")).toBeNull();
    expect(track.attach).toHaveBeenCalledWith(video);
    await room(() => fakes[0]!.leave("anam-avatar-agent"));
    expect(document.querySelector("video.patient-view__avatar")).toBeNull();
    expect(document.querySelector(".patient-view:not(.patient-view--avatar)")).toBeTruthy();
  });

  it("the agent leaving → 'The patient left the call.' after the 1.5 s grace", async () => {
    const { api, fakes } = await setup();
    await joinCall(() => fakes[0]!);
    await room(() => fakes[0]!.leave(AGENT));
    await advance(1_400);
    expect(screen.queryByRole("alert")).toBeNull();
    await advance(200);
    expect(screen.getByRole("alert").textContent).toContain("The patient left the call.");
    expect(screen.getByRole("button", { name: "Continue in text mode" })).toBeTruthy();
    expect(fakes[0]!.disconnects).toBeGreaterThanOrEqual(1);
    await click(screen.getByRole("button", { name: /back/i }));
    expect(screen.getByRole("heading", { name: "Choose a patient" })).toBeTruthy();
    expect(api.endSession).not.toHaveBeenCalled();
  });

  it("a session_ended that arrives within the grace shows the end screen instead", async () => {
    const { fakes } = await setup();
    await joinCall(() => fakes[0]!);
    await room(() => fakes[0]!.leave(AGENT));
    await room(() => fakes[0]!.stream(STATE, AGENT, [JSON.stringify({ type: "session_ended", reason: "end_trigger" })]));
    expect(screen.getByRole("heading", { name: "Session ended" })).toBeTruthy();
    await advance(2_000);
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("a session_ended before the agent leaves ends the call once the agent is gone", async () => {
    const { fakes } = await setup();
    await joinCall(() => fakes[0]!);
    await room(() => fakes[0]!.setAttrs(AGENT, { "lk.agent.state": "speaking" }));
    await room(() => fakes[0]!.stream(STATE, AGENT, [JSON.stringify({ type: "session_ended", reason: "end_trigger" })]));
    expect(screen.getByRole("heading", { name: "Patient Interview" })).toBeTruthy();
    await room(() => fakes[0]!.leave(AGENT));
    expect(screen.getByRole("heading", { name: "Session ended" })).toBeTruthy();
    expect(fakes[0]!.disconnects).toBeGreaterThanOrEqual(1);
  });

  it("a lost connection → 'The voice connection was lost.' with the text-mode way out", async () => {
    const { fakes } = await setup();
    await joinCall(() => fakes[0]!);
    await room(() => fakes[0]!.drop());
    expect(screen.getByRole("alert").textContent).toContain("The voice connection was lost.");
    expect(screen.getByRole("button", { name: "Continue in text mode" })).toBeTruthy();
  });

  it("'Use text instead' leaves the call and starts a text session for the same persona", async () => {
    const { api, fakes } = await setup();
    await joinCall(() => fakes[0]!);
    await click(screen.getByRole("button", { name: "Use text instead" }));
    expect(fakes[0]!.disconnects).toBeGreaterThanOrEqual(1);
    expect(vi.mocked(api.createSession).mock.calls.at(-1)?.[0]).toMatchObject({ mode: "text", personaId: "P-downplayer" });
    expect(screen.getByText(OPENER)).toBeTruthy();
    expect(document.querySelector(".call-bar")).toBeNull();
    expect(api.endSession).not.toHaveBeenCalled();
  });

  it("while the call ends (slow disconnect) the call bar is disabled and no text session starts", async () => {
    const { api, fakes, createVoiceTransport } = await setup();
    const realFactory = createVoiceTransport.getMockImplementation()!;
    let release: () => void = () => undefined;
    createVoiceTransport.mockImplementationOnce(() => {
      const transport = realFactory();
      release = holdDisconnect(fakes.at(-1)!);
      return transport;
    });
    await joinCall(() => fakes[0]!);
    await click(screen.getByRole("button", { name: "End Session" }));
    await advance(3_000); // no session_ended from the fake agent: End leaves after endWaitMs
    expect(screen.getByText("Ending …")).toBeTruthy();
    const useText = screen.getByRole("button", { name: "Use text instead" }) as HTMLButtonElement;
    expect(useText.disabled).toBe(true);
    expect((screen.getByRole("button", { name: "Mic on" }) as HTMLButtonElement).disabled).toBe(true);
    await click(useText);
    await room(() => release());
    expect(screen.getByRole("heading", { name: "Session ended" })).toBeTruthy();
    expect(createdModes(api)).toEqual(["voice"]);
  });

  it("a non-recoverable vip.state error stops the call with the text-mode way out", async () => {
    const { fakes } = await setup();
    await joinCall(() => fakes[0]!);
    await room(() =>
      fakes[0]!.stream(STATE, AGENT, [JSON.stringify({ type: "error", message: "The patient engine stopped.", recoverable: false })]),
    );
    expect(screen.getByRole("alert").textContent).toContain("The patient engine stopped.");
    expect(screen.getByRole("button", { name: "Continue in text mode" })).toBeTruthy();
    expect(fakes[0]!.disconnects).toBeGreaterThanOrEqual(1);
  });

  it("unmounting the app leaves the call", async () => {
    const { fakes, view } = await setup();
    await joinCall(() => fakes[0]!);
    view.unmount();
    await settle();
    expect(fakes[0]!.disconnects).toBeGreaterThanOrEqual(1);
  });

  it("tutor view asks for the chosen pipeline", async () => {
    const { api } = await setup({}, { ...HEALTH_VOICE, debugAllowed: true });
    await click(screen.getByRole("checkbox", { name: /tutor view/i }));
    const select = screen.getByRole("combobox", { name: "Voice pipeline" }) as HTMLSelectElement;
    act(() => {
      fireEvent.change(select, { target: { value: "realtime" } });
    });
    await startInterview();
    expect(api.createSession).toHaveBeenCalledWith(expect.objectContaining({ mode: "voice", debug: true, pipeline: "realtime" }));
    // A/B runs are labelled in the tutor view (brief §5).
    expect(screen.getByText("Voice pipeline: Realtime")).toBeTruthy();
  });

  it("tutor view labels a call without a chosen pipeline as the server default", async () => {
    await setup({}, { ...HEALTH_VOICE, debugAllowed: true });
    await click(screen.getByRole("checkbox", { name: /tutor view/i }));
    await startInterview();
    expect(screen.getByText("Voice pipeline: Server default")).toBeTruthy();
  });
});

describe("S1.8 end flows and typed input", () => {
  it("typed text goes on lk.chat, shows in the transcript and is allowed while the patient speaks", async () => {
    const { fakes } = await setup();
    await joinCall(() => fakes[0]!);
    await room(() => fakes[0]!.setAttrs(AGENT, { "lk.agent.state": "speaking" }));
    const input = screen.getByRole("textbox", { name: "Message to the patient" }) as HTMLInputElement;
    expect(input.disabled).toBe(false);
    act(() => {
      fireEvent.change(input, { target: { value: "Any allergies?" } });
    });
    await click(screen.getByRole("button", { name: "Send" }));
    expect(fakes[0]!.sent).toContainEqual({ topic: "lk.chat", text: "Any allergies?" });
    expect(screen.getByText("Any allergies?")).toBeTruthy();
    expect(input.value).toBe("");
  });

  it("End click without session_ended leaves after endWaitMs and shows the end screen", async () => {
    const { fakes } = await setup();
    await joinCall(() => fakes[0]!);
    await click(screen.getByRole("button", { name: "End Session" }));
    expect(screen.getByText("Ending …")).toBeTruthy();
    await advance(2_900);
    expect(screen.queryByRole("heading", { name: "Session ended" })).toBeNull();
    await advance(200);
    expect(screen.getByRole("heading", { name: "Session ended" })).toBeTruthy();
    expect(fakes[0]!.disconnects).toBeGreaterThanOrEqual(1);
  });

  it("an end-trigger session_ended waits for the exit line to finish speaking", async () => {
    const { fakes } = await setup();
    await joinCall(() => fakes[0]!);
    await room(() => fakes[0]!.setAttrs(AGENT, { "lk.agent.state": "speaking" }));
    await room(() => fakes[0]!.stream(STATE, AGENT, [JSON.stringify({ type: "session_ended", reason: "end_trigger" })]));
    expect(screen.queryByRole("heading", { name: "Session ended" })).toBeNull();
    await room(() => fakes[0]!.setAttrs(AGENT, { "lk.agent.state": "listening" }));
    expect(screen.getByRole("heading", { name: "Session ended" })).toBeTruthy();
  });

  it("an end-trigger session_ended while the patient is not speaking ends at once; drain is capped at 10 s", async () => {
    const { fakes } = await setup();
    await joinCall(() => fakes[0]!);
    await room(() => fakes[0]!.stream(STATE, AGENT, [JSON.stringify({ type: "session_ended", reason: "end_trigger" })]));
    expect(screen.getByRole("heading", { name: "Session ended" })).toBeTruthy();
  });

  it("drain cap: a patient that never stops speaking cannot hold the end screen back", async () => {
    const { fakes } = await setup();
    await joinCall(() => fakes[0]!);
    await room(() => fakes[0]!.setAttrs(AGENT, { "lk.agent.state": "speaking" }));
    await room(() => fakes[0]!.stream(STATE, AGENT, [JSON.stringify({ type: "session_ended", reason: "end_trigger" })]));
    await advance(10_100);
    expect(screen.getByRole("heading", { name: "Session ended" })).toBeTruthy();
  });

  it("student mode: the end flow never shows tutor data", async () => {
    const { fakes } = await setup();
    await joinCall(() => fakes[0]!);
    await click(screen.getByRole("button", { name: "End Session" }));
    await room(() => fakes[0]!.stream(STATE, AGENT, [JSON.stringify({ type: "session_ended", reason: "user" })]));
    expectNoTutorData();
    expect(document.querySelector(".latency")).toBeNull();
  });
});

describe("diagnostic orders in a call (#78)", () => {
  beforeEach(() => vi.stubGlobal("matchMedia", () => ({ matches: true }))); // reduced motion: no black screen in order tests
  afterEach(() => vi.unstubAllGlobals());
  it("a result the agent sends for a spoken order shows without a menu click (#135)", async () => {
    const { fakes } = await setup();
    await joinCall(() => fakes[0]!);
    await room(() => fakes[0]!.stream(STATE, AGENT, [JSON.stringify(FIXTURE_DIAGNOSTIC_EVENT)]));
    const xray = screen.getByRole("region", { name: "X-ray result" });
    expect(xray.textContent).toContain(FIXTURE_DIAGNOSTIC_RESULTS.xray.report!.findings);
  });

  it("order sends vip.control {type:order,method,region}; the published diagnostic_result shows", async () => {
    const { api, fakes } = await setup();
    await joinCall(() => fakes[0]!);
    await room(() => fakes[0]!.setAttrs(AGENT, { "lk.agent.state": "speaking" }));

    // Allowed while the patient speaks.
    const button = screen.getByRole("button", { name: "Order X-ray" }) as HTMLButtonElement;
    expect(button.disabled).toBe(false);
    await click(button);
    await click(screen.getByRole("button", { name: "Chest" }));
    expect(fakes[0]!.sent).toContainEqual({ topic: "vip.control", text: JSON.stringify({ type: "order", method: "xray", region: "chest" }) });
    expect(api.order).not.toHaveBeenCalled();
    expect(document.querySelectorAll(".orders__result")).toHaveLength(0);
    await room(() => fakes[0]!.stream(STATE, AGENT, [JSON.stringify(FIXTURE_DIAGNOSTIC_EVENT)]));
    const xray = screen.getByRole("region", { name: "X-ray result" });
    expect(xray.textContent).toContain(FIXTURE_DIAGNOSTIC_RESULTS.xray.report!.findings);
    expect(screen.getByRole("heading", { name: "Patient Interview" })).toBeTruthy();
  });
});

describe("useSessionController (voice)", () => {
  it("no order is sent while the call ends", async () => {
    const api = fakeApi();
    const fakes: FakeRoom[] = [];
    const createVoiceTransport = () => {
      const fake = createFakeRoom(STUDENT);
      fakes.push(fake);
      holdDisconnect(fake);
      return createLiveKitTransport({ createRoom: () => fake.room, warn: vi.fn() });
    };
    const { result } = renderHook(() => useSessionController(api, { createVoiceTransport }));
    await settle();
    act(() => result.current.start("angina-stable-001", "P-downplayer", "voice"));
    await settle();
    await room(() => fakes[0]!.join(AGENT, { "lk.agent.state": "listening" }));
    expect(result.current.state.phase).toBe("active");
    act(() => result.current.end());
    await settle();
    let sent = true;
    act(() => {
      sent = result.current.order("labs");
    });
    await settle();
    expect(sent).toBe(false);
    expect(fakes[0]!.sent.filter((m) => m.text.includes('"order"'))).toEqual([]);
    expect(result.current.state.ordered).toEqual({});
  });

  it("switchToText while the call ends is ignored: no text session is created or left running", async () => {
    const api = fakeApi();
    const fakes: FakeRoom[] = [];
    let release: () => void = () => undefined;
    const createVoiceTransport = () => {
      const fake = createFakeRoom(STUDENT);
      fakes.push(fake);
      release = holdDisconnect(fake);
      return createLiveKitTransport({ createRoom: () => fake.room, warn: vi.fn() });
    };
    const { result } = renderHook(() => useSessionController(api, { createVoiceTransport }));
    await settle();
    expect(result.current.state.phase).toBe("picking");
    act(() => result.current.start("angina-stable-001", "P-downplayer", "voice"));
    await settle();
    await room(() => fakes[0]!.join(AGENT, { "lk.agent.state": "listening" }));
    act(() => result.current.end());
    await advance(3_000);
    expect(result.current.state.phase).toBe("ending");

    act(() => result.current.switchToText());
    await settle();
    await room(() => release());
    expect(result.current.state.phase).toBe("ended");
    expect(createdModes(api)).toEqual(["voice"]);
    expect(api.streamTurn).not.toHaveBeenCalled();
  });

  it("switch-to-text keeps the session's tutor flag, also when the toggle is off (#168)", async () => {
    const api = fakeApi({}, { ...HEALTH_VOICE, debugAllowed: true });
    const fakes: FakeRoom[] = [];
    const createVoiceTransport = () => {
      const fake = createFakeRoom(STUDENT);
      fakes.push(fake);
      return createLiveKitTransport({ createRoom: () => fake.room, warn: vi.fn() });
    };
    const { result } = renderHook(() => useSessionController(api, { createVoiceTransport }));
    await settle();
    // Toggle off, explicit tutor override: request and session.debug agree.
    act(() => result.current.start("angina-stable-001", "P-downplayer", "voice", undefined, true));
    await settle();
    expect(result.current.state.session?.debug).toBe(true);
    expect(vi.mocked(api.createSession).mock.calls[0]![0].debug).toBe(true);
    act(() => result.current.switchToText());
    await settle();
    expect(vi.mocked(api.createSession).mock.calls[1]![0]).toMatchObject({ mode: "text", debug: true });
    expect(result.current.state.session?.debug).toBe(true);
  });

  it("the in-session Tutor view switch sends set_debug on vip.control (#129)", async () => {
    const api = fakeApi({}, { ...HEALTH_VOICE, debugAllowed: true });
    const sent: unknown[] = [];
    const createVoiceTransport = () => {
      const fake = createFakeRoom(STUDENT);
      const transport = createLiveKitTransport({ createRoom: () => fake.room, warn: vi.fn() });
      const original = transport.sendControl.bind(transport);
      transport.sendControl = async (msg) => {
        sent.push(msg);
        return original(msg);
      };
      fakes.push(fake);
      return transport;
    };
    const fakes: FakeRoom[] = [];
    const { result } = renderHook(() => useSessionController(api, { createVoiceTransport }));
    await settle();
    act(() => result.current.start("angina-stable-001", "P-downplayer", "voice"));
    await settle();
    await room(() => fakes[0]!.join(AGENT, { "lk.agent.state": "listening" }));
    expect(result.current.state.phase).toBe("active");
    act(() => result.current.setSessionDebug(true));
    await settle();
    expect(sent).toContainEqual({ type: "set_debug", debug: true });
    expect(result.current.state.session?.debug).toBe(true);
    act(() => result.current.setSessionDebug(false));
    await settle();
    expect(sent).toContainEqual({ type: "set_debug", debug: false });
    expect(result.current.state.session?.debug).toBe(false);
  });
});
