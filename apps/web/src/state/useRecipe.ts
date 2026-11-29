/**
 * Recipe state of the Generate patient panel (#219): the request (seed plus the pinned slots), the latest server draw and its
 * status. Every change redraws after a short debounce; an answer for an older request is dropped, so a slow draw can never
 * overwrite a newer one. A draw is free (no model call), so redrawing on every edit is fine.
 */
import { useCallback, useEffect, useMemo, useState } from "react";
import type { CaseFactoryDrawResponse, CaseFactoryRecipeRequest } from "@vip/shared";
import { labErrorMessage, type CaseLabApi } from "../api/client.js";

/** Slots of a recipe that can be pinned; an unpinned slot is drawn from the seed. */
export type RecipeSlot = "disease" | "person" | "personality";

/** Draw status: `drawing` while a request is pending (the previous `drawn` stays visible), `error` keeps it too. */
export type RecipeStatus = "idle" | "drawing" | "ready" | "error";

/** State part of the hook. */
export interface RecipeState {
  request: CaseFactoryRecipeRequest;
  drawn: CaseFactoryDrawResponse | null;
  status: RecipeStatus;
  /** Readable text when `status` is `error`. */
  error?: string;
}

/** What the hook returns: the state and its actions. */
export interface UseRecipe extends RecipeState {
  /** Pin a slot to a value. */
  pin<S extends RecipeSlot>(slot: S, value: NonNullable<CaseFactoryRecipeRequest[S]>): void;
  /** Go back to drawing a slot from the seed. */
  unpin(slot: RecipeSlot): void;
  /** Draw again: a new random seed; pinned slots stay. */
  redraw(): void;
  /** Set the seed (the recipe code reproduces it). */
  setSeed(seed: number): void;
}

/** Options of {@link useRecipe}. */
export interface UseRecipeOptions {
  /** First seed (default 7, the seed of the committed replay cases). */
  initialSeed?: number;
  /** Wait after the last change before drawing, in ms (default 250). */
  debounceMs?: number;
  /** Source of new seeds for `redraw` (default random); tests inject a fixed one. */
  nextSeed?: () => number;
}

/** Largest seed the server accepts. */
const MAX_SEED = 2_147_483_647;

/**
 * Default source of seeds.
 * @returns A random integer below one million (short enough to type and copy).
 */
const randomSeed = (): number => Math.floor(Math.random() * 1_000_000);

/**
 * The recipe hook.
 * @param lab Lab client (only `draw` is used).
 * @param options See UseRecipeOptions.
 * @returns State and actions.
 */
export function useRecipe(lab: Pick<CaseLabApi, "draw">, options: UseRecipeOptions = {}): UseRecipe {
  const { initialSeed = 7, debounceMs = 250, nextSeed = randomSeed } = options;
  const draw = lab.draw;
  const [request, setRequest] = useState<CaseFactoryRecipeRequest>({ seed: initialSeed });
  const [drawn, setDrawn] = useState<CaseFactoryDrawResponse | null>(null);
  const [status, setStatus] = useState<RecipeStatus>("idle");
  const [error, setError] = useState<string | undefined>();

  useEffect(() => {
    let stale = false;
    setStatus("drawing");
    const timer = setTimeout(() => {
      draw(request).then(
        (r) => {
          if (stale) return;
          setDrawn(r);
          setError(undefined);
          setStatus("ready");
        },
        (e: unknown) => {
          if (stale) return;
          setError(labErrorMessage(e));
          setStatus("error");
        },
      );
    }, debounceMs);
    return () => {
      stale = true;
      clearTimeout(timer);
    };
  }, [draw, request, debounceMs]);

  const pin = useCallback<UseRecipe["pin"]>((slot, value) => setRequest((r) => ({ ...r, [slot]: value })), []);
  const unpin = useCallback((slot: RecipeSlot) => setRequest((r) => {
    const { [slot]: _dropped, ...rest } = r;
    return rest as CaseFactoryRecipeRequest;
  }), []);
  const setSeed = useCallback((seed: number) => setRequest((r) => ({ ...r, seed: Math.min(MAX_SEED, Math.max(0, Math.trunc(seed) || 0)) })), []);
  const redraw = useCallback(() => setSeed(nextSeed()), [setSeed, nextSeed]);

  return useMemo(() => ({ request, drawn, status, ...(error !== undefined ? { error } : {}), pin, unpin, redraw, setSeed }), [request, drawn, status, error, pin, unpin, redraw, setSeed]);
}
