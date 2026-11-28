/**
 * Default dependency bundle of the engine (T-CM2 owns; touchpoint for T-CM3 S1.6 and T-CM11).
 */
import type { EngineDeps } from "@vip/shared";
import { personaDeps } from "../persona/deps.js";
import { stubAnalyzer, stubPolicy, TemplateSpeaker } from "./stubs.js";

/**
 * The engine's default parts. S1.0: stubs that throw with the checkpoint that makes them real.
 * @returns A full EngineDeps bundle; building it never throws.
 */
export function defaultDeps(): EngineDeps {
  const persona = personaDeps(); // T-CM3 S1.6
  return {
    analyzer: stubAnalyzer, // T-CM2 S1.2: RuleAnalyzer
    policy: stubPolicy, // T-CM2 S1.3a: RuleDisclosurePolicy
    // brain: …,           // T-CM11 (#15): createBrain, used when config.director === "llm"
    // reflector: …,       // Stage 2 (T-CM11b, #18)
    ...persona,
    speakers: { template: () => new TemplateSpeaker(), ...persona.speakers },
    now: () => performance.now(),
  };
}
