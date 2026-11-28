/**
 * Default dependency bundle of the engine (T-CM2 owns; touchpoint for T-CM3 S1.6 and T-CM11).
 *
 * Every T-CM2 part is real since the T-CM2 integration (#1): RuleAnalyzer (S1.2), RuleDisclosurePolicy (S1.3a),
 * the two-phase brain guard (S1.2c, D-CM30) and the keyword TurnFlagger (D-CM30 / D-CM32, #46); so is the T-CM11
 * brain (createBrain, #15, used only with director llm). The stubs in `stubs.ts` stay for the skip-guard and
 * fallback tests only. Remaining one-line swap:
 *   flagger:  `flagger: combineFlaggers(createDefaultFlagger(), <classifier>),`   (Stage 2, same TurnFlagger seam)
 */
import { createBrain } from "../brain/index.js";
import { createRuleAnalyzer } from "../director/analyzer.js";
import { createBrainGuard } from "../director/brainGuard.js";
import { createDefaultFlagger } from "../director/fuzzyFlags.js";
import { createRulePolicy } from "../director/policy.js";
import { personaDeps } from "../persona/deps.js";
import { TemplateSpeaker } from "./stubs.js";
import type { BrainGuardFactory, EngineInternalDeps } from "./types.js";

/**
 * Stream A's `createBrainGuard` as the engine's `BrainGuardFactory`: the shapes agree (two phases `analysis()` /
 * `plan()`, both taking the turn's flags), so the adapter only fixes the type at compile time.
 */
const brainGuard: BrainGuardFactory = createBrainGuard;

/**
 * The engine's default parts.
 * @returns A full bundle (shared `EngineDeps` + engine-only `brainGuard` / `flagger`); building it never throws.
 */
export function defaultDeps(): EngineInternalDeps {
  const persona = personaDeps(); // T-CM3 S1.6
  return {
    analyzer: () => createRuleAnalyzer(), // T-CM2 S1.2: RuleAnalyzer
    policy: createRulePolicy, // T-CM2 S1.3a: RuleDisclosurePolicy
    brainGuard, // T-CM2 S1.2c: structural brain guard (D-CM30)
    flagger: createDefaultFlagger(), // D-CM30 / D-CM32 (#46, #88): story-layer bypass flags (keyword + fuzzy)
    brain: createBrain, // T-CM11 (#15): used when config.director === "llm"
    // reflector: …,       // Stage 2 (T-CM11b, #18)
    ...persona,
    speakers: { template: () => new TemplateSpeaker(), ...persona.speakers },
    now: () => performance.now(),
  };
}
