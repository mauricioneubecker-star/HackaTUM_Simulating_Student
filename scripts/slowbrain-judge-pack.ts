/**
 * `npx tsx scripts/slowbrain-judge-pack.ts A=<run r1>,<run r2> C1=<run r1> … --out <dir> [--seed 105] [--baseline A]`
 * Blind-judging pack of the slow-brain experiment (#105, docs/build/slowbrain-experiment.md §5). Free: reads turn logs only.
 *
 * Pairing: for every non-baseline arm X and repetition N (the N-th folder given for the arm), and every (script, persona)
 * session present in both, one pair (baseline rN, X rN). Arms without the same repetition number are not paired.
 * Each pair file holds two anonymous sides "X" and "Y" with ONLY student text, patient text (as heard) and the affect
 * label per turn: no events, director, latency, models, tokens, meta, arm names or run folder names. Which arm is X is
 * decided by a seeded hash of the pair id (reproducible, independent of file order) and stored only in `key.json`,
 * which the judge never receives.
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { collectFiles, stripMarkup } from "./repetition.js";
import { parseArmArgs, parseRunText, scriptIdOf, type ArmSpec } from "./slowbrain-metrics.js";

/** One turn as the judge sees it. */
export interface JudgeTurn {
  turn: number;
  /** Student line; absent at turn 0 (the canned opener). */
  student?: string;
  patient: string;
  /** Affect label only. */
  affect?: string;
}

/** One anonymous side of a pair. */
export interface JudgeSide {
  turns: JudgeTurn[];
}

/** A pair as handed to the judge. */
export interface JudgePair {
  pairId: string;
  script: string;
  persona: string;
  X: JudgeSide;
  Y: JudgeSide;
}

/** What stays with the coordinator: which arm and repetition each side is. */
export interface KeyEntry {
  X: string;
  Y: string;
}

/** The pack: pairs for the judge, key for the coordinator. */
export interface JudgePack {
  pairs: JudgePair[];
  key: Record<string, KeyEntry>;
}

/**
 * Reduce one session's turn lines to what a blind judge may see.
 * @param lines Raw turn lines of the session (any extra fields are dropped).
 * @returns Student text, patient text (markup stripped) and affect label per turn, sorted by turn, duplicates dropped.
 */
export function sanitiseSession(lines: readonly Record<string, any>[]): JudgeTurn[] {
  const seen = new Set<number>();
  const out: JudgeTurn[] = [];
  for (const l of [...lines].sort((a, b) => a.turn - b.turn)) {
    if (seen.has(l.turn)) continue;
    seen.add(l.turn);
    const label = l.affect && typeof l.affect.label === "string" ? l.affect.label : undefined;
    out.push({
      turn: l.turn,
      ...(l.turn >= 1 && typeof l.student === "string" ? { student: l.student } : {}),
      patient: stripMarkup(String(l.patientHeard ?? "")),
      ...(label ? { affect: label } : {}),
    });
  }
  return out;
}

/**
 * Deterministic coin flip.
 * @param seed Experiment seed.
 * @param pairId Pair id.
 * @returns True when the baseline arm is shown as "X".
 */
export function baselineIsX(seed: number, pairId: string): boolean {
  return (hash32(`${seed}|${pairId}`) & 1) === 1;
}

/**
 * 32-bit FNV-1a with a final mix.
 * @param text Input.
 * @returns Unsigned 32-bit hash.
 */
export function hash32(text: string): number {
  let h = 2166136261;
  for (const ch of text) {
    h ^= ch.charCodeAt(0);
    h = Math.imul(h, 16777619);
  }
  h ^= h >>> 15;
  h = Math.imul(h, 2246822519);
  h ^= h >>> 13;
  return h >>> 0;
}

/**
 * Sessions of a run folder, by (script, persona).
 * @param dir Run folder.
 * @returns Key `script/persona` -> raw turn lines.
 */
function sessionsOf(dir: string): Map<string, Record<string, any>[]> {
  const by = new Map<string, Record<string, any>[]>();
  for (const f of collectFiles([dir])) {
    for (const l of parseRunText(readFileSync(f, "utf8")).turnLines) {
      const k = `${scriptIdOf(l.sessionId, String(l.personaId))}/${l.personaId}`;
      by.set(k, [...(by.get(k) ?? []), l]);
    }
  }
  return by;
}

/**
 * Build the blind pairs.
 * @param specs Arms and their run folders (the order of folders = repetition 1, 2, ...).
 * @param opts `baseline` arm label (default the first arm), `seed` (default 105).
 * @returns Judge pairs and the key.
 */
export function buildPack(specs: readonly ArmSpec[], opts: { baseline?: string; seed?: number } = {}): JudgePack {
  const baseline = opts.baseline ?? specs[0]?.arm ?? "A";
  const seed = opts.seed ?? 105;
  const base = specs.find((s) => s.arm === baseline);
  if (!base) throw new Error(`baseline arm "${baseline}" not given`);
  const raw: { fullId: string; script: string; persona: string; X: JudgeSide; Y: JudgeSide; key: KeyEntry }[] = [];
  for (const spec of specs) {
    if (spec.arm === baseline) continue;
    spec.dirs.forEach((dir, i) => {
      const baseDir = base.dirs[i];
      if (!baseDir) return; // no baseline repetition with this number
      const a = sessionsOf(baseDir);
      const b = sessionsOf(dir);
      for (const [sk, bLines] of [...b].sort(([x], [y]) => x.localeCompare(y))) {
        const aLines = a.get(sk);
        if (!aLines) continue;
        const [script, persona] = sk.split("/") as [string, string];
        const fullId = `${baseline}-vs-${spec.arm}.r${i + 1}.${script}.${persona}`;
        const bx = baselineIsX(seed, fullId);
        const mine = { turns: sanitiseSession(aLines) };
        const other = { turns: sanitiseSession(bLines) };
        const ids = { base: `${baseline} r${i + 1}`, other: `${spec.arm} r${i + 1}` };
        raw.push({ fullId, script, persona, X: bx ? mine : other, Y: bx ? other : mine, key: bx ? { X: ids.base, Y: ids.other } : { X: ids.other, Y: ids.base } });
      }
    });
  }
  // anonymous ids in a seeded shuffled order: the id and the file order reveal neither arm nor repetition
  raw.sort((p, q) => hash32(`${seed}#${p.fullId}`) - hash32(`${seed}#${q.fullId}`) || p.fullId.localeCompare(q.fullId));
  const pairs: JudgePair[] = [];
  const key: Record<string, KeyEntry> = {};
  raw.forEach((r, n) => {
    const pairId = `pair-${String(n + 1).padStart(2, "0")}`;
    pairs.push({ pairId, script: r.script, persona: r.persona, X: r.X, Y: r.Y });
    key[pairId] = r.key;
  });
  return { pairs, key };
}

/** CLI. */
function main(): void {
  const argv = process.argv.slice(2);
  const valued = ["--out", "--seed", "--baseline"];
  const flag = (n: string): string | undefined => {
    const i = argv.indexOf(n);
    return i >= 0 ? argv[i + 1] : undefined;
  };
  const positional = argv.filter((a, i) => !a.startsWith("--") && !valued.includes(argv[i - 1] ?? ""));
  const out = flag("--out");
  if (!positional.length || !out) throw new Error("usage: slowbrain-judge-pack A=<run r1>,<run r2> C1=<run r1> … --out <dir> [--seed 105] [--baseline A]");
  const pack = buildPack(parseArmArgs(positional), { baseline: flag("--baseline"), seed: flag("--seed") ? Number(flag("--seed")) : undefined });
  mkdirSync(join(out, "pairs"), { recursive: true });
  for (const p of pack.pairs) writeFileSync(join(out, "pairs", `${p.pairId}.json`), JSON.stringify(p, null, 2) + "\n");
  writeFileSync(join(out, "key.json"), JSON.stringify(pack.key, null, 2) + "\n"); // never give this file to the judge
  console.log(`wrote ${pack.pairs.length} pairs to ${join(out, "pairs")} and the key to ${join(out, "key.json")} (keep the key away from the judge)`);
}

if (process.argv[1] && import.meta.filename === resolve(process.argv[1])) main();
