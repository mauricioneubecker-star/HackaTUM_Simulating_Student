/**
 * Offline slow-brain replay (#159, D-CM61; free, no LLM). Replays logged turn lines (e.g. the #105 pilot runs in
 * `logs/scenarios/sb-<arm>`) through the current affect model: each turn's logged student acts, interruption flag,
 * applied appraisal deltas (`director.appraisal`) and releases, plus, with plans on, the logged slow-brain mood
 * targets (`director.slowBrain.plan.moodTarget`, in force from the turn that applied it for `2 * every + 2` turns
 * after its call started, as the engine's keeper does).
 *
 * Metric: the number of distinct (fine mood × voice band) states per session, where the fine mood is the acting mood
 * (`fineMood`, after the post-#94 label derivation) and the band is the VoiceStyler's intensity band. A neutral turn
 * counts as one state whatever its band (the voice uses one calm line). The logged column re-derives the label from
 * the logged dimensions, so pre-#94 logs compare with replays. Positive #95 cues are not replayed (they need the brain
 * intent, which pilot logs do not keep; #157 is on hold).
 *
 * Purpose: compare variants of the mood layer (e.g. arm E, the enum arc) on the same pilot inputs before a paid run.
 * The "fidelity" column (largest dimension difference between the plans-on replay and the log) checks the replay
 * itself: with the code the logs were made with it is ~0.
 *
 * Usage: `npx tsx scripts/slowbrain-replay.ts <run dir or .jsonl> ... [--every 4] [--json]`. `--every` must match the
 * run's `SLOW_BRAIN_EVERY` (it sets the plan lifetime); the default 4 is the #105 pilot's C arms, not the engine
 * default 3.
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";
import type { AffectSnapshot, AffectState, FactRelease, IceRelease, MvpCaseFile, PersonaId, StudentAct, TurnAnalysis } from "@vip/shared";
import { createAffectModel } from "../packages/engine/src/affect/affectModel.js";
import { deriveLabel } from "../packages/engine/src/affect/label.js";
import { fineMood } from "../packages/engine/src/affect/mood.js";
import { bandOf, voicedIntensity } from "../packages/engine/src/affect/voiceStyler.js";
import { personaFactory } from "../packages/engine/src/persona/index.js";
import { STYLE_PRESETS, inferStyle } from "../packages/engine/src/persona/presets.js";

/** The mood dimensions. */
const DIMS = ["anxiety", "irritation", "sadness", "pain", "embarrassment"] as const;
type Dims = Pick<AffectState, (typeof DIMS)[number]>;

/** The parts of a logged turn line the replay reads. */
export interface ReplayLine {
  kind?: string;
  caseId?: string;
  personaId?: string;
  turn?: number;
  acts?: StudentAct[];
  interrupted?: boolean;
  released?: { id: string; toStage: string; because?: string }[];
  iceRevealed?: (string | { id: string })[];
  affect?: Partial<AffectState>;
  director?: {
    appraisal?: Partial<Record<(typeof DIMS)[number] | "rapport", number>>;
    slowBrain?: { fromTurn: number; applied?: boolean; plan?: { moodTarget?: Partial<Dims> } };
  };
}

/** One replayed session. */
export interface ReplayResult {
  turns: number;
  /** Distinct states in the log (label re-derived from the logged dimensions). */
  logged: number;
  /** Distinct states of the replay with the logged slow-brain targets. */
  withPlans: number;
  /** Distinct states of the replay without any slow-brain target. */
  withoutPlans: number;
  /** Largest |dimension| difference between the plans-on replay and the log (replay fidelity). */
  fidelity: number;
}

/**
 * The (fine mood × voice band) state of an affect.
 * @param affect Affect with a post-#94 label.
 * @returns E.g. "anxious/mid", or "neutral".
 */
export function stateKey(affect: AffectState): string {
  const mood = fineMood(affect);
  return mood === "neutral" ? "neutral" : `${mood}/${bandOf(voicedIntensity(affect.intensity))}`;
}

/**
 * Parse JSON lines, skipping blank or broken ones.
 * @param text File text.
 * @returns Lines.
 */
export function parseLines(text: string): ReplayLine[] {
  const out: ReplayLine[] = [];
  for (const l of text.split("\n")) {
    if (!l.trim()) continue;
    try {
      out.push(JSON.parse(l) as ReplayLine);
    } catch {
      /* skip */
    }
  }
  return out;
}

/**
 * Replay one session.
 * @param lines The session's logged lines (session line first or not; only turn lines are replayed).
 * @param caseFile The case the session used.
 * @param opts `every`: slow-brain cadence of the run (plan lifetime `2 * every + 2`); `plans`: use the logged targets.
 * @returns Per turn (turn order) the logged and replayed affect.
 */
export function replayTurns(
  lines: readonly ReplayLine[],
  caseFile: MvpCaseFile,
  opts: { every: number; plans: boolean },
): { turn: number; logged: AffectState; replayed: AffectState }[] {
  const turns = lines.filter((l) => typeof l.turn === "number" && l.affect && !l.kind).sort((a, b) => a.turn! - b.turn!);
  const personaId = (lines.find((l) => l.personaId)?.personaId ?? "") as PersonaId;
  const persona = caseFile.personas.find((p) => p.id === personaId);
  if (!persona) throw new Error(`persona ${personaId} not in case ${caseFile.caseId}`);
  const profile = personaFactory.build(caseFile, personaId);
  const style = profile.style ?? inferStyle(profile.baselineAffect, profile.timing.minEndpointingMs);
  const expressiveness = STYLE_PRESETS[style].expressiveness;
  const model = createAffectModel(profile);
  const iceType = new Map(persona.ice.map((i) => [i.id as string, i.type]));
  let snap: AffectSnapshot = { rapport: profile.baselineRapport, affect: { ...profile.baselineAffect } };
  let plan: { fromTurn: number; target: Partial<Dims> } | undefined;
  const out: { turn: number; logged: AffectState; replayed: AffectState }[] = [];
  for (const l of turns) {
    const turn = l.turn!;
    const sb = l.director?.slowBrain;
    if (opts.plans && sb?.applied && sb.plan?.moodTarget) plan = { fromTurn: sb.fromTurn, target: { ...sb.plan.moodTarget } };
    const active = plan && turn <= plan.fromTurn + 2 * opts.every + 2 ? plan.target : undefined;
    const releases = (l.released ?? []).map((r) => ({ id: r.id, toStage: r.toStage, because: r.because ?? "", say: "" }) as unknown as FactRelease);
    const ice = (l.iceRevealed ?? [])
      .map((x) => (typeof x === "string" ? x : x.id))
      .map((id) => ({ id, type: iceType.get(id) ?? "idea", text: "", because: "" }) as unknown as IceRelease);
    if (turn > 0) {
      const deltas = l.director?.appraisal;
      const analysis: TurnAnalysis = {
        topics: [],
        acts: [...(l.acts ?? [])],
        source: "llm",
        ms: 0,
        ...(deltas ? { appraisal: { deltas } as TurnAnalysis["appraisal"] } : {}),
      } as TurnAnalysis;
      snap = model.onStudentTurn(snap, analysis, { turn, studentInterrupted: !!l.interrupted, ...(active ? { moodTarget: active } : {}) });
    }
    snap = model.onReleases(snap, releases, ice);
    const dims = Object.fromEntries(DIMS.map((k) => [k, Number(l.affect![k] ?? 0)])) as Dims;
    out.push({ turn, logged: { ...dims, ...deriveLabel(dims, expressiveness) }, replayed: { ...snap.affect } });
  }
  return out;
}

/**
 * Replay one session with and without the logged plans and count the distinct states.
 * @param lines Logged lines of one session.
 * @param caseFile The case.
 * @param every Slow-brain cadence of the run.
 * @returns The metric row.
 */
export function replaySession(lines: readonly ReplayLine[], caseFile: MvpCaseFile, every: number): ReplayResult {
  const on = replayTurns(lines, caseFile, { every, plans: true });
  const off = replayTurns(lines, caseFile, { every, plans: false });
  const distinct = (xs: AffectState[]): number => new Set(xs.map(stateKey)).size;
  let fidelity = 0;
  for (const t of on) for (const k of DIMS) fidelity = Math.max(fidelity, Math.abs(t.logged[k] - t.replayed[k]));
  return {
    turns: on.length,
    logged: distinct(on.map((t) => t.logged)),
    withPlans: distinct(on.map((t) => t.replayed)),
    withoutPlans: distinct(off.map((t) => t.replayed)),
    fidelity: Math.round(fidelity * 1000) / 1000,
  };
}

/**
 * The .jsonl session files under the given paths (a directory: its top-level `*.jsonl`).
 * @param paths Files or directories.
 * @returns File paths, sorted.
 */
function sessionFiles(paths: readonly string[]): string[] {
  const out: string[] = [];
  for (const p of paths) {
    if (statSync(p).isDirectory()) for (const f of readdirSync(p)) if (f.endsWith(".jsonl")) out.push(join(p, f));
    if (statSync(p).isFile()) out.push(p);
  }
  return out.sort();
}

/** CLI. */
function main(): void {
  const { values, positionals } = parseArgs({ allowPositionals: true, options: { every: { type: "string", default: "4" }, json: { type: "boolean", default: false } } });
  const every = Number(values.every);
  if (!(every >= 1)) throw new Error("--every must be >= 1");
  const root = resolve(import.meta.dirname, "..");
  const rows: (ReplayResult & { file: string })[] = [];
  for (const file of sessionFiles(positionals)) {
    const lines = parseLines(readFileSync(file, "utf8"));
    const caseId = lines.find((l) => l.caseId)?.caseId;
    if (!caseId) continue;
    const caseFile = JSON.parse(readFileSync(join(root, "cases", `${caseId}.case.json`), "utf8")) as MvpCaseFile;
    rows.push({ file, ...replaySession(lines, caseFile, every) });
  }
  if (values.json) {
    process.stdout.write(JSON.stringify(rows, null, 2) + "\n");
    return;
  }
  process.stdout.write("| session | turns | distinct states logged | replay with plans | replay without plans | fidelity (max dim diff) |\n|---|---:|---:|---:|---:|---:|\n");
  for (const r of rows) process.stdout.write(`| ${r.file} | ${r.turns} | ${r.logged} | ${r.withPlans} | ${r.withoutPlans} | ${r.fidelity} |\n`);
}

if (process.argv[1] && resolve(process.argv[1]) === resolve(import.meta.filename)) main();
