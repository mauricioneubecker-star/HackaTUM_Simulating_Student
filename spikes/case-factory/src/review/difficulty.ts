/**
 * Difficulty tags derived from case content (#161): lie, gated facts, behaviour and hidden ICE. Pure and deterministic;
 * derived on demand, never written into the case (no contract change). The weights are a heuristic until they are
 * calibrated on student runs (#161 "calibrated later").
 */
import type { MvpCaseFile, MvpFact, MvpPersona } from "@vip/shared";

/** A fact as one persona plays it (persona `factOverrides` applied). */
export type PersonaFact = MvpFact;

/**
 * The case's facts with one persona's overrides applied.
 * @param c Case file.
 * @param p Persona.
 * @returns Merged facts in case order.
 */
export function personaFacts(c: MvpCaseFile, p: MvpPersona): PersonaFact[] {
  return c.medical.facts.map((f) => ({ ...f, ...(p.factOverrides?.[f.id] ?? {}) }) as PersonaFact);
}

/** Rapport thresholds of a trigger list (`rapport>=x`). */
export function rapportGates(triggers: readonly string[] | undefined): number[] {
  return (triggers ?? []).map((t) => /^rapport>=([\d.]+)$/.exec(t)?.[1]).filter((x): x is string => x !== undefined).map(Number);
}

/**
 * Whether a fact needs more than one direct question: a vague first stage, a rapport reveal or gate, a follow-up
 * trigger, or an untruth (#161 "gated facts").
 * @param f Fact (persona overrides applied).
 * @returns True if gated.
 */
export function isGatedFact(f: PersonaFact): boolean {
  if (f.untruth) return true;
  if (f.reveal === "vague_then_full" || f.reveal === "rapport") return true;
  return (f.triggers ?? []).some((t) => t.startsWith("follow_up:") || t.startsWith("rapport>="));
}

/**
 * Whether a persona lies (some fact carries an untruth of kind `lie`).
 * @param facts Persona facts.
 * @returns True if the persona lies.
 */
export function hasLie(facts: readonly PersonaFact[]): boolean {
  return facts.some((f) => f.untruth?.kind === "lie");
}

/** Difficulty of one persona of a case. */
export interface Difficulty {
  personaId: string;
  level: "easy" | "medium" | "hard";
  /** Sum of the points below. */
  score: number;
  /** Human-readable tags, e.g. `lie`, `gated-facts:3`, `behaviour:distrustful/guarded`, `hidden-ice:2`. */
  tags: string[];
  /** Points per driver (for review). */
  points: Record<string, number>;
}

/** Points per style and disclosure policy (heuristic; defensive styles are harder to interview). */
const STYLE_POINTS: Record<string, number> = { distrustful: 2, withdrawn: 2, impatient: 1, stoic_minimiser: 1, anxious: 0.5, verbose: 0.5, neutral: 0 };
const DISCLOSURE_POINTS: Record<string, number> = { concealing: 2, minimising: 1, guarded: 1, open: 0 };

/** Level cut-points on the score: easy up to 2.5, medium up to 5.5, else hard. */
export const DIFFICULTY_CUTS = { easy: 2.5, medium: 5.5 } as const;

/**
 * Difficulty of one persona (heuristic, #161). Points: lie 2; gated facts 1 each (max 3); style (distrustful or
 * withdrawn 2, impatient or stoic 1, anxious or verbose 0.5); disclosure (concealing 2, guarded or minimising 1);
 * hidden ICE (not spontaneous) 0.5 each, rapport-gated ICE 1 more each; rapportStart below 0.4: 1.
 * @param c Case file.
 * @param p Persona.
 * @returns Level, score, tags and points.
 */
export function difficultyOf(c: MvpCaseFile, p: MvpPersona): Difficulty {
  const facts = personaFacts(c, p);
  const b = p.personality?.behaviour;
  const lie = hasLie(facts);
  const gated = facts.filter(isGatedFact).length;
  const ice = p.ice ?? [];
  const hidden = ice.filter((i) => i.reveal !== "spontaneous").length;
  const rapportIce = ice.filter((i) => i.reveal === "rapport" || rapportGates(i.unlock).length > 0).length;
  const lowRapport = b !== undefined && b.rapportStart < 0.4;
  const points: Record<string, number> = {
    lie: lie ? 2 : 0,
    gatedFacts: Math.min(3, gated),
    style: STYLE_POINTS[b?.style ?? "neutral"] ?? 0,
    disclosure: DISCLOSURE_POINTS[b?.disclosurePolicy ?? "open"] ?? 0,
    hiddenIce: 0.5 * hidden + rapportIce,
    lowRapport: lowRapport ? 1 : 0,
  };
  const score = Object.values(points).reduce((a, x) => a + x, 0);
  const tags = [
    ...(lie ? ["lie"] : []),
    `gated-facts:${gated}`,
    ...(b ? [`behaviour:${b.style}/${b.disclosurePolicy}`] : []),
    `hidden-ice:${hidden}`,
    ...(rapportIce ? [`rapport-ice:${rapportIce}`] : []),
    ...(lowRapport ? ["low-rapport"] : []),
  ];
  const level = score <= DIFFICULTY_CUTS.easy ? "easy" : score <= DIFFICULTY_CUTS.medium ? "medium" : "hard";
  return { personaId: p.id, level, score, tags, points };
}
