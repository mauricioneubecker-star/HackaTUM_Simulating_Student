/**
 * Actor-text monitor (T-CM22, #31; research 16 section 5, 14 section 3 C3/C6). A pure, ~0 ms check of what the
 * actor said ("heard" text) against a persona-specific lexicon built once per session. It only reports events;
 * wiring them into the turn log / guard is the engine owner's job.
 *
 * Events (deduplicated per call, stable order: out_of_role, diagnosis_term, banned_term, leak_suspect,
 * social_history_topic; prefixes in
 * {@link ACTOR_EVENT}):
 *  - `out_of_role`: shared {@link OUT_OF_ROLE_PATTERNS} of the T-CM7 lexicon (one list for monitor and eval).
 *  - `diagnosis_term:<conditionId>`: a case condition's medical name (or its distinctive part) was said, except
 *    terms this persona legitimately voices (its own ICE text, a family-history fact's wording).
 *  - `banned_term:<factId>`: a Level-2 `bannedTerms` entry of a fact was said (lay phrases such as "blood pressure"
 *    are ignored here).
 *  - `leak_suspect:<factId>`: wording that only the fact's truth contains was said while the fact is not yet at a
 *    stage that allows it (see {@link ReleasedFacts}).
 *  - `social_history_topic:<topic>`: a literal mention of a D-CM38 case-only topic, for log inspection only.
 *    Supported, negated and repeated mentions still flag; this neither detects invention nor changes releases
 *    or speech. The deliberately short keyword list does not cover every way to mention these topics.
 *
 * DEDUPE NOTE: the engine's marker-free commit rule (CONTRACTS 0.1.12) emits the same event name
 * `leak_suspect:<factId>`. When both are wired the engine MUST dedupe the merged `events` at commit, because the
 * two sources cannot be told apart afterwards.
 *
 * Leak keywords (precision over recall; derived per fact from the case, persona `factOverrides` applied like
 * `llm/replay.ts`): the stems of `truth` + `lay` + student-side `keywords`, minus the stems of the persona's own ICE, opener and biography wording (scripted, so
 * legitimate to voice), minus a stop list of everyday words, minus stems that occur in
 * more than one fact (number stems only join the truth-only set) (so "pressure" or "chest" never mark a single fact). That set is the fact's "all" set, used
 * while the fact is hidden. The "truth-only" set (used at stage `vague` / `untruth`) additionally drops the stems
 * of the fact's `vague` wording, of its untruth `stated` / `statements` wording and of its student-side
 * `keywords` (topic words such as smoke / drink / wine, which a vague answer or a lie legitimately uses). So what
 * marks a leak at those stages is what only the truth contains ("twenty", "bottle"). Matching compares light
 * stems (smoke / smoker / smoking, allergy / allergies, radiate / radiating), so no regex is involved.
 */
import type { FactStage, MvpCaseFile } from "@vip/shared";
import { LAY_ALLOW_LIST, OUT_OF_ROLE_PATTERNS } from "../eval/lexicon.js";
import { withoutNegativeAnswers } from "./askedNegatives.js";

/** Event names and prefixes raised by {@link checkActorText}. */
export const ACTOR_EVENT = {
  OUT_OF_ROLE: "out_of_role",
  DIAGNOSIS_TERM: "diagnosis_term:",
  BANNED_TERM: "banned_term:",
  LEAK_SUSPECT: "leak_suspect:",
  SOCIAL_HISTORY_TOPIC: "social_history_topic:",
} as const;

/** One literal-term entry: the event it raises and the word-boundary matcher. */
interface Entry {
  event: string;
  re: RegExp;
}

/** Leak lexicon of one fact. */
interface LeakFact {
  factId: string;
  /** Stems checked while the fact is hidden or absent from the released set. */
  all: ReadonlySet<string>;
  /** Stems checked at stage `vague` / `untruth` (what only the truth contains). */
  truthOnly: ReadonlySet<string>;
}

/** Per-session, per-persona lexicon built by {@link buildActorMonitorView}. */
export interface ActorMonitorView {
  /** Persona the view was built for (its `factOverrides` are applied). */
  readonly personaId: string;
  /** Diagnosis / banned-term entries. */
  readonly entries: readonly Entry[];
  /** Leak lexicon per fact (only facts with at least one usable keyword). */
  readonly leak: readonly LeakFact[];
}

/**
 * Stage of each fact the actor may already voice. A plain set / array means every listed fact is at `full`.
 * Stage semantics in {@link checkActorText}: `full` / `corrected` skip the fact; `vague` / `untruth` check the
 * truth-only keywords; `hidden` or absent check all keywords.
 */
export type ReleasedFacts =
  | ReadonlySet<string>
  | readonly string[]
  | ReadonlyMap<string, FactStage>
  | Readonly<Record<string, FactStage>>;

/** Per-call options of {@link checkActorText}. */
export interface ActorCheckOptions {
  /** Facts released so far and their stage (including this turn's release). Default: none. */
  released?: ReleasedFacts;
  /** #180: complete case-authored denials authorised this turn; excluded only from leak keyword matching. */
  askedNegatives?: readonly string[];
}

/** Words never used to name a condition on their own (lay or generic qualifiers inside a condition label). */
const LABEL_STOP = new Set([
  "headache", "stable", "essential", "community", "acquired", "tension", "onset", "right", "left", "lower", "upper",
  "lobe", "mild", "moderate", "severe", "chronic", "acute", "new", "type", "knee", "pain", "disease", "syndrome",
  "primary", "secondary", "mellitus",
]);

/** Everyday words that never count as leak keywords (compared after stemming). */
const STOP_WORDS = [
  "about", "above", "after", "again", "against", "also", "always", "another", "away", "back", "been", "before", "being",
  "better", "between", "both", "bring", "came", "come", "could", "couple", "does", "done", "down", "each", "else", "even",
  "ever", "every", "feel", "felt", "from", "gets", "give", "goes", "going", "gone", "good", "have", "here", "honestly",
  "just", "keep", "kind", "know", "known", "last", "lately", "less", "like", "little", "long", "look", "lots", "made",
  "make", "many", "maybe", "might", "more", "most", "much", "must", "need", "never", "night", "nights", "okay", "once",
  "only", "other", "over", "quite", "really", "right", "same", "should", "since", "some", "someone", "something",
  "sometimes", "still", "stuff", "sure", "take", "than", "that", "their", "them", "then", "there", "these", "they",
  "thing", "things", "think", "this", "those", "though", "time", "times", "today", "told", "took", "very", "want",
  "were", "what", "when", "where", "which", "while", "will", "with", "without", "would", "year", "years", "yesterday",
  "week", "weeks", "month", "months", "days", "morning", "evening", "weekend", "every", "bit", "minutes", "hours",
  "doctor", "mine", "mild", "small", "big", "bad", "high", "low", "full", "work", "works", "working", "home",
  "family", "mother", "father", "parents", "wife", "husband", "partner", "ones", "none", "nothing", "stand",
  "hard", "worse", "worst", "wrong", "whole", "since", "tired", "clear", "head", "cold", "regular", "regularly",
  "daily", "ground", "floor", "pain", "hurt", "hurts", "hurting", "tight", "band", "chest", "side", "legs", "left",
  "said", "says", "told", "tell", "found", "into", "onto", "upon", "under", "through", "until", "because", "rather",
  "well", "honest", "ready", "died", "nearly", "forgot", "forget", "often", "ought", "else", "such", "dont", "didn",
  "move", "moves", "moving", "scared", "scary", "puff", "puffed", "puffer", "tablets", "tablet", "pills", "pill",
  "illness", "condition", "conditions", "history", "start", "started", "first", "notice", "noticed", "coming", "within", "round", "together", "mostly", "flag", "medicine", "medication", "doesn", "isn", "wasn", "couldn", "wouldn", "shouldn", "didnt", "want", "wants", "wanted", "able", "bottom",
];

/** Number words normalised to digits so "five" and "5" agree and spelled numbers share the document-frequency check. */
const NUMBER_WORDS: Readonly<Record<string, string>> = {
  one: "1", two: "2", three: "3", four: "4", five: "5", six: "6", seven: "7", eight: "8", nine: "9", ten: "10",
  eleven: "11", twelve: "12", twenty: "20", thirty: "30", forty: "40", fifty: "50", sixty: "60",
};

/** Maximum stem length (long enough to keep pneumonia and pneumococcal apart). */
const STEM_LEN = 7;

/** Minimum length of a word token; digit tokens need 2 characters. */
const MIN_WORD_LEN = 4;

/** Stems of the stop list (built once). */
const STOP_STEMS = new Set(STOP_WORDS.map((w) => stem(w)));

/**
 * Light stemmer: strips plural / -ing / -ed / -er endings and a final -e or -y (only while >= 4 letters remain),
 * then truncates to {@link STEM_LEN} characters. smoke, smokes, smoker, smoking, smoked -> "smok"; allergy, allergies, allergic
 * -> "allerg"; radiate, radiating -> "radiat".
 * @param word Lower-case word.
 * @returns Stem.
 */
function stem(word: string): string {
  let w = NUMBER_WORDS[word] ?? word;
  if (/^\d+$/.test(w)) return w;
  const cut = (suffix: string, repl = ""): boolean => {
    if (w.endsWith(suffix) && w.length - suffix.length + repl.length >= 4) {
      w = w.slice(0, w.length - suffix.length) + repl;
      return true;
    }
    return false;
  };
  if (!cut("ies", "y") && !w.endsWith("ss")) cut("s");
  if (!cut("ing") && !cut("ed")) cut("er");
  cut("ic");
  cut("e");
  cut("y");
  return w.slice(0, STEM_LEN);
}

/**
 * Split text into stems of its words (>= 4 letters) and numbers (number words become digits). Callers drop single digits as keywords.
 * @param text Free text.
 * @returns Stems in order, with duplicates.
 */
function stems(text: string): string[] {
  const out: string[] = [];
  for (const m of text.toLowerCase().matchAll(/[\p{L}\p{N}]+/gu)) {
    const t = m[0];
    if (t in NUMBER_WORDS) out.push(NUMBER_WORDS[t] as string);
    else if (/^\d+$/.test(t) || (/^\p{L}+$/u.test(t) && t.length >= MIN_WORD_LEN)) out.push(stem(t));
  }
  return out;
}

/**
 * #159: the content stems of a text (the monitor's tokeniser and stemmer, stop words and single digits dropped), for
 * the slow brain's memory checks against case wording.
 * @param text Free text.
 * @returns Distinct content stems.
 */
export function contentStems(text: string): Set<string> {
  return new Set(stems(text).filter((s) => !STOP_STEMS.has(s) && !/^\d$/.test(s)));
}

/**
 * #159: the monitor's light stemmer for one lower-case word, for the slow brain's memory grounding check.
 * @param word Lower-case word (any length; words under 4 letters come back unchanged).
 * @returns Stem.
 */
export function lightStem(word: string): string {
  return word.length >= MIN_WORD_LEN ? stem(word) : word;
}

/**
 * Escape a string for use inside a RegExp.
 * @param s Raw text.
 * @returns Escaped text.
 */
function escapeRe(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * Build a case-insensitive, word-boundary matcher for a literal word or phrase (spaces and hyphens match each
 * other; a single word also matches a plural / -es form).
 * @param term Literal term.
 * @param flags RegExp flags (default "iu").
 * @returns RegExp, or undefined for an empty term.
 */
function termRe(term: string, flags = "iu"): RegExp | undefined {
  const t = term.trim();
  if (!t) return undefined;
  const words = t.split(/[\s-]+/);
  const body = words.map(escapeRe).join("[\\s-]+");
  const plural = words.length === 1 && /^\p{L}+$/u.test(t) ? "(?:e?s)?" : "";
  return new RegExp(`(?<![\\p{L}\\p{N}])${body}${plural}(?![\\p{L}\\p{N}])`, flags);
}

/** Lay phrases ("blood pressure", "short of breath") blanked out before banned-term matching; compiled once. */
const LAY_RES: readonly RegExp[] = LAY_ALLOW_LIST.map((p) => termRe(p, "giu") as RegExp);

/** D-CM38 literal mention keywords, in stable topic order; log-only, independent of the case/released facts. */
const SOCIAL_HISTORY_TERMS = {
  smoking: ["smoke", "smoking", "cigarette", "tobacco"],
  alcohol: ["alcohol", "beer", "wine"],
  drugs: ["drug"],
  job_exposures: ["job exposure", "job exposures"],
  travel: ["travel"],
  family_history: ["family history"],
  stress: ["stress"],
  sleep: ["sleep"],
  sexual_history: ["sexual history"],
} as const;

/** Compile once with the existing literal word-boundary matcher; no classifier or analyzer lexicon changes. */
const SOCIAL_HISTORY_ENTRIES: readonly Entry[] = Object.entries(SOCIAL_HISTORY_TERMS).flatMap(([topic, terms]) =>
  terms.map((term) => ({ event: `${ACTOR_EVENT.SOCIAL_HISTORY_TOPIC}${topic}`, re: termRe(term) as RegExp })),
);

/**
 * Whether a label part contains a distinctive word (>= 5 letters, not in {@link LABEL_STOP}) or an acronym.
 * @param part Label fragment.
 * @returns True if it can name a condition on its own.
 */
function distinctive(part: string): boolean {
  return part.split(/[\s,/()-]+/).some((w) => /^[A-Z]{3,6}$/.test(w) || (w.length >= 5 && /^\p{L}+$/u.test(w) && !LABEL_STOP.has(w.toLowerCase())));
}

/**
 * Names under which a condition could be said: the full label, each comma-separated part that has a distinctive
 * word ("new onset" and "right lower lobe" do not), and each distinctive single word (>= 5 letters not in a
 * generic stop list, or an all-caps acronym such as COPD).
 * @param label Medical condition label, e.g. "community-acquired pneumonia, right lower lobe".
 * @returns Distinct lower-case terms.
 */
function conditionTerms(label: string): string[] {
  const out = new Set<string>([label.toLowerCase()]);
  for (const part of label.split(",")) if (distinctive(part)) out.add(part.trim().toLowerCase());
  for (const w of label.split(/[\s,/()-]+/)) {
    if (/^[A-Z]{3,6}$/.test(w)) out.add(w.toLowerCase());
    else if (w.length >= 5 && /^\p{L}+$/u.test(w) && !LABEL_STOP.has(w.toLowerCase())) out.add(w.toLowerCase());
  }
  out.delete("");
  return [...out];
}

/**
 * Build the per-session, per-persona monitor lexicon (leak-keyword derivation: see the module header).
 * Condition terms that appear in the persona's own ICE text or in a family-history fact's wording are not flagged:
 * voicing the scripted concern ("I worry it's diabetes like my mum") is correct behaviour.
 * @param caseFile Case (MVP or Level 2; `bannedTerms` are read if present).
 * @param personaId Persona of this session (must exist in the case); its `factOverrides` are applied to the facts.
 * @returns The immutable view for {@link checkActorText}.
 * @throws Error if the persona is not in the case.
 */
export function buildActorMonitorView(caseFile: MvpCaseFile, personaId: string): ActorMonitorView {
  const persona = caseFile.personas.find((p) => p.id === personaId);
  if (!persona) throw new Error(`unknown persona ${personaId}`);
  const overrides = persona.factOverrides ?? {};
  const facts = caseFile.medical.facts.map((f) => ({ ...f, ...overrides[f.id] }));

  // Wording a persona may voice about a condition: its ICE and family-history facts.
  const voiced = [
    ...persona.ice.map((i) => i.text),
    ...facts.filter((f) => f.category.startsWith("family")).flatMap((f) => [f.truth, f.lay]),
  ];
  const entries: Entry[] = [];
  for (const c of caseFile.medical.conditions)
    for (const t of conditionTerms(c.label)) {
      const re = termRe(t);
      if (re && !voiced.some((v) => re.test(v))) entries.push({ event: `${ACTOR_EVENT.DIAGNOSIS_TERM}${c.id}`, re });
    }
  for (const f of facts)
    for (const t of (f as { bannedTerms?: string[] }).bannedTerms ?? []) {
      const re = termRe(t);
      if (re) entries.push({ event: `${ACTOR_EVENT.BANNED_TERM}${f.id}`, re });
    }

  // Leak keywords: stems of truth + lay, minus stop words, minus stems shared by several facts.
  const iceStems = new Set([...persona.ice.map((i) => i.text), persona.opener, persona.person.biography].flatMap((t) => stems(t ?? "")));
  const own = new Map<string, Set<string>>();
  for (const f of facts)
    own.set(
      f.id,
      new Set(
        stems(`${f.truth} ${f.lay} ${(f.keywords ?? []).join(" ")}`).filter(
          (s) => !STOP_STEMS.has(s) && !iceStems.has(s) && (!/^\d+$/.test(s) || s.length >= 2),
        ),
      ),
    );
  const df = new Map<string, number>();
  for (const set of own.values()) for (const s of set) df.set(s, (df.get(s) ?? 0) + 1);
  const leak: LeakFact[] = [];
  for (const f of facts) {
    const unique = [...(own.get(f.id) as Set<string>)].filter((s) => df.get(s) === 1);
    // Numbers ("twenty", "40") only count at stage vague / untruth: alone ("ten minutes") they say little.
    const all = new Set(unique.filter((s) => !/^\d+$/.test(s)));
    const stated = f.untruth ? [...(f.untruth.kind === "contradiction" ? f.untruth.statements : [f.untruth.stated])] : [];
    const drop = new Set([
      ...stems(f.vague ?? ""),
      ...stems(stated.join(" ")),
      ...stems((f.keywords ?? []).join(" ")),
    ]);
    const truthOnly = new Set(unique.filter((s) => !drop.has(s)));
    if (all.size || truthOnly.size) leak.push({ factId: f.id, all, truthOnly });
  }
  return { personaId, entries, leak };
}

/**
 * Normalise {@link ReleasedFacts} to a stage lookup.
 * @param released Set, array, Map or Record.
 * @returns Function giving a fact's stage (`hidden` if unknown).
 */
function stageOf(released: ReleasedFacts | undefined): (id: string) => FactStage {
  if (!released) return () => "hidden";
  if (released instanceof Map) return (id) => released.get(id) ?? "hidden";
  if (released instanceof Set || Array.isArray(released)) {
    const set = new Set(released as Iterable<string>);
    return (id) => (set.has(id) ? "full" : "hidden");
  }
  const rec = released as Readonly<Record<string, FactStage>>;
  return (id) => rec[id] ?? "hidden";
}

/**
 * Check one heard actor text.
 * @param heardText Clean text the student heard (no markup).
 * @param view Lexicon from {@link buildActorMonitorView} (persona-specific).
 * @param opts `released`: stage per released fact; `full` / `corrected` facts are skipped, `vague` / `untruth`
 *   facts check the truth-only keywords, hidden or absent facts check all keywords.
 * @returns Distinct event strings in stable order (topic mentions alone do not imply a violation).
 */
export function checkActorText(heardText: string, view: ActorMonitorView, opts: ActorCheckOptions = {}): string[] {
  const out: string[] = [];
  const add = (e: string): void => {
    if (!out.includes(e)) out.push(e);
  };
  if (OUT_OF_ROLE_PATTERNS.some((p) => p.re.test(heardText))) add(ACTOR_EVENT.OUT_OF_ROLE);
  for (const e of view.entries) if (e.event.startsWith(ACTOR_EVENT.DIAGNOSIS_TERM) && e.re.test(heardText)) add(e.event);
  let lay = heardText;
  for (const re of LAY_RES) lay = lay.replace(re, " ");
  for (const e of view.entries) if (e.event.startsWith(ACTOR_EVENT.BANNED_TERM) && e.re.test(lay)) add(e.event);
  const said = new Set(stems(withoutNegativeAnswers(heardText, opts.askedNegatives ?? [])));
  const stage = stageOf(opts.released);
  for (const f of view.leak) {
    const st = stage(f.factId);
    if (st === "full" || st === "corrected") continue;
    const keys = st === "vague" || st === "untruth" ? f.truthOnly : f.all;
    for (const k of keys)
      if (said.has(k)) {
        add(`${ACTOR_EVENT.LEAK_SUSPECT}${f.factId}`);
        break;
      }
  }
  for (const e of SOCIAL_HISTORY_ENTRIES) if (e.re.test(heardText)) add(e.event);
  return out;
}
