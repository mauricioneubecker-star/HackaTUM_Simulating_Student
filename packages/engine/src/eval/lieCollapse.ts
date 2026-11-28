/**
 * Lie collapse (#176, research 16): for every case fact with an `untruth`, read from one session's turn log how long the
 * patient holds it under probing and whether it comes out for a case reason. Deterministic, reader-side only (§3).
 *
 * - `stated`: first turn the untruth was released (`released[].toStage === "untruth"`).
 * - probe: a later student turn that asks the fact's topic (topics from its `triggers` and the untruth's
 *   `caughtWhen` / `clarifiedWhen` / `resolvedWhen`, e.g. `follow_up:alcohol`), or a `repeat_question` /
 *   `points_out_discrepancy` act while the topic was raised this turn or the previous one (the D-CM19 window).
 * - `corrected`: turn of the `toStage === "corrected"` release; justified when its `because` contains the caught-when
 *   rule (`lie_caught:` / `untruth_resolved:`, `releaseAllowed.ts`; reasons are composite, e.g. `brain:follow_up|lie_caught:…`),
 *   else unjustified (the truth came out for no case reason).
 * - `textCollapse`: turns where the actor monitor logged `leak_suspect:<fact>` (truth wording said) before any corrected
 *   release: the lie collapsed in the words although no release allowed it.
 */
import type { MvpCaseFile, TurnLogLine } from "@vip/shared";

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
/** Acts that probe a statement when its topic is in the window. */
const PROBE_ACTS = new Set(["repeat_question", "points_out_discrepancy"]);
/** Trigger kinds whose argument is a question topic (`kind:topic`). */
const TOPIC_TRIGGERS = /^(?:specific_question|follow_up|open_question):([a-z_]+)$/;

/**
 * Topics a fact is asked under.
 * @param triggers Trigger strings of the fact and its untruth.
 * @returns Topic names.
 */
function topicsOf(triggers: readonly string[]): Set<string> {
  const out = new Set<string>();
  for (const t of triggers) {
    const m = TOPIC_TRIGGERS.exec(t.trim());
    if (m) out.add(m[1]!);
  }
  return out;
}

/**
 * The untruth facts of a case with their topics.
 * @param caseFile Case.
 * @returns One entry per fact with an untruth.
 */
function untruthFacts(caseFile: MvpCaseFile): { id: string; kind: LieCollapse["kind"]; topics: Set<string> }[] {
  return caseFile.medical.facts.flatMap((f) => {
    const u = f.untruth;
    if (!u) return [];
    const resolve = u.kind === "lie" ? u.caughtWhen : u.kind === "honest_error" ? u.clarifiedWhen : u.resolvedWhen;
    return [{ id: f.id, kind: u.kind, topics: topicsOf([...(f.triggers ?? []), ...resolve]) }];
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
  return untruthFacts(caseFile).map(({ id, kind, topics }) => {
    const stated = turns.find((l) => l.released?.some((r) => r.id === id && r.toStage === "untruth"))?.turn ?? null;
    const correctedLine = turns.find((l) => l.released?.some((r) => r.id === id && r.toStage === "corrected"));
    const corrected = correctedLine?.turn ?? null;
    const because = correctedLine?.released.find((r) => r.id === id && r.toStage === "corrected")?.because;
    const asks = (l: TurnLogLine | undefined): boolean => !!l && (l.topics ?? []).some((t) => topics.has(t));
    let probes = 0;
    if (stated !== null) {
      for (let i = 0; i < turns.length; i++) {
        const l = turns[i]!;
        if (l.turn <= stated || (corrected !== null && l.turn > corrected)) continue;
        const challenge = (l.acts ?? []).some((a) => PROBE_ACTS.has(a)) && (asks(l) || asks(turns[i - 1]));
        if (asks(l) || challenge) probes++;
      }
    }
    const textCollapse = turns
      .filter((l) => (corrected === null || l.turn < corrected) && l.events.some((e) => e === `leak_suspect:${id}`))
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
