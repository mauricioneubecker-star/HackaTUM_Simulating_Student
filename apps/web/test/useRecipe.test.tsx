// @vitest-environment jsdom-web
/** useRecipe (#219): debounced draws, stale answers dropped, pin / unpin / redraw / setSeed. */
import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { CaseFactoryDrawResponse, CaseFactoryRecipeRequest } from "@vip/shared";
import { ApiRequestError } from "../src/api/client.js";
import { useRecipe } from "../src/state/useRecipe.js";

/**
 * A draw response that only carries the seed (enough to tell answers apart).
 * @param seed Seed of the request.
 * @returns The response.
 */
const drawFor = (seed: number): CaseFactoryDrawResponse => ({ recipe: { seed, disease: "d", person: { kind: "row", row: 0 }, personality: { kind: "drawn" }, code: `c${seed}` } }) as CaseFactoryDrawResponse;

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe("useRecipe", () => {
  it("draws once after the debounce, with the initial seed", async () => {
    const draw = vi.fn(async (r: CaseFactoryRecipeRequest) => drawFor(r.seed));
    const { result } = renderHook(() => useRecipe({ draw }, { debounceMs: 100 }));
    expect(result.current.status).toBe("drawing");
    expect(draw).not.toHaveBeenCalled();
    await act(async () => { await vi.advanceTimersByTimeAsync(100); });
    expect(draw).toHaveBeenCalledTimes(1);
    expect(draw).toHaveBeenCalledWith({ seed: 7 });
    expect(result.current.status).toBe("ready");
    expect(result.current.drawn?.recipe.seed).toBe(7);
  });

  it("debounces a burst of edits into one draw", async () => {
    const draw = vi.fn(async (r: CaseFactoryRecipeRequest) => drawFor(r.seed));
    const { result } = renderHook(() => useRecipe({ draw }, { debounceMs: 100 }));
    act(() => { result.current.setSeed(1); });
    act(() => { result.current.setSeed(2); });
    act(() => { result.current.setSeed(3); });
    await act(async () => { await vi.advanceTimersByTimeAsync(100); });
    expect(draw).toHaveBeenCalledTimes(1);
    expect(draw).toHaveBeenCalledWith({ seed: 3 });
  });

  it("drops a stale answer that arrives after a newer request", async () => {
    const pending: ((r: CaseFactoryDrawResponse) => void)[] = [];
    const draw = vi.fn((r: CaseFactoryRecipeRequest) => new Promise<CaseFactoryDrawResponse>((res) => pending.push(() => res(drawFor(r.seed)))));
    const { result } = renderHook(() => useRecipe({ draw }, { debounceMs: 10 }));
    await act(async () => { await vi.advanceTimersByTimeAsync(10); }); // draw for seed 7 starts
    act(() => { result.current.setSeed(8); });
    await act(async () => { await vi.advanceTimersByTimeAsync(10); }); // draw for seed 8 starts
    expect(pending).toHaveLength(2);
    await act(async () => { pending[1]!(drawFor(8)); });
    await act(async () => { pending[0]!(drawFor(7)); }); // the older one answers last
    expect(result.current.drawn?.recipe.seed).toBe(8);
    expect(result.current.status).toBe("ready");
  });

  it("pin and unpin change the request; redraw takes a new seed and keeps the pins", async () => {
    const draw = vi.fn(async (r: CaseFactoryRecipeRequest) => drawFor(r.seed));
    const { result } = renderHook(() => useRecipe({ draw }, { debounceMs: 10, nextSeed: () => 99 }));
    act(() => { result.current.pin("disease", "angina-stable"); result.current.pin("personality", { kind: "preset", preset: "chatty" }); });
    expect(result.current.request).toEqual({ seed: 7, disease: "angina-stable", personality: { kind: "preset", preset: "chatty" } });
    act(() => { result.current.redraw(); });
    expect(result.current.request.seed).toBe(99);
    expect(result.current.request.disease).toBe("angina-stable");
    act(() => { result.current.unpin("personality"); });
    expect("personality" in result.current.request).toBe(false);
    await act(async () => { await vi.advanceTimersByTimeAsync(10); });
    expect(draw).toHaveBeenLastCalledWith({ seed: 99, disease: "angina-stable" });
  });

  it("setSeed keeps the seed an integer inside the server's range", () => {
    const { result } = renderHook(() => useRecipe({ draw: vi.fn(async (r) => drawFor(r.seed)) }));
    act(() => { result.current.setSeed(-5); });
    expect(result.current.request.seed).toBe(0);
    act(() => { result.current.setSeed(12.9); });
    expect(result.current.request.seed).toBe(12);
    act(() => { result.current.setSeed(1e12); });
    expect(result.current.request.seed).toBe(2_147_483_647);
  });

  it("reports an error text, keeps the last good draw, and recovers on the next success", async () => {
    let fail = false;
    const draw = vi.fn(async (r: CaseFactoryRecipeRequest) => {
      if (fail) throw new ApiRequestError(400, "bad", "unknown_disease");
      return drawFor(r.seed);
    });
    const { result } = renderHook(() => useRecipe({ draw }, { debounceMs: 10 }));
    await act(async () => { await vi.advanceTimersByTimeAsync(10); });
    fail = true;
    act(() => { result.current.setSeed(2); });
    await act(async () => { await vi.advanceTimersByTimeAsync(10); });
    expect(result.current.status).toBe("error");
    expect(result.current.error).toBe("Unknown disease.");
    expect(result.current.drawn?.recipe.seed).toBe(7);
    fail = false;
    act(() => { result.current.setSeed(3); });
    await act(async () => { await vi.advanceTimersByTimeAsync(10); });
    expect(result.current.status).toBe("ready");
    expect(result.current.error).toBeUndefined();
  });
});
