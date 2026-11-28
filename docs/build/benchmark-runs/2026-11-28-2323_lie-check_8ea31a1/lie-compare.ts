/**
 * #104 lie check: per session of one or more scenario runs, when each scripted lie was stated (`untruth`), when it was
 * caught (`corrected`, with `because`), and on which turns the rule challenge detector gives the actor a stance
 * (reconstructed from the turn log with the engine's own `challengedUntruth` / `stanceLevel`, new rule (D-CM70) and old
 * rule side by side). Free: reads turn logs only.
 *
 * Usage (from the repo root): npx tsx <this file> <label>=<dir-with-jsonl> [...]
 */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { FactId, FactStage, MvpCaseFile, MvpFact, PersonaId, SessionState, TurnLogLine, TurnPlan } from "@vip/shared";
import { effectiveFactMap, topicsOfFact } from "../../../../packages/engine/src/director/caseView.js";
import { challengedUntruth, stanceLevel } from "../../../../packages/engine/src/engine/lieStance.js";

/** One fact's reconstructed state. */
type Fs = SessionState["facts"][FactId];

/**
 * The old (pre-#104) rule: topic this turn, or points_out_discrepancy while the topic was raised last turn.
 * @param fact The fact.
 * @param fs Its state before the turn.
 * @param plan This turn's topics and acts.
 * @returns Whether the old rule counted a challenge.
 */
function oldRule(fact: MvpFact, fs: Fs, plan: TurnPlan): boolean {
  const topicNow = topicsOfFact(fact).some((t) => plan.analysis.topics.includes(t));
  return topicNow || (plan.analysis.acts.includes("points_out_discrepancy") && fs.addressedTurns.includes(plan.turn - 1));
}

/**
 * Analyse one session file.
 * @param file Path of a `<script>.<persona>.jsonl`.
 * @param cases Case files by id.
 * @returns Markdown table rows (one per untruth that was stated).
 */
function session(file: string, cases: Map<string, MvpCaseFile>): string[] {
  const lines = readFileSync(file, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l) as TurnLogLine & { kind?: string });
  const turns = lines.filter((l) => l.kind === undefined).sort((a, b) => a.turn - b.turn);
  if (!turns.length) return [];
  const c = cases.get(turns[0]!.caseId);
  if (!c) return [];
  const facts = effectiveFactMap(c, turns[0]!.personaId as PersonaId);
  const lies = [...facts.values()].filter((f) => f.untruth && f.untruth.kind !== "honest_error");
  const state: Record<string, Fs> = Object.fromEntries(lies.map((f) => [f.id, { stage: "hidden" as FactStage, addressedTurns: [] }]));
  const out = new Map<string, { stated?: number; caught?: string; stance: string[]; oldStance: string[] }>();
  let oldCounts: Record<string, number> = {};
  const fallbacks = turns.filter((t) => t.director?.source === "fallback" || t.events?.some((e) => e.startsWith("brain_error"))).length;
  for (const t of turns) {
    const plan = {
      turn: t.turn,
      analysis: { topics: t.topics ?? [], acts: t.acts ?? [], source: "rules", ms: 0 },
      releases: (t.released ?? []).map((r) => ({ id: r.id, toStage: r.toStage, say: "", because: r.because })),
      iceReleases: [], deflections: [], rapport: t.rapport,
    } as unknown as TurnPlan;
    const view = { facts: state } as unknown as SessionState;
    const id = challengedUntruth(new Map(lies.map((f) => [f.id, f])), view, plan, t.student);
    for (const f of lies) {
      const fs = state[f.id]!;
      const rec = out.get(f.id) ?? { stance: [], oldStance: [] };
      out.set(f.id, rec);
      const correctedNow = plan.releases.some((r) => r.id === f.id && r.toStage === "corrected");
      if (fs.stage === "untruth" && fs.spokenAtTurn !== undefined && fs.spokenAtTurn < t.turn && !correctedNow && oldRule(f, fs, plan)) {
        rec.oldStance.push(`t${t.turn}:L${stanceLevel(oldCounts[f.id])}`);
        oldCounts = { ...oldCounts, [f.id]: (oldCounts[f.id] ?? 0) + 1 };
      }
      if (id === f.id) rec.stance.push(`t${t.turn}:L${stanceLevel(fs.challengeCount)}`);
      const caught = (t.released ?? []).find((r) => r.id === f.id && r.toStage === "corrected");
      if (caught) rec.caught = `t${t.turn} (${caught.because})`;
    }
    // commit: addressed turns, challenge, heard stages
    for (const f of lies) if (topicsOfFact(f).some((tp) => plan.analysis.topics.includes(tp))) state[f.id]!.addressedTurns.push(t.turn);
    if (id) {
      state[id]!.challengeCount = (state[id]!.challengeCount ?? 0) + 1;
      state[id]!.challengedAtTurn = t.turn;
    }
    for (const r of t.revealed ?? []) {
      const fs = state[r.id];
      if (!fs) continue;
      if (r.stage === "untruth" && fs.stage === "hidden") {
        fs.stage = "untruth";
        fs.spokenAtTurn = t.turn;
        out.get(r.id)!.stated = t.turn;
      } else if (r.stage === "corrected") fs.stage = "corrected";
    }
  }
  const name = file.split("/").pop()!.replace(".jsonl", "");
  return [...out.entries()]
    .filter(([, r]) => r.stated !== undefined)
    .map(([fid, r]) => `| ${name} | ${fid} | t${r.stated} | ${r.caught ?? "not caught"} | ${r.stance.join(" ") || "-"} | ${r.oldStance.join(" ") || "-"} | ${fallbacks} |`);
}

const cases = new Map<string, MvpCaseFile>();
for (const f of readdirSync("cases").filter((n) => n.endsWith(".case.json"))) {
  const c = JSON.parse(readFileSync(join("cases", f), "utf8")) as MvpCaseFile;
  cases.set(c.caseId, c);
}
for (const arg of process.argv.slice(2)) {
  const [label, dir] = arg.split("=") as [string, string];
  console.log(`\n### ${label}\n`);
  console.log("| session | fact | stated | caught | stance turns (new rule, D-CM70) | stance turns (old rule) | fallback / brain_error turns |");
  console.log("|---|---|---|---|---|---|---|");
  for (const f of readdirSync(dir).filter((n) => n.endsWith(".jsonl")).sort()) for (const row of session(join(dir, f), cases)) console.log(row);
}
