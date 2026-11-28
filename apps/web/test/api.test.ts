// @vitest-environment jsdom-web
/**
 * API client (src/api/client.ts): health, cases, sessions, the SSE-over-POST turn stream and error
 * mapping. No network: fetch is injected. jsdom because @microsoft/fetch-event-source uses document/window.
 */
import { describe, expect, it, vi } from "vitest";
import { FIXTURE_CASES, FIXTURE_DIAGNOSTIC_RESULTS, FIXTURE_DIAGNOSTIC_RESULT_WITH_IMAGE, FIXTURE_TEXT_OPEN_TURN } from "@vip/shared/testing";
import type { TextTurnEvent } from "@vip/shared";
import { ApiRequestError, createApiClient } from "../src/api/client.js";

/**
 * Build a fetch fake that answers every call with one response.
 * @param body Response body text.
 * @param init Status and headers.
 * @returns A vi.fn usable as fetch.
 */
function fakeFetch(body: string, init: ResponseInit) {
  return vi.fn(async (_input: RequestInfo | URL, _init?: RequestInit) => new Response(body, init));
}

const JSON_HEADERS = { "content-type": "application/json" };

describe("createApiClient", () => {
  it("getCases fetches /api/cases and returns the summaries", async () => {
    const fetch = fakeFetch(JSON.stringify(FIXTURE_CASES), { status: 200, headers: JSON_HEADERS });
    const cases = await createApiClient(fetch).getCases();
    expect(cases).toEqual(FIXTURE_CASES);
    expect(String(fetch.mock.calls[0]?.[0])).toBe("/api/cases");
  });

  it("getHealth fetches /api/health", async () => {
    const health = { ok: true, engine: "fake", voice: false, debugAllowed: true };
    const fetch = fakeFetch(JSON.stringify(health), { status: 200, headers: JSON_HEADERS });
    expect(await createApiClient(fetch).getHealth()).toEqual(health);
    expect(String(fetch.mock.calls[0]?.[0])).toBe("/api/health");
  });

  it("maps a JSON error body to ApiRequestError with code", async () => {
    const fetch = fakeFetch(JSON.stringify({ error: "unknown_case" }), { status: 400, headers: JSON_HEADERS });
    const error = await createApiClient(fetch).getCases().catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ApiRequestError);
    expect(error).toMatchObject({ status: 400, code: "unknown_case", message: "unknown_case" });
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it("maps a non-JSON error (proxy 502) to 'Server not reachable'", async () => {
    const fetch = fakeFetch("", { status: 502, headers: { "content-type": "text/plain" } });
    const error = await createApiClient(fetch).getCases().catch((e: unknown) => e);
    expect(error).toMatchObject({ status: 502, code: undefined, message: "Server not reachable (502)" });
  });

  it("maps a network failure to 'Server not reachable'", async () => {
    const fetch = vi.fn(async () => {
      throw new TypeError("fetch failed");
    });
    const error = await createApiClient(fetch).getHealth().catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ApiRequestError);
    expect(error).toMatchObject({ status: 0, message: "Server not reachable" });
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it("rejects with the AbortError when aborted", async () => {
    const controller = new AbortController();
    controller.abort();
    const fetch = vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
      init?.signal?.throwIfAborted();
      return new Response("[]");
    });
    const error = await createApiClient(fetch).getCases(controller.signal).catch((e: unknown) => e);
    expect(error).toMatchObject({ name: "AbortError" });
  });

  it("rejects a cases body that is not an array", async () => {
    const fetch = fakeFetch(JSON.stringify({ cases: [] }), { status: 200, headers: JSON_HEADERS });
    await expect(createApiClient(fetch).getCases()).rejects.toBeInstanceOf(ApiRequestError);
  });
});

/**
 * Encode events as a text/event-stream body (one `data:` line per event).
 * @param events Events to send.
 * @returns The SSE text.
 */
function sse(events: unknown[]): string {
  return events.map((e) => `data: ${typeof e === "string" ? e : JSON.stringify(e)}\n\n`).join("");
}

const SSE_HEADERS = { "content-type": "text/event-stream" };

/**
 * Collect the events of one streamTurn call.
 * @returns The list and the callback that fills it.
 */
function collector() {
  const received: TextTurnEvent[] = [];
  return { received, onEvent: (e: TextTurnEvent) => received.push(e) };
}

describe("createSession / endSession", () => {
  it("createSession posts the request as JSON and returns the response", async () => {
    const fetch = fakeFetch(JSON.stringify({ mode: "text", sessionId: "s1" }), { status: 201, headers: JSON_HEADERS });
    const res = await createApiClient(fetch).createSession({
      caseId: "angina-stable-001",
      personaId: "P-downplayer",
      mode: "text",
      debug: false,
    });
    expect(res).toEqual({ mode: "text", sessionId: "s1" });
    const [url, init] = fetch.mock.calls[0]!;
    expect(String(url)).toBe("/api/sessions");
    expect(init?.method).toBe("POST");
    expect(new Headers(init?.headers).get("content-type")).toBe("application/json");
    expect(JSON.parse(String(init?.body))).toEqual({
      caseId: "angina-stable-001",
      personaId: "P-downplayer",
      mode: "text",
      debug: false,
    });
  });

  it("createSession 400 → ApiRequestError with the ApiError code as message", async () => {
    const fetch = fakeFetch(JSON.stringify({ error: "unknown_persona" }), { status: 400, headers: JSON_HEADERS });
    const error = await createApiClient(fetch)
      .createSession({ caseId: "angina-stable-001", personaId: "P-x", mode: "text" })
      .catch((e: unknown) => e);
    expect(error).toMatchObject({ status: 400, code: "unknown_persona", message: "unknown_persona" });
  });

  it("createSession without a sessionId in the body is rejected", async () => {
    const fetch = fakeFetch(JSON.stringify({ mode: "text" }), { status: 201, headers: JSON_HEADERS });
    await expect(
      createApiClient(fetch).createSession({ caseId: "a", personaId: "P-a", mode: "text" }),
    ).rejects.toBeInstanceOf(ApiRequestError);
  });

  it('endSession posts "{}" with a JSON content type', async () => {
    const fetch = fakeFetch("{}", { status: 200, headers: JSON_HEADERS });
    await createApiClient(fetch).endSession("s1");
    const [url, init] = fetch.mock.calls[0]!;
    expect(String(url)).toBe("/api/sessions/s1/end");
    expect(init?.method).toBe("POST");
    expect(init?.body).toBe("{}");
    expect(new Headers(init?.headers).get("content-type")).toBe("application/json");
  });

  it("setSessionDebug posts {debug} and returns the response (#129)", async () => {
    const fetch = fakeFetch('{"debug":true}', { status: 200, headers: JSON_HEADERS });
    await expect(createApiClient(fetch).setSessionDebug("s1", true)).resolves.toEqual({ debug: true });
    const [url, init] = fetch.mock.calls[0]!;
    expect(String(url)).toBe("/api/sessions/s1/debug");
    expect(init?.body).toBe('{"debug":true}');
  });

  it("setSessionDebug rejects a body without a boolean debug", async () => {
    const fetch = fakeFetch("{}", { status: 200, headers: JSON_HEADERS });
    await expect(createApiClient(fetch).setSessionDebug("s1", true)).rejects.toBeInstanceOf(ApiRequestError);
  });

  it("endSession rejects on a non-2xx answer", async () => {
    const fetch = fakeFetch(JSON.stringify({ error: "session_not_found" }), { status: 404, headers: JSON_HEADERS });
    await expect(createApiClient(fetch).endSession("s1")).rejects.toMatchObject({ code: "session_not_found" });
  });
});

describe("order (OD-10, #78)", () => {
  it("order posts {method} to /sessions/:id/order and returns the result", async () => {
    const fetch = fakeFetch(JSON.stringify({ result: FIXTURE_DIAGNOSTIC_RESULTS.labs }), { status: 200, headers: JSON_HEADERS });
    const result = await createApiClient(fetch).order("s 1", "labs");
    expect(result).toEqual(FIXTURE_DIAGNOSTIC_RESULTS.labs);
    const [url, init] = fetch.mock.calls[0]!;
    expect(String(url)).toBe("/api/sessions/s%201/order");
    expect(init?.method).toBe("POST");
    expect(new Headers(init?.headers).get("content-type")).toBe("application/json");
    expect(JSON.parse(String(init?.body))).toEqual({ method: "labs" });
  });

  it("order sends the region for X-ray / MRI (#133) and returns region and image", async () => {
    const fetch = fakeFetch(JSON.stringify({ result: FIXTURE_DIAGNOSTIC_RESULT_WITH_IMAGE }), { status: 200, headers: JSON_HEADERS });
    const result = await createApiClient(fetch).order("s1", "xray", "hand");
    expect(result).toEqual(FIXTURE_DIAGNOSTIC_RESULT_WITH_IMAGE);
    expect(JSON.parse(String(fetch.mock.calls[0]![1]?.body))).toEqual({ method: "xray", region: "hand" });
  });

  it("a lab row with abnormal: true comes back without it", async () => {
    const result = {
      method: "labs",
      available: true,
      labs: [{ name: "Sodium", value: 150, unit: "mmol/L", ref: "135-145", abnormal: true }],
    };
    const fetch = fakeFetch(JSON.stringify({ result }), { status: 200, headers: JSON_HEADERS });
    const got = await createApiClient(fetch).order("s1", "labs");
    expect(got.labs).toEqual([{ name: "Sodium", value: 150, unit: "mmol/L", ref: "135-145" }]);
    expect(JSON.stringify(got)).not.toContain("abnormal");
  });

  it("malformed labs, a missing result or a non-JSON body throws ApiRequestError", async () => {
    for (const body of [
      JSON.stringify({ result: { method: "labs", available: true, labs: "high" } }),
      JSON.stringify({}),
      JSON.stringify(null),
      "not json",
    ]) {
      const fetch = fakeFetch(body, { status: 200, headers: JSON_HEADERS });
      const error = await createApiClient(fetch).order("s1", "labs").catch((e: unknown) => e);
      expect(error, body).toBeInstanceOf(ApiRequestError);
      expect(error).toMatchObject({ status: 200, message: "Unexpected response from the server" });
    }
  });

  it("400 / 404 / 409 become ApiRequestError with code", async () => {
    for (const [status, code] of [
      [400, "invalid_body"],
      [400, "not_a_text_session"],
      [404, "session_not_found"],
      [409, "session_ended"],
    ] as const) {
      const fetch = fakeFetch(JSON.stringify({ error: code }), { status, headers: JSON_HEADERS });
      await expect(createApiClient(fetch).order("s1", "xray")).rejects.toMatchObject({ status, code });
    }
  });
});

describe("streamTurn", () => {
  it("posts the turn and delivers the events in order", async () => {
    const fetch = fakeFetch(sse(FIXTURE_TEXT_OPEN_TURN), { status: 200, headers: SSE_HEADERS });
    const { received, onEvent } = collector();
    await createApiClient(fetch).streamTurn("s1", { kind: "open" }, onEvent, new AbortController().signal);
    expect(received).toEqual(FIXTURE_TEXT_OPEN_TURN);
    const [url, init] = fetch.mock.calls[0]!;
    expect(String(url)).toBe("/api/sessions/s1/turns");
    expect(init?.method).toBe("POST");
    expect(JSON.parse(String(init?.body))).toEqual({ kind: "open" });
    expect(new Headers(init?.headers).get("content-type")).toBe("application/json");
  });

  it("skips malformed and unknown events but keeps the rest", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const body = sse(["not json", { type: "future_event" }, { type: "patient_delta", text: "Hi" }]);
    const fetch = fakeFetch(body, { status: 200, headers: SSE_HEADERS });
    const { received, onEvent } = collector();
    await createApiClient(fetch).streamTurn("s1", { kind: "open" }, onEvent, new AbortController().signal);
    expect(received).toEqual([{ type: "patient_delta", text: "Hi" }]);
    warn.mockRestore();
  });

  it("409 → ApiRequestError turn_in_flight with exactly one fetch call (no retry)", async () => {
    const fetch = fakeFetch(JSON.stringify({ error: "turn_in_flight" }), { status: 409, headers: JSON_HEADERS });
    const error = await createApiClient(fetch)
      .streamTurn("s1", { kind: "student", text: "Hi" }, () => {}, new AbortController().signal)
      .catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ApiRequestError);
    expect(error).toMatchObject({ status: 409, code: "turn_in_flight" });
    await new Promise((r) => setTimeout(r, 50));
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it("502 text/plain with an empty body → 'Server not reachable (502)'", async () => {
    const fetch = fakeFetch("", { status: 502, headers: { "content-type": "text/plain" } });
    const error = await createApiClient(fetch)
      .streamTurn("s1", { kind: "open" }, () => {}, new AbortController().signal)
      .catch((e: unknown) => e);
    expect(error).toMatchObject({ status: 502, code: undefined, message: "Server not reachable (502)" });
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it("a 200 that is not an event stream is rejected", async () => {
    const fetch = fakeFetch("{}", { status: 200, headers: JSON_HEADERS });
    await expect(
      createApiClient(fetch).streamTurn("s1", { kind: "open" }, () => {}, new AbortController().signal),
    ).rejects.toBeInstanceOf(ApiRequestError);
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it("a network error rejects after one call", async () => {
    const fetch = vi.fn(async () => {
      throw new TypeError("fetch failed");
    });
    const error = await createApiClient(fetch)
      .streamTurn("s1", { kind: "open" }, () => {}, new AbortController().signal)
      .catch((e: unknown) => e);
    expect(error).toMatchObject({ status: 0, message: "Server not reachable" });
    await new Promise((r) => setTimeout(r, 50));
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it("abort resolves and delivers no further events", async () => {
    const encoder = new TextEncoder();
    let push: ((text: string) => void) | undefined;
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        push = (text) => controller.enqueue(encoder.encode(text));
        push(sse([{ type: "patient_delta", text: "Now " }]));
      },
    });
    const fetch = vi.fn(async () => new Response(body, { status: 200, headers: SSE_HEADERS }));
    const controller = new AbortController();
    const received: TextTurnEvent[] = [];
    const done = createApiClient(fetch).streamTurn(
      "s1",
      { kind: "open" },
      (e) => {
        received.push(e);
        controller.abort();
      },
      controller.signal,
    );
    await expect(done).resolves.toBeUndefined();
    push?.(sse([{ type: "patient_delta", text: "and then." }]));
    await new Promise((r) => setTimeout(r, 20));
    expect(received).toEqual([{ type: "patient_delta", text: "Now " }]);
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it("an already aborted signal resolves without a request", async () => {
    const fetch = fakeFetch("", { status: 200, headers: SSE_HEADERS });
    const controller = new AbortController();
    controller.abort();
    await createApiClient(fetch).streamTurn("s1", { kind: "open" }, () => {}, controller.signal);
    expect(fetch).not.toHaveBeenCalled();
  });
});
