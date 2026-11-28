/**
 * T-CM11: shared fixtures for the brain tests (angina-stable-001 ids, no network).
 */
import type { BrainDecision } from "@vip/shared";

/**
 * Smallest decision the parser accepts as is: only the required keys.
 * @returns A fresh minimal BrainDecision (safe to mutate).
 */
export function minimalDecision(): BrainDecision {
  return {
    analysis: { topics: [], acts: [] },
    releases: [],
    iceReleases: [],
    deflections: [],
    reason: "",
  };
}

/**
 * A decision that uses every key of BrainDecision, as the brain would write it for
 * "Do you smoke at all?" on the downplayer persona.
 * @returns A fresh full BrainDecision (safe to mutate).
 */
export function fullDecision(): BrainDecision {
  return {
    analysis: {
      topics: [{ topic: "smoking", evidence: "do you smoke" }],
      acts: ["closed_question"],
    },
    releases: [{ factId: "F-smoking", toStage: "vague", addressedBy: "direct", evidence: "do you smoke" }],
    iceReleases: ["I-concern"],
    deflections: [{ topic: "alcohol", reason: "rapport_too_low" }],
    lie: { factId: "F-smoking", action: "maintain" },
    appraisal: { deltas: { irritation: 0.1, rapport: -0.05 }, reason: "feels judged" },
    direction: { intent: "minimise", note: "shrug it off", refs: ["F-smoking", "I-concern"] },
    end: false,
    reason: "asked about smoking; vague first",
  };
}

/**
 * Raw brain output text for a valid decision.
 * @param overrides Top-level keys merged over the full decision (a value of `undefined` removes the key).
 * @returns The decision as a JSON string.
 */
export function validDecisionJson(overrides: Record<string, unknown> = {}): string {
  return JSON.stringify({ ...fullDecision(), ...overrides });
}

/**
 * Raw brain output with one release replaced (other release keys kept).
 * @param release Keys merged over the full decision's first release (`undefined` removes a key).
 * @returns The decision as a JSON string.
 */
export function decisionJsonWithRelease(release: Record<string, unknown>): string {
  const base = fullDecision();
  return validDecisionJson({ releases: [{ ...base.releases[0], ...release }] });
}

/**
 * Raw brain output with the direction replaced (other direction keys kept).
 * @param direction Keys merged over the full decision's direction (`undefined` removes a key).
 * @returns The decision as a JSON string.
 */
export function decisionJsonWithDirection(direction: Record<string, unknown>): string {
  return validDecisionJson({ direction: { ...fullDecision().direction, ...direction } });
}
