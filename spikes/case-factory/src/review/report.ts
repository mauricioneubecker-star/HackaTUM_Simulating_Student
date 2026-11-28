/**
 * Batch diversity report (#161): over a folder of generated cases, or over free sampler draws (`--sample`, no LLM).
 * Descriptive only: it changes no sampling (statistical persona sampling and batch distribution targets stay deferred,
 * D-CM59). The demographic mismatch is the total variation distance (TVD, 0 = same shares, 1 = disjoint) between the
 * batch and the dataset excerpt the rows come from; with a hand-picked excerpt (#149) it is informational.
 */
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { MvpCaseFile } from "@vip/shared";
import { flatnessCaseLint } from "../lints.js";
import { drawFirstName, drawSurname } from "../persona/names.js";
import { rowSubstream } from "../persona/prng.js";
import type { LieRuleVersion } from "../binding/lie.js";
import type { BehaviourMapVersion, NemotronRow } from "../persona/sample.js";
import { behaviourStats, shares, type BehaviourStats, type Shares } from "./calibrate.js";
import { difficultyOf, hasLie, personaFacts, type Difficulty } from "./difficulty.js";
import { traceObjectives, renderTrace, type PersonaTrace } from "./trace.js";

/** One persona of one generated case, summarised. */
export interface CaseRow {
  caseId: string;
  personaId: string;
  name: string;
  age: number;
  sex: string;
  region: string;
  migrationBackground: string;
  style: string;
  verbosity: string;
  disclosure: string;
  rapportStart: number;
  lie: boolean;
  difficulty: Difficulty;
  /** Flatness lint ids that fired. */
  flat: string[];
  trace: PersonaTrace;
  /** Mapping versions from the lock, if present. */
  behaviourMap?: string;
}

/** Demographic attributes compared against the dataset. */
export const DEMOGRAPHIC_KEYS = ["sex", "ageBand", "region", "migrationBackground"] as const;
type DemoKey = (typeof DEMOGRAPHIC_KEYS)[number];

/** The report over a batch. */
export interface BatchReport {
  n: number;
  rows: CaseRow[];
  /** Names that occur more than once: name -> count (full, first, surname). */
  repeats: { full: Record<string, number>; first: Record<string, number>; surname: Record<string, number> };
  demographics: Record<DemoKey, { batch: Shares; target: Shares; tvd: number }>;
  style: Shares;
  disclosure: Shares;
  verbosity: Shares;
  lieRate: number;
  difficulty: Shares;
  flatness: Record<string, number>;
}

/**
 * Total variation distance between two share maps.
 * @param a Shares.
 * @param b Shares.
 * @returns 0.5 * sum |a - b|, rounded to 0.001.
 */
export function tvd(a: Shares, b: Shares): number {
  const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
  let s = 0;
  for (const k of keys) s += Math.abs((a[k] ?? 0) - (b[k] ?? 0));
  return Math.round(s * 500) / 1000;
}

/**
 * Values that occur more than once.
 * @param xs Values.
 * @returns Value -> count, only counts above one.
 */
export function repeated(xs: readonly string[]): Record<string, number> {
  const m: Record<string, number> = {};
  for (const x of xs) m[x] = (m[x] ?? 0) + 1;
  return Object.fromEntries(Object.entries(m).filter(([, v]) => v > 1).sort((x, y) => y[1] - x[1] || (x[0] < y[0] ? -1 : 1)));
}

/** Decade band of an age, e.g. 58 -> "50-59". */
export const ageBand = (age: number): string => `${Math.floor(age / 10) * 10}-${Math.floor(age / 10) * 10 + 9}`;

/**
 * Demographic attribute of a dataset row, in the case file's terms.
 * @param r Row.
 * @returns Attribute values.
 */
export function rowDemographics(r: NemotronRow): Record<DemoKey, string> {
  return { sex: r.sex === "Weiblich" ? "female" : "male", ageBand: ageBand(r.age), region: r.bundesland, migrationBackground: r.migration_background };
}

/**
 * Load the generated cases of a folder (`*.case.json`, with their `*.lock.json` if present).
 * @param dir Folder.
 * @returns Cases with lock.
 */
export function loadGeneratedCases(dir: string): { caseFile: MvpCaseFile; lock?: { promptVersions?: Record<string, string> } }[] {
  return readdirSync(dir).filter((f) => f.endsWith(".case.json")).sort().map((f) => {
    const caseFile = JSON.parse(readFileSync(join(dir, f), "utf8")) as MvpCaseFile;
    const lockPath = join(dir, f.replace(/\.case\.json$/, ".lock.json"));
    return { caseFile, ...(existsSync(lockPath) ? { lock: JSON.parse(readFileSync(lockPath, "utf8")) } : {}) };
  });
}

/**
 * Summarise every persona of the cases.
 * @param cases Cases with optional lock.
 * @returns One row per persona.
 */
export function caseRows(cases: ReturnType<typeof loadGeneratedCases>): CaseRow[] {
  return cases.flatMap(({ caseFile, lock }) => {
    const flat = flatnessCaseLint(caseFile);
    return caseFile.personas.map((p, i): CaseRow => {
      const person = p.person as typeof p.person & { region?: string; migrationBackground?: string };
      const b = p.personality?.behaviour;
      return {
        caseId: caseFile.caseId,
        personaId: p.id,
        name: person.name,
        age: person.age,
        sex: person.sex,
        region: person.region ?? "n/a",
        migrationBackground: person.migrationBackground ?? "n/a",
        style: b?.style ?? "n/a",
        verbosity: b?.verbosity ?? "n/a",
        disclosure: b?.disclosurePolicy ?? "n/a",
        rapportStart: b?.rapportStart ?? NaN,
        lie: hasLie(personaFacts(caseFile, p)),
        difficulty: difficultyOf(caseFile, p),
        flat: flat.filter((f) => f.path === `personas[${i}]`).map((f) => f.id),
        trace: traceObjectives(caseFile, p),
        ...(lock?.promptVersions?.["behaviour-map"] ? { behaviourMap: lock.promptVersions["behaviour-map"] } : {}),
      };
    });
  });
}

/**
 * Build the batch report.
 * @param rows Persona rows of the batch.
 * @param target Dataset rows the batch was drawn from (the target distribution).
 * @returns The report.
 */
export function batchReport(rows: readonly CaseRow[], target: readonly NemotronRow[]): BatchReport {
  const tgt = target.map(rowDemographics);
  const demo = (k: DemoKey, v: (r: CaseRow) => string): BatchReport["demographics"][DemoKey] => {
    const batch = shares(rows.map(v));
    const t = shares(tgt.map((x) => x[k]));
    return { batch, target: t, tvd: tvd(batch, t) };
  };
  const flatness: Record<string, number> = {};
  for (const r of rows) for (const f of r.flat) flatness[f] = (flatness[f] ?? 0) + 1;
  return {
    n: rows.length,
    rows: [...rows],
    repeats: {
      full: repeated(rows.map((r) => r.name)),
      first: repeated(rows.map((r) => r.name.split(" ")[0] ?? "")),
      surname: repeated(rows.map((r) => r.name.split(" ").slice(1).join(" "))),
    },
    demographics: {
      sex: demo("sex", (r) => r.sex),
      ageBand: demo("ageBand", (r) => ageBand(r.age)),
      region: demo("region", (r) => r.region),
      migrationBackground: demo("migrationBackground", (r) => r.migrationBackground),
    },
    style: shares(rows.map((r) => r.style)),
    disclosure: shares(rows.map((r) => r.disclosure)),
    verbosity: shares(rows.map((r) => r.verbosity)),
    lieRate: rows.length ? Math.round((rows.filter((r) => r.lie).length / rows.length) * 1000) / 1000 : 0,
    difficulty: shares(rows.map((r) => r.difficulty.level)),
    flatness,
  };
}

/** Free sampler-only report: names and behaviour of `n` (seed, row) draws, no LLM, no case files. */
export interface SampleReport {
  n: number;
  repeats: { full: Record<string, number>; first: Record<string, number>; surname: Record<string, number> };
  /** Share of draws whose full name is unique in the sample. */
  uniqueFullNames: number;
  /** Number of distinct full names in the sample. */
  distinctFullNames: number;
  behaviour: BehaviourStats;
}

/**
 * Sampler-only report: names drawn as in the pipeline (streams keyed on seed and row) and the behaviour statistics of
 * the mapping version.
 * @param rows Dataset rows.
 * @param n Draws (seeds 0..n-1, row = seed mod rows).
 * @param version Behaviour mapping.
 * @param lieRule Lie rule (default: the one calibrated for `version`, #163).
 * @returns The report.
 */
export function sampleReport(rows: readonly NemotronRow[], n: number, version: BehaviourMapVersion, lieRule?: LieRuleVersion): SampleReport {
  const names = Array.from({ length: n }, (_, seed) => {
    const idx = seed % rows.length;
    const r = rows[idx]!;
    const first = drawFirstName(rowSubstream(seed, idx, "firstname"), r.sex === "Weiblich" ? "female" : "male", r.age);
    const surname = drawSurname(rowSubstream(seed, idx, "surname"));
    return { first, surname, full: `${first} ${surname}` };
  });
  const full = repeated(names.map((x) => x.full));
  const dupDraws = Object.values(full).reduce((a, x) => a + x, 0);
  return {
    n,
    repeats: { full, first: repeated(names.map((x) => x.first)), surname: repeated(names.map((x) => x.surname)) },
    uniqueFullNames: n ? Math.round(((n - dupDraws) / n) * 1000) / 1000 : 0,
    distinctFullNames: new Set(names.map((x) => x.full)).size,
    behaviour: behaviourStats(version, n, 2000, lieRule),
  };
}

/** Render shares as `a 50% · b 50%`. */
const pct = (s: Shares): string => Object.entries(s).map(([k, v]) => `${k} ${Math.round(v * 1000) / 10}%`).join(" · ") || "none";
/** Render the top repeats. */
const top = (m: Record<string, number>, k = 8): string => Object.entries(m).slice(0, k).map(([x, c]) => `${x} ×${c}`).join(", ") || "none";

/**
 * Render a batch report as text.
 * @param r Report.
 * @param opts.trace Include the objective trace per persona.
 * @returns Text.
 */
export function renderBatchReport(r: BatchReport, opts: { trace?: boolean } = {}): string {
  const lines = [`Batch diversity report: ${r.n} persona(s)`, ""];
  for (const x of r.rows) {
    lines.push(`- ${x.caseId} ${x.personaId}: ${x.name}, ${x.age}, ${x.sex}, ${x.region}; ${x.style}/${x.verbosity}/${x.disclosure}, rapport ${x.rapportStart}${x.lie ? ", lies" : ""}${x.behaviourMap ? ` (${x.behaviourMap})` : ""}`);
    lines.push(`  difficulty ${x.difficulty.level} (${x.difficulty.score}): ${x.difficulty.tags.join(", ")}${x.flat.length ? `; flat: ${x.flat.join(", ")}` : ""}`);
  }
  lines.push("", `Name repeats: full ${top(r.repeats.full)}; first ${top(r.repeats.first)}; surname ${top(r.repeats.surname)}`);
  lines.push("Demographic mismatch against the dataset excerpt (TVD, informational, D-CM59):");
  for (const k of DEMOGRAPHIC_KEYS) lines.push(`  ${k}: TVD ${r.demographics[k].tvd} | batch ${pct(r.demographics[k].batch)} | dataset ${pct(r.demographics[k].target)}`);
  lines.push(`Style: ${pct(r.style)}`, `Disclosure: ${pct(r.disclosure)}`, `Verbosity: ${pct(r.verbosity)}`, `Lie rate: ${r.lieRate}`, `Difficulty: ${pct(r.difficulty)}`);
  lines.push(`Flatness warnings: ${Object.entries(r.flatness).map(([k, v]) => `${k} ×${v}`).join(", ") || "none"}`);
  if (opts.trace) {
    lines.push("", "Objective -> fact -> checklist trace:");
    for (const x of r.rows) lines.push(`${x.caseId}`, ...renderTrace(x.trace));
  }
  return lines.join("\n");
}

/**
 * Render a sampler-only report as text.
 * @param r Report.
 * @returns Text.
 */
export function renderSampleReport(r: SampleReport): string {
  const b = r.behaviour;
  const lines = [
    `Sampler report (free, no LLM): ${r.n} draws, ${b.version}`,
    `Distinct full names: ${r.distinctFullNames}; unique: ${Math.round(r.uniqueFullNames * 1000) / 10}% of draws; top repeats: full ${top(r.repeats.full, 5)}`,
    `Style: ${pct(b.style)}`,
    `Disclosure: ${pct(b.disclosure)}`,
    `Verbosity: ${pct(b.verbosity)}`,
    `Stoic rapportStart > 0.5: ${Math.round(b.stoicRapportAbove05 * 1000) / 10}%, > 0.7: ${Math.round(b.stoicRapportAbove07 * 1000) / 10}%`,
    `Lie rate (${b.lieRule}, one eligible fact): ${b.lieRate}`,
    "Research 10 presets:",
    ...Object.entries(b.presets).map(([k, v]) => `  ${k}: style ${pct(v.style)} | disclosure ${pct(v.disclosure)}`),
  ];
  return lines.join("\n");
}
