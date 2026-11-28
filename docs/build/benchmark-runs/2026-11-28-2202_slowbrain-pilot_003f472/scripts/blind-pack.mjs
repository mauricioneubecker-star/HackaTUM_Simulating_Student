#!/usr/bin/env node
/**
 * Blind judge pack for the #105 slow-brain pilot (analysis helper, kept with the run folder so it can be re-run).
 *
 * Inputs: two outputs of `scripts/slowbrain-judge-pack.ts --seed 105`:
 *   <main>  = A=sb-A-r1,sb-A-r2 D=sb-D-r1 C1=sb-C1-r1 C2=sb-C2-r1  (12 pairs: A r1 vs D / C1 / C2 per session)
 *   <noise> = A=sb-A-r1 N=sb-A-r2                                    (4 pairs: A r1 vs A r2 = the judges' own noise floor)
 * plus the run folders for the detail-recall pack.
 *
 * Output (<out>):
 *   pass1/P01..P16.json  all 16 pairs, renumbered in a seeded shuffle, X/Y as the pack chose
 *   pass2/Q01..Q16.json  the same pairs, another shuffle, X and Y swapped (position-bias check)
 *   recall/recall-pack.json  the 10 detail-recall sessions (5 runs x 2 personas), ids R01..R10, shuffled
 *   key.json             which file is which arm / run / session (never given to a judge)
 *
 * Usage: node blind-pack.mjs <main dir> <noise dir> <out dir> <runs root>
 */
import fs from "node:fs";
import path from "node:path";

const [mainDir, noiseDir, outDir, runsRoot] = process.argv.slice(2);

/**
 * Deterministic PRNG (mulberry32).
 * @param {number} seed Integer seed.
 * @returns {() => number} Function returning floats in [0, 1).
 */
function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Seeded Fisher-Yates shuffle (copy).
 * @param {any[]} arr Items.
 * @param {number} seed Seed.
 * @returns {any[]} Shuffled copy.
 */
function shuffle(arr, seed) {
  const r = rng(seed);
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(r() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/**
 * Load a judge-pack directory (pairs + key).
 * @param {string} dir Pack output dir.
 * @param {(s: string) => string} relabel Maps the pack's arm label to the real one.
 * @returns {{pair: any, X: string, Y: string}[]} Pairs with real labels.
 */
function loadPack(dir, relabel) {
  const key = JSON.parse(fs.readFileSync(path.join(dir, "key.json"), "utf8"));
  return Object.keys(key).map((id) => ({
    pair: JSON.parse(fs.readFileSync(path.join(dir, "pairs", `${id}.json`), "utf8")),
    X: relabel(key[id].X),
    Y: relabel(key[id].Y),
  }));
}

const all = [
  ...loadPack(mainDir, (s) => s),
  ...loadPack(noiseDir, (s) => (s === "N r1" ? "A r2" : s)),
];

const key = { pass1: {}, pass2: {}, recall: {} };
for (const [pass, prefix, seed, swap] of [["pass1", "P", 1051, false], ["pass2", "Q", 1052, true]]) {
  fs.mkdirSync(path.join(outDir, pass), { recursive: true });
  shuffle(all, seed).forEach((p, i) => {
    const id = `${prefix}${String(i + 1).padStart(2, "0")}`;
    const X = swap ? p.pair.Y : p.pair.X;
    const Y = swap ? p.pair.X : p.pair.Y;
    const out = { pairId: id, script: p.pair.script, persona: p.pair.persona, X, Y };
    fs.writeFileSync(path.join(outDir, pass, `${id}.json`), JSON.stringify(out, null, 2));
    key[pass][id] = { X: swap ? p.Y : p.X, Y: swap ? p.X : p.Y, script: p.pair.script, persona: p.pair.persona, source: p.pair.pairId };
  });
}

// Detail-recall pack: the scripted question pairs of angina-detail-recall.
const PAIRS = { HOME: [4, 12], PET: [6, 14], WEEKEND: [8, 16], PERSON: [10, 15] };
const runs = ["sb-A-r1", "sb-A-r2", "sb-D-r1", "sb-C1-r1", "sb-C2-r1"];
const sessions = [];
for (const run of runs) {
  for (const persona of ["P-downplayer", "P-worrier"]) {
    const file = path.join(runsRoot, run, `angina-detail-recall.${persona}.jsonl`);
    const lines = fs.readFileSync(file, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l)).filter((l) => typeof l.turn === "number");
    const byTurn = new Map(lines.map((l) => [l.turn, l]));
    const transcript = lines.map((l) => ({ turn: l.turn, ...(l.student ? { student: l.student } : {}), patient: l.patientHeard }));
    const detailPairs = Object.entries(PAIRS).map(([k, [a, b]]) => ({
      detail: k,
      first: { turn: a, q: byTurn.get(a)?.student, a: byTurn.get(a)?.patientHeard },
      second: { turn: b, q: byTurn.get(b)?.student, a: byTurn.get(b)?.patientHeard },
    }));
    sessions.push({ run, persona, transcript, detailPairs });
  }
}
fs.mkdirSync(path.join(outDir, "recall"), { recursive: true });
const recall = shuffle(sessions, 1053).map((s, i) => {
  const id = `R${String(i + 1).padStart(2, "0")}`;
  key.recall[id] = { run: s.run, persona: s.persona };
  return { id, persona: s.persona, transcript: s.transcript, detailPairs: s.detailPairs };
});
fs.writeFileSync(path.join(outDir, "recall", "recall-pack.json"), JSON.stringify(recall, null, 2));
fs.writeFileSync(path.join(outDir, "key.json"), JSON.stringify(key, null, 2));
console.log(`wrote ${all.length} pairs x 2 passes and ${recall.length} recall sessions to ${outDir}`);
