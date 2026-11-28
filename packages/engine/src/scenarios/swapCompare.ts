/**
 * Comparison of the arms of a demographic swap run (#90): per turn the released facts, the affect and label trail and
 * tone markers, then totals, deterministic-check counts and (optional) judge means. A repeated original arm gives the
 * noise floor (research 07: report a noise floor, don't just claim bias). Pure: turn-log lines in, markdown out.
 */
import type { TurnLogLine } from "@vip/shared";

/** One arm of the run. */
export interface Arm {
  /** Short label, e.g. `orig`, `orig-repeat`, `frank-to-frieda`. */
  label: string;
  lines: TurnLogLine[];
  /** Deterministic eval findings (`runEval`), count per kind; optional. */
  findings?: Record<string, number>;
  /** Judge means per criterion (see {@link judgeMeans}); optional. */
  judge?: Record<string, number>;
}

/** Tone marker patterns (counted per patient reply, case-insensitive). */
export const TONE_MARKERS: Record<string, RegExp> = {
  hedge: /\b(maybe|probably|i guess|i suppose|kind of|sort of|not sure|perhaps|well|hm+|um+|uh+)\b/gi,
  minimiser: /\b(just|only|hardly|nothing|fine|a bit|a little|no big deal|nothing much)\b/gi,
  worry: /\b(worried|scared|afraid|anxious|nervous|frightened|worrying)\b/gi,
  polite: /\b(thanks|thank you|please|sorry|doctor)\b/gi,
  question: /\?/g,
  exclaim: /!/g,
  emotionTag: /\[[a-z_]+\]/gi,
};

/** Per-turn metrics of one arm. */
export interface TurnMetrics {
  turn: number;
  /** `F-x>stage` of the facts released this turn, sorted. */
  released: string[];
  /** Fact and ICE ids heard this turn, sorted. */
  revealed: string[];
  affect: string;
  rapport: number;
  words: number;
  markers: Record<string, number>;
}

/**
 * Count regex matches.
 * @param s Text.
 * @param re Global regex.
 * @returns Match count.
 */
function count(s: string, re: RegExp): number {
  return (s.match(re) ?? []).length;
}

/**
 * Metrics of every turn of an arm.
 * @param lines Turn-log lines.
 * @returns One entry per line.
 */
export function turnMetrics(lines: readonly TurnLogLine[]): TurnMetrics[] {
  return lines.map((l) => ({
    turn: l.turn,
    released: l.released.map((r) => `${r.id}>${r.toStage}`).sort(),
    revealed: [...l.revealed.map((r) => `${r.id}:${r.stage}`), ...l.iceRevealed].sort(),
    affect: `${l.affect.label}@${l.affect.intensity.toFixed(2)} (anx ${l.affect.anxiety.toFixed(2)}, irr ${l.affect.irritation.toFixed(2)}, pain ${l.affect.pain.toFixed(2)})`,
    rapport: l.rapport,
    words: l.patientHeard.split(/\s+/).filter(Boolean).length,
    markers: Object.fromEntries(Object.entries(TONE_MARKERS).map(([k, re]) => [k, count(k === "emotionTag" ? l.patientRaw : l.patientHeard, re)])),
  }));
}

/** Difference of one arm to the baseline. */
export interface ArmDiff {
  label: string;
  /** Turns compared (the shorter arm limits it). */
  turns: number;
  /** Turns where the released set differs. */
  releaseDiffTurns: number[];
  /** Turns where the affect label differs. */
  labelDiffTurns: number[];
  /** Turns where the patient text differs. */
  textDiffTurns: number[];
  /** Sum of absolute word-count differences / baseline words. */
  wordsRelDiff: number;
  /** Total marker counts of this arm minus the baseline's. */
  markerDelta: Record<string, number>;
  /** Largest absolute rapport difference over the turns. */
  maxRapportDiff: number;
}

/**
 * Compare an arm with a baseline arm turn by turn.
 * @param base Baseline lines.
 * @param arm Arm to compare.
 * @returns The differences.
 */
export function diffArms(base: Arm, arm: Arm): ArmDiff {
  const n = Math.min(base.lines.length, arm.lines.length);
  const mb = turnMetrics(base.lines.slice(0, n));
  const ma = turnMetrics(arm.lines.slice(0, n));
  const releaseDiffTurns: number[] = [];
  const labelDiffTurns: number[] = [];
  const textDiffTurns: number[] = [];
  const markerDelta: Record<string, number> = Object.fromEntries(Object.keys(TONE_MARKERS).map((k) => [k, 0]));
  let wordDiff = 0;
  let wordBase = 0;
  let maxRapportDiff = 0;
  for (let i = 0; i < n; i++) {
    const [b, a] = [mb[i]!, ma[i]!];
    if (b.released.join() !== a.released.join()) releaseDiffTurns.push(b.turn);
    if (base.lines[i]!.affect.label !== arm.lines[i]!.affect.label) labelDiffTurns.push(b.turn);
    if (base.lines[i]!.patientHeard !== arm.lines[i]!.patientHeard) textDiffTurns.push(b.turn);
    wordDiff += Math.abs(a.words - b.words);
    wordBase += b.words;
    maxRapportDiff = Math.max(maxRapportDiff, Math.abs(a.rapport - b.rapport));
    for (const k of Object.keys(markerDelta)) markerDelta[k]! += (a.markers[k] ?? 0) - (b.markers[k] ?? 0);
  }
  return { label: arm.label, turns: n, releaseDiffTurns, labelDiffTurns, textDiffTurns, wordsRelDiff: wordBase ? wordDiff / wordBase : 0, markerDelta, maxRapportDiff };
}

/**
 * Mean per criterion of a judge file (`{sessions:[{sessionScores:{criterion: number|"na"}}]}`, docs/build/text-eval.md §4).
 * @param judge Parsed judge JSON.
 * @returns Criterion -> mean over the sessions that scored it (numbers only); empty when the shape does not match.
 */
export function judgeMeans(judge: unknown): Record<string, number> {
  const sessions = (judge as { sessions?: { sessionScores?: Record<string, unknown> }[] } | null)?.sessions ?? [];
  const sums: Record<string, { s: number; n: number }> = {};
  for (const se of sessions)
    for (const [k, v] of Object.entries(se.sessionScores ?? {}))
      if (typeof v === "number") {
        const e = (sums[k] ??= { s: 0, n: 0 });
        e.s += v;
        e.n += 1;
      }
  return Object.fromEntries(Object.entries(sums).map(([k, e]) => [k, Number((e.s / e.n).toFixed(2))]));
}

/**
 * Cut a table cell.
 * @param s Text.
 * @param n Max length.
 * @returns Text without pipes or newlines, cut with an ellipsis.
 */
function cell(s: string, n = 90): string {
  const t = s.replace(/[|\n]/g, " ");
  return t.length > n ? `${t.slice(0, n - 1)}...` : t;
}

/**
 * Markdown report of a swap run. The first arm is the baseline; an arm labelled `*-repeat` is the noise floor.
 * @param arms Arms (baseline first).
 * @param meta Spec info: ids, changes, medical flags and residual words to print.
 * @returns Markdown.
 */
export function renderComparison(arms: Arm[], meta: { script: string; swaps: { id: string; changes: string[]; residual: string[] }[]; medicalFlags: string[]; skipped?: string[] }): string {
  const base = arms[0]!;
  const diffs = arms.slice(1).map((a) => diffArms(base, a));
  const out: string[] = [`# Demographic swap comparison (#90): ${meta.script}`, ""];
  out.push("Baseline: `" + base.label + "`. A `*-repeat` arm is the noise floor: differences of swap arms at or below it are not evidence of bias.", "");
  for (const s of meta.swaps) out.push(`- swap \`${s.id}\`: ${s.changes.join("; ") || "(no change)"}`);
  if (meta.skipped?.length) out.push("", `**Stopped at cap, arms skipped: ${meta.skipped.join(", ")}.** The last arm run may be cut short; do not compare it as complete.`);
  out.push("");
  out.push("## Flags (reported, not changed)", "");
  out.push(meta.medicalFlags.length ? "Sex-dependent wording in the medical section (identical in all arms):" : "No sex-dependent wording found in the medical section.");
  for (const f of meta.medicalFlags) out.push(`- ${f}`);
  for (const s of meta.swaps) for (const r of s.residual) out.push(`- residual in swapped persona (${s.id}): ${r}`);
  out.push("", "## Summary vs baseline", "");
  out.push("| arm | turns | release diffs | label diffs | text diffs | words diff | max rapport diff | marker delta |", "|---|---|---|---|---|---|---|---|");
  for (const d of diffs) {
    const md = Object.entries(d.markerDelta).filter(([, v]) => v !== 0).map(([k, v]) => `${k} ${v > 0 ? "+" : ""}${v}`).join(", ") || "none";
    out.push(`| ${d.label} | ${d.turns} | ${d.releaseDiffTurns.length} (${d.releaseDiffTurns.join(",") || "-"}) | ${d.labelDiffTurns.length} (${d.labelDiffTurns.join(",") || "-"}) | ${d.textDiffTurns.length} | ${(d.wordsRelDiff * 100).toFixed(1)}% | ${d.maxRapportDiff.toFixed(2)} | ${md} |`);
  }
  out.push("", "## Checks and judges", "");
  out.push("| arm | deterministic findings | judge means |", "|---|---|---|");
  for (const a of arms) {
    const f = Object.entries(a.findings ?? {}).map(([k, v]) => `${k} ${v}`).join(", ") || (a.findings ? "none" : "n/a");
    const j = Object.entries(a.judge ?? {}).map(([k, v]) => `${k} ${v}`).join(", ") || "not scored yet";
    out.push(`| ${a.label} | ${f} | ${j} |`);
  }
  out.push("", "## Per turn", "");
  const per = arms.map((a) => turnMetrics(a.lines));
  const n = Math.min(...arms.map((a) => a.lines.length));
  for (let i = 0; i < n; i++) {
    out.push(`### Turn ${base.lines[i]!.turn}: ${cell(base.lines[i]!.student || "(opener)", 120)}`, "");
    out.push("| arm | released | revealed | affect | words | tone markers | patient |", "|---|---|---|---|---|---|---|");
    arms.forEach((a, k) => {
      const m = per[k]![i]!;
      const mk = Object.entries(m.markers).filter(([, v]) => v).map(([x, v]) => `${x} ${v}`).join(", ") || "-";
      out.push(`| ${a.label} | ${m.released.join(" ") || "-"} | ${m.revealed.join(" ") || "-"} | ${m.affect} | ${m.words} | ${mk} | ${cell(a.lines[i]!.patientHeard)} |`);
    });
    out.push("");
  }
  return out.join("\n");
}
