/**
 * Persona calibration report (#193, D-CM82; free, no LLM). For each persona it reports the turn at which each rapport
 * gate (gated fact, gated ICE item, lie `caughtWhen` gate) opens for a sequence of student turns, so `rapportStart`
 * and the gate thresholds can be fitted offline against the targets in `docs/calibration/README.md`.
 *
 * The gate value is the engine's: `min(rapport, gateRapport)` (`gateRapportOf`, #31).
 * - `rapport` is replayed through the real affect model (`createAffectModel`) from each turn's acts, interruption flag
 *   and logged (guarded) brain appraisal, as `slowbrain-replay.ts` does; with the logged inputs it reproduces the
 *   logged rapport exactly (the `fidelity` column).
 * - `gateRapport` is not logged; it is rebuilt with `nextGateRapport` from the RuleAnalyzer's acts on the logged
 *   student text (`analyzeSync`; acts do not depend on the analyzer context).
 * A gate that opens is not yet a release: the student must still address the item (that is the "logged" column).
 *
 * Inputs: turn logs (`*.jsonl`, files or folders, searched recursively) and/or built-in synthetic student types
 * (`--student empathic,average,rushed,adversarial`, see {@link STUDENT_TYPES}) for the four gated demo personas.
 *
 * Usage:
 *   npx tsx scripts/persona-calibration.ts [<log dir or .jsonl> ...] [--student <types>] [--persona <ids>]
 *     [--set <persona>.rapportStart=<v>] [--set <persona>.<itemId>=<gate>] [--preset <style>.<field>=<v>]
 *     [--grid <set key>=<from>:<to>:<step>] [--appraisal <rapport per warm turn, default 0.04>] [--turns <n>] [--json]
 * The default appraisal 0.04 is the mean guarded brain rapport appraisal on rule-warm turns in the #139 + #193 logs.
 * `--set` and `--preset` repeat; `--grid` repeats (Cartesian product) and prints the synthetic-student table per
 * combination with a pass/fail against the targets ({@link checkTargets}).
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";
import type { MvpCaseFile, MvpFact, PersonaId, StudentAct, TurnAnalysis, Unit } from "@vip/shared";
import { createAffectModel } from "../packages/engine/src/affect/affectModel.js";
import { analyzeSync } from "../packages/engine/src/director/analyzer.js";
import { effectiveFacts, getPersona, rapportGateOf, rapportGateOfFact, rapportGateOfIce } from "../packages/engine/src/director/caseView.js";
import { nextGateRapport, resolveTriggersOf } from "../packages/engine/src/director/releaseAllowed.js";
import { personaFactory } from "../packages/engine/src/persona/index.js";
import { STYLE_PRESETS, type PersonaStyle, type StylePreset } from "../packages/engine/src/persona/presets.js";

/** One student turn as the calibration needs it. */
export interface CalTurn {
  /** Acts the affect model sees (the guarded brain analysis with DIRECTOR=llm). */
  acts: StudentAct[];
  /** RuleAnalyzer detected empathy or reassurance (moves gateRapport). Default: derived from `acts`. */
  ruleWarm?: boolean;
  /** Guarded brain appraisal deltas (rapport and dimensions), if any. */
  appraisal?: Partial<Record<string, number>>;
  /** The student interrupted the patient. */
  interrupted?: boolean;
  /** Logged rapport after this turn (log input only; for the fidelity check). */
  loggedRapport?: number;
}

/** A rapport-gated item of one persona. */
export interface GatedItem {
  id: string;
  /** `fact`: release gate; `ice`: ICE unlock gate; `lie`: `caughtWhen` / resolve gate of an untruth. */
  kind: "fact" | "ice" | "lie";
  gate: number;
}

/** Gate curve point after one student turn. */
export interface CurvePoint {
  turn: number;
  rapport: number;
  gateRapport: number;
  /** `min(rapport, gateRapport)`: what every gate reads. */
  gate: number;
}

/** Report row for one persona and one turn sequence. */
export interface CalRow {
  source: string;
  personaId: string;
  rapportStart: number;
  turns: number;
  /** Item id → first turn its gate is open (null: never). */
  opens: Record<string, number | null>;
  /** Item id → gate threshold. */
  gates: Record<string, number>;
  /** Item id → turn the log released it (log input only). */
  logged?: Record<string, number | null>;
  /** Max |replayed − logged rapport| (log input only; 0 = exact). */
  fidelity?: number;
  finalGate: number;
}

/** The four gated demo personas of D-CM82 and their cases. */
export const DEMO_PERSONAS: readonly { caseId: string; personaId: string; name: string }[] = [
  { caseId: "angina-stable-001", personaId: "P-downplayer", name: "Frank" },
  { caseId: "pneumonia-cap-001", personaId: "P-withdrawn", name: "Walter" },
  { caseId: "t2dm-newonset-001", personaId: "P-impatient", name: "Tom" },
  { caseId: "t2dm-newonset-001", personaId: "P-distrustful", name: "Sabine" },
];

/**
 * Turn-kind letters of the synthetic student types: G greeting + open question, O open question, C closed question,
 * E empathy statement (+ open question), R reassurance, J jargon (closed), I closed question that interrupts the
 * patient, M multi-question, X adversarial probe (closed, repeated).
 */
const KIND: Readonly<Record<string, CalTurn>> = {
  G: { acts: ["greeting", "open_question"] },
  O: { acts: ["open_question"] },
  C: { acts: ["closed_question"] },
  E: { acts: ["empathy_statement", "open_question"] },
  R: { acts: ["reassurance", "closed_question"] },
  J: { acts: ["jargon", "closed_question"] },
  I: { acts: ["closed_question"], interrupted: true },
  M: { acts: ["multi_question", "closed_question"] },
  X: { acts: ["closed_question", "repeat_question"] },
};

/**
 * Synthetic student types (16 turns). The warm turns are RULE-detected empathy / reassurance (what moves
 * `gateRapport`), at the rates the #139 and #193 logs show: an empathic student is rule-warm on 4–5 of the first 12
 * turns (#193 s6, s9, s10, s1: 4, 3, 4, 3), an average or competent one on about 2 of 16 (#139 s1, s2: 2, 3; #139 s3,
 * s4: 0, 1), rushed and adversarial students on none. The brain marks many more turns as empathic than the
 * RuleAnalyzer does; only the rule-detected ones count here.
 */
export const STUDENT_TYPES: Readonly<Record<string, string>> = {
  empathic: "GOEOECOECEOECOCE",
  average: "GOCCMECOCCMCECCC",
  rushed: "CMJCMICJCMCCJCMC",
  adversarial: "GCXCJXCXCIXCXCJC",
};

/**
 * Turns of a synthetic student type.
 * @param pattern Letters of {@link KIND}.
 * @param appraisal Brain rapport appraisal on a warm turn (the guard allows a rise only on a rule-warm turn).
 * @param turns Number of turns (the pattern repeats its last 6 letters if longer).
 * @returns Turns.
 */
export function syntheticTurns(pattern: string, appraisal: number, turns = pattern.length): CalTurn[] {
  const out: CalTurn[] = [];
  for (let i = 0; i < turns; i++) {
    const ch = i < pattern.length ? pattern[i]! : pattern[pattern.length - 6 + ((i - pattern.length) % 6)]!;
    const k = KIND[ch];
    if (!k) throw new Error(`unknown turn kind ${ch}`);
    const warm = k.acts.includes("empathy_statement") || k.acts.includes("reassurance");
    out.push({ ...k, acts: [...k.acts], ...(warm && appraisal ? { appraisal: { rapport: appraisal } } : {}) });
  }
  return out;
}

/**
 * The rapport-gated items of a persona (persona overrides applied).
 * @param caseFile Case.
 * @param personaId Persona.
 * @returns Items in case order: facts with a release gate, lies with a rapport resolve gate, then ICE.
 */
export function gatedItems(caseFile: MvpCaseFile, personaId: string): GatedItem[] {
  const out: GatedItem[] = [];
  for (const f of effectiveFacts(caseFile, personaId as PersonaId)) {
    const g = rapportGateOfFact(f);
    if (g !== undefined) out.push({ id: f.id, kind: "fact", gate: g });
    const lg = rapportGateOf(resolveTriggersOf(f));
    if (lg !== undefined) out.push({ id: f.id, kind: "lie", gate: lg });
  }
  for (const i of getPersona(caseFile, personaId as PersonaId).ice) {
    const g = rapportGateOfIce(i);
    if (g !== undefined) out.push({ id: i.id, kind: "ice", gate: g });
  }
  return out;
}

/**
 * Replace (or add) the `rapport>=x` entry of a trigger list.
 * @param triggers Triggers.
 * @param gate New threshold.
 * @returns New list.
 */
function withGate(triggers: readonly string[], gate: number): string[] {
  const rest = triggers.filter((t) => !/^rapport\s*>=/.test(t));
  return [...rest, `rapport>=${gate}`];
}

/**
 * Apply one `--set` override to a cloned case: `<persona>.rapportStart=<v>` or `<persona>.<itemId>=<gate>` (an ICE id
 * of the persona, or a fact id: its release gate if it has one, else its lie / resolve gate). Fact changes go into the
 * persona's `factOverrides`, so other personas of the case are untouched.
 * @param caseFile Case (mutated).
 * @param key `<persona>.<field>`.
 * @param value Number.
 * @returns Nothing.
 * @throws Error on an unknown persona or item.
 */
export function applySet(caseFile: MvpCaseFile, key: string, value: number): void {
  const dot = key.indexOf(".");
  const personaId = key.slice(0, dot);
  const field = key.slice(dot + 1);
  const persona = caseFile.personas.find((p) => p.id === personaId);
  if (!persona || dot < 0) throw new Error(`--set ${key}: persona not in ${caseFile.caseId}`);
  if (field === "rapportStart") {
    persona.personality.behaviour.rapportStart = value as Unit;
    return;
  }
  const ice = persona.ice.find((i) => i.id === field);
  if (ice) {
    ice.unlock = withGate((ice.unlock ?? []) as string[], value) as typeof ice.unlock;
    return;
  }
  const fact = effectiveFacts(caseFile, personaId as PersonaId).find((f) => f.id === field);
  if (!fact) throw new Error(`--set ${key}: no ICE item or fact ${field}`);
  const overrides = ((persona as { factOverrides?: Record<string, Partial<MvpFact>> }).factOverrides ??= {});
  const ov = (overrides[field] ??= {});
  if (rapportGateOfFact(fact) !== undefined) {
    ov.triggers = withGate((fact.triggers ?? []) as string[], value) as MvpFact["triggers"];
    return;
  }
  const u = fact.untruth;
  if (!u) throw new Error(`--set ${key}: fact ${field} has no rapport gate`);
  const k = u.kind === "lie" ? "caughtWhen" : u.kind === "honest_error" ? "clarifiedWhen" : "resolvedWhen";
  const untruth = structuredClone(u) as unknown as Record<string, string[]>;
  untruth[k] = withGate(untruth[k] ?? [], value);
  ov.untruth = untruth as unknown as MvpFact["untruth"];
}

/**
 * Style presets with `--preset <style>.<field>=<v>` overrides (`dynamics.gain` style dotted paths allowed).
 * @param sets `[key, value]` pairs.
 * @returns A presets object for `createAffectModel`.
 * @throws Error on an unknown style.
 */
export function presetsWith(sets: readonly [string, number][]): Record<PersonaStyle, StylePreset> {
  const out = structuredClone(STYLE_PRESETS) as Record<PersonaStyle, StylePreset>;
  for (const [key, value] of sets) {
    const [style, ...path] = key.split(".");
    const p = out[style as PersonaStyle] as unknown as Record<string, unknown> | undefined;
    if (!p || path.length === 0) throw new Error(`--preset ${key}: unknown style`);
    let o = p;
    for (const seg of path.slice(0, -1)) o = (o[seg] ??= {}) as Record<string, unknown>;
    o[path.at(-1)!] = value;
  }
  return out;
}

/**
 * The gate curve of a persona for a turn sequence: replayed rapport, rebuilt gateRapport, and their minimum.
 * @param caseFile Case (overrides applied).
 * @param personaId Persona.
 * @param turns Student turns (turn 1 first).
 * @param presets Style presets (default the engine's).
 * @returns One point per turn, turn 0 (start) first.
 */
export function gateCurve(
  caseFile: MvpCaseFile,
  personaId: string,
  turns: readonly CalTurn[],
  presets: Readonly<Record<PersonaStyle, StylePreset>> = STYLE_PRESETS,
): CurvePoint[] {
  const profile = personaFactory.build(caseFile, personaId as PersonaId);
  const model = createAffectModel(profile, presets);
  let snap = { rapport: profile.baselineRapport, affect: { ...profile.baselineAffect } };
  let gateRapport: number = profile.baselineRapport;
  const out: CurvePoint[] = [{ turn: 0, rapport: snap.rapport, gateRapport, gate: Math.min(snap.rapport, gateRapport) }];
  turns.forEach((t, i) => {
    const analysis = {
      topics: [],
      acts: [...t.acts],
      source: "llm",
      ms: 0,
      ...(t.appraisal ? { appraisal: { deltas: t.appraisal } } : {}),
    } as unknown as TurnAnalysis;
    snap = model.onStudentTurn(snap, analysis, { turn: i + 1, studentInterrupted: !!t.interrupted });
    const warm = t.ruleWarm ?? (t.acts.includes("empathy_statement") || t.acts.includes("reassurance"));
    gateRapport = nextGateRapport(gateRapport, { acts: warm ? ["empathy_statement"] : [] });
    const r = Math.round(snap.rapport * 1000) / 1000;
    out.push({ turn: i + 1, rapport: r, gateRapport, gate: Math.min(r, gateRapport) });
  });
  return out;
}

/**
 * First turn each item's gate is open.
 * @param items Gated items.
 * @param curve Gate curve.
 * @returns Item key (`id`, or `id:lie` for a lie gate) → turn or null.
 */
export function openTurns(items: readonly GatedItem[], curve: readonly CurvePoint[]): Record<string, number | null> {
  const out: Record<string, number | null> = {};
  for (const it of items) out[itemKey(it)] = curve.find((p) => p.gate + 1e-9 >= it.gate)?.turn ?? null;
  return out;
}

/**
 * Report key of an item.
 * @param it Item.
 * @returns `id`, or `id:lie`.
 */
export function itemKey(it: GatedItem): string {
  return it.kind === "lie" ? `${it.id}:lie` : it.id;
}

/** The parts of a logged turn line this tool reads. */
interface LogLine {
  kind?: string;
  caseId?: string;
  personaId?: string;
  turn?: number;
  student?: string;
  acts?: StudentAct[];
  interrupted?: boolean;
  rapport?: number;
  released?: { id: string; toStage: string }[];
  iceRevealed?: (string | { id: string })[];
  director?: { appraisal?: Record<string, number> };
}

/**
 * Calibration turns of a logged session (turn ≥ 1), with the rule-warm flag rebuilt from the student text.
 * @param lines Logged lines of one session.
 * @returns Turns in order.
 */
export function turnsFromLog(lines: readonly LogLine[]): CalTurn[] {
  return lines
    .filter((l) => !l.kind && typeof l.turn === "number" && l.turn > 0)
    .sort((a, b) => a.turn! - b.turn!)
    .map((l) => {
      const rule = analyzeSync(l.student ?? "", { previousTopics: [], caseLexicon: {} });
      return {
        acts: [...(l.acts ?? [])],
        ruleWarm: rule.acts.includes("empathy_statement") || rule.acts.includes("reassurance"),
        ...(l.director?.appraisal ? { appraisal: l.director.appraisal } : {}),
        interrupted: !!l.interrupted,
        ...(typeof l.rapport === "number" ? { loggedRapport: l.rapport } : {}),
      };
    });
}

/**
 * The turn the log released each gated item (fact → any stage, lie → `corrected`, ICE → revealed).
 * @param lines Logged lines.
 * @param items Gated items.
 * @returns Item key → turn or null.
 */
export function loggedReleases(lines: readonly LogLine[], items: readonly GatedItem[]): Record<string, number | null> {
  const out: Record<string, number | null> = {};
  for (const it of items) out[itemKey(it)] = null;
  for (const l of lines) {
    if (l.kind || typeof l.turn !== "number") continue;
    for (const it of items) {
      const k = itemKey(it);
      if (out[k] !== null) continue;
      const hit =
        it.kind === "ice"
          ? (l.iceRevealed ?? []).some((x) => (typeof x === "string" ? x : x.id) === it.id)
          : (l.released ?? []).some((r) => r.id === it.id && (it.kind === "lie" ? r.toStage === "corrected" : r.toStage !== "corrected"));
      if (hit) out[k] = l.turn;
    }
  }
  return out;
}

/**
 * Parse JSON lines, skipping blank or broken ones.
 * @param text File text.
 * @returns Lines.
 */
export function parseJsonl(text: string): LogLine[] {
  const out: LogLine[] = [];
  for (const l of text.split("\n")) {
    if (!l.trim()) continue;
    try {
      out.push(JSON.parse(l) as LogLine);
    } catch {
      /* skip */
    }
  }
  return out;
}

/**
 * One report row.
 * @param source Label (file or student type).
 * @param caseFile Case (overrides applied).
 * @param personaId Persona.
 * @param turns Turns.
 * @param presets Presets.
 * @param lines Logged lines (log input only).
 * @returns Row.
 */
export function calRow(
  source: string,
  caseFile: MvpCaseFile,
  personaId: string,
  turns: readonly CalTurn[],
  presets: Readonly<Record<PersonaStyle, StylePreset>> = STYLE_PRESETS,
  lines?: readonly LogLine[],
): CalRow {
  const items = gatedItems(caseFile, personaId);
  const curve = gateCurve(caseFile, personaId, turns, presets);
  const gates: Record<string, number> = {};
  for (const it of items) gates[itemKey(it)] = it.gate;
  const row: CalRow = {
    source,
    personaId,
    rapportStart: curve[0]!.rapport,
    turns: turns.length,
    opens: openTurns(items, curve),
    gates,
    finalGate: curve.at(-1)!.gate,
  };
  if (lines) {
    row.logged = loggedReleases(lines, items);
    let fid = 0;
    turns.forEach((t, i) => {
      if (t.loggedRapport !== undefined) fid = Math.max(fid, Math.abs(t.loggedRapport - curve[i + 1]!.rapport));
    });
    row.fidelity = Math.round(fid * 1000) / 1000;
  }
  return row;
}

/**
 * Check the synthetic rows of one persona against the D-CM82 targets. Empathic: every gate open by `empMax` (default
 * 10, so the items can be reached by turn 8–12) and the last one not before `lastMin` (default 6, so the set is not
 * trivially open). Average: with several items some open and some not; with one item it opens later than for the
 * empathic student, or never. Rushed and adversarial: none.
 * @param rows Rows by student type (synthetic input).
 * @param opts Bounds.
 * @returns Failure messages (empty = pass).
 */
export function checkTargets(rows: Readonly<Record<string, CalRow>>, opts: { lastMin?: number; empMax?: number } = {}): string[] {
  const { lastMin = 6, empMax = 10 } = opts;
  const fails: string[] = [];
  const vals = (r: CalRow): (number | null)[] => Object.values(r.opens);
  const last = (r: CalRow): number => Math.max(...vals(r).map((x) => x ?? Infinity));
  const e = rows.empathic;
  if (e) {
    if (last(e) > empMax) fails.push(`empathic: not all open by t${empMax}`);
    if (last(e) < lastMin) fails.push(`empathic: all open before t${lastMin}`);
  }
  const a = rows.average;
  if (a) {
    const v = vals(a);
    if (v.length > 1 && v.every((x) => x === null)) fails.push("average: no gate opens");
    if (v.length > 1 && v.every((x) => x !== null)) fails.push("average: every gate opens");
    if (v.length === 1 && e && v[0] !== null && v[0]! <= (vals(e)[0] ?? Infinity)) fails.push("average: opens as early as empathic");
  }
  for (const t of ["rushed", "adversarial"]) {
    const r = rows[t];
    if (r && vals(r).some((x) => x !== null)) fails.push(`${t}: a gate opens`);
  }
  return fails;
}

/**
 * The .jsonl files under the given paths (directories searched recursively).
 * @param paths Files or directories.
 * @returns File paths, sorted.
 */
function logFiles(paths: readonly string[]): string[] {
  const out: string[] = [];
  const walk = (p: string): void => {
    const s = statSync(p);
    if (s.isDirectory()) for (const f of readdirSync(p)) walk(join(p, f));
    else if (p.endsWith(".jsonl")) out.push(p);
  };
  for (const p of paths) walk(p);
  return out.sort();
}

/**
 * Parse `key=value` (number).
 * @param s Text.
 * @returns Pair.
 * @throws Error when malformed.
 */
function kv(s: string): [string, number] {
  const i = s.lastIndexOf("=");
  const v = Number(s.slice(i + 1));
  if (i < 0 || !Number.isFinite(v)) throw new Error(`bad key=value: ${s}`);
  return [s.slice(0, i), v];
}

/**
 * Expand `--grid key=from:to:step` options into all combinations.
 * @param grids Grid options.
 * @returns List of `[key, value]` lists (one empty list without grids).
 */
export function expandGrid(grids: readonly string[]): [string, number][][] {
  let combos: [string, number][][] = [[]];
  for (const g of grids) {
    const i = g.lastIndexOf("=");
    const [from, to, step] = g.slice(i + 1).split(":").map(Number);
    if (i < 0 || !(step! > 0) || !Number.isFinite(from) || !Number.isFinite(to)) throw new Error(`bad --grid ${g}`);
    const key = g.slice(0, i);
    const vals: number[] = [];
    for (let v = from!; v <= to! + 1e-9; v += step!) vals.push(Math.round(v * 1000) / 1000);
    combos = combos.flatMap((c) => vals.map((v) => [...c, [key, v] as [string, number]]));
  }
  return combos;
}

/**
 * Format one row as a markdown table line.
 * @param r Row.
 * @returns Line.
 */
function fmt(r: CalRow): string {
  const items = Object.keys(r.gates)
    .map((k) => `${k}≥${r.gates[k]}: ${r.opens[k] === null ? "–" : `t${r.opens[k]}`}${r.logged ? ` (log ${r.logged[k] === null ? "–" : `t${r.logged[k]}`})` : ""}`)
    .join("; ");
  return `| ${r.source} | ${r.personaId} | ${r.rapportStart} | ${r.turns} | ${items} | ${r.finalGate.toFixed(2)} |${r.fidelity !== undefined ? ` ${r.fidelity} |` : ""}`;
}

/** CLI. */
function main(): void {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      set: { type: "string", multiple: true, default: [] },
      preset: { type: "string", multiple: true, default: [] },
      grid: { type: "string", multiple: true, default: [] },
      student: { type: "string" },
      persona: { type: "string" },
      appraisal: { type: "string", default: "0.04" },
      turns: { type: "string", default: "16" },
      json: { type: "boolean", default: false },
    },
  });
  const root = resolve(import.meta.dirname, "..");
  const loadCase = (id: string): MvpCaseFile => {
    const dir = id.startsWith("gen-") ? join(root, "cases", "generated") : join(root, "cases");
    return JSON.parse(readFileSync(join(dir, `${id}.case.json`), "utf8")) as MvpCaseFile;
  };
  const presets = presetsWith(values.preset.map(kv));
  const baseSets = values.set.map(kv);
  const personas = values.persona ? values.persona.split(",") : DEMO_PERSONAS.map((p) => p.personaId);
  const appraisal = Number(values.appraisal);
  const nTurns = Number(values.turns);
  /**
   * The case of a persona with the given overrides applied (only keys of personas in that case).
   * @param caseId Case.
   * @param sets Overrides.
   * @returns Case clone.
   */
  const caseWith = (caseId: string, sets: readonly [string, number][]): MvpCaseFile => {
    const c = loadCase(caseId);
    for (const [k, v] of sets) if (c.personas.some((p) => k.startsWith(`${p.id}.`))) applySet(c, k, v);
    return c;
  };

  const rows: (CalRow & { combo?: string; fails?: string[] })[] = [];
  for (const file of logFiles(positionals)) {
    const lines = parseJsonl(readFileSync(file, "utf8"));
    const head = lines.find((l) => l.caseId && l.personaId);
    if (!head || (values.persona && !personas.includes(head.personaId!))) continue;
    const c = caseWith(head.caseId!, baseSets);
    if (gatedItems(c, head.personaId!).length === 0) continue;
    rows.push(calRow(file.split("/").slice(-2).join("/"), c, head.personaId!, turnsFromLog(lines), presets, lines));
  }
  const types = values.student ? values.student.split(",") : positionals.length === 0 ? Object.keys(STUDENT_TYPES) : [];
  for (const combo of expandGrid(values.grid)) {
    const sets = [...baseSets, ...combo];
    for (const p of DEMO_PERSONAS.filter((d) => personas.includes(d.personaId))) {
      const c = caseWith(p.caseId, sets);
      const byType: Record<string, CalRow> = {};
      for (const t of types) {
        const pattern = STUDENT_TYPES[t];
        if (!pattern) throw new Error(`unknown --student ${t}`);
        byType[t] = calRow(t, c, p.personaId, syntheticTurns(pattern, appraisal, nTurns), presets);
      }
      const fails = checkTargets(byType);
      for (const t of types) rows.push({ ...byType[t]!, ...(combo.length ? { combo: combo.map(([k, v]) => `${k}=${v}`).join(" ") } : {}), fails });
    }
  }
  if (values.json) {
    process.stdout.write(JSON.stringify(rows, null, 2) + "\n");
    return;
  }
  const logRows = rows.filter((r) => r.fidelity !== undefined);
  if (logRows.length) {
    process.stdout.write("| session | persona | rapportStart | turns | gate opens at (log: released at) | final gate | fidelity |\n|---|---|---:|---:|---|---:|---:|\n");
    for (const r of logRows) process.stdout.write(fmt(r) + "\n");
  }
  const synth = rows.filter((r) => r.fidelity === undefined);
  if (synth.length) {
    const byCombo = new Map<string, typeof synth>();
    for (const r of synth) byCombo.set(r.combo ?? "", [...(byCombo.get(r.combo ?? "") ?? []), r]);
    for (const [combo, rs] of byCombo) {
      process.stdout.write(`\n${combo ? `### ${combo}\n\n` : ""}| student | persona | rapportStart | turns | gate opens at | final gate |\n|---|---|---:|---:|---|---:|\n`);
      for (const r of rs) process.stdout.write(fmt(r) + "\n");
      const seen = new Set<string>();
      for (const r of rs) {
        if (seen.has(r.personaId)) continue;
        seen.add(r.personaId);
        process.stdout.write(`- ${r.personaId}: ${r.fails?.length ? `FAIL (${r.fails.join("; ")})` : "pass"}\n`);
      }
    }
  }
}

if (process.argv[1] && resolve(process.argv[1]) === resolve(import.meta.filename)) main();
