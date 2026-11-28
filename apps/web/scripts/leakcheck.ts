/**
 * Student-bundle leak check (D-CM33, #56): the built web app must not contain hidden case data or keys. Run after
 * `vite build` (`npm run leakcheck -w @vip/web`, part of the root `npm run check` and so of CI).
 *
 * Patterns are precise on purpose (a minified bundle is full of short tokens like `I-e`):
 * - the exact fact / ICE ids of every case file (`F-alcohol`, `I-idea`) as whole tokens,
 * - every fact's clinical `truth` text (>= 10 chars),
 * - every diagnostic result text of the cases (OD-10, #78: strings under `report` / `impression`, >= 10 chars): results
 *   reach the student only as the answer to an order, never in the bundle,
 * - the word `truth` on its own ("untruth" is a UI word and passes),
 * - the persona style marker `stoic_minimiser`, and OpenAI-style keys (`sk-…`).
 *
 * - T-CM38 (#67): the tutor case file panel reads each fact's clinical text, so the word `truth` is tolerated in its own
 *   lazy chunk `CaseFilePanel-*.js` only (never in the main bundle); ids and truth texts stay forbidden everywhere.
 * - `checkStudentInjection()`: a student-mode session must drop an injected `case_debug` event, and an injected
 *   `turn_debug` with the #49 trail fields (`source`, `events`, `flags`, `blocked`; §2 0.3.9).
 * - `checkImageFiles()` (#133): no file of the image bank (`cases/images/`) may be in the bundle, neither its bytes nor
 *   its file name: the student gets an image only from the server, as the answer to an order.
 * - `checkUnorderedResult()` (#78): the client must not keep an HTTP order answer for a method nobody ordered (since
 *   #135 / D-CM53 a `diagnostic_result` state event is a spoken order placed by the server and is kept).
 *
 * Usage: tsx scripts/leakcheck.ts [distDir] [casesDir]  (defaults: dist, ../../cases)
 */
import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { basename, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import type { CaseDebug, DiagnosticResult, VipStateEvent } from "@vip/shared";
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

/** Keys whose string values are diagnostic result texts (ECG / imaging `report`, imaging `impression`; #78). */
const RESULT_KEYS: ReadonlySet<string> = new Set(["report", "impression"]);

/**
 * Collect fact / ICE ids, clinical truths and diagnostic result texts from parsed case JSON (any depth, so persona
 * overrides count too).
 * @param node Parsed JSON value.
 * @param ids Sink for `F-` / `I-` ids.
 * @param truths Sink for `truth` strings.
 * @param results Sink for result texts (`report` / `impression` strings).
 * @returns Nothing.
 */
function collect(node: unknown, ids: Set<string>, truths: Set<string>, results: Set<string>): void {
  if (Array.isArray(node)) {
    for (const x of node) collect(x, ids, truths, results);
    return;
  }
  if (!node || typeof node !== "object") return;
  for (const [key, value] of Object.entries(node)) {
    if (key === "id" && typeof value === "string" && /^[FI]-/.test(value)) ids.add(value);
    else if (key === "truth" && typeof value === "string" && value.trim().length >= MIN_TRUTH_CHARS) truths.add(value.trim());
    else if (RESULT_KEYS.has(key) && typeof value === "string" && value.trim().length >= MIN_TRUTH_CHARS) {
      results.add(value.trim());
    } else collect(value, ids, truths, results);
  }
}

/**
 * Build the case-derived patterns from parsed case files.
 * @param cases Parsed `*.case.json` contents.
 * @returns One pattern per id (whole token, not followed by `-` or a word char), per truth text and per result text.
 */
export function casePatterns(cases: readonly unknown[]): LeakPattern[] {
  const ids = new Set<string>();
  const truths = new Set<string>();
  const results = new Set<string>();
  for (const c of cases) collect(c, ids, truths, results);
  return [
    ...[...ids].sort().map((id) => ({ label: `case id ${id}`, re: new RegExp(`(?<![\\w-])${escapeRe(id)}(?![\\w-])`) })),
    ...[...truths].sort().map((t) => ({ label: "clinical truth", re: new RegExp(escapeRe(t), "i") })),
    ...[...results].sort().map((t) => ({ label: "diagnostic result", re: new RegExp(escapeRe(t), "i") })),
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
  return [...scan(files, loadPatterns(casesDir)), ...checkImageFiles(distDir, casesDir)];
}

/** Image-bank file types (#133). */
const IMAGE_FILE_RE = /\.(jpe?g|png)$/i;

/**
 * Image-bank leak check (#133): a bundle file with the same bytes as a file of `<casesDir>/images/`, or a bundle file
 * that names one of those files (`ib-7c2e.jpg`), is a hit. No images directory = nothing to check.
 * @param distDir Build output directory.
 * @param casesDir Case files directory (its `images/` subfolder holds the bank).
 * @returns Hits.
 */
export function checkImageFiles(distDir: string, casesDir: string): LeakHit[] {
  const imagesDir = join(casesDir, "images");
  if (!existsSync(imagesDir)) return [];
  const sha = (buf: Buffer): string => createHash("sha256").update(buf).digest("hex");
  const bank = new Map(
    readdirSync(imagesDir)
      .filter((f) => IMAGE_FILE_RE.test(f))
      .map((f) => [sha(readFileSync(join(imagesDir, f))), f] as const),
  );
  const names = [...bank.values()];
  const hits: LeakHit[] = [];
  for (const file of walk(distDir)) {
    const buf = readFileSync(file);
    const same = bank.get(sha(buf));
    if (same) hits.push({ file, label: "image-bank file", match: same });
    const text = buf.toString("utf8");
    for (const name of names) if (text.includes(name)) hits.push({ file, label: "image-bank file name", match: name });
    if (IMAGE_FILE_RE.test(file) && names.includes(basename(file))) hits.push({ file, label: "image-bank file name", match: basename(file) });
  }
  return hits;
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
    affect: { anxiety: 0, irritation: 0, sadness: 0, pain: 0, embarrassment: 0, label: "neutral", intensity: 0 },
    latency: { analyzeMs: 0, planMs: 0 },
    snapshot: { sessionId: "s", caseId: "c", personaId: "P-x", turn: 1, rapport: 0, affect: { anxiety: 0, irritation: 0, sadness: 0, pain: 0, embarrassment: 0, label: "neutral", intensity: 0 }, ended: false, facts: {}, ice: {} },
  };
  const afterTurn = sessionReducer(student, { type: "turn_event", event: { type: "state", event: turnDebug } });
  return afterCase.caseDebug !== null || afterTurn.debugEvents.length > 0 || JSON.stringify(afterTurn).includes("inject-");
}

/**
 * Feed a diagnostic result nobody ordered into an active student-mode session as an `order_result` action (the HTTP
 * answer path) and report whether it was stored (#78). A `diagnostic_result` state event is not checked any more:
 * since #135 (D-CM53) the server places orders it heard in the student's words and sends their result that way.
 * @returns True if the reducer stored the result (a leak), false if it was dropped.
 */
export function checkUnorderedResult(): boolean {
  const result: DiagnosticResult = {
    method: "xray",
    available: true,
    report: { findings: "inject-findings", impression: "inject-impression" },
  };
  const base = createInitialState(false);
  const student: State = {
    ...base,
    phase: "active",
    session: { sessionId: "s", caseId: "c", personaId: "P-x", personaName: "n", doorNote: "", setting: "GP", mode: "text", debug: false },
  };
  const afterAction = sessionReducer(student, { type: "order_result", result });
  return Object.keys(afterAction.results).length > 0 || JSON.stringify(afterAction).includes("inject-");
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const here = fileURLToPath(new URL(".", import.meta.url));
  const distDir = resolve(process.argv[2] ?? join(here, "..", "dist"));
  const casesDir = resolve(process.argv[3] ?? join(here, "..", "..", "..", "cases"));
  const hits = checkBundle(distDir, casesDir);
  if (checkStudentInjection()) hits.push({ file: "state/session.ts", label: "case_debug / turn_debug stored in student mode", match: "case_debug|turn_debug" });
  if (checkUnorderedResult()) hits.push({ file: "state/session.ts", label: "diagnostic result stored without an order", match: "diagnostic_result|order_result" });
  for (const h of hits) console.error(`${h.file}: ${h.label}: ${h.match}`);
  if (hits.length) {
    console.error(`leakcheck: FAILED (${hits.length} hit${hits.length === 1 ? "" : "s"})`);
    process.exit(1);
  }
  console.log("leakcheck: clean");
}
