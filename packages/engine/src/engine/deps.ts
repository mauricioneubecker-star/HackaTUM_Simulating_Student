/**
 * Default dependency bundle of the engine (T-CM2 owns; touchpoint for T-CM3 S1.6 and T-CM11).
 *
 * Integration: each stub below is swapped by changing exactly its one line (and its import):
 *   analyzer:   `analyzer: () => createRuleAnalyzer(),`            (director/analyzer.ts, stream B / S1.2)
 *   policy:     `policy: createRulePolicy,`                       (director/policy.ts, stream A / S1.3)
 *   brainGuard: `brainGuard: <adapter over guardBrainDecision>,`  (director/brainGuard.ts, stream A / S1.2c;
 *               shape: engine/types.ts `BrainGuardFactory`)
 *   brain:      `brain: createBrain,`                             (brain/, T-CM11 #15)
 */
import { personaDeps } from "../persona/deps.js";
import { stubAnalyzer, stubBrainGuard, stubPolicy, TemplateSpeaker } from "./stubs.js";
import type { EngineInternalDeps } from "./types.js";

/**
 * The engine's default parts.
 * @returns A full bundle (shared `EngineDeps` + engine-only `brainGuard`); building it never throws.
 */
export function defaultDeps(): EngineInternalDeps {
  const persona = personaDeps(); // T-CM3 S1.6
  return {
    analyzer: stubAnalyzer, // T-CM2 S1.2: RuleAnalyzer
    policy: stubPolicy, // T-CM2 S1.3a: RuleDisclosurePolicy
    brainGuard: stubBrainGuard, // T-CM2 S1.2c: brain guard
    // brain: …,           // T-CM11 (#15): createBrain, used when config.director === "llm"
    // reflector: …,       // Stage 2 (T-CM11b, #18)
    ...persona,
    speakers: { template: () => new TemplateSpeaker(), ...persona.speakers },
    now: () => performance.now(),
  };
}
