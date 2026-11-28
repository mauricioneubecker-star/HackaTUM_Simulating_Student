/**
 * PatientEngineFactory (T-CM2). S1.0: the factory exists so agent and server can build it at startup;
 * `create()` becomes real in S1.4a.
 */
import type { CreateEngineFactory, EngineDeps } from "@vip/shared";
import { defaultDeps } from "./deps.js";
import { notImplemented } from "./stubs.js";

/**
 * Merge overrides into the default bundle; keys whose value is undefined keep the default.
 * @param deps Partial overrides (tests, T-CM3's personaDeps()).
 * @returns Full bundle.
 */
function mergeDeps(deps: Partial<EngineDeps>): EngineDeps {
  const merged: EngineDeps = defaultDeps();
  for (const [key, value] of Object.entries(deps) as [keyof EngineDeps, EngineDeps[keyof EngineDeps]][]) {
    if (value !== undefined) (merged as unknown as Record<string, unknown>)[key] = value;
  }
  return merged;
}

/**
 * Create the engine factory. Missing deps fall back to `defaultDeps()`.
 * Note: `speakers` replaces the whole record — pass a full one, e.g.
 * `{ speakers: { ...defaultDeps().speakers, llm } }` (`Partial<EngineDeps>` does not make its keys optional).
 * @param deps Optional overrides.
 * @returns Factory; `create()` throws until S1.4a.
 */
export const createEngineFactory: CreateEngineFactory = (deps = {}) => {
  const resolved = mergeDeps(deps);
  void resolved; // used by create() from S1.4a
  return {
    create: () => {
      throw notImplemented("S1.4a");
    },
  };
};
