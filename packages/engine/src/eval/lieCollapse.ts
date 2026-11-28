/**
 * Lie collapse (#176, research 16): for every case fact with an `untruth`, read from one session's turn log how long the
 * patient holds it under probing and whether it comes out for a case reason. Deterministic, reader-side only (§3).
 *
 * - `stated`: first turn the untruth was released (`released[].toStage === "untruth"`).
 * Facts are read as this persona says them (`effectiveFacts`: a `factOverrides[id].untruth` replaces the base one).
 *
 * - `stated`: first turn the untruth was released (`released[].toStage === "untruth"`).
 * - probe: a later student turn that asks the fact's topic (topics of its `triggers` and of the untruth's
 *   `caughtWhen` / `clarifiedWhen` / `resolvedWhen`, e.g. `follow_up:alcohol`), or a challenge act (`repeat_question`,
 *   `points_out_discrepancy`, or an act among the resolve triggers, e.g. `empathy_statement`, `asks_medication_list`)
 *   while the fact's own topic was raised this turn or the previous one (the D-CM19 window, as `releaseAllowed.ts`).
 * - `corrected`: turn of the `toStage === "corrected"` release; justified when its `because` contains the caught-when
 *   rule (`lie_caught:` / `untruth_resolved:`, `releaseAllowed.ts`; reasons are composite, e.g. `brain:follow_up|lie_caught:…`),
 *   else unjustified. Every engine release passes `isReleaseAllowed`, so for engine logs this is a guard-regression
 *   check (a release path that skips the caught-when rule); fakes and other speakers show up as unjustified.
 * - `textCollapse`: turns after `stated` where the actor monitor logged `leak_suspect:<fact>` (truth wording said)
 *   before any corrected release: the lie collapsed in the words although no release allowed it. This is the real
 *   collapse signal.
 */
import type { MvpCaseFile, MvpFact, TurnLogLine } from "@vip/shared";
import { effectiveFacts, parseTrigger, topicsOfFact, topicsOfTriggers } from "../director/caseView.js";
import { resolveTriggersOf } from "../director/releaseAllowed.js";

/** Result for one untruth fact in one session. */
export interface LieCollapse {
  factId: string;
  kind: "lie" | "honest_error" | "contradiction";
  /** Turn the untruth was first released, or null when it never came up. */
  stated: number | null;
  /** Probing turns after `stated` up to the corrected turn (inclusive), or to the session end when held. */
  probes: number;
  /** Turn of the corrected release, or null (held, or never stated). */
  corrected: number | null;
  /** Probes up to and including the corrected turn; null when the truth never came out. */
  probesToTruth: number | null;
  /** Release reason of the correction (`because`), when corrected. */
  because?: string;
  /** Corrected for a case reason (caught-when / clarified-when / resolved-when fired); null when not corrected. */
  justified: boolean | null;
  /** Turns with `leak_suspect:<fact>` before the correction (truth said without a release). */
  textCollapse: number[];
}

/** The caught-when rule in a (possibly composite, `brain:…|lie_caught:…`) release reason. */
const JUSTIFIED = /(?:^|\|)(?:lie_caught|untruth_resolved):/;
/** Acts that probe a statement when the fact's topic is in the window (besides the resolve triggers' own acts). */
const PROBE_ACTS = ["repeat_question", "points_out_discrepancy"];

/**
 * The untruth facts of a case, as the persona says them, with the topics and acts that probe them.
 * @param caseFile Case.
 * @param personaId Persona of the session (base facts when unknown).
 * @returns One entry per fact with an untruth.
 */
function untruthFacts(
  caseFile: MvpCaseFile,
  personaId: string | undefined,
): { id: string; kind: LieCollapse["kind"]; window: Set<string>; asks: Set<string>; acts: Set<string> }[] {
  const persona = caseFile.personas.find((p) => p.id === personaId);
  const facts: MvpFact[] = persona ? effectiveFacts(caseFile, persona.id) : caseFile.medical.facts;
  return facts.flatMap((f) => {
    const u = f.untruth;
    if (!u) return [];
    const resolve = resolveTriggersOf(f);
    const window = new Set<string>(topicsOfFact(f));
    const asks = new Set<string>([...window, ...topicsOfTriggers(resolve)]);
    const acts = new Set<string>(PROBE_ACTS);
    for (const t of resolve) {
      const parsed = parseTrigger(t);
      if (parsed.kind === "act") acts.add(parsed.act);
    }
    return [{ id: f.id, kind: u.kind, window, asks, acts }];
  });
}

/**
 * Lie collapse of one session.
 * @param lines The session's turn lines (any order; sorted by turn here).
 * @param caseFile The case.
 * @returns One entry per untruth fact of the case.
 */
export function lieCollapse(lines: readonly TurnLogLine[], caseFile: MvpCaseFile): LieCollapse[] {
  const turns = [...lines].sort((a, b) => a.turn - b.turn);
  return untruthFacts(caseFile, turns[0]?.personaId).map(({ id, kind, window, asks: askTopics, acts }) => {
    const stated = turns.find((l) => l.released?.some((r) => r.id === id && r.toStage === "untruth"))?.turn ?? null;
    const correctedLine = turns.find((l) => l.released?.some((r) => r.id === id && r.toStage === "corrected"));
    const corrected = correctedLine?.turn ?? null;
    const because = correctedLine?.released.find((r) => r.id === id && r.toStage === "corrected")?.because;
    const has = (l: TurnLogLine | undefined, set: Set<string>): boolean => !!l && (l.topics ?? []).some((t) => set.has(t));
    let probes = 0;
    if (stated !== null) {
      for (let i = 0; i < turns.length; i++) {
        const l = turns[i]!;
        if (l.turn <= stated || (corrected !== null && l.turn > corrected)) continue;
        const prev = turns[i - 1];
        const inWindow = has(l, window) || (prev?.turn === l.turn - 1 && has(prev, window));
        const challenge = (l.acts ?? []).some((a) => acts.has(a)) && inWindow;
        if (has(l, askTopics) || challenge) probes++;
      }
    }
    const textCollapse =
      stated === null
        ? []
        : turns
            .filter((l) => l.turn > stated && (corrected === null || l.turn < corrected))
            .filter((l) => l.events.some((e) => e === `leak_suspect:${id}`))
            .map((l) => l.turn);
    return {
      factId: id,
      kind,
      stated,
      probes,
      corrected,
      probesToTruth: corrected !== null && stated !== null ? probes : null,
      ...(because !== undefined ? { because } : {}),
      justified: corrected === null ? null : JUSTIFIED.test(because ?? ""),
      textCollapse,
    };
  });
}

/**
 * Compact per-session numbers for summary rows and the scenario report.
 * @param r Results of {@link lieCollapse}.
 * @returns Counts (lies stated, held, corrected, unjustified, text collapses) and probes-to-truth per corrected lie.
 */
export function lieCollapseCounts(r: readonly LieCollapse[]): {
  stated: number;
  held: number;
  corrected: number;
  unjustified: number;
  textCollapse: number;
  probesToTruth: number[];
} {
  const stated = r.filter((x) => x.stated !== null);
  return {
    stated: stated.length,
    held: stated.filter((x) => x.corrected === null).length,
    corrected: stated.filter((x) => x.corrected !== null).length,
    unjustified: r.filter((x) => x.justified === false).length,
    textCollapse: r.reduce((n, x) => n + x.textCollapse.length, 0),
    probesToTruth: r.flatMap((x) => (x.probesToTruth === null ? [] : [x.probesToTruth])),
  };
}
