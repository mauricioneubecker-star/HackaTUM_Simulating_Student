/**
 * `npm run repetition -- <file|dir…> [--json]`: a free repetition metric over turn logs (T-MN7 / #74 step 5), to compare
 * persona-tic rates before / after a prompt change. Reads `*.jsonl` (files, or directories recursively), groups the
 * TurnLogLines by `sessionId` (ordered by `turn`) and, per session, over the replies of turn >= 1 (text = `patientHeard`,
 * the clean text; falls back to `patientRaw` with `{F-..}` / `[tag]` markup stripped):
 *   sameOpeningRate    share of replies whose first 3 words equal those of an earlier reply of the session
 *   repeated4gramRate  share of replies containing a 4-word sequence that occurred in an earlier reply
 *   topTics            the 3 most frequent repeated 4-grams (count = occurrences over the session)
 * Lines with the same sessionId + turn (the same log committed twice) are counted once.
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, resolve } from "node:path";

export interface SessionReplies {
  sessionId: string;
  persona: string;
  engine: string;
  replies: string[];
}

export interface SessionStats {
  sessionId: string;
  persona: string;
  engine: string;
  replies: number;
  sameOpeningRate: number;
  repeated4gramRate: number;
  topTics: { gram: string; count: number }[];
}

/** Strip `{F-..}` / `{I-..}` markers and `[tag]` markup. */
export function stripMarkup(text: string): string {
  return text.replace(/\{[^}]*\}/g, " ").replace(/\[[^\]]*\]/g, " ").replace(/\s+/g, " ").trim();
}

/** Lower-case words with punctuation stripped (apostrophes kept inside words). */
export function words(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[^\p{L}\p{N}'\s]/gu, " ")
    .replace(/(^|\s)'+|'+(?=\s|$)/g, " ")
    .split(/\s+/)
    .filter(Boolean);
}

/** Group parsed turn-log lines by session; replies = turn >= 1 with text, ordered by turn; duplicates dropped. */
export function groupSessions(lines: Record<string, any>[]): SessionReplies[] {
  const by = new Map<string, { meta: Record<string, any>; turns: Map<number, string> }>();
  for (const l of lines) {
    if (l.kind !== undefined) continue; // order / session lines (§3 0.2.13, 0.2.17)
    if (typeof l.sessionId !== "string" || typeof l.turn !== "number") continue;
    let s = by.get(l.sessionId);
    if (!s) by.set(l.sessionId, (s = { meta: l, turns: new Map() }));
    if (l.turn < 1 || s.turns.has(l.turn)) continue;
    const text = stripMarkup(String(l.patientHeard ?? "") || String(l.patientRaw ?? ""));
    if (text) s.turns.set(l.turn, text);
  }
  return [...by].map(([sessionId, s]) => ({
    sessionId,
    persona: String(s.meta.personaId ?? "?"),
    engine: String(s.meta.engine ?? "?"),
    replies: [...s.turns].sort((a, b) => a[0] - b[0]).map(([, t]) => t),
  }));
}

/** Repetition stats of one session. */
export function sessionStats(s: SessionReplies): SessionStats {
  const seenOpenings = new Set<string>();
  const seenGrams = new Set<string>();
  const gramCounts = new Map<string, number>();
  let sameOpening = 0;
  let repeated = 0;
  for (const reply of s.replies) {
    const w = words(reply);
    if (w.length >= 3) {
      const opening = w.slice(0, 3).join(" ");
      if (seenOpenings.has(opening)) sameOpening++;
      seenOpenings.add(opening);
    }
    const grams = new Set<string>();
    for (let i = 0; i + 4 <= w.length; i++) grams.add(w.slice(i, i + 4).join(" "));
    let hit = false;
    for (const g of grams) {
      if (seenGrams.has(g)) {
        hit = true;
        gramCounts.set(g, (gramCounts.get(g) ?? 1) + 1);
      }
    }
    if (hit) repeated++;
    for (const g of grams) seenGrams.add(g);
  }
  const n = s.replies.length;
  return {
    sessionId: s.sessionId,
    persona: s.persona,
    engine: s.engine,
    replies: n,
    sameOpeningRate: n ? sameOpening / n : 0,
    repeated4gramRate: n ? repeated / n : 0,
    topTics: [...gramCounts]
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
      .slice(0, 3)
      .map(([gram, count]) => ({ gram, count })),
  };
}

/** Reply-weighted totals over sessions. */
export function totals(stats: SessionStats[]): { sessions: number; replies: number; sameOpeningRate: number; repeated4gramRate: number } {
  const replies = stats.reduce((a, s) => a + s.replies, 0);
  const w = (k: "sameOpeningRate" | "repeated4gramRate") =>
    replies ? stats.reduce((a, s) => a + s[k] * s.replies, 0) / replies : 0;
  return { sessions: stats.length, replies, sameOpeningRate: w("sameOpeningRate"), repeated4gramRate: w("repeated4gramRate") };
}

/** All `*.jsonl` files under the given paths (recursive for directories). */
export function collectFiles(paths: string[]): string[] {
  const out: string[] = [];
  const walk = (p: string) => {
    if (statSync(p).isDirectory()) for (const e of readdirSync(p).sort()) walk(join(p, e));
    else if (p.endsWith(".jsonl")) out.push(p);
  };
  for (const p of paths) walk(p);
  return out;
}

/** Parse JSONL text, skipping blank / broken lines and lines with a `kind` (order lines, §3 0.2.13, #77, and `logs/usage/` spend records: not turns). */
export function parseLines(text: string): Record<string, any>[] {
  const out: Record<string, any>[] = [];
  for (const l of text.split("\n")) {
    if (!l.trim()) continue;
    try {
      const obj = JSON.parse(l);
      if (obj && typeof obj === "object" && "kind" in obj) continue;
      out.push(obj);
    } catch {
      /* skip */
    }
  }
  return out;
}

const pct = (x: number) => `${(x * 100).toFixed(0)}%`;

/** Text table. */
export function renderTable(stats: SessionStats[]): string {
  const rows = stats.map((s) => [s.sessionId.slice(0, 28), s.persona, s.engine, String(s.replies), pct(s.sameOpeningRate), pct(s.repeated4gramRate)]);
  const t = totals(stats);
  rows.push(["TOTAL", "", "", String(t.replies), pct(t.sameOpeningRate), pct(t.repeated4gramRate)]);
  const head = ["session", "persona", "engine", "replies", "sameOpen", "rep4gram"];
  const all = [head, ...rows];
  const widths = head.map((_, i) => Math.max(...all.map((r) => (r[i] ?? "").length)));
  const lines = all.map((r) => r.map((c, i) => c.padEnd(widths[i] ?? 0)).join("  "));
  const tics = stats.filter((s) => s.topTics.length).map((s) => `${s.sessionId.slice(0, 28)}: ${s.topTics.map((x) => `"${x.gram}" x${x.count}`).join(", ")}`);
  return [...lines, "", "top repeated 4-grams:", ...tics].join("\n");
}

function main(): void {
  const argv = process.argv.slice(2);
  const paths = argv.filter((a) => !a.startsWith("--"));
  if (!paths.length) throw new Error("usage: repetition <file|dir…> [--json]");
  const lines = collectFiles(paths).flatMap((f) => parseLines(readFileSync(f, "utf8")));
  const stats = groupSessions(lines).map(sessionStats);
  if (argv.includes("--json")) console.log(JSON.stringify({ sessions: stats, totals: totals(stats) }, null, 2));
  else console.log(renderTable(stats));
}

if (process.argv[1] && import.meta.filename === resolve(process.argv[1])) main();
