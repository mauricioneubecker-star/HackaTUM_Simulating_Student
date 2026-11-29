// @vitest-environment jsdom-web
/** Generate patient client calls (#219): getCatalog, draw, and the shared lab error text. No network: fetch is injected. */
import { describe, expect, it, vi } from "vitest";
import { ApiRequestError, createApiClient, labErrorMessage } from "../src/api/client.js";

const JSON_HEADERS = { "content-type": "application/json" };

describe("lab client (#219)", () => {
  it("getCatalog GETs /api/case-factory/catalog", async () => {
    const fetch = vi.fn(async (_i: RequestInfo | URL, _o?: RequestInit) => new Response(JSON.stringify({ rowCount: 6 }), { status: 200, headers: JSON_HEADERS }));
    const c = await createApiClient(fetch).caseLab!.getCatalog();
    expect(c).toEqual({ rowCount: 6 });
    expect(String(fetch.mock.calls[0]?.[0])).toBe("/api/case-factory/catalog");
  });

  it("draw POSTs the recipe request to /api/case-factory/draw", async () => {
    const fetch = vi.fn(async (_i: RequestInfo | URL, _o?: RequestInit) => new Response(JSON.stringify({ caseId: "gen-x" }), { status: 200, headers: JSON_HEADERS }));
    await createApiClient(fetch).caseLab!.draw({ seed: 7, personality: { kind: "preset", preset: "chatty" } });
    expect(String(fetch.mock.calls[0]?.[0])).toBe("/api/case-factory/draw");
    expect(JSON.parse(String(fetch.mock.calls[0]?.[1]?.body))).toEqual({ seed: 7, personality: { kind: "preset", preset: "chatty" } });
  });
});

describe("labErrorMessage (#219)", () => {
  it("prefers the server's message, falls back to a known text per code, then to the error message", () => {
    expect(labErrorMessage(new ApiRequestError(409, "x", "not_in_replay_cache", { message: "Pick a cached one: a." }))).toBe("Pick a cached one: a.");
    expect(labErrorMessage(new ApiRequestError(403, "x", "live_disabled"))).toBe("Live generation is off on this server.");
    expect(labErrorMessage(new ApiRequestError(500, "boom", "other"))).toBe("boom");
    expect(labErrorMessage(new Error("plain"))).toBe("plain");
    expect(labErrorMessage("text")).toBe("text");
  });

  it("a generation failure keeps its reason and says nothing was saved", () => {
    expect(labErrorMessage(new ApiRequestError(422, "x", "generation_failed", { message: "opener contradicts F-onset" }))).toMatch(/did not pass its checks \(nothing was saved\)\. opener contradicts F-onset/);
  });

  it("a budget stop (402) carries a remedy, not just the amount", () => {
    const m = labErrorMessage(new ApiRequestError(402, "x", "budget_exceeded", { message: "Spent $0.99 of $1." }));
    expect(m).toMatch(/Spent \$0\.99 of \$1\./);
    expect(m).toMatch(/free \(cached\) patient/);
  });
});
