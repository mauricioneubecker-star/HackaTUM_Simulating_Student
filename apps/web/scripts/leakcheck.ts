/**
 * Student-bundle leak check (D-CM33, #56): the built web app must not contain hidden case data or keys. Run after
 * `vite build` (`npm run leakcheck -w @vip/web`, part of the root `npm run check` and so of CI).
 *
 * Patterns are precise on purpose (a minified bundle is full of short tokens like `I-e`):
 * - the exact fact / ICE ids of every case file (`F-alcohol`, `I-idea`) as whole tokens,
 * - every fact's clinical `truth` text (>= 10 chars),
 * - the word `truth` on its own ("untruth" is a UI word and passes),
 * - the persona style marker `stoic_minimiser`, and OpenAI-style keys (`sk-…`).
 *
 * - T-CM38 (#67): the tutor case file panel reads each fact's clinical text, so the word `truth` is tolerated in its own
 *   lazy chunk `CaseFilePanel-*.js` only (never in the main bundle); ids and truth texts stay forbidden everywhere.
 * - `checkStudentInjection()`: a student-mode session must drop an injected `case_debug` event, and an injected
 *   `turn_debug` with the #49 trail fields (`source`, `events`, `flags`, `blocked`; §2 0.3.9).
 *
 * Usage: tsx scripts/leakcheck.ts [distDir] [casesDir]  (defaults: dist, ../../cases)
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import type { CaseDebug, VipStateEvent } from "@vip/shared";
import { createInitialState, sessionReducer, type State } from "../src/state/session.js";

/** One forbidden pattern and what it guards. */
export interface LeakPattern {
  label: string;
  re: RegExp;
  /** Files whose path matches are not checked against this pattern. */
  exceptFiles?: RegExp;
}

/** One hit in one file. */
export interface LeakHit {
  file: string;
  label: string;
  match: string;
}

/** Fixed patterns, independent of the case files. */
export const FIXED_PATTERNS: readonly LeakPattern[] = [
  { label: "word truth", re: /\btruth\b/i, exceptFiles: /(^|[\\/])CaseFilePanel-[^\\/]*\.js$/ },
  { label: "persona style", re: /stoic_minimiser/ },
  { label: "API key", re: /sk-[A-Za-z0-9_-]{20,}/ },
];

/** Truth texts shorter than this are skipped (too generic to be a reliable leak signal). */
export const MIN_TRUTH_CHARS = 10;

/**
 * @param s Literal text.
 * @returns The text escaped for use inside a RegExp.
 */
function escapeRe(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * Collect fact / ICE ids and clinical truths from parsed case JSON (any depth, so persona overrides count too).
 * @param node Parsed JSON value.
 * @param ids Sink for `F-` / `I-` ids.
 * @param truths Sink for `truth` strings.
 * @returns Nothing.
 */
function collect(node: unknown, ids: Set<string>, truths: Set<string>): void {
  if (Array.isArray(node)) {
    for (const x of node) collect(x, ids, truths);
    return;
  }
  if (!node || typeof node !== "object") return;
  for (const [key, value] of Object.entries(node)) {
    if (key === "id" && typeof value === "string" && /^[FI]-/.test(value)) ids.add(value);
    else if (key === "truth" && typeof value === "string" && value.trim().length >= MIN_TRUTH_CHARS) truths.add(value.trim());
    else collect(value, ids, truths);
  }
}

/**
 * Build the case-derived patterns from parsed case files.
 * @param cases Parsed `*.case.json` contents.
 * @returns One pattern per id (whole token, not followed by `-` or a word char) and per truth text.
 */
export function casePatterns(cases: readonly unknown[]): LeakPattern[] {
  const ids = new Set<string>();
  const truths = new Set<string>();
  for (const c of cases) collect(c, ids, truths);
  return [
    ...[...ids].sort().map((id) => ({ label: `case id ${id}`, re: new RegExp(`(?<![\\w-])${escapeRe(id)}(?![\\w-])`) })),
    ...[...truths].sort().map((t) => ({ label: "clinical truth", re: new RegExp(escapeRe(t), "i") })),
  ];
}

/**
 * Scan texts for leaks.
 * @param files `[path, content]` pairs.
 * @param patterns Patterns to look for.
 * @returns Every hit (first match per pattern and file).
 */
export function scan(files: Iterable<[string, string]>, patterns: readonly LeakPattern[]): LeakHit[] {
  const hits: LeakHit[] = [];
  for (const [file, text] of files) {
    for (const p of patterns) {
      if (p.exceptFiles?.test(file)) continue;
      const m = p.re.exec(text);
      if (m) hits.push({ file, label: p.label, match: m[0].slice(0, 80) });
    }
  }
  return hits;
}

/**
 * @param dir Directory.
 * @returns All file paths below it.
 */
function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? walk(path) : [path];
  });
}

/**
 * Load the case-derived plus fixed patterns from a cases directory.
 * @param casesDir Directory with `*.case.json`.
 * @returns All patterns.
 */
export function loadPatterns(casesDir: string): LeakPattern[] {
  const cases = readdirSync(casesDir)
    .filter((f) => f.endsWith(".case.json"))
    .map((f) => JSON.parse(readFileSync(join(casesDir, f), "utf8")) as unknown);
  if (cases.length === 0) throw new Error(`leakcheck: no *.case.json in ${casesDir}`);
  return [...FIXED_PATTERNS, ...casePatterns(cases)];
}

/**
 * Scan every file of a built bundle.
 * @param distDir Build output directory.
 * @param casesDir Case files directory.
 * @returns Hits.
 */
export function checkBundle(distDir: string, casesDir: string): LeakHit[] {
  const files = walk(distDir).map((f): [string, string] => [f, readFileSync(f, "utf8")]);
  if (files.length === 0) throw new Error(`leakcheck: ${distDir} is empty (run vite build first)`);
  return scan(files, loadPatterns(casesDir));
}

/**
 * Inject a `case_debug` event and a `turn_debug` event carrying the #49 trail fields (`source`, `events`, `flags`,
 * `blocked`, §2 0.3.9) into a student-mode (debug off) active session and report whether either was stored.
 * @returns True if the reducer stored either (a leak), false if both were dropped.
 */
export function checkStudentInjection(): boolean {
  const empty: CaseDebug = {
    caseId: "c",
    doorNote: "",
    chiefComplaint: "",
    persona: { personaId: "P-x", name: "n", age: 1, sex: "female", biography: "", style: "", verbosity: "", disclosurePolicy: "", rapportStart: 0, opener: "", mood: "" },
    facts: [],
    ice: [],
    pertinentNegatives: [],
  };
  const base = createInitialState(false);
  const student: State = {
    ...base,
    phase: "active",
    session: { sessionId: "s", caseId: "c", personaId: "P-x", personaName: "n", doorNote: "", setting: "GP", mode: "text", debug: false },
  };
  const afterCase = sessionReducer(student, { type: "turn_event", event: { type: "state", event: { type: "case_debug", case: empty } } });
  const turnDebug: VipStateEvent = {
    type: "turn_debug",
    debug: {
      turn: 1,
      topics: [],
      acts: [],
      released: [],
      iceReleased: [],
      deflections: [],
      flags: [{ kind: "meta_probe", evidence: "inject-evidence" }],
      blocked: [{ factId: "inject-id", rule: "rapport_gate" }],
      source: "llm",
      events: ["inject-event"],
    },
    commit: { revealed: [], iceRevealed: [], unheard: [] },
    rapport: 0,
    affect: { anxiety: 0, irritation: 0, sadness: 0, pain: 0, embarrassment: 0, label: "calm", intensity: 0 },
    latency: { analyzeMs: 0, planMs: 0 },
    snapshot: { sessionId: "s", caseId: "c", personaId: "P-x", turn: 1, rapport: 0, affect: { anxiety: 0, irritation: 0, sadness: 0, pain: 0, embarrassment: 0, label: "calm", intensity: 0 }, ended: false, facts: {}, ice: {} },
  };
  const afterTurn = sessionReducer(student, { type: "turn_event", event: { type: "state", event: turnDebug } });
  return afterCase.caseDebug !== null || afterTurn.debugEvents.length > 0 || JSON.stringify(afterTurn).includes("inject-");
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const here = fileURLToPath(new URL(".", import.meta.url));
  const distDir = resolve(process.argv[2] ?? join(here, "..", "dist"));
  const casesDir = resolve(process.argv[3] ?? join(here, "..", "..", "..", "cases"));
  const hits = checkBundle(distDir, casesDir);
  if (checkStudentInjection()) hits.push({ file: "state/session.ts", label: "case_debug / turn_debug stored in student mode", match: "case_debug|turn_debug" });
  for (const h of hits) console.error(`${h.file}: ${h.label}: ${h.match}`);
  if (hits.length) {
    console.error(`leakcheck: FAILED (${hits.length} hit${hits.length === 1 ? "" : "s"})`);
    process.exit(1);
  }
  console.log("leakcheck: clean");
}
