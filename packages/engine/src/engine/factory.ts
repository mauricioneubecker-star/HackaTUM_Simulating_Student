/**
 * PatientEngineFactory (T-CM2 S1.4a): `createEngineFactory(deps?)` resolves the dependency bundle once; each
 * `create()` builds one session's engine (engine.ts).
 */
import type { CreateEngineFactory, EngineDeps, PatientEngineFactory } from "@vip/shared";
import { defaultDeps } from "./deps.js";
import { createRealEngine } from "./engine.js";
import type { EngineExtras, EngineInternalDeps } from "./types.js";

/** Overrides `createEngineFactory` accepts: the shared `EngineDeps` plus the engine-only extras. */
export type EngineDepsOverrides = Partial<EngineDeps> & Partial<EngineExtras>;

/**
 * Merge overrides into the default bundle; keys whose value is undefined keep the default.
 * @param deps Partial overrides (tests, T-CM3's personaDeps()).
 * @returns Full bundle.
 */
function mergeDeps(deps: EngineDepsOverrides): EngineInternalDeps {
  const merged: EngineInternalDeps = defaultDeps();
  for (const [key, value] of Object.entries(deps)) {
    if (value !== undefined) (merged as unknown as Record<string, unknown>)[key] = value;
  }
  return merged;
}

/**
 * Create the engine factory. Missing deps fall back to `defaultDeps()`.
 * Note: `speakers` replaces the whole record — pass a full one, e.g.
 * `{ speakers: { ...defaultDeps().speakers, llm } }` (`Partial<EngineDeps>` does not make its keys optional).
 * @param deps Optional overrides (shared `EngineDeps` fields and the engine-only `brainGuard`).
 * @returns Factory; `create()` throws the stub's "not implemented (T-CM2 …)" error while a needed part is a stub.
 */
export function createEngineFactory(deps: EngineDepsOverrides = {}): PatientEngineFactory {
  const resolved = mergeDeps(deps);
  return {
    create: (opts) => createRealEngine(resolved, opts),
  };
}

// Compile-time check: the wider signature still satisfies the shared contract type.
const _contract: CreateEngineFactory = createEngineFactory;
void _contract;
