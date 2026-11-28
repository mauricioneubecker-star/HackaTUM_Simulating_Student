/**
 * Person shift for the free template speaker (#158): case ICE `text` fields are author notes in the third person
 * ("worried she'll miss the concert", "thinks it's a pulled muscle"); the patient has to say them in the first person.
 * Deterministic and wording-preserving: only the leading verb phrase and pronouns change, no medical content.
 * Safety guard: when the note names a relative / other person and then uses he / she / his / her / him again, those later
 * pronouns may refer to that person, so only the text up to and including that noun is shifted.
 */

/** Present-tense lead verbs of the notes (third person singular), shifted to the bare verb (`wishes` -> `I wish`). */
const PRESENT_LEAD = new Set([
  "thinks", "wants", "wishes", "needs", "expects", "hopes", "fears", "believes", "knows", "reckons", "suspects",
  "assumes", "reads", "says", "feels", "worries", "keeps", "gets", "takes", "likes", "prefers", "trusts", "doubts",
  "wonders", "remembers", "forgets", "smokes", "drinks", "has", "does",
]);
/** Leading adjectives (`worried` -> `I'm worried`). */
const ADJ_LEAD = new Set([
  "scared", "afraid", "worried", "anxious", "frightened", "terrified", "convinced", "sure", "unsure", "nervous",
  "concerned", "upset", "embarrassed", "ashamed", "annoyed", "impatient", "hopeful", "keen", "desperate",
]);
/** Leading past-tense verbs (`read` -> `I read`). */
const PAST_LEAD = new Set([
  "read", "heard", "saw", "googled", "looked", "felt", "found", "noticed", "wondered", "thought", "had", "was",
  "wanted", "hoped", "feared", "worried", "believed", "knew", "forgot", "stopped", "started", "can't", "cannot", "won't",
]);
/** Irregular third-person verbs. */
const IRREGULAR: Readonly<Record<string, string>> = {
  has: "have", is: "am", does: "do", "doesn't": "don't", "isn't": "am not", "hasn't": "haven't", goes: "go",
};
/** Words ending in `s` that are never third-person verbs. */
const NOT_VERB = new Set(["was", "as", "his", "us", "this", "is", "has", "does", "always", "sometimes", "perhaps", "less"]);
/** Other people a note may speak about (a later he / she may refer to one of them). */
const RELATION =
  /\b(husband|wife|son|daughter|partner|brother|sister|father|mother|dad|mum|mom|friend|neighbou?r|grandchildren|grandson|granddaughter|colleague|boss|children|kids|sons|daughters|brothers|sisters)\b/gi;
const THIRD_PRONOUN = /\b(?:he|she|his|her|him|himself|herself)\b|\b(?:he|she)['’]/i;

/** Notes already in the first person ("I wondered if…", "I'm worried…") are left alone. */
const FIRST_PERSON = /^(I|I'm|I’m|I'd|I’d|I'll|I’ll|I've|I’ve|my|we)\b/i;

/**
 * Third-person singular verb to the bare form after "I" (`smokes` -> `smoke`, `has` -> `have`, `is` -> `am`).
 * @param word Verb as written.
 * @returns The first-person form (unchanged when it is not a third-person verb).
 */
function conjugate(word: string): string {
  const w = word.toLowerCase();
  const irr = IRREGULAR[w];
  if (irr) return irr;
  if (NOT_VERB.has(w) || !/[a-z]s$/.test(w) || /(ss|us)$/.test(w)) return word;
  if (/[^aeiou]ies$/.test(w)) return `${w.slice(0, -3)}y`;
  if (/(ss|sh|ch|x|z|o)es$/.test(w)) return w.slice(0, -2);
  return w.slice(0, -1);
}

/**
 * Shift one clause (no other person named in it, or only up to that person).
 * @param clause Third-person text.
 * @returns First-person text (first letter not yet capitalised).
 */
function shiftClause(clause: string): string {
  let out = clause;
  const lead = /^([A-Za-z']+|[A-Za-z]+n[’']t)/.exec(out)?.[0] ?? "";
  const l = lead.toLowerCase().replace("’", "'");
  const rest = out.slice(lead.length);
  if (ADJ_LEAD.has(l)) out = `I'm ${l}${rest}`;
  else if (PRESENT_LEAD.has(l) || IRREGULAR[l]) out = `I ${conjugate(l)}${rest}`;
  else if (PAST_LEAD.has(l)) out = `I ${l}${rest}`;
  out = out
    // he's / she's: "I've" before been / had / got, else "I'm"
    .replace(/\b(?:he|she)['’]s\s+(been|had|got)\b/gi, (_m, v: string) => `I've ${v.toLowerCase()}`)
    .replace(/\b(?:he|she)['’]s\b/gi, "I'm")
    .replace(/\b(?:he|she)['’](ll|d|ve)\b/gi, (_m, s: string) => `I'${s.toLowerCase()}`)
    // subject he / she followed by a verb: conjugate for "I"
    .replace(/\b(?:he|she)\b(\s+)([A-Za-z]+(?:['’][a-z]+)?)/gi, (_m, sp: string, v: string) => `I${sp}${conjugate(v)}`)
    .replace(/\b(?:he|she)\b/gi, "I")
    .replace(/\b(?:himself|herself)\b/gi, "myself")
    .replace(/\bhim\b/gi, "me")
    // object "her" (before punctuation, end or a function word) is "me"; otherwise possessive "my"
    .replace(
      /\bher\b(?=\s*(?:[.,;!?]|$)|\s+(?:to|for|with|in|on|at|and|or|but|that|when|if|from|about|by|of|up|down|out|off|into|as|because|so)\b)/gi,
      "me",
    )
    .replace(/\b(?:his|her)\b/gi, "my")
    .replace(/\b(and|but|so) (can['’]t|won['’]t|cannot|doesn['’]t)\b/gi, (_m, c: string, v: string) =>
      `${c} I ${/^doesn/i.test(v) ? "don't" : v}`,
    );
  return out;
}

/**
 * Shift an ICE author note into first person.
 * @param text ICE `text` as written in the case.
 * @returns First-person wording: leading verb / adjective shifted (`thinks` -> `I think`, `worried` -> `I'm worried`),
 *   `he` / `she` -> `I` with the following verb conjugated (`she'll` -> `I'll`, `he smokes` -> `I smoke`, `she's been` ->
 *   `I've been`), `his` / `her` -> `my`, object `her` / `him` -> `me`, a dropped subject after `and` / `but` restored; first
 *   letter capitalised. If a relative or other person is named and he / she / his / her follows, only the text up to that
 *   noun is shifted (the later pronoun may refer to that person). Texts already in the first person are returned as they are.
 */
export function toFirstPerson(text: string): string {
  const t = text.trim();
  if (FIRST_PERSON.test(t)) return t;
  let cut = t.length;
  for (const m of t.matchAll(RELATION)) {
    const end = (m.index ?? 0) + m[0].length;
    if (THIRD_PRONOUN.test(t.slice(end))) {
      cut = end;
      break;
    }
  }
  const out = shiftClause(t.slice(0, cut)) + t.slice(cut);
  return out.charAt(0).toUpperCase() + out.slice(1);
}
