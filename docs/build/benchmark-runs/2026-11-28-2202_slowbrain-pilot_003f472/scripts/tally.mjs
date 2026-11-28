#!/usr/bin/env node
/**
 * Unblind and tally the #105 pilot's pairwise judge verdicts.
 * Usage: node tally.mjs <key.json> <verdicts.tsv>  (prints markdown + writes nothing)
 * verdicts.tsv columns: judge, pair, mood_arc, agenda_variety, detail_consistency, overall; cell = tie | X-s | X-c | Y-s | Y-c
 * (s = slight, c = clear). Every pair is A r1 vs a challenger (D r1, C1 r1, C2 r1, or A r2 = noise floor); results are
 * from the challenger's side: W (challenger better), T, L (A r1 better).
 */
import fs from "node:fs";

const [keyPath, tsvPath] = process.argv.slice(2);
const k = JSON.parse(fs.readFileSync(keyPath, "utf8"));
const key = { ...k.pass1, ...k.pass2 };
const rows = fs.readFileSync(tsvPath, "utf8").trim().split("\n").slice(1).map((l) => l.split("\t"));
const CRIT = ["mood_arc", "agenda_variety", "detail_consistency", "overall"];

/**
 * Result of one verdict cell from the challenger's side.
 * @param {string} cell Verdict cell.
 * @param {string} challengerSide "X" or "Y".
 * @returns {{r: "W"|"T"|"L", clear: boolean}} Outcome.
 */
function outcome(cell, challengerSide) {
  if (cell === "tie") return { r: "T", clear: false };
  const [side, s] = cell.split("-");
  return { r: side === challengerSide ? "W" : "L", clear: s === "c" };
}

const tally = {};
const detail = [];
for (const [judge, pair, ...cells] of rows) {
  const e = key[pair];
  const challengerSide = e.X === "A r1" ? "Y" : "X";
  const arm = challengerSide === "X" ? e.X : e.Y;
  const sess = `${e.script.replace("angina-", "")}/${e.persona.replace("P-", "")}`;
  const line = { pair, judge, arm, sess };
  CRIT.forEach((c, i) => {
    const o = outcome(cells[i], challengerSide);
    line[c] = o.r + (o.clear ? "!" : "");
    tally[arm] ??= {};
    tally[arm][c] ??= { W: 0, T: 0, L: 0 };
    tally[arm][c][o.r]++;
  });
  detail.push(line);
}

console.log("## Pairwise verdicts vs A r1 (challenger W / T / L, 8 verdicts per arm = 4 sessions x 2 passes)\n");
console.log(`| challenger | ${CRIT.join(" | ")} |`);
console.log(`|---|${CRIT.map(() => "---").join("|")}|`);
for (const arm of ["A r2", "D r1", "C1 r1", "C2 r1"]) {
  const t = tally[arm];
  console.log(`| ${arm}${arm === "A r2" ? " (noise floor)" : ""} | ${CRIT.map((c) => `${t[c].W} / ${t[c].T} / ${t[c].L}`).join(" | ")} |`);
}
console.log("\n## Per session (pass1 / pass2; W = challenger better, ! = clear)\n");
console.log(`| challenger | session | ${CRIT.join(" | ")} |`);
console.log(`|---|---|${CRIT.map(() => "---").join("|")}|`);
const bySess = {};
for (const d of detail) (bySess[`${d.arm}|${d.sess}`] ??= []).push(d);
for (const [ks, ds] of Object.entries(bySess).sort()) {
  const [arm, sess] = ks.split("|");
  ds.sort((a, b) => a.pair.localeCompare(b.pair));
  console.log(`| ${arm} | ${sess} | ${CRIT.map((c) => ds.map((d) => d[c]).join(" / ")).join(" | ")} |`);
}
