// @vitest-environment jsdom-web
/** App, picker part: cases load once under StrictMode; a failed load offers Retry. Fake ApiClient, no network. */
import { StrictMode } from "react";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { HealthResponse } from "@vip/shared";
import { FIXTURE_CASES } from "@vip/shared/testing";
import { App } from "../src/App.js";
import { ApiRequestError, type ApiClient } from "../src/api/client.js";

const HEALTH: HealthResponse = { ok: true, engine: "fake", voice: false, debugAllowed: false };

afterEach(cleanup);

/**
 * Fake ApiClient that answers from fixtures; aborted requests reject like fetch.
 * @param getCases Optional replacement for getCases.
 * @returns The fake client.
 */
function fakeApi(getCases?: ApiClient["getCases"]): ApiClient {
  return {
    getHealth: vi.fn(async () => HEALTH),
    getCases: vi.fn(
      getCases ??
        (async (signal?: AbortSignal) => {
          await Promise.resolve();
          signal?.throwIfAborted();
          return FIXTURE_CASES;
        }),
    ),
  };
}

describe("App", () => {
  it("shows the picker after loading, without an error view (StrictMode)", async () => {
    render(
      <StrictMode>
        <App api={fakeApi()} />
      </StrictMode>,
    );
    expect(await screen.findByRole("radio", { name: /Frank Miller/ })).toBeTruthy();
    expect(screen.queryByRole("alert")).toBeNull();
    expect(document.body.textContent).not.toContain("angina-stable-001");
  });

  it("keeps Start disabled with a coming-soon note until the interview screen exists", async () => {
    render(<App api={fakeApi()} />);
    await screen.findByRole("radio", { name: /Frank Miller/ });
    expect((screen.getByRole("button", { name: /start/i }) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByText("Interview coming soon")).toBeTruthy();
  });

  it("shows an error with Retry when the cases cannot be loaded", async () => {
    let calls = 0;
    const api = fakeApi(async () => {
      calls += 1;
      if (calls === 1) throw new ApiRequestError(502, "Server not reachable (502)");
      return FIXTURE_CASES;
    });
    render(<App api={api} />);
    expect((await screen.findByRole("alert")).textContent).toContain("Server not reachable");
    await userEvent.click(screen.getByRole("button", { name: /retry/i }));
    expect(await screen.findByRole("radio", { name: /Frank Miller/ })).toBeTruthy();
  });
});
