/** API client, picker part (src/api/client.ts): getHealth, getCases and error mapping. No network: fetch is injected. */
import { describe, expect, it, vi } from "vitest";
import { FIXTURE_CASES } from "@vip/shared/testing";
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
