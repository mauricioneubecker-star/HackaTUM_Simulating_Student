/**
 * Offline agreement replay for the speculative speaker (#218, T-CM114 checkpoint 0; free, no LLM).
 *
 * Question: on how many logged brain turns would the speaker request built from the rule Director's plan have been
 * the same as the one built from the brain's guarded plan? That is the hit rate of speculating on the rule plan.
 *
 * For every tracked turn log (default: `docs/build/benchmark-runs/` and `logs/scenarios/`, walked recursively; duplicate
 * sessions counted once, `sessionKey`), the session is replayed along the **logged** path: each turn's state is the
 * one the log reached (stages from `revealed`, ICE from `iceRevealed`, rapport / affect, addressed turns, capped facts,
 * heard history, the last ambient cue). On that state, today's rule Director (`runDirector` without a brain, the RuleAnalyzer, the rule
 * policy, the keyword flagger, the order matcher) plans the logged utterance. On turns the brain planned
 * (`director.source === "llm"`) the rule plan is compared with the logged plan per field:
 *   - `releases`: fact id + target stage;
 *   - `deflections`: topic + reason;
 *   - `ice`: the rule plan's ICE releases vs the logged `iceRevealed` (the log keeps heard ICE only, a proxy);
 *   - `end`: rule plan ends vs `director.brain.end.honoured`;
 *   - `orders`: rule plan orders vs the Encounter's `order:<method>[:<region>]` events;
 *   - `affect`: the rendered affect lines of the speaker prompt (mood word, band, rapport band, pause and feeling line),
 *     after the engine's cue step (`expressCue`) on the rule plan, as `respond()` runs it;
 *   - `direction`: a kept brain direction (rule plans have none). With `neutral-direction-ignored` (the recommended
 *     predicate) a `neutral` direction does not count; with `strict` every kept direction is a miss.
 * A turn is a hit when no field differs. The rule plan never sees the brain's direction, so this is a lower bound of
 * nothing in particular: it estimates, it does not prove (live hit rate unverified).
 *
 * Usage: `npx tsx scripts/spec-agreement.ts [<dir or .jsonl> ...] [--json]`. Prints counts and shares only (never
 * transcripts); both predicates are counted.
 */
import { createHash } from "node:crypto";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { basename, join, relative, resolve, sep } from "node:path";
import { parseArgs } from "node:util";
import type {
  AnalyzerContext,
  FactId,
  IceId,
  MvpCaseFile,
  PersonaId,
  QuestionTopic,
  SessionState,
  SpeakerContext,
  StageIntent,
  StudentAct,
  TurnPlan,
} from "@vip/shared";
import { AMBIENT_CUES, expressCue } from "../packages/engine/src/affect/expression.js";
import { FileCaseRepository } from "../packages/engine/src/cases/repository.js";
import { buildCaseLexicon, effectiveFacts, getPersona } from "../packages/engine/src/director/caseView.js";
import { nextGateRapport } from "../packages/engine/src/director/releaseAllowed.js";
import { findRepoRoot } from "../packages/engine/src/engine/config.js";
import { defaultDeps } from "../packages/engine/src/engine/deps.js";
import { runDirector, type DirectorParts } from "../packages/engine/src/engine/director.js";
import { createSessionState } from "../packages/engine/src/engine/session.js";
import { inferStyle } from "../packages/engine/src/persona/presets.js";
import { turnLines } from "../packages/engine/src/speaker/prompt.js";

/** How a brain direction counts in the predicate (#218 open question; `neutral-direction-ignored` recommended). */
export type SpecStrictness = "neutral-direction-ignored" | "strict";

/** Fields the speculation predicate compares (same names as `TurnLogLine.speculation.diff`). */
export type AgreementField = "releases" | "deflections" | "ice" | "end" | "orders" | "affect" | "direction";

/** The parts of a logged turn line the replay reads. */
export interface AgreementLine {
  sessionId?: string;
  caseId?: string;
  personaId?: string;
  turn?: number;
  student?: string;
  patientHeard?: string;
  topics?: QuestionTopic[];
  acts?: StudentAct[];
  released?: { id: string; toStage: string }[];
  revealed?: { id: string; stage: string }[];
  iceRevealed?: string[];
  deflections?: { topic: string; reason: string }[];
  rapport?: number;
  affect?: TurnPlan["affect"];
  events?: string[];
  director?: {
    source?: "llm" | "rules" | "fallback";
    brain?: { direction?: { intent: StageIntent; kept: boolean }; end?: { proposed: boolean; honoured: boolean } };
  };
}

/** Result of one compared turn. */
export interface TurnAgreement {
  /** Fields that differ (empty = hit). */
  diff: AgreementField[];
  /** Both plans release nothing. */
  bothEmpty: boolean;
}

/** One compared (brain) turn of a replayed session. */
export interface ReplayedTurn {
  turn: number;
  agreement: TurnAgreement;
  /** The kept brain direction's intent, if any. */
  direction?: StageIntent;
}

/** Totals of a replay. */
export interface AgreementSummary {
  sessions: number;
  /** Sessions skipped (case file not found). */
  skipped: number;
  /** Compared brain turns. */
  turns: number;
  /** Turns per field where that field agrees. */
  equal: Record<AgreementField, number>;
  /** Turns where the releases agree and both are empty. */
  releasesBothEmpty: number;
  /** Turns where rule and brain agree on releases, deflections and ICE. */
  contentEqual: number;
  /** Hits under the `neutral-direction-ignored` predicate. */
  hitNeutralIgnored: number;
  /** Hits under the `strict` predicate. */
  hitStrict: number;
  /** Hits if the affect lines were ignored too (neutral direction ignored), an upper bound. */
  hitIgnoringAffect: number;
  /** Per run folder (first folder below an input path): compared turns and both hit counts. */
  byRun: Record<string, { turns: number; hitNeutralIgnored: number; hitStrict: number }>;
}

const FIELDS: readonly AgreementField[] = ["releases", "deflections", "ice", "end", "orders", "affect", "direction"];

/**
 * Sorted, comma-joined keys (set comparison as a string).
 * @param keys Keys.
 * @returns Canonical string.
 */
function canon(keys: readonly string[]): string {
  return [...keys].sort().join(",");
}

/**
 * The rendered affect lines of the speaker prompt for an affect / rapport (mood word and band, rapport band, pause
 * line, feeling line); everything else of the context is left empty.
 * @param plan Affect and rapport.
 * @param profile Persona baseline and tags.
 * @param profile.baselineAffect Baseline affect.
 * @param profile.allowedTags Allowed emotion tags.
 * @returns The lines joined with `|`.
 */
export function affectLines(
  plan: Pick<TurnPlan, "affect" | "rapport">,
  profile: { baselineAffect: TurnPlan["affect"]; allowedTags: readonly string[] },
): string {
  const b = profile.baselineAffect;
  const ctx = {
    affect: plan.affect,
    baselineAffect: { anxiety: b.anxiety, irritation: b.irritation, sadness: b.sadness, pain: b.pain, embarrassment: b.embarrassment },
    rapport: plan.rapport,
    allowedTags: [...profile.allowedTags],
    factsNow: [],
    factsSaid: [],
    iceNow: [],
    iceSaid: [],
    deflections: [],
    history: [],
    negatives: [],
    maxSentences: 2,
  } as unknown as SpeakerContext;
  return turnLines(ctx, true)
    .slice(0, 3)
    .filter((s) => /^You feel|^Pauses|^Feeling/.test(s))
    .join("|");
}

/**
 * Compare the rule Director's plan of a turn with the logged (brain) plan, field by field.
 * @param rule The rule plan.
 * @param line The logged line of the same turn.
 * @param profile Persona baseline and tags (affect lines).
 * @param profile.baselineAffect Baseline affect.
 * @param profile.allowedTags Allowed emotion tags.
 * @param strictness How a kept `neutral` brain direction counts.
 * @returns The differing fields.
 */
export function compareTurn(
  rule: Pick<TurnPlan, "releases" | "iceReleases" | "deflections" | "end" | "orders" | "affect" | "rapport">,
  line: AgreementLine,
  profile: { baselineAffect: TurnPlan["affect"]; allowedTags: readonly string[] },
  strictness: SpecStrictness,
): TurnAgreement {
  const diff: AgreementField[] = [];
  const ruleRel = canon(rule.releases.map((r) => `${r.id}>${r.toStage}`));
  const logRel = canon((line.released ?? []).map((r) => `${r.id}>${r.toStage}`));
  if (ruleRel !== logRel) diff.push("releases");
  if (canon(rule.deflections.map((d) => `${d.topic}:${d.reason}`)) !== canon((line.deflections ?? []).map((d) => `${d.topic}:${d.reason}`))) {
    diff.push("deflections");
  }
  if (canon(rule.iceReleases.map((r) => r.id)) !== canon(line.iceRevealed ?? [])) diff.push("ice");
  if (!!rule.end !== (line.director?.brain?.end?.honoured === true)) diff.push("end");
  const ruleOrders = canon((rule.orders ?? []).map((o) => `${o.method}${o.region ? `:${o.region}` : ""}`));
  const logOrders = canon((line.events ?? []).filter((e) => /^order:/.test(e)).map((e) => e.slice("order:".length)));
  if (ruleOrders !== logOrders) diff.push("orders");
  if (line.affect && line.rapport !== undefined && affectLines(rule, profile) !== affectLines({ affect: line.affect, rapport: line.rapport }, profile)) {
    diff.push("affect");
  }
  const dir = line.director?.brain?.direction;
  if (dir && dir.kept !== false && (strictness === "strict" || dir.intent !== "neutral")) diff.push("direction");
  return { diff, bothEmpty: ruleRel === "" && logRel === "" };
}

/**
 * Parse JSON lines, skipping blank or broken ones.
 * @param text File text.
 * @returns Parsed objects.
 */
export function parseLines(text: string): AgreementLine[] {
  const out: AgreementLine[] = [];
  for (const raw of text.split("\n")) {
    if (!raw.trim()) continue;
    try {
      out.push(JSON.parse(raw) as AgreementLine);
    } catch {
      // a truncated line is skipped
    }
  }
  return out;
}

/**
 * Turn lines of a session (the lines with a numeric `turn` and a `released` list), in file order.
 * @param lines Parsed lines of one file.
 * @returns Turn lines.
 */
export function turnLinesOf(lines: readonly AgreementLine[]): AgreementLine[] {
  return lines.filter((l) => typeof l.turn === "number" && Array.isArray(l.released));
}

/**
 * Replay one session along its logged path and compare the rule plan with every brain turn.
 * @param lines The session's turn lines (from `turnLinesOf`).
 * @param caseFile The session's case.
 * @param strictness Predicate strictness for `diff` (both predicates are counted in the summary anyway).
 * @returns One result per compared (brain) turn.
 */
export async function replaySession(
  lines: readonly AgreementLine[],
  caseFile: MvpCaseFile,
  strictness: SpecStrictness = "neutral-direction-ignored",
): Promise<ReplayedTurn[]> {
  const first = lines[0];
  if (!first) return [];
  const personaId = first.personaId as PersonaId;
  const deps = defaultDeps();
  const persona = getPersona(caseFile, personaId);
  const facts = effectiveFacts(caseFile, personaId);
  const profile = deps.personaFactory.build(caseFile, personaId);
  const policy = deps.policy(caseFile, personaId, profile) as ReturnType<typeof deps.policy> & {
    addressedFacts?: (a: { topics: QuestionTopic[]; acts: StudentAct[]; source: "rules"; ms: number }) => FactId[];
  };
  const analyzer = deps.analyzer(caseFile, { speakerModel: "none" }, { stream: async function* () {} });
  const parts: DirectorParts = {
    analyzer,
    policy,
    affect: deps.affectModel(profile),
    flagger: deps.flagger!,
    now: () => 0,
  };
  const lexicon = buildCaseLexicon(caseFile, personaId);
  const state: SessionState = createSessionState({ sessionId: "agreement", caseId: caseFile.caseId, persona, facts, profile });
  const prof = { baselineAffect: profile.baselineAffect, allowedTags: profile.voice.allowedTags };
  const style = profile.style ?? inferStyle(profile.baselineAffect, profile.timing.minEndpointingMs);
  let previousTopics: QuestionTopic[] = [];
  let lastPatient: string | undefined;
  let ambientCueTurn: number | undefined;
  const out: ReplayedTurn[] = [];
  for (const l of lines) {
    const turn = l.turn!;
    if (turn >= 1) {
      const student = l.student ?? "";
      state.turn = turn;
      state.history.push({ role: "student", text: student, turn });
      const analyzerContext: AnalyzerContext = {
        previousTopics: [...previousTopics],
        caseLexicon: lexicon,
        pertinentNegatives: caseFile.medical.pertinentNegatives,
        ...(lastPatient !== undefined ? { lastPatientText: lastPatient } : {}),
      };
      if (l.director?.source === "llm") {
        const res = await runDirector(parts, {
          state,
          utterance: student,
          analyzerContext,
          caseFile,
          personaId,
          studentInterrupted: false,
          historyTurns: 40,
          t0: 0,
        });
        const dir = l.director.brain?.direction;
        // The engine's cue step (#95 / #157) as respond() runs it on a plan without a direction (the rule plan's case).
        const affect = expressCue(res.plan.affect, {
          acts: res.plan.analysis.acts,
          rapport: res.plan.rapport,
          style,
          baseline: profile.baselineAffect,
          previous: state.affect,
          turnsSinceAmbientCue: ambientCueTurn === undefined ? undefined : turn - ambientCueTurn,
        });
        out.push({
          turn,
          agreement: compareTurn({ ...res.plan, affect }, l, prof, strictness),
          ...(dir && dir.kept !== false ? { direction: dir.intent } : {}),
        });
      }
      // Advance along the logged path: gate rapport from the rule acts, addressed and capped facts, topics.
      const ra = await analyzer.analyze(student, analyzerContext);
      if (state.gateRapport !== undefined) state.gateRapport = nextGateRapport(state.gateRapport, ra);
      for (const id of policy.addressedFacts?.({ topics: l.topics ?? [], acts: l.acts ?? [], source: "rules", ms: 0 }) ?? []) {
        state.facts[id]?.addressedTurns.push(turn);
      }
      for (const e of l.events ?? []) {
        const m = /^release_blocked:(.+):cap$/.exec(e);
        const fs = m ? state.facts[m[1] as FactId] : undefined;
        if (fs) fs.cappedAtTurn = turn;
      }
      previousTopics = [...(l.topics ?? [])];
    }
    for (const r of l.revealed ?? []) {
      const fs = state.facts[r.id as FactId];
      if (fs) Object.assign(fs, { stage: r.stage, spokenAtTurn: turn });
    }
    for (const id of l.iceRevealed ?? []) state.ice[id as IceId] = { released: true, spokenAtTurn: turn };
    if (l.rapport !== undefined) state.rapport = l.rapport;
    if (l.affect) state.affect = { ...l.affect };
    if (l.affect && AMBIENT_CUES.has(l.affect.label)) ambientCueTurn = turn;
    state.history.push({ role: "patient", text: l.patientHeard ?? "", turn });
    lastPatient = l.patientHeard ?? "";
  }
  return out;
}

/**
 * Add one session's results to a summary (both predicates, whatever strictness the diff was made with).
 * @param sum Summary (mutated).
 * @param results The session's compared turns.
 * @returns Nothing.
 */
export function addToSummary(sum: AgreementSummary, results: readonly ReplayedTurn[]): void {
  for (const { agreement, direction } of results) {
    sum.turns += 1;
    const content = agreement.diff.filter((f) => f !== "direction");
    const neutral = direction === undefined || direction === "neutral";
    for (const f of FIELDS) if (f !== "direction" && !content.includes(f)) sum.equal[f] += 1;
    if (neutral) sum.equal.direction += 1;
    if (agreement.bothEmpty) sum.releasesBothEmpty += 1;
    if (!content.some((f) => f === "releases" || f === "deflections" || f === "ice")) sum.contentEqual += 1;
    if (content.length === 0 && neutral) sum.hitNeutralIgnored += 1;
    if (content.length === 0 && direction === undefined) sum.hitStrict += 1;
    if (content.every((f) => f === "affect") && neutral) sum.hitIgnoringAffect += 1;
  }
}

/**
 * An empty summary.
 * @returns Zero counts.
 */
export function emptySummary(): AgreementSummary {
  const equal = Object.fromEntries(FIELDS.map((f) => [f, 0])) as Record<AgreementField, number>;
  return { sessions: 0, skipped: 0, turns: 0, equal, releasesBothEmpty: 0, contentEqual: 0, hitNeutralIgnored: 0, hitStrict: 0, hitIgnoringAffect: 0, byRun: {} };
}

/**
 * All `.jsonl` files under the given paths (files as given, folders walked recursively), sorted.
 * @param paths Files or folders.
 * @returns File paths.
 */
export function jsonlFiles(paths: readonly string[]): string[] {
  const out: string[] = [];
  const walk = (p: string): void => {
    let st;
    try {
      st = statSync(p);
    } catch {
      return;
    }
    if (st.isDirectory()) for (const e of readdirSync(p).sort()) walk(join(p, e));
    else if (p.endsWith(".jsonl")) out.push(p);
  };
  for (const p of paths) walk(p);
  return out;
}

/**
 * Identity of a logged session: eval runs reuse fixed session ids (`eval-<script>-<persona>`), so the id alone would
 * merge different runs; the dialogue (turn, student line, heard reply) tells copies apart from reruns.
 * @param session The session's turn lines.
 * @returns A hash of the session id and its dialogue.
 */
export function sessionKey(session: readonly AgreementLine[]): string {
  const h = createHash("sha256");
  h.update(session[0]?.sessionId ?? "");
  for (const l of session) h.update(`\u0000${l.turn}\u0001${l.student ?? ""}\u0001${l.patientHeard ?? ""}`);
  return h.digest("hex");
}

/**
 * Replay every session under the paths and sum up.
 * @param paths Files or folders.
 * @param root Repo root (cases folder).
 * @returns The summary.
 */
export async function agreementOf(paths: readonly string[], root: string): Promise<AgreementSummary> {
  const repos = [new FileCaseRepository(join(root, "cases")), new FileCaseRepository(join(root, "cases", "generated"))];
  const sum = emptySummary();
  const seen = new Set<string>();
  const files = paths.flatMap((p) => jsonlFiles([p]).map((file) => ({ file, run: relative(p, file).split(sep)[0] || basename(file) })));
  for (const { file, run } of files) {
    const lines = turnLinesOf(parseLines(readFileSync(file, "utf8")));
    // A file may hold several sessions (eval runs): group by sessionId, in order.
    const bySession = new Map<string, AgreementLine[]>();
    for (const l of lines) {
      const id = l.sessionId ?? file;
      if (!bySession.has(id)) bySession.set(id, []);
      bySession.get(id)!.push(l);
    }
    for (const session of bySession.values()) {
      const key = sessionKey(session);
      if (seen.has(key)) continue; // the same session copied into two folders
      seen.add(key);
      if (!session.some((l) => l.director?.source === "llm")) continue;
      const caseId = session[0]!.caseId ?? "";
      let caseFile: MvpCaseFile | undefined;
      for (const repo of repos) caseFile ??= await repo.get(caseId);
      if (!caseFile) {
        sum.skipped += 1;
        continue;
      }
      try {
        const results = await replaySession(session, caseFile);
        const before = { turns: sum.turns, n: sum.hitNeutralIgnored, s: sum.hitStrict };
        addToSummary(sum, results);
        const r = (sum.byRun[run] ??= { turns: 0, hitNeutralIgnored: 0, hitStrict: 0 });
        r.turns += sum.turns - before.turns;
        r.hitNeutralIgnored += sum.hitNeutralIgnored - before.n;
        r.hitStrict += sum.hitStrict - before.s;
        sum.sessions += 1;
      } catch {
        sum.skipped += 1; // e.g. a persona the current case no longer has
      }
    }
  }
  return sum;
}

/**
 * Markdown table of a summary.
 * @param s Summary.
 * @returns Table lines.
 */
export function renderTable(s: AgreementSummary): string[] {
  const pct = (v: number): string => (s.turns ? `${Math.round((100 * v) / s.turns)}%` : "n/a");
  const row = (label: string, v: number): string => `| ${label} | ${v} | ${pct(v)} |`;
  return [
    `Sessions: ${s.sessions} (skipped: ${s.skipped}); compared brain turns: ${s.turns}.`,
    "",
    "| Rule plan vs logged brain plan | Turns | Share |",
    "|---|---|---|",
    row("Releases equal (id + stage)", s.equal.releases),
    row("… of which both release nothing", s.releasesBothEmpty),
    row("Deflections equal", s.equal.deflections),
    row("ICE equal (heard ICE as proxy)", s.equal.ice),
    row("End equal", s.equal.end),
    row("Orders equal", s.equal.orders),
    row("Affect lines equal", s.equal.affect),
    row("No non-neutral brain direction", s.equal.direction),
    row("Content equal (releases + deflections + ICE)", s.contentEqual),
    row("**Hit, neutral direction ignored (recommended)**", s.hitNeutralIgnored),
    row("Hit, strict (any kept direction misses)", s.hitStrict),
    row("Hit if affect lines were ignored too (upper bound)", s.hitIgnoringAffect),
    "",
    "| Run folder | Brain turns | Hit, neutral ignored | Hit, strict |",
    "|---|---|---|---|",
    ...Object.entries(s.byRun)
      .filter(([, r]) => r.turns > 0)
      .map(([run, r]) => `| ${run} | ${r.turns} | ${Math.round((100 * r.hitNeutralIgnored) / r.turns)}% | ${Math.round((100 * r.hitStrict) / r.turns)}% |`),
  ];
}

/**
 * CLI entry.
 * @returns Nothing.
 */
async function main(): Promise<void> {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: { json: { type: "boolean", default: false } },
  });
  const root = findRepoRoot();
  const paths = positionals.length
    ? positionals.map((p) => resolve(p))
    : [join(root, "docs", "build", "benchmark-runs"), join(root, "logs", "scenarios")];
  const sum = await agreementOf(paths, root);
  console.log(values.json ? JSON.stringify(sum, null, 2) : renderTable(sum).join("\n"));
}

if (import.meta.url === `file://${process.argv[1]}` || process.argv[1]?.endsWith("spec-agreement.ts")) {
  void main();
}
