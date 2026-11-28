/** Debug preference in localStorage (src/state/prefs.ts): every access survives a throwing storage. */
import { describe, expect, it } from "vitest";
import { loadDebugPref, saveDebugPref } from "../src/state/prefs.js";

/**
 * Minimal Map-backed Storage.
 * @returns A Storage implementation kept in memory.
 */
function memoryStorage(): Storage {
  const map = new Map<string, string>();
  return {
    get length() {
      return map.size;
    },
    clear: () => map.clear(),
    getItem: (k) => map.get(k) ?? null,
    key: (i) => [...map.keys()][i] ?? null,
    removeItem: (k) => void map.delete(k),
    setItem: (k, v) => void map.set(k, v),
  };
}

/**
 * Storage whose every method throws (private mode, blocked site data).
 * @returns A Storage that throws on access.
 */
function throwingStorage(): Storage {
  const fail = () => {
    throw new Error("blocked");
  };
  return { length: 0, clear: fail, getItem: fail, key: fail, removeItem: fail, setItem: fail };
}

describe("debug preference", () => {
  it("defaults to false", () => {
    expect(loadDebugPref(memoryStorage())).toBe(false);
  });

  it("round-trips through storage", () => {
    const storage = memoryStorage();
    saveDebugPref(true, storage);
    expect(loadDebugPref(storage)).toBe(true);
    saveDebugPref(false, storage);
    expect(loadDebugPref(storage)).toBe(false);
  });

  it("returns false and does not throw when storage throws", () => {
    const storage = throwingStorage();
    expect(() => saveDebugPref(true, storage)).not.toThrow();
    expect(loadDebugPref(storage)).toBe(false);
  });
});
