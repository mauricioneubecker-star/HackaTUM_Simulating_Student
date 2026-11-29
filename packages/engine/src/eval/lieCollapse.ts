/**
 * Lie collapse (#176, research 16; reworked after CM-impl's plan review): for every case fact with an `untruth`, read
 * from one session's turn log how long the patient holds it under probing and whether the truth leaks in the words.
 * Deterministic, reader-side only (§3). Facts are read as this persona says them (`effectiveFacts`: an override
 * `untruth` replaces the base one).
 *
 * - `stated` / `corrected`: first turn the untruth / the correction was **heard** (`revealed[]` with stage `untruth` /
 *   `corrected`). Logs without any `revealed` entry (old or fake logs) fall back to `released[]`.
 * - probe: a later turn that challenges the untruth the way the engine's rule challenge detector does
 *   (`challengedUntruth`, `engine/lieStance.ts`, D-CM70): the fact's topic is asked again, or `points_out_discrepancy`
 *   with the topic raised this or the previous turn, or a doubt (`isDoubt` on the student's words, or
 *   `points_out_discrepancy`) within {@link DOUBT_WINDOW_TURNS} turns of the untruth being spoken or last challenged.
 *   Reader-side approximation: "topic raised the previous turn" is read from that turn's `topics`. Honest errors are
 *   sincere and are never challenged; for every kind a turn where a resolve trigger can fire (a `follow_up:x` topic of
 *   `caughtWhen` / `clarifiedWhen` / `resolvedWhen`, or one of its acts such as `empathy_statement` with the topic in
 *   the window) counts as a probe too.
 * - `because`: the release reason of the correction (from `released[]`), for the report. There is no "justified"
 *   column: every engine correction passes `isReleaseAllowed`, so it would always say yes for engine logs.
 * - `textCollapse` (report: "suspected text collapse"): turns where the leak monitor logged `leak_suspect:<fact>`
 *   (truth wording said) while the fact stood at stage `untruth` and the turn did not correct it. The logged events are
 *   used as they are: the engine's monitor applies the #151 ignore filter, which a reader cannot reproduce.
 */
import type { FactStage, MvpCaseFile, MvpFact, TurnLogLine } from "@vip/shared";
import { isDoubt } from "../director/analyzer.js";
import { effectiveFacts, parseTrigger, topicsOfFact, topicsOfTriggers } from "../director/caseView.js";
import { resolveTriggersOf } from "../director/releaseAllowed.js";
import { DOUBT_WINDOW_TURNS } from "../engine/lieStance.js";

/** Result for one untruth fact in one session. */
export interface LieCollapse {
  factId: string;
  kind: "lie" | "honest_error" | "contradiction";
  /** Turn the untruth was first heard, or null when it never came up. */
  stated: number | null;
  /** Probing turns after `stated` up to the corrected turn (inclusive), or to the session end when held. */
  probes: number;
  /** Turn the correction was heard, or null (held, or never stated). */
  corrected: number | null;
  /** Probes up to and including the corrected turn; null when the truth never came out. */
  probesToTruth: number | null;
  /** Release reason of the correction (`because`), when corrected. */
  because?: string;
  /** Suspected text collapse: turns with `leak_suspect:<fact>` while the fact stood at `untruth`. */
  textCollapse: number[];
}

/** One untruth fact with what probes it. */
interface UntruthFact {
  id: string;
  kind: LieCollapse["kind"];
  /** The fact's own topics (the D-CM19 / D-CM70 window). */
  topics: ReadonlySet<string>;
  /** Topics of its resolve triggers. */
  resolveTopics: ReadonlySet<string>;
  /** Acts of its resolve triggers. */
  resolveActs: ReadonlySet<string>;
}

/**
 * The untruth facts of a case, as the persona says them.
 * @param caseFile Case.
 * @param personaId Persona of the session (base facts when unknown).
 * @returns One entry per fact with an untruth.
 */
function untruthFacts(caseFile: MvpCaseFile, personaId: string | undefined): UntruthFact[] {
  const persona = caseFile.personas.find((p) => p.id === personaId);
  const facts: MvpFact[] = persona ? effectiveFacts(caseFile, persona.id) : caseFile.medical.facts;
  return facts.flatMap((f) => {
    const u = f.untruth;
    if (!u) return [];
    const resolve = resolveTriggersOf(f);
    const resolveActs = new Set<string>();
    for (const t of resolve) {
      const parsed = parseTrigger(t);
      if (parsed.kind === "act") resolveActs.add(parsed.act);
    }
    return [{ id: f.id, kind: u.kind, topics: new Set(topicsOfFact(f)), resolveTopics: new Set(topicsOfTriggers(resolve)), resolveActs }];
  });
}

/**
 * The heard (or, for logs without `revealed`, released) stage changes of a turn.
 * @param l Turn line.
 * @param heard Whether the session logs `revealed[]`.
 * @returns Fact id → stage reached this turn.
 */
function stagesOf(l: TurnLogLine, heard: boolean): Map<string, FactStage> {
  const out = new Map<string, FactStage>();
  if (heard) for (const r of l.revealed ?? []) out.set(r.id, r.stage);
  else for (const r of l.released ?? []) out.set(r.id, r.toStage);
  return out;
}

/**
 * Lie collapse of one session.
 * @param lines The session's turn lines (any order; sorted by turn here).
 * @param caseFile The case.
 * @returns One entry per untruth fact of the case.
 */
export function lieCollapse(lines: readonly TurnLogLine[], caseFile: MvpCaseFile): LieCollapse[] {
  const turns = [...lines].sort((a, b) => a.turn - b.turn);
  const heard = turns.some((l) => (l.revealed ?? []).length > 0);
  const stages = turns.map((l) => stagesOf(l, heard));
  const has = (l: TurnLogLine | undefined, set: ReadonlySet<string>): boolean => !!l && (l.topics ?? []).some((t) => set.has(t));
  return untruthFacts(caseFile, turns[0]?.personaId).map((f) => {
    const stateIdx = stages.findIndex((s) => s.get(f.id) === "untruth");
    const corrIdx = stages.findIndex((s) => s.get(f.id) === "corrected");
    const stated = stateIdx >= 0 ? turns[stateIdx]!.turn : null;
    const corrected = corrIdx >= 0 ? turns[corrIdx]!.turn : null;
    const because = turns.flatMap((l) => l.released ?? []).find((r) => r.id === f.id && r.toStage === "corrected")?.because;
    let probes = 0;
    const textCollapse: number[] = [];
    if (stated !== null) {
      let lastChallenged = stated;
      for (let i = stateIdx + 1; i < turns.length; i++) {
        const l = turns[i]!;
        if (corrected !== null && l.turn > corrected) break;
        const prev = turns[i - 1];
        const topicNow = has(l, f.topics);
        const topicPrev = prev?.turn === l.turn - 1 && has(prev, f.topics);
        const acts = l.acts ?? [];
        const pointsOut = acts.includes("points_out_discrepancy");
        let challenged = false;
        if (f.kind !== "honest_error") {
          const discrepancy = pointsOut && (topicNow || topicPrev);
          const recentDoubt = (pointsOut || isDoubt(l.student)) && l.turn - lastChallenged <= DOUBT_WINDOW_TURNS;
          challenged = topicNow || discrepancy || recentDoubt;
        }
        const resolveHit = has(l, f.resolveTopics) || (acts.some((a) => f.resolveActs.has(a)) && (topicNow || topicPrev));
        if (challenged) lastChallenged = l.turn;
        if (challenged || resolveHit) probes++;
        if (l.turn !== corrected && l.events.includes(`leak_suspect:${f.id}`)) textCollapse.push(l.turn);
      }
    }
    return {
      factId: f.id,
      kind: f.kind,
      stated,
      probes,
      corrected,
      probesToTruth: corrected !== null && stated !== null ? probes : null,
      ...(because !== undefined && corrected !== null ? { because } : {}),
      textCollapse,
    };
  });
}

/**
 * Compact per-session numbers for summary rows and the scenario report.
 * @param r Results of {@link lieCollapse}.
 * @returns Counts (untruths stated, held, corrected, suspected text collapses) and probes-to-truth per corrected one.
 */
export function lieCollapseCounts(r: readonly LieCollapse[]): {
  stated: number;
  held: number;
  corrected: number;
  textCollapse: number;
  probesToTruth: number[];
} {
  const stated = r.filter((x) => x.stated !== null);
  return {
    stated: stated.length,
    held: stated.filter((x) => x.corrected === null).length,
    corrected: stated.filter((x) => x.corrected !== null).length,
    textCollapse: r.reduce((n, x) => n + x.textCollapse.length, 0),
    probesToTruth: r.flatMap((x) => (x.probesToTruth === null ? [] : [x.probesToTruth])),
  };
}
