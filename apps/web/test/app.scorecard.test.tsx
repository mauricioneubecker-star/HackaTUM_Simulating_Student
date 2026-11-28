// @vitest-environment jsdom-web
/**
 * D-CM73: the score card inside the full App flow (picker → text interview → End → end screen → card with learning
 * objectives). The other App tests stub `getScore` as always pending, so the end screen's card was only tested on
 * the panel alone. Fake ApiClient replaying the golden fixtures (no network).
 */
import { StrictMode } from "react";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { DiagnosticMethod, ScoreCard, ScoreCardResponse, TextTurnEvent } from "@vip/shared";
import { FIXTURE_CASES, FIXTURE_DIAGNOSTIC_RESULTS, FIXTURE_TEXT_OPEN_TURN, FIXTURE_TEXT_STUDENT_TURN } from "@vip/shared/testing";
import { App } from "../src/App.js";
import type { ApiClient } from "../src/api/client.js";

afterEach(() => {
  cleanup();
  localStorage.clear();
});

const CARD: ScoreCard = {
  caseId: "angina-stable-001",
  personaId: "P-downplayer",
  scoredTurns: 6,
  enough: true,
  rapportEnd: 0.41,
  note: "Judged from the words in the transcript, not your tone of voice.",
  medical: {
    score: 50,
    missed: [{ id: "F-a", label: "Alcohol intake", kind: "key_fact", weight: 3, status: "missed", hint: "Come back to the drinking." }],
    covered: [{ id: "F-b", label: "Smoking", kind: "fact", weight: 1, status: "covered", turn: 1, studentQuote: "Do you smoke?", patientQuote: "Now and then." }],
  },
  communication: {
    score: 50,
    rating: "mixed",
    summary: "Done: the opening.",
    items: [{ id: "opening", label: "Opening", points: 2, max: 2, evidence: [{ turn: 1, student: "Do you smoke?" }] }],
  },
  objectives: [
    {
      id: "obj-cv", text: "cardiovascular risk factors", kind: "history", status: "partly", itemIds: ["F-b", "F-a"], turns: [1],
      evidence: [{ turn: 1, student: "Do you smoke?", patient: "Now and then.", note: "Smoking" }],
      reasons: [{ itemId: "F-a", label: "Alcohol intake", reason: "not_asked" }],
    },
  ],
};

/**
 * Deliver events one per microtask, like a stream.
 * @param events Events to deliver.
 * @param onEvent Receiver.
 * @param signal Stops delivery when aborted.
 * @returns Promise resolved after the last event.
 */
async function replay(events: TextTurnEvent[], onEvent: (e: TextTurnEvent) => void, signal: AbortSignal): Promise<void> {
  for (const event of events) {
    await Promise.resolve();
    if (signal.aborted) return;
    onEvent(event);
  }
}

/**
 * Fake ApiClient answering from fixtures; `getScore` answers the given responses in order (the last repeats).
 * @param scores Score responses.
 * @returns The fake client.
 */
function fakeApi(...scores: ScoreCardResponse[]): ApiClient {
  let i = 0;
  return {
    getHealth: vi.fn(async () => ({ ok: true as const, engine: "fake" as const, voice: false, debugAllowed: false })),
    getCases: vi.fn(async () => FIXTURE_CASES),
    createSession: vi.fn(async () => ({ mode: "text" as const, sessionId: "fixture-session" })),
    streamTurn: vi.fn(async (_id, req, onEvent, signal) => replay(req.kind === "open" ? FIXTURE_TEXT_OPEN_TURN : FIXTURE_TEXT_STUDENT_TURN, onEvent, signal)),
    endSession: vi.fn(async () => {}),
    setSessionDebug: vi.fn(async (_id: string, debug: boolean) => ({ debug })),
    getScore: vi.fn(async () => scores[Math.min(i++, scores.length - 1)]!),
    order: vi.fn(async (_id: string, method: DiagnosticMethod) => FIXTURE_DIAGNOSTIC_RESULTS[method]),
  };
}

describe("App: score card on the end screen (D-CM73)", () => {
  it("after End, the end screen polls the score while pending and then shows the card with its learning objectives", async () => {
    const api = fakeApi({ pending: true }, { card: CARD });
    render(
      <StrictMode>
        <App api={api} />
      </StrictMode>,
    );
    await userEvent.click(await screen.findByRole("button", { name: /start interview/i }));
    await screen.findByText("Morning. Probably nothing, but my wife made me come.");
    await userEvent.type(screen.getByRole("textbox", { name: "Message to the patient" }), "Do you smoke?");
    await userEvent.click(screen.getByRole("button", { name: "Send" }));
    await screen.findAllByText("Now and then.");
    await userEvent.click(screen.getByRole("button", { name: "End Session" }));
    expect(await screen.findByRole("heading", { name: "Session ended" })).toBeTruthy();

    expect(await screen.findByText("Learning objectives", {}, { timeout: 4000 })).toBeTruthy();
    expect(api.getScore).toHaveBeenCalledWith("fixture-session", expect.anything());
    expect(vi.mocked(api.getScore).mock.calls.length).toBeGreaterThanOrEqual(2); // polled while pending
    expect(screen.getByTestId("objective-obj-cv").textContent).toContain("partly met");
    expect(screen.getByText("Come back to the drinking.")).toBeTruthy();
    expect(screen.getByText("Done: the opening.")).toBeTruthy();
    // the card is the only place ids could slip in: it shows labels, never fact ids
    expect(document.body.textContent).not.toMatch(/\bF-[ab]\b/);
  });
});
