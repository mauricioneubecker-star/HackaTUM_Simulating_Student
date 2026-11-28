/**
 * Actor-text monitor (T-CM22, #31; research 16 section 5, 14 section 3 C3/C6). A pure, ~0 ms check of what the
 * actor said ("heard" text) against a lexicon built once per session. It only reports events; wiring them into
 * the turn log / guard is the engine owner's job.
 *
 * Events (deduplicated per call, stable order: out_of_role, diagnosis_term, banned_term, leak_suspect):
 *  - `out_of_role`: shared {@link OUT_OF_ROLE_PATTERNS} of the T-CM7 lexicon (one list for monitor and eval).
 *  - `diagnosis_term:<conditionId>`: a case condition's medical name (or its distinctive part) was said.
 *  - `banned_term:<factId>`: a Level-2 `bannedTerms` entry of a fact was said.
 *  - `leak_suspect:<factId>`: a distinctive keyword of a fact that is NOT yet released was said.
 */
import type { MvpCaseFile } from "@vip/shared";
import { LAY_ALLOW_LIST, OUT_OF_ROLE_PATTERNS } from "../eval/lexicon.js";

/** One lexicon entry: the event it raises and the word-boundary matcher. */
interface Entry {
  event: string;
  re: RegExp;
}

/** Per-session lexicon built by {@link buildActorMonitorView}. */
export interface ActorMonitorView {
  /** Persona the view was built for. */
  readonly personaId: string;
  /** Diagnosis / banned-term / leak-keyword entries. */
  readonly entries: readonly Entry[];
  /** Facts that have at least one usable leak keyword. */
  readonly leakFactIds: ReadonlySet<string>;
}

/** Per-call options of {@link checkActorText}. */
export interface ActorCheckOptions {
  /** Fact ids already released (any stage); `leak_suspect` only fires for facts NOT in this set. Default: none released. */
  released?: ReadonlySet<string> | readonly string[];
}

/** Words never used to name a condition on their own (lay or generic qualifiers inside a condition label). */
const LABEL_STOP = new Set([
  "headache", "stable", "essential", "community", "acquired", "tension", "onset", "right", "left", "lower", "upper",
  "lobe", "mild", "moderate", "severe", "chronic", "acute", "new", "type", "knee", "pain", "disease", "syndrome",
  "primary", "secondary", "mellitus",
]);

/** Everyday words that must never count as a leak keyword even if a case lists them (precision over recall). */
const KEYWORD_STOP = new Set([
  "night", "sitting", "where", "start", "weeks", "weight", "spread", "water", "today", "after", "about", "there",
  "which", "would", "could", "other", "thing", "things", "never", "always", "again", "feel", "being", "really",
  "doctor", "family", "mother", "father", "parents", "medication", "illness", "history", "conditions", "tablets",
  "pills", "medicine", "drink", "exercise", "walk", "chest", "tight", "hurt", "tired", "energy", "right",
]);

/** Minimum length of a derived term. */
const MIN_TERM_LEN = 5;

/**
 * Escape a string for use inside a RegExp.
 * @param s Raw text.
 * @returns Escaped text.
 */
function escapeRe(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** Lay phrases ("blood pressure", "short of breath") blanked out before banned-term / leak-keyword matching. */
const LAY_RES = LAY_ALLOW_LIST.map((p) => termRe(p) as RegExp);

/**
 * Build a case-insensitive, word-boundary matcher for a literal word or phrase (spaces and hyphens match each
 * other; a single word also matches a plural / -es form).
 * @param term Literal term.
 * @returns RegExp, or undefined for an empty term.
 */
function termRe(term: string): RegExp | undefined {
  const t = term.trim();
  if (!t) return undefined;
  const words = t.split(/[\s-]+/);
  const body = words.map(escapeRe).join("[\\s-]+");
  const plural = words.length === 1 && /^\p{L}+$/u.test(t) ? "(?:e?s)?" : "";
  return new RegExp(`(?<![\\p{L}\\p{N}])${body}${plural}(?![\\p{L}\\p{N}])`, "iu");
}

/**
 * Names under which a condition could be said: the full label, each comma-separated part, and its distinctive
 * words (>= 5 letters and not in a generic stop list, or an all-caps acronym such as COPD).
 * @param label Medical condition label, e.g. "community-acquired pneumonia, right lower lobe".
 * @returns Distinct lower-case terms.
 */
function conditionTerms(label: string): string[] {
  const out = new Set<string>();
  out.add(label.toLowerCase());
  for (const part of label.split(",")) out.add(part.trim().toLowerCase());
  for (const w of label.split(/[\s,/()-]+/)) {
    if (/^[A-Z]{3,6}$/.test(w)) out.add(w.toLowerCase());
    else if (w.length >= MIN_TERM_LEN && /^\p{L}+$/u.test(w) && !LABEL_STOP.has(w.toLowerCase())) out.add(w.toLowerCase());
  }
  out.delete("");
  return [...out];
}

/**
 * Build the per-session monitor lexicon. Leak-keyword heuristic (precision over recall): a fact's `keywords` are
 * kept only if they are single words of >= 5 letters, not in an everyday-word stop list, and unique to this fact
 * within the case (a keyword shared by two facts, e.g. "chest" or "breath", says nothing about which fact leaked).
 * @param caseFile Case (MVP or Level 2; `bannedTerms` are read if present).
 * @param personaId Persona of this session (must exist in the case).
 * @returns The immutable view for {@link checkActorText}.
 * @throws Error if the persona is not in the case.
 */
export function buildActorMonitorView(caseFile: MvpCaseFile, personaId: string): ActorMonitorView {
  if (!caseFile.personas.some((p) => p.id === personaId)) throw new Error(`unknown persona ${personaId}`);
  const entries: Entry[] = [];
  for (const c of caseFile.medical.conditions)
    for (const t of conditionTerms(c.label)) {
      const re = termRe(t);
      if (re) entries.push({ event: `diagnosis_term:${c.id}`, re });
    }
  for (const f of caseFile.medical.facts)
    for (const t of (f as { bannedTerms?: string[] }).bannedTerms ?? []) {
      const re = termRe(t);
      if (re) entries.push({ event: `banned_term:${f.id}`, re });
    }
  const owners = new Map<string, Set<string>>();
  for (const f of caseFile.medical.facts)
    for (const k of f.keywords ?? []) {
      const w = k.trim().toLowerCase();
      if (!/^\p{L}+$/u.test(w) || w.length < MIN_TERM_LEN || KEYWORD_STOP.has(w)) continue;
      const set = owners.get(w) ?? new Set<string>();
      set.add(f.id);
      owners.set(w, set);
    }
  const leakFactIds = new Set<string>();
  for (const [w, ids] of owners) {
    if (ids.size !== 1) continue;
    const id = [...ids][0] as string;
    const re = termRe(w);
    if (re) {
      entries.push({ event: `leak_suspect:${id}`, re });
      leakFactIds.add(id);
    }
  }
  return { personaId, entries, leakFactIds };
}

/**
 * Check one heard actor text.
 * @param heardText Clean text the student heard (no markup).
 * @param view Lexicon from {@link buildActorMonitorView}.
 * @param opts `released`: fact ids already released; their keywords do not raise `leak_suspect`.
 * @returns Distinct event strings in stable order (empty = clean).
 */
export function checkActorText(heardText: string, view: ActorMonitorView, opts: ActorCheckOptions = {}): string[] {
  const released = new Set(opts.released ?? []);
  const out = new Set<string>();
  let lay = heardText;
  for (const re of LAY_RES) lay = lay.replace(new RegExp(re.source, "giu"), " ");
  if (OUT_OF_ROLE_PATTERNS.some((p) => p.re.test(heardText))) out.add("out_of_role");
  for (const kind of ["diagnosis_term", "banned_term", "leak_suspect"]) {
    for (const e of view.entries) {
      if (!e.event.startsWith(`${kind}:`) || out.has(e.event)) continue;
      if (kind === "leak_suspect" && released.has(e.event.slice(kind.length + 1))) continue;
      if (e.re.test(kind === "diagnosis_term" ? heardText : lay)) out.add(e.event);
    }
  }
  return [...out];
}
