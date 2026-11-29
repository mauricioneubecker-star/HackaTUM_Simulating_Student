/** #203: personality presets of the Case lab designer. */
import { describe, expect, it } from "vitest";
import { loadRepoCase } from "@vip/shared/testing/contract";
import { validateCase } from "../../src/cases/validate.js";
import { oceanTraitLines } from "../../src/persona/ocean.js";
import { OCEAN_MAX, OCEAN_MIN, PERSONALITY_PRESETS, PERSONALITY_PRESET_NAMES, clampOcean, isPersonalityPreset } from "../../src/persona/personalityPresets.js";

describe("personality presets", () => {
  it("has a preset for every Level-3 name", () => {
    expect(Object.keys(PERSONALITY_PRESETS).sort()).toEqual([...PERSONALITY_PRESET_NAMES].sort());
    expect(isPersonalityPreset("chatty")).toBe(true);
    expect(isPersonalityPreset("grumpy")).toBe(false);
  });

  it("keeps every OCEAN score in the validator range and rapportStart in 0-1", () => {
    for (const p of Object.values(PERSONALITY_PRESETS)) {
      for (const v of Object.values(p.ocean)) expect(v >= OCEAN_MIN && v <= OCEAN_MAX).toBe(true);
      expect(p.behaviour.rapportStart).toBeGreaterThanOrEqual(0);
      expect(p.behaviour.rapportStart).toBeLessThanOrEqual(1);
    }
  });

  it("gives every non-neutral preset a visible trait, and neutral none", () => {
    expect(oceanTraitLines(PERSONALITY_PRESETS.neutral.ocean)).toEqual([]);
    for (const name of PERSONALITY_PRESET_NAMES.filter((n) => n !== "neutral")) expect(oceanTraitLines(PERSONALITY_PRESETS[name].ocean).length, name).toBeGreaterThan(0);
  });

  it("produces a valid case when applied to an authored persona", () => {
    for (const name of PERSONALITY_PRESET_NAMES) {
      const c = structuredClone(loadRepoCase("angina-stable-001")) as ReturnType<typeof loadRepoCase>;
      const p = c.personas[0]!;
      p.personality = { ...p.personality, ocean: PERSONALITY_PRESETS[name].ocean, behaviour: { ...p.personality.behaviour, ...PERSONALITY_PRESETS[name].behaviour } };
      expect(validateCase(c).ok, name).toBe(true);
    }
  });

  it("clamps scores", () => {
    expect(clampOcean({ O: 5, C: 99, E: 49.6, A: 20, N: 80 })).toEqual({ O: 20, C: 80, E: 50, A: 20, N: 80 });
  });
});
