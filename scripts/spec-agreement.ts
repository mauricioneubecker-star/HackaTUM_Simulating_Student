/**
 * Offline agreement replay for the speculative speaker (#218, T-CM114 checkpoint 0, corrected after the cold review;
 * free, no LLM).
 *
 * Question: on how many logged brain turns would the speaker request built from the rule Director's plan have been
 * the same as the one built from the brain's guarded plan? That is the hit rate of speculating on the rule plan.
 *
 * The predicate is the engine's own: for each brain turn (`director.source === "llm"`), both plans go through the
 * engine's plan-finishing steps (`cuedPlan` for the rule plan, `writePlanState` for both, on copies of the replayed
 * state) and `buildSpeakerContext`; the turn is a hit when `createLlmSpeaker(...).fingerprint` of the two contexts
 * is equal after `normaliseForSpec`, for each strictness. Order, wording, cues, lie stance, orders and the rendered
 * affect lines all count, exactly as in the engine.
 *
 * The rule plan is made as the engine's `onRulePlan` hook makes it (`ruleDirectorResult` with the brain-fallback
 * options: the order matcher, the #135 bare body part rule), with the inputs the engine passes: ask-back methods from
 * the previous logged plan's orders, the analyzer context, the gate rapport. The brain's plan is rebuilt from the log:
 * releases (`releaseOf` + the carry cue for `carry_over:` releases, in logged order), ICE (`iceReleased`, §3 0.3.7),
 * deflections, the end (persona end trigger of the logged analysis when `director.brain.end.honoured`), orders (the
 * Encounter's `order:*` / `order_incomplete:*` / `order_region_unknown:*` events, in order), capped facts, rapport and
 * affect (logged after the cue step), the kept direction.
 *
 * Inputs the logs do not hold make a turn **uncertain** instead of guessed; the verdict with the best guess is still
 * reported, separately (`UnknownInput`):
 *   - `ice`: line without `iceReleased` (older logs): the heard ICE (`iceRevealed`) stands in for the brain's planned
 *     ICE. Bias both ways: an item the brain planned but the student did not hear is missing from the brain side; that
 *     is a false hit when the rule plan did not plan it, and a false miss when the rule plan planned it too;
 *   - `brain_block`: no `director.brain` block (older logs): kept direction and end unknown (taken as none);
 *   - `exit_line`: an honoured end whose trigger the logged analysis does not fire;
 *   - `mood_target`: a slow-brain session (the rule side's affect step would get the plan's mood target);
 *   - `barge_in`: voice turn after an interrupted reply (the rule side's `studentInterrupted` is taken from it);
 *   - `case_changed`: a logged fact / ICE id the current case no longer has.
 * A miss on a field no unknown touches is certain (`exact`). Logs from older engine versions are compared as logged:
 * the question is whether today's rule plan would have matched the brain plan that run produced.
 *
 * Sessions: files are split into sessions by `kind: "session"` start lines and by `turn` going back (a rerun with the
 * same session id in the same file), then de-duplicated across files by id and dialogue (`sessionKey`).
 *
 * Usage: `npx tsx scripts/spec-agreement.ts [<dir or .jsonl> ...] [--json]`. Prints counts and shares only (never
 * transcripts).
 */
import { createHash } from "node:crypto";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { basename, join, relative, resolve, sep } from "node:path";
import { parseArgs } from "node:util";
import type {
  AnalyzerContext,
  Deflection,
  DiagnosticMethod,
  FactId,
  FactRelease,
  IceId,
  IceRelease,
  ImagingRegion,
  LlmClient,
  MvpCaseFile,
  MvpFact,
  PersonaId,
  QuestionTopic,
  SessionState,
  SpeakerContext,
  StageIntent,
  StudentAct,
  TurnPlan,
} from "@vip/shared";
import { AMBIENT_CUES } from "../packages/engine/src/affect/expression.js";
import { FileCaseRepository } from "../packages/engine/src/cases/repository.js";
import { buildCaseLexicon, effectiveFacts, getPersona } from "../packages/engine/src/director/caseView.js";
import { CARRY_CUE, iceReleaseOf, releaseOf, type RuleDisclosurePolicy } from "../packages/engine/src/director/policy.js";
import { nextGateRapport } from "../packages/engine/src/director/releaseAllowed.js";
import type { ImagingMethod } from "../packages/engine/src/diagnostics/orderMatcher.js";
import { DEFAULT_HISTORY_TURNS, findRepoRoot } from "../packages/engine/src/engine/config.js";
import { buildSpeakerContext, speakerOrders } from "../packages/engine/src/engine/context.js";
import { defaultDeps } from "../packages/engine/src/engine/deps.js";
import { ruleDirectorResult, type DirectorParts, type DirectorTurn } from "../packages/engine/src/engine/director.js";
import { askBackMethodsOf, cuedPlan, writePlanState, type TurnPlanEnv } from "../packages/engine/src/engine/engine.js";
import { challengedUntruth } from "../packages/engine/src/engine/lieStance.js";
import { createSessionState } from "../packages/engine/src/engine/session.js";
import { normaliseForSpec, specDiff } from "../packages/engine/src/engine/speculate.js";
import { createLlmSpeaker } from "../packages/engine/src/speaker/llmSpeaker.js";

/** How a brain direction counts in the predicate (CONTRACTS §5 `SpecStrictness`). */
export type SpecStrictness = "neutral-direction-ignored" | "strict";

/** A log input the replay could not rebuild exactly (see the file header). */
export type UnknownInput = "ice" | "brain_block" | "exit_line" | "mood_target" | "barge_in" | "case_changed";

/** The `SpeculationLog.diff` names each unknown input can change. */
const UNKNOWN_FIELDS: Readonly<Record<UnknownInput, readonly string[]>> = {
  ice: ["ice"],
  brain_block: ["direction", "end"],
  exit_line: ["end"],
  mood_target: ["affect"],
  barge_in: ["affect"],
  case_changed: ["releases", "ice"],
};

/** The parts of a logged line the replay reads (turn lines and session lines). */
export interface AgreementLine {
  kind?: string;
  phase?: string;
  switches?: Record<string, unknown>;
  sessionId?: string;
  caseId?: string;
  personaId?: string;
  mode?: string;
  turn?: number;
  student?: string;
  patientHeard?: string;
  interrupted?: boolean;
  topics?: QuestionTopic[];
  acts?: StudentAct[];
  released?: { id: string; toStage: string; because?: string }[];
  revealed?: { id: string; stage: string }[];
  iceRevealed?: string[];
  /** §3 0.3.7: planned ICE ids; absent in older logs. */
  iceReleased?: string[];
  deflections?: { topic: string; reason: string }[];
  rapport?: number;
  affect?: TurnPlan["affect"];
  events?: string[];
  director?: {
    source?: "llm" | "rules" | "fallback";
    brain?: { direction?: { intent: StageIntent; kept: boolean }; end?: { proposed: boolean; honoured: boolean } };
    slowBrain?: unknown;
  };
}

/** One logged session: its turn lines in order, and the switches of its start line (if any). */
export interface LoggedSession {
  lines: AgreementLine[];
  switches?: Record<string, unknown>;
}

/** The verdict of one strictness on one turn. */
export interface Verdict {
  hit: boolean;
  /** `specDiff` names of the differing request parts (empty on a hit). */
  diff: string[];
  /** True when no unknown input could change the verdict. */
  exact: boolean;
}

/** One compared (brain) turn of a replayed session. */
export interface ReplayedTurn {
  turn: number;
  neutral: Verdict;
  strict: Verdict;
  /** Inputs the log did not hold (empty = rebuilt exactly). */
  unknown: UnknownInput[];
}

/** Counts of one strictness. */
export interface StrictnessCounts {
  /** Turns with an exact verdict, and their hits. */
  exactTurns: number;
  exactHits: number;
  /** Uncertain turns, and their hits with the best guess. */
  uncertainTurns: number;
  uncertainHits: number;
  /** Of the uncertain turns, those whose only unknown input is the ICE proxy (`ice`), and their hits. */
  iceOnlyTurns: number;
  iceOnlyHits: number;
}

/** Totals of a replay. */
export interface AgreementSummary {
  sessions: number;
  /** Sessions skipped (case or persona not found, replay error). */
  skipped: number;
  /** Compared brain turns. */
  turns: number;
  neutral: StrictnessCounts;
  strict: StrictnessCounts;
  /** Turns (neutral-direction-ignored) whose differing parts include the field. */
  fieldMisses: Record<string, number>;
  /** Turns per unknown input. */
  unknown: Record<string, number>;
  /** Per run folder (first folder below an input path). */
  byRun: Record<string, { turns: number; neutral: StrictnessCounts; strict: StrictnessCounts }>;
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
 * @param l A parsed line.
 * @returns True for a turn line (numeric `turn`, a `released` list, no `kind`).
 */
function isTurnLine(l: AgreementLine): boolean {
  return l.kind === undefined && typeof l.turn === "number" && Array.isArray(l.released);
}

/**
 * Split a file's lines into sessions. A session ends at a `kind: "session"` start line for its id, or when a turn line
 * of its id does not go forward (a rerun with the same session id in the same file). Sessions of different ids may
 * interleave.
 * @param lines Parsed lines of one file, in file order.
 * @returns Sessions in order of their first line.
 */
export function splitSessions(lines: readonly AgreementLine[]): LoggedSession[] {
  const out: LoggedSession[] = [];
  const open = new Map<string, LoggedSession>();
  const startSwitches = new Map<string, Record<string, unknown>>();
  for (const l of lines) {
    const id = l.sessionId ?? "";
    if (l.kind === "session" && l.phase === "start") {
      open.delete(id);
      startSwitches.set(id, l.switches ?? {});
      continue;
    }
    if (!isTurnLine(l)) continue;
    let s = open.get(id);
    const last = s?.lines.at(-1)?.turn;
    if (!s || (last !== undefined && l.turn! <= last)) {
      const switches = startSwitches.get(id);
      startSwitches.delete(id);
      s = { lines: [], ...(switches ? { switches } : {}) };
      open.set(id, s);
      out.push(s);
    }
    s.lines.push(l);
  }
  return out;
}

/**
 * Turn lines of a file's first session-less view (all turn lines, in file order). Kept for callers that already split.
 * @param lines Parsed lines.
 * @returns Turn lines.
 */
export function turnLinesOf(lines: readonly AgreementLine[]): AgreementLine[] {
  return lines.filter(isTurnLine);
}

/** A fixed canary (both contexts get the same; the fingerprint compares requests, not sessions). */
const CANARY = "spec-agreement-canary";

/** Fingerprinting Speaker: the real LLM speaker on a client that is never called. */
const FINGERPRINT = createLlmSpeaker({ stream: async function* () {} } as LlmClient, { speakerModel: "spec-agreement" }).fingerprint!;

/**
 * The brain's plan of a turn, rebuilt from its log line.
 * @param l The line.
 * @param factMap Effective facts by id.
 * @param iceMap The persona's ICE items by id.
 * @param policy The persona's rule policy (end triggers).
 * @returns The plan (rapport / affect as logged, after the cue step) and the inputs that were not in the log.
 */
export function loggedPlan(
  l: AgreementLine,
  factMap: ReadonlyMap<FactId, MvpFact>,
  iceMap: ReadonlyMap<string, Parameters<typeof iceReleaseOf>[0]>,
  policy: { endTrigger?: RuleDisclosurePolicy["endTrigger"] },
): { plan: TurnPlan; unknown: Set<UnknownInput> } {
  const unknown = new Set<UnknownInput>();
  const releases: FactRelease[] = [];
  for (const r of l.released ?? []) {
    const fact = factMap.get(r.id as FactId);
    if (!fact) {
      unknown.add("case_changed");
      continue;
    }
    const because = r.because ?? "";
    const base = releaseOf(fact, r.toStage as FactRelease["toStage"], because);
    releases.push(because.startsWith("carry_over:") ? { ...base, cue: base.cue ?? CARRY_CUE } : base); // #181 carry cue
  }
  if (!l.iceReleased) unknown.add("ice");
  const iceReleases: IceRelease[] = [];
  for (const id of l.iceReleased ?? l.iceRevealed ?? []) {
    const item = iceMap.get(id);
    if (item) iceReleases.push(iceReleaseOf(item, "log"));
    else unknown.add("case_changed");
  }
  const analysis = { topics: l.topics ?? [], acts: l.acts ?? [], source: "llm" as const, ms: 0 };
  const brain = l.director?.brain;
  if (l.director?.source === "llm" && !brain) unknown.add("brain_block");
  let end: TurnPlan["end"];
  if (brain?.end?.honoured) {
    end = policy.endTrigger?.(analysis);
    if (!end) unknown.add("exit_line");
  }
  const orders: NonNullable<TurnPlan["orders"]> = [];
  const capped: FactId[] = [];
  for (const e of l.events ?? []) {
    let m: RegExpExecArray | null;
    if ((m = /^order:([a-z_]+)(?::([a-z_]+))?$/.exec(e))) {
      orders.push({ method: m[1] as DiagnosticMethod, ...(m[2] ? { region: m[2] as ImagingRegion } : {}) });
    } else if ((m = /^order_incomplete:([a-z_]+)$/.exec(e))) {
      orders.push({ method: m[1] as DiagnosticMethod });
    } else if ((m = /^order_region_unknown:([a-z_]+)$/.exec(e))) {
      const method = m[1];
      const o = [...orders].reverse().find((x) => x.method === method && !x.region);
      if (o) o.regionUnknown = true;
    } else if ((m = /^release_blocked:(.+):cap$/.exec(e))) {
      capped.push(m[1] as FactId);
    }
  }
  const plan: TurnPlan = {
    turn: l.turn ?? 0,
    analysis,
    releases,
    iceReleases,
    deflections: (l.deflections ?? []).map((d) => ({ topic: d.topic, reason: d.reason }) as Deflection),
    rapport: l.rapport ?? 0,
    affect: l.affect!,
    ...(end ? { end } : {}),
    ...(orders.length ? { orders } : {}),
    ...(capped.length ? { capped } : {}),
  };
  return { plan, unknown };
}

/**
 * A verdict from the two contexts of a turn.
 * @param rule The rule plan's context.
 * @param brain The brain plan's context.
 * @param strictness Predicate strictness.
 * @param unknown Inputs the log did not hold.
 * @returns Hit, differing parts, exactness.
 */
export function verdictOf(rule: SpeakerContext, brain: SpeakerContext, strictness: SpecStrictness, unknown: ReadonlySet<UnknownInput>): Verdict {
  const a = normaliseForSpec(rule, strictness);
  const b = normaliseForSpec(brain, strictness);
  const hit = FINGERPRINT(a) === FINGERPRINT(b);
  const diff = hit ? [] : specDiff(a, b);
  const touched = new Set([...unknown].flatMap((u) => UNKNOWN_FIELDS[u]));
  const exact = hit ? unknown.size === 0 : diff.some((f) => !touched.has(f));
  return { hit, diff, exact };
}

/**
 * Replay one session along its logged path and compare the rule plan's request with the brain plan's on every brain
 * turn (the engine's predicate, see the file header).
 * @param session The session's turn lines (and start-line switches).
 * @param caseFile The session's case.
 * @returns One result per compared (brain) turn.
 */
export async function replaySession(session: LoggedSession | readonly AgreementLine[], caseFile: MvpCaseFile): Promise<ReplayedTurn[]> {
  const { lines, switches } = Array.isArray(session) ? { lines: session as readonly AgreementLine[], switches: undefined } : (session as LoggedSession);
  const first = lines[0];
  if (!first) return [];
  const personaId = first.personaId as PersonaId;
  const deps = defaultDeps();
  const persona = getPersona(caseFile, personaId);
  const facts = effectiveFacts(caseFile, personaId);
  const factMap = new Map(facts.map((f) => [f.id, f]));
  const iceMap = new Map(persona.ice.map((i) => [i.id as string, i]));
  const profile = deps.personaFactory.build(caseFile, personaId);
  const policy = deps.policy(caseFile, personaId, profile);
  const analyzer = deps.analyzer(caseFile, { speakerModel: "none" }, { stream: async function* () {} });
  const parts: DirectorParts = { analyzer, policy, affect: deps.affectModel(profile), flagger: deps.flagger!, now: () => 0 };
  const lexicon = buildCaseLexicon(caseFile, personaId);
  const state: SessionState = createSessionState({ sessionId: "agreement", caseId: caseFile.caseId, persona, facts, profile });
  const slowBrainOn = switches?.SLOW_BRAIN !== undefined && switches.SLOW_BRAIN !== "off";
  let ambientCueTurn: number | undefined;
  let askBackTurn = 0;
  let askBackMethods: ImagingMethod[] = [];
  let previousTopics: QuestionTopic[] = [];
  let lastPatient: string | undefined;
  let prevInterrupted = false;
  const out: ReplayedTurn[] = [];
  /**
   * Context of a plan on a copy of the state, after the plan's state writes (as `respond()` builds it).
   * @param plan The plan (after the cue step).
   * @param gateRapport The turn's gate rapport.
   * @param student The student's words.
   * @param direction Kept direction, if any.
   * @param env Plan-finishing inputs.
   * @returns The context.
   */
  const contextOf = (
    plan: TurnPlan,
    gateRapport: SessionState["gateRapport"],
    student: string,
    direction: SpeakerContext["direction"] | undefined,
    env: TurnPlanEnv,
  ): SpeakerContext => {
    const copy = structuredClone(state);
    writePlanState(plan, gateRapport, copy, plan.turn, env);
    return buildSpeakerContext({
      persona,
      profile,
      facts: factMap,
      negatives: caseFile.medical.pertinentNegatives,
      state: copy,
      plan,
      studentUtterance: student,
      historyTurns: DEFAULT_HISTORY_TURNS,
      ...(direction ? { direction } : {}),
      canary: CANARY,
    });
  };
  for (const l of lines) {
    const turn = l.turn!;
    const logged = loggedPlan(l, factMap, iceMap, policy as unknown as RuleDisclosurePolicy);
    const env: TurnPlanEnv = { profile, policy, facts, ambientCueTurn };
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
      const studentInterrupted = l.mode === "voice" && prevInterrupted;
      const dturn: DirectorTurn = {
        state,
        utterance: student,
        analyzerContext,
        caseFile,
        personaId,
        studentInterrupted,
        historyTurns: DEFAULT_HISTORY_TURNS,
        t0: 0,
        ...(askBackTurn > 0 && askBackTurn === turn - 1 ? { askBackPending: true, askBackMethods: [...askBackMethods] } : {}),
      };
      const heard = await analyzer.analyze(student, analyzerContext);
      const gateRapport = state.gateRapport === undefined ? undefined : nextGateRapport(state.gateRapport, heard);
      if (l.director?.source === "llm") {
        const unknown = logged.unknown;
        if (slowBrainOn || l.director.slowBrain !== undefined) unknown.add("mood_target");
        if (studentInterrupted) unknown.add("barge_in");
        // The rule plan as `onRulePlan` hands it to the engine (brain-fallback options), then the engine's steps.
        const flags = parts.flagger.flag(student, { caseFile, personaId });
        const rule = await ruleDirectorResult(parts, dturn, heard, flags, { unplacedAskBack: true });
        const rulePlan = cuedPlan({ plan: rule.plan }, state, turn, env);
        const ruleCtx = contextOf(rulePlan, rule.gateRapport, student, undefined, env);
        const dir = l.director.brain?.direction;
        const direction = dir?.kept ? { intent: dir.intent, note: "", refs: [] } : undefined;
        const brainCtx = contextOf(logged.plan, gateRapport, student, direction, env);
        out.push({
          turn,
          neutral: verdictOf(ruleCtx, brainCtx, "neutral-direction-ignored", unknown),
          strict: verdictOf(ruleCtx, brainCtx, "strict", unknown),
          unknown: [...unknown].sort(),
        });
      }
      // Advance along the logged path, as respond() and commit() do.
      writePlanState(logged.plan, gateRapport, state, turn, env);
      if (AMBIENT_CUES.has(logged.plan.affect.label)) ambientCueTurn = turn;
      const askBack = askBackMethodsOf(speakerOrders(logged.plan));
      if (askBack.length) {
        askBackTurn = turn;
        askBackMethods = askBack;
      }
      previousTopics = [...logged.plan.analysis.topics];
      const challenged = challengedUntruth(factMap, state, logged.plan, student);
      const cfs = challenged ? state.facts[challenged] : undefined;
      if (cfs) {
        cfs.challengeCount = (cfs.challengeCount ?? 0) + 1;
        cfs.challengedAtTurn = turn;
      }
    } else if (l.affect) {
      state.rapport = l.rapport ?? state.rapport;
      state.affect = { ...l.affect };
    }
    for (const r of l.revealed ?? []) {
      const fs = state.facts[r.id as FactId];
      const fact = factMap.get(r.id as FactId);
      if (!fs) continue;
      const contradiction = fact?.untruth?.kind === "contradiction" && r.stage === "untruth";
      state.facts[r.id as FactId] = { ...fs, stage: r.stage as typeof fs.stage, spokenAtTurn: turn, ...(contradiction ? { contradictionIndex: 0 } : {}) };
    }
    for (const id of l.iceRevealed ?? []) state.ice[id as IceId] = { released: true, spokenAtTurn: turn };
    const heardText = (l.patientHeard ?? "").trim();
    state.history.push({ role: "patient", text: heardText, turn, ...(l.interrupted ? { interrupted: true } : {}) });
    if (logged.plan.end) state.ended = true;
    lastPatient = heardText;
    prevInterrupted = l.interrupted === true;
  }
  return out;
}

/**
 * Empty counts of one strictness.
 * @returns Zero counts.
 */
function emptyCounts(): StrictnessCounts {
  return { exactTurns: 0, exactHits: 0, uncertainTurns: 0, uncertainHits: 0, iceOnlyTurns: 0, iceOnlyHits: 0 };
}

/**
 * Count one verdict.
 * @param c Counts (mutated).
 * @param v Verdict.
 * @param unknown The turn's unknown inputs.
 * @returns Nothing.
 */
function count(c: StrictnessCounts, v: Verdict, unknown: readonly UnknownInput[]): void {
  if (v.exact) {
    c.exactTurns += 1;
    if (v.hit) c.exactHits += 1;
    return;
  }
  c.uncertainTurns += 1;
  if (v.hit) c.uncertainHits += 1;
  if (unknown.length === 1 && unknown[0] === "ice") {
    c.iceOnlyTurns += 1;
    if (v.hit) c.iceOnlyHits += 1;
  }
}

/**
 * Add one session's results to a summary.
 * @param sum Summary (mutated).
 * @param results The session's compared turns.
 * @param run Run folder label (`byRun`), if any.
 * @returns Nothing.
 */
export function addToSummary(sum: AgreementSummary, results: readonly ReplayedTurn[], run?: string): void {
  const r = run === undefined ? undefined : (sum.byRun[run] ??= { turns: 0, neutral: emptyCounts(), strict: emptyCounts() });
  for (const t of results) {
    sum.turns += 1;
    count(sum.neutral, t.neutral, t.unknown);
    count(sum.strict, t.strict, t.unknown);
    for (const f of t.neutral.diff) sum.fieldMisses[f] = (sum.fieldMisses[f] ?? 0) + 1;
    for (const u of t.unknown) sum.unknown[u] = (sum.unknown[u] ?? 0) + 1;
    if (r) {
      r.turns += 1;
      count(r.neutral, t.neutral, t.unknown);
      count(r.strict, t.strict, t.unknown);
    }
  }
}

/**
 * An empty summary.
 * @returns Zero counts.
 */
export function emptySummary(): AgreementSummary {
  return { sessions: 0, skipped: 0, turns: 0, neutral: emptyCounts(), strict: emptyCounts(), fieldMisses: {}, unknown: {}, byRun: {} };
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
    for (const session of splitSessions(parseLines(readFileSync(file, "utf8")))) {
      const key = sessionKey(session.lines);
      if (seen.has(key)) continue; // the same session copied into two folders
      seen.add(key);
      if (!session.lines.some((l) => l.director?.source === "llm")) continue;
      const caseId = session.lines[0]!.caseId ?? "";
      let caseFile: MvpCaseFile | undefined;
      for (const repo of repos) caseFile ??= await repo.get(caseId);
      if (!caseFile) {
        sum.skipped += 1;
        continue;
      }
      try {
        addToSummary(sum, await replaySession(session, caseFile), run);
        sum.sessions += 1;
      } catch {
        sum.skipped += 1; // e.g. a persona the current case no longer has
      }
    }
  }
  return sum;
}

/**
 * Share as a whole percent.
 * @param n Count.
 * @param d Total.
 * @returns E.g. `42%`, or `n/a`.
 */
function pct(n: number, d: number): string {
  return d ? `${Math.round((100 * n) / d)}%` : "n/a";
}

/**
 * Markdown table of a summary.
 * @param s Summary.
 * @returns Table lines.
 */
export function renderTable(s: AgreementSummary): string[] {
  const n = (c: StrictnessCounts): number => c.exactTurns + c.uncertainTurns;
  const share = (v: number, c: StrictnessCounts): string => `${v} / ${n(c)} (${pct(v, n(c))})`;
  const guess = (c: StrictnessCounts): string => share(c.exactHits + c.uncertainHits, c);
  const upper = (c: StrictnessCounts): string => share(n(c) - (c.exactTurns - c.exactHits), c);
  const row = (label: string, f: (c: StrictnessCounts) => string): string => `| ${label} | ${f(s.neutral)} | ${f(s.strict)} |`;
  return [
    `Sessions: ${s.sessions} (skipped: ${s.skipped}); compared brain turns: ${s.turns}.`,
    "",
    "| Hit rate (engine predicate: equal actor request) | Neutral direction ignored | Strict |",
    "|---|---|---|",
    row("**Best guess** (uncertain turns with the proxies)", guess),
    row("Upper bound (every uncertain turn a hit)", upper),
    row("Lower bound (every uncertain turn a miss)", (c) => share(c.exactHits, c)),
    row("Certain misses (a part no unknown input touches differs)", (c) => share(c.exactTurns - c.exactHits, c)),
    row("Uncertain turns", (c) => share(c.uncertainTurns, c)),
    row("… best-guess hits among them", (c) => `${c.uncertainHits} / ${c.uncertainTurns}`),
    row("… uncertain only through the ICE proxy (hits / turns)", (c) => `${c.iceOnlyHits} / ${c.iceOnlyTurns}`),
    "",
    "| Differing request part (neutral direction ignored, best guess) | Turns | Share of all turns |",
    "|---|---|---|",
    ...Object.entries(s.fieldMisses)
      .sort((x, y) => y[1] - x[1])
      .map(([f, v]) => `| ${f} | ${v} | ${pct(v, s.turns)} |`),
    "",
    "| Input not in the log | Turns |",
    "|---|---|",
    ...Object.entries(s.unknown)
      .sort((x, y) => y[1] - x[1])
      .map(([u, v]) => `| ${u} | ${v} |`),
    "",
    "| Run folder | Brain turns | Neutral ignored: best guess (upper bound) | Strict: best guess (upper bound) |",
    "|---|---|---|---|",
    ...Object.entries(s.byRun)
      .filter(([, r]) => r.turns > 0)
      .map(([run, r]) => {
        const cell = (c: StrictnessCounts): string =>
          `${pct(c.exactHits + c.uncertainHits, n(c))} (${pct(n(c) - (c.exactTurns - c.exactHits), n(c))})`;
        return `| ${run} | ${r.turns} | ${cell(r.neutral)} | ${cell(r.strict)} |`;
      }),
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
