/**
 * Per-browser preferences. Only the tutor/debug toggle is remembered (brief §5); every storage
 * access is wrapped because localStorage can be missing or throw (private mode, blocked site data).
 */

const DEBUG_KEY = "vip.debug";

/**
 * Get the browser's localStorage, if any.
 * @returns localStorage, or undefined when it is missing or access throws.
 */
function defaultStorage(): Storage | undefined {
  try {
    return globalThis.localStorage ?? undefined;
  } catch {
    return undefined;
  }
}

/**
 * Read the remembered debug toggle.
 * @param storage Storage to read (default: localStorage).
 * @returns True only if "on" was saved; false on any error.
 */
export function loadDebugPref(storage: Storage | undefined = defaultStorage()): boolean {
  try {
    return storage?.getItem(DEBUG_KEY) === "1";
  } catch {
    return false;
  }
}

/**
 * Remember the debug toggle; failures are ignored (the toggle then simply is not remembered).
 * @param on New toggle value.
 * @param storage Storage to write (default: localStorage).
 * @returns Nothing.
 */
export function saveDebugPref(on: boolean, storage: Storage | undefined = defaultStorage()): void {
  try {
    storage?.setItem(DEBUG_KEY, on ? "1" : "0");
  } catch {
    // not remembered; nothing else depends on it
  }
}

const LOOK_KEY = "vip.look";

/** Visual look of the voice encounter: the default layout or the experimental full-screen call. */
export type Look = "classic" | "call";

/**
 * Read the remembered look.
 * @param storage Storage to read (default: localStorage).
 * @returns "call" only if it was saved; "classic" on anything else or any error.
 */
export function loadLookPref(storage: Storage | undefined = defaultStorage()): Look {
  try {
    return storage?.getItem(LOOK_KEY) === "call" ? "call" : "classic";
  } catch {
    return "classic";
  }
}

/**
 * Remember the look; failures are ignored.
 * @param look New look.
 * @param storage Storage to write (default: localStorage).
 * @returns Nothing.
 */
export function saveLookPref(look: Look, storage: Storage | undefined = defaultStorage()): void {
  try {
    storage?.setItem(LOOK_KEY, look);
  } catch {
    // not remembered
  }
}

/**
 * Decide the look: `?look=call` / `?look=classic` in the URL wins and is remembered, else the
 * remembered one.
 * @param search The URL query string (`window.location.search`).
 * @param storage Storage for the preference (default: localStorage).
 * @returns The look to use.
 */
export function resolveLook(search: string, storage: Storage | undefined = defaultStorage()): Look {
  const param = new URLSearchParams(search).get("look");
  if (param === "call" || param === "classic") {
    saveLookPref(param, storage);
    return param;
  }
  return loadLookPref(storage);
}
