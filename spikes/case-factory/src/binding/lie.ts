/**
 * Lie rule (#148, D-CM55): code, not the LLM, decides whether a generated patient lies and about which fact. The only
 * trait inputs are OCEAN and behaviour (never demographics: research 07 R25 rule 4, #125 B2); the draw comes from a
 * seeded stream keyed on (seed, row), so the decision is reproducible. Code also builds the non-spoken lie fields
 * (`caughtWhen`, `maintainStance`, `doNotAdd`); the drafter only writes `stated` and `onCaught`.
 */
import type { Lie, Trigger } from "@vip/shared";
import { rowSubstream } from "../persona/prng.js";
import type { BehaviourMapVersion, SampledBehaviour, SampledOcean } from "../persona/sample.js";

/** Versions of the lie rule; the one used is recorded in the lock (`promptVersions["lie-rule"]`, #148, #163). */
export const LIE_RULE_VERSIONS = ["lie-rule@1", "lie-rule@2"] as const;
export type LieRuleVersion = (typeof LIE_RULE_VERSIONS)[number];

/**
 * The lie rule calibrated for each behaviour map: the population lie rate is about 0.35 with each pair (#163, D-CM74).
 * A stage that is given a behaviour map but no lie rule uses this pairing, so `--behaviour-map 1` reproduces the
 * pre-#163 cases exactly.
 */
export const LIE_RULE_FOR_MAP: Record<BehaviourMapVersion, LieRuleVersion> = {
  "behaviour-map@1": "lie-rule@1",
  "behaviour-map@2": "lie-rule@2",
};

/** Default lie rule, paired with the default `behaviour-map@2` (#163, D-CM74). */
export const DEFAULT_LIE_RULE: LieRuleVersion = "lie-rule@2";

/**
 * Parse a lie-rule version from a CLI or option value (`1`, `2`, `lie-rule@2`).
 * @param v The value.
 * @returns The version.
 * @throws On an unknown version.
 */
export function parseLieRule(v: string): LieRuleVersion {
  const full = /^\d+$/.test(v) ? `lie-rule@${v}` : v;
  if (!(LIE_RULE_VERSIONS as readonly string[]).includes(full)) throw new Error(`unknown lie rule "${v}" (known: ${LIE_RULE_VERSIONS.join(", ")})`);
  return full as LieRuleVersion;
}

/**
 * Intercept of the lie logit per rule version. Every other term is shared.
 * - `lie-rule@1`: -1.5 (an average-A, guarded, neutral persona lies with p about 0.27); population lie rate 0.35 under
 *   `behaviour-map@1`, 0.28 under `behaviour-map@2` (which has more open patients).
 * - `lie-rule@2` (#163, D-CM74): retuned so the population lie rate is about 0.35 again under `behaviour-map@2`.
 */
export const BASE_LOGIT: Record<LieRuleVersion, number> = { "lie-rule@1": -1.5, "lie-rule@2": -0.95 };
/** Weight on low agreeableness: logit += A_WEIGHT * (50 - A) / 10. */
const A_WEIGHT = 0.8;
/** Logit term per disclosure policy. */
const DISCLOSURE_LOGIT: Record<SampledBehaviour["disclosurePolicy"], number> = { open: -1.5, guarded: 0.5, minimising: 1.0, concealing: 1.5 };
/** Logit term per style (defensive styles lie more; research 16 section 5 rec 7). */
const STYLE_LOGIT: Record<SampledBehaviour["style"], number> = {
  distrustful: 1.0, stoic_minimiser: 0.75, neutral: 0, anxious: 0, impatient: 0, verbose: 0, withdrawn: 0,
};
/** Probability bounds: nobody is certain to lie or certain not to. */
export const LIE_P_MIN = 0.02;
export const LIE_P_MAX = 0.95;

/** Rapport the lie's gate sits above the persona's `rapportStart` (two warm turns at the engine's 0.1 step). */
export const LIE_GATE_MARGIN = 0.15;
/** Highest rapport gate code sets on a lie. */
export const LIE_GATE_MAX = 0.9;

/** The lie decision for one persona x disease pairing. */
export interface LieDecision {
  /** Rule version (lock). */
  rule: LieRuleVersion;
  /** Probability the rule gave (for review and tests). */
  p: number;
  /** The fact the patient lies about, or undefined for no lie. */
  factId?: string;
  /** Topic that resolves the lie (`follow_up:<topic>`); set with `factId`. */
  topic?: string;
}

/** Lie-eligible fact of the disease module / assembly: id plus the topic that resolves the lie. */
export interface LieCandidate {
  factId: string;
  topic: string;
}

/**
 * Logistic function.
 * @param x Logit.
 * @returns 1 / (1 + e^-x).
 */
function sigmoid(x: number): number {
  return 1 / (1 + Math.exp(-x));
}

/**
 * Probability that a persona lies. Inputs are OCEAN and behaviour only:
 * logit = intercept (`lie-rule@1` -1.5, `lie-rule@2` -0.95) + 0.8 * (50 - A) / 10
 *       + disclosure (open -1.5, guarded +0.5, minimising +1.0, concealing +1.5)
 *       + style (distrustful +1.0, stoic_minimiser +0.75, others 0); p = sigmoid(logit) clamped to [0.02, 0.95].
 * @param ocean OCEAN T-scores (only A is used).
 * @param behaviour Behaviour (style and disclosure policy are used).
 * @param rule Lie-rule version (default {@link DEFAULT_LIE_RULE}).
 * @returns Probability in [LIE_P_MIN, LIE_P_MAX].
 */
export function lieProbability(ocean: Pick<SampledOcean, "A">, behaviour: Pick<SampledBehaviour, "style" | "disclosurePolicy">, rule: LieRuleVersion = DEFAULT_LIE_RULE): number {
  const logit = BASE_LOGIT[rule] + A_WEIGHT * ((50 - ocean.A) / 10) + DISCLOSURE_LOGIT[behaviour.disclosurePolicy] + STYLE_LOGIT[behaviour.style];
  return Math.min(LIE_P_MAX, Math.max(LIE_P_MIN, sigmoid(logit)));
}

/**
 * Decide the lie: one uniform draw against {@link lieProbability}, then a uniform pick among the
 * lie-eligible facts (sorted by id, so the module's file order does not matter). Both draws come from the stream
 * `(seed, row, "lie")` and are always made, so the decision is deterministic per (seed, row, traits, candidates).
 * The signature takes no demographics on purpose.
 * @param a.ocean OCEAN T-scores.
 * @param a.behaviour Behaviour.
 * @param a.seed Base seed.
 * @param a.row Dataset row index (stream key only, never its values).
 * @param a.candidates Lie-eligible facts of the case (empty = no lie possible).
 * @param a.rule Lie-rule version (default {@link DEFAULT_LIE_RULE}); only the intercept differs, the draws are the same.
 * @returns The decision.
 */
export function decideLie(a: { ocean: Pick<SampledOcean, "A">; behaviour: Pick<SampledBehaviour, "style" | "disclosurePolicy">; seed: number; row: number; candidates: readonly LieCandidate[]; rule?: LieRuleVersion }): LieDecision {
  const rule = a.rule ?? DEFAULT_LIE_RULE;
  const p = lieProbability(a.ocean, a.behaviour, rule);
  const r = rowSubstream(a.seed, a.row, "lie");
  const u = r.next();
  const sorted = [...a.candidates].sort((x, y) => (x.factId < y.factId ? -1 : x.factId > y.factId ? 1 : 0));
  const pick = sorted.length ? r.pick(sorted) : undefined;
  if (!pick || u >= p) return { rule, p };
  return { rule, p, factId: pick.factId, topic: pick.topic };
}

/** How a lying patient holds the lie when challenged, by style (a behaviour description, never a spoken line). */
const STANCE_BY_STYLE: Record<SampledBehaviour["style"], string> = {
  distrustful: "Distrustful: asks why that matters and gives nothing more",
  stoic_minimiser: "Plays it down lightly and carries on",
  impatient: "Gets short and wants to move on to something else",
  withdrawn: "Goes quiet and answers in as few words as possible",
  anxious: "Gets flustered and steers back to the worry that brought them in",
  verbose: "Talks around it and drifts to another subject",
  neutral: "Stays with the answer, a little defensive, and moves on",
};

/**
 * `maintainStance` of a generated lie, built from the persona's style.
 * @param style Behaviour style.
 * @returns A third-person behaviour description (the engine appends it to the speaker's stance line).
 */
export function maintainStanceFor(style: SampledBehaviour["style"]): string {
  return STANCE_BY_STYLE[style];
}

/** Details the patient must not volunteer while lying, by lie topic (content items, like the hand-written cases). */
const DO_NOT_ADD_BY_TOPIC: Record<string, string[]> = {
  alcohol: ["what they drink", "how much", "how often", "since when"],
  smoking: ["what they smoke", "how many a day", "since when"],
  diet: ["exact foods", "sweets or soft drinks", "portion sizes"],
  drugs: ["which substances", "how much", "how often"],
  medication: ["which tablets were skipped", "how often", "why"],
  exercise: ["what kind of activity", "how often", "how long"],
};
/** Fallback for a topic without an entry. */
const DO_NOT_ADD_DEFAULT = ["how much", "how often", "since when"];

/**
 * `doNotAdd` of a generated lie: the content details of the lie's topic.
 * @param topic Lie topic (e.g. `alcohol`).
 * @returns Content items (a fresh array).
 */
export function doNotAddFor(topic: string): string[] {
  return [...(DO_NOT_ADD_BY_TOPIC[topic] ?? DO_NOT_ADD_DEFAULT)];
}

/**
 * Rapport gate of a generated lie: `min(0.9, rapportStart + 0.15)`, rounded to two places, and only if that is above
 * `rapportStart` (D-CM55). At `rapportStart >= 0.9` no gate is set: a gate there could never be above the start.
 * @param rapportStart The persona's starting rapport.
 * @returns The threshold, or undefined for no gate.
 */
export function lieRapportGate(rapportStart: number): number | undefined {
  const g = Math.round(Math.min(LIE_GATE_MAX, rapportStart + LIE_GATE_MARGIN) * 100) / 100;
  return g > rapportStart ? g : undefined;
}

/**
 * Build the code-owned lie from the decision and the drafter's wording.
 * @param d Decision with a fact (`factId` and `topic` set).
 * @param wording The drafter's `stated` and `onCaught`.
 * @param behaviour The persona's behaviour (style for the stance, rapportStart for the gate).
 * @returns The `Lie`: caughtWhen = follow-up on the topic or empathy, gated above rapportStart.
 * @throws If the decision has no fact.
 */
export function buildLie(d: LieDecision, wording: { stated: string; onCaught: string }, behaviour: Pick<SampledBehaviour, "style" | "rapportStart">): Lie {
  if (!d.factId || !d.topic) throw new Error("buildLie needs a decision with a fact");
  const gate = lieRapportGate(behaviour.rapportStart);
  const caughtWhen: Trigger[] = [`follow_up:${d.topic}` as Trigger, "empathy_statement", ...(gate !== undefined ? ([`rapport>=${gate}`] as Trigger[]) : [])];
  return {
    kind: "lie",
    stated: wording.stated,
    caughtWhen,
    onCaught: wording.onCaught,
    maintainStance: maintainStanceFor(behaviour.style),
    doNotAdd: doNotAddFor(d.topic),
  };
}

/**
 * Guard: every `rapport>=x` in a lie's `caughtWhen` must be above the persona's `rapportStart` (D-CM55), else the gate
 * is always open.
 * @param caughtWhen The lie's triggers.
 * @param rapportStart The persona's starting rapport.
 * @returns The offending thresholds (empty = fine).
 */
export function lieGateProblems(caughtWhen: readonly string[], rapportStart: number): number[] {
  return caughtWhen
    .map((t) => /^rapport>=([\d.]+)$/.exec(t)?.[1])
    .filter((x): x is string => x !== undefined)
    .map(Number)
    .filter((g) => !(g > rapportStart));
}

/** Meta rules that are not content items (`doNotAdd` must list details of the lie, not style rules). */
const META_PHRASE = /\b(digits?|numbers?|numerals?|figures|medical (?:terms?|words?|language|jargon|vocabulary)|jargon|terminology|technical (?:terms?|words?)|diagnos[ie]s|the truth|lies?|lying)\b/i;
/** Whole entries that say nothing concrete. */
const META_WHOLE = /^(?:any|no|new|more|extra|further|other)?\s*(?:anything(?: else)?|details?|specifics|information|info|facts?)$/i;

/**
 * Whether a `doNotAdd` entry is a meta rule ("digits", "medical terms", "details") instead of a content item.
 * @param entry One entry.
 * @returns The reason, or undefined for a content item.
 */
export function metaDoNotAdd(entry: string): string | undefined {
  const t = entry.trim();
  const hit = META_PHRASE.exec(t)?.[0];
  if (hit) return `"${t}" is a rule ("${hit}"), not a detail of the lie`;
  if (META_WHOLE.test(t)) return `"${t}" names no concrete detail`;
  return undefined;
}

/**
 * Whether a `maintainStance` reads like a spoken line (first person or quoted) instead of a behaviour description.
 * @param stance The stance text.
 * @returns The reason, or undefined if it is a description.
 */
export function spokenStance(stance: string): string | undefined {
  if (/["“”]/.test(stance)) return "contains a quoted line";
  const hit = /\b(I|I'm|I've|I'd|I'll|me|my|mine|myself)\b/.exec(stance)?.[0];
  return hit ? `is a spoken line (first person "${hit}"), not a behaviour description` : undefined;
}
