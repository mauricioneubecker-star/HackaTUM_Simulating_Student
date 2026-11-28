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
