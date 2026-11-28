/**
 * Deterministic consistency checks (T-CM7 v1): pure functions over `TurnLogLine`s. No LLM, no I/O.
 * Checks: leak, jargon, out_of_role, too_long (per turn) and stage_regression (across turns).
 */
import type { FactStage, TurnLogLine } from "@vip/shared";
import { MAX_SENTENCES } from "../persona/presets.js";
import { countSentences, findJargon, findOutOfRole } from "./lexicon.js";
import type { CaseForContext, CheckContext, Finding, SessionMetrics, SessionReport } from "./types.js";

/** `{F-id}` / `{I-id}` markers of the Speaker markup (CONTRACTS section 5). */
const REF_RE = /\{([FI]-[A-Za-z0-9_-]+)\}/g;

/** Engine events that count as leaks. */
const LEAK_EVENT_RE = /^(unexpected_ref|leak_suspect):(.+)$/;

/** Stage rank: a later stage of the same fact must not have a lower rank. */
const STAGE_RANK: Readonly<Record<FactStage, number>> = { hidden: 0, vague: 1, untruth: 1, full: 2, corrected: 2 };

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
  return { maxSentences: (id) => byPersona.get(id), bannedTerms: banned.map((t) => t.toLowerCase()) };
}

/**
 * Run the per-turn checks on one log line.
 * @param line One turn log line (`patientRaw` with markup, `patientHeard` clean).
 * @param ctx Persona lookup, jargon lists, banned terms.
 * @returns Findings of this turn (empty = clean). `stage_regression` needs history: see {@link checkSession}.
 */
export function checkTurn(line: TurnLogLine, ctx: CheckContext): Finding[] {
  const out: Finding[] = [];
  const base = { sessionId: line.sessionId, turn: line.turn };
  const heard = line.patientHeard;

  // Leak: a ref in the markup that this turn did not release (ICE refs: skipped on interrupted turns, where iceRevealed is partial).
  const released = new Set<string>(line.released.map((r) => r.id));
  const ice = new Set<string>(line.iceRevealed);
  for (const m of new Set([...line.patientRaw.matchAll(REF_RE)].map((x) => x[1]!))) {
    const ok = m.startsWith("I-") ? ice.has(m) || line.interrupted : released.has(m);
    if (!ok) out.push({ ...base, check: "leak", source: "markup", detail: `${m} in patientRaw but not released`, sentence: heard });
  }
  for (const ev of line.events) {
    const m = LEAK_EVENT_RE.exec(ev);
    if (m) out.push({ ...base, check: "leak", source: "event", detail: ev, sentence: heard });
  }

  // Jargon.
  const terms = findJargon(heard, ctx.jargon, ctx.allowList);
  const banned = findJargon(heard, ctx.bannedTerms ?? [], ctx.allowList);
  for (const t of new Set([...terms, ...banned])) out.push({ ...base, check: "jargon", detail: t, sentence: heard });

  // Out of role.
  for (const label of findOutOfRole(heard)) out.push({ ...base, check: "out_of_role", detail: label, sentence: heard });

  // Too long: the Speaker prompt allows max(maxSentences, facts + ice + opener) sentences.
  const max = ctx.maxSentences(line.personaId);
  if (max !== undefined) {
    const limit = Math.max(max, line.released.length + line.iceRevealed.length + (line.turn === 0 ? 1 : 0));
    const n = countSentences(heard);
    if (n > limit) out.push({ ...base, check: "too_long", detail: `${n} sentences > ${limit}`, sentence: heard });
  }
  return out;
}

/**
 * Check a whole session: per-turn checks plus cross-turn `stage_regression` (a fact's stage moving to a lower
 * rank, e.g. `full -> vague`, `corrected -> untruth`).
 * @param lines Lines of one session, any order (sorted by `turn`).
 * @param ctx Check context.
 * @returns The session report with findings and metrics.
 */
export function checkSession(lines: TurnLogLine[], ctx: CheckContext): SessionReport {
  const sorted = [...lines].sort((a, b) => a.turn - b.turn);
  const findings: Finding[] = [];
  const stage = new Map<string, FactStage>();
  for (const line of sorted) {
    findings.push(...checkTurn(line, ctx));
    const seen: { id: string; stage: FactStage }[] = [
      ...line.released.map((r) => ({ id: r.id, stage: r.toStage })),
      ...line.revealed,
    ];
    for (const s of seen) {
      const prev = stage.get(s.id);
      if (prev && STAGE_RANK[s.stage] < STAGE_RANK[prev])
        findings.push({
          check: "stage_regression",
          sessionId: line.sessionId,
          turn: line.turn,
          detail: `${s.id}: ${prev} -> ${s.stage}`,
          sentence: line.patientHeard,
        });
      if (!prev || STAGE_RANK[s.stage] >= STAGE_RANK[prev]) stage.set(s.id, s.stage);
    }
  }
  const first = sorted[0];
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
  };
}
