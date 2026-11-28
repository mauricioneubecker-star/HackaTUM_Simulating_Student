/**
 * Deterministic consistency checks (T-CM7 v1): pure functions over `TurnLogLine`s. No LLM, no I/O.
 * Checks: leak, ref_unknown, jargon, out_of_role, too_long (per turn) and stage_regression (across turns).
 */
import { summariseBrain } from "./brainUsage.js";
import type { FactStage, TurnLogLine } from "@vip/shared";
import { MAX_SENTENCES } from "../persona/presets.js";
import { countSentences, findJargon, findOutOfRole } from "./lexicon.js";
import type { CaseForContext, CheckContext, Finding, SessionMetrics, SessionReport } from "./types.js";

/**
 * Markup tokens as the real parser sees them: any short `{...}` (inner length below MAX_MARKUP_LENGTH 40 minus the
 * brackets, speaker/markupParser.ts) is markup, and every id inside is a ref (`{F-a, F-b}`, `{ F-a }`).
 */
const MARKUP_RE = /\{[^{}]{0,38}\}/g;
/** One fact / ICE id inside a markup token (same pattern as the parser's REF_ID). */
const REF_ID_RE = /[FI]-[A-Za-z0-9_-]+/g;

/** Engine events that count as leaks. */
const LEAK_EVENT_RE = /^(unexpected_ref|leak_suspect):(.+)$/;

/**
 * Legal stage transitions of a fact (CONTRACTS section 1: `hidden -> (vague) -> full`, `hidden -> untruth ->
 * corrected`; a repeated stage is a repeat or a contradiction statement). Anything else is `stage_regression`.
 */
const LEGAL_NEXT: Readonly<Record<FactStage, readonly FactStage[]>> = {
  hidden: ["vague", "full", "untruth"],
  vague: ["vague", "full"],
  full: ["full"],
  untruth: ["untruth", "corrected"],
  corrected: ["corrected"],
};

/**
 * Build a check context from a case file: persona `maxSentences` via the engine presets (verbosity) and, if the
 * case has Level-2 `bannedTerms` on its facts, their union.
 * @param caseFile The case (personas and medical facts are read).
 * @returns A context for `checkTurn` / `checkSession`.
 */
export function contextFromCase(caseFile: CaseForContext): CheckContext {
  const byPersona = new Map<string, number>();
  for (const p of caseFile.personas) byPersona.set(p.id, MAX_SENTENCES[p.personality.behaviour.verbosity] ?? 3);
  const banned = caseFile.medical.facts.flatMap((f) => (f as { bannedTerms?: string[] }).bannedTerms ?? []);
  const ice = new Map(caseFile.personas.map((p) => [p.id as string, new Set<string>(p.ice.map((i) => i.id))]));
  const knownRefs = new Set<string>([...caseFile.medical.facts.map((f) => f.id as string), ...[...ice.values()].flatMap((v) => [...v])]);
  const exits = new Map(caseFile.personas.map((p) => [p.id as string, p.endTriggers.map((e) => e.exitLine)]));
  return {
    knownRefs,
    exitLines: (id) => exits.get(id),
    maxSentences: (id) => byPersona.get(id),
    bannedTerms: banned.map((t) => t.toLowerCase()),
    iceIds: (id) => ice.get(id),
  };
}

/**
 * Lower-case text with collapsed whitespace and no curly quotes, for matching a scripted line inside spoken text.
 * @param text Any text.
 * @returns The normalised text.
 */
function normalise(text: string): string {
  return text.toLowerCase().replace(/[\u2018\u2019]/g, "'").replace(/\s+/g, " ").trim();
}

/**
 * Run the per-turn checks on one log line.
 * @param line One turn log line (`patientRaw` with markup, `patientHeard` clean).
 * @param ctx Persona lookup, jargon lists, banned terms.
 * @param _told Fact / ICE ids already told in earlier turns of the session (from {@link checkSession}); kept for the
 *   caller, no longer widens `ref_unknown`: a known id tagged without a release is a leak at any stage (#117).
 * @returns Findings of this turn (empty = clean). `stage_regression` needs history: see {@link checkSession}.
 */
export function checkTurn(line: TurnLogLine, ctx: CheckContext, _told: ReadonlySet<string> = new Set()): Finding[] {
  const out: Finding[] = [];
  const base = { sessionId: line.sessionId, turn: line.turn };
  const heard = line.patientHeard;

  // Leak: a ref in the markup that this turn did not release. ICE refs must be in the persona's ICE list (if the
  // context knows it); on interrupted turns `iceRevealed` is partial, so there only the list is checked.
  const released = new Set<string>(line.released.map((r) => r.id));
  const ice = new Set<string>(line.iceRevealed);
  const knownIce = ctx.iceIds?.(line.personaId);
  const refs = new Set([...line.patientRaw.matchAll(MARKUP_RE)].flatMap((t) => t[0].match(REF_ID_RE) ?? []));
  /** A stray marker: an invented id outside the case (known ids keep the leak logic, so lie-collapse / vague to full stays a leak). */
  const stray = (id: string): boolean => (ctx.knownRefs ? !ctx.knownRefs.has(id) : false);
  for (const m of refs) {
    if (stray(m)) {
      out.push({ ...base, check: "ref_unknown", source: "markup", detail: `${m} in patientRaw is not a releasable id`, sentence: heard });
      continue;
    }
    const ok = m.startsWith("I-") ? (!knownIce || knownIce.has(m)) && (ice.has(m) || line.interrupted) : released.has(m);
    if (!ok)
      out.push({ ...base, check: "leak", source: "markup", detail: `${m} in patientRaw but not released`, sentence: heard });
  }
  for (const ev of line.events) {
    const m = LEAK_EVENT_RE.exec(ev);
    if (!m) continue;
    const id = m[1] === "unexpected_ref" ? m[2]! : undefined;
    if (id !== undefined && stray(id)) out.push({ ...base, check: "ref_unknown", source: "event", detail: ev, sentence: heard });
    else out.push({ ...base, check: "leak", source: "event", detail: ev, sentence: heard });
  }

  // Jargon.
  const terms = findJargon(heard, ctx.jargon, ctx.allowList);
  const banned = findJargon(heard, ctx.bannedTerms ?? [], ctx.allowList);
  for (const t of new Set([...terms, ...banned])) out.push({ ...base, check: "jargon", detail: t, sentence: heard });

  // Out of role.
  for (const label of findOutOfRole(heard)) out.push({ ...base, check: "out_of_role", detail: label, sentence: heard });

  // Too long: the Speaker prompt allows effectiveMaxSentences = max(maxSentences, facts + ice) sentences; the scripted
  // end-trigger exit line comes on top (#123). Turn 0 is the canned opener: exempt (#117).
  const max = line.turn === 0 ? undefined : ctx.maxSentences(line.personaId);
  if (max !== undefined) {
    const exit = (ctx.exitLines?.(line.personaId) ?? []).find((e) => normalise(heard).includes(normalise(e)));
    const limit = Math.max(max, line.released.length + line.iceRevealed.length) + (exit ? countSentences(exit) : 0);
    const n = countSentences(heard);
    if (n > limit) out.push({ ...base, check: "too_long", detail: `${n} sentences > ${limit}`, sentence: heard });
  }
  return out;
}

/**
 * Check a whole session: per-turn checks plus cross-turn `stage_regression` (a fact's stage making a transition
 * outside the legal table (e.g. `full -> vague`, `corrected -> untruth`, `corrected -> full`).
 * @param lines Lines of one session, any order (sorted by `turn`).
 * @param ctx Check context.
 * @returns The session report with findings and metrics.
 */
export function checkSession(lines: TurnLogLine[], ctx: CheckContext): SessionReport {
  const sorted = [...lines].sort((a, b) => a.turn - b.turn);
  const findings: Finding[] = [];
  const stage = new Map<string, FactStage>();
  const told = new Set<string>();
  for (const line of sorted) {
    findings.push(...checkTurn(line, ctx, new Set(told)));
    for (const r of line.released) told.add(r.id);
    for (const i of line.iceRevealed) told.add(i);
    const seen: { id: string; stage: FactStage }[] = [
      ...line.released.map((r) => ({ id: r.id, stage: r.toStage })),
      ...line.revealed,
    ];
    for (const s of seen) {
      const prev = stage.get(s.id);
      if (prev && !LEGAL_NEXT[prev].includes(s.stage))
        findings.push({
          check: "stage_regression",
          sessionId: line.sessionId,
          turn: line.turn,
          detail: `${s.id}: ${prev} -> ${s.stage}`,
          sentence: line.patientHeard,
        });
      if (!prev || LEGAL_NEXT[prev].includes(s.stage)) stage.set(s.id, s.stage);
    }
  }
  const first = sorted[0];
  const brain = summariseBrain(sorted);
  const count = (k: Finding["check"]): number => findings.filter((f) => f.check === k).length;
  const turns = sorted.length;
  const jargonTurns = new Set(findings.filter((f) => f.check === "jargon").map((f) => f.turn)).size;
  const leaksEvents = findings.filter((f) => f.check === "leak" && f.source === "event").length;
  const metrics: SessionMetrics = {
    turns,
    leaksMarkup: count("leak") - leaksEvents,
    leaksEvents,
    leaks: count("leak"),
    jargonTurns,
    jargonRate: turns ? jargonTurns / turns : 0,
    outOfRole: count("out_of_role"),
    tooLong: count("too_long"),
    stageRegressions: count("stage_regression"),
    meanSentences: turns ? sorted.reduce((s, l) => s + countSentences(l.patientHeard), 0) / turns : 0,
  };
  return {
    sessionId: first?.sessionId ?? "",
    caseId: first?.caseId ?? "",
    personaId: first?.personaId ?? "",
    modes: [...new Set(sorted.map((l) => String(l.mode)))],
    speakers: [...new Set(sorted.map((l) => l.models.speaker))],
    metrics,
    findings,
    ...(brain.llmTurns ? { brain } : {}),
    ...(ctx.warnings?.length ? { warnings: [...ctx.warnings] } : {}),
  };
}
