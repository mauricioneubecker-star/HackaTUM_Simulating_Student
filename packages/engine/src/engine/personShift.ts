/**
 * Person shift for the free template speaker (#158): case ICE `text` fields are author notes in the third person
 * ("worried she'll miss the concert", "thinks it's a pulled muscle"); the patient has to say them in the first person.
 * Deterministic and wording-preserving: only the leading verb phrase and pronouns change, no medical content.
 */

/** Leading note verbs in the present (`wants` -> `I want`). */
const PRESENT_LEAD = /^(thinks|wants|wishes|needs|expects|hopes|fears|believes|knows|reckons|suspects|assumes)\b/i;
/** Leading adjectives (`worried` -> `I'm worried`). */
const ADJ_LEAD = /^(scared|afraid|worried|anxious|frightened|terrified|convinced|sure)\b/i;
/** Leading past verbs (`read` -> `I read`). */
const PAST_LEAD = /^(read|heard|saw|googled|looked)\b/i;

/** Notes already in the first person ("I wondered if…", "I'm worried…") are left alone. */
const FIRST_PERSON = /^(I|I'm|I’m|I'd|I’d|I'll|I’ll|I've|I’ve|my|we)\b/i;

/**
 * Shift an ICE author note into first person.
 * @param text ICE `text` as written in the case.
 * @returns First-person wording: leading verb shifted (`thinks` -> `I think`, `worried` -> `I'm worried`), `he` / `she`
 *   -> `I` (`she'll` -> `I'll`), `his` / `her` -> `my`, a dropped subject after `and` / `but` restored; first letter capitalised.
 */
export function toFirstPerson(text: string): string {
  const t = text.trim();
  if (FIRST_PERSON.test(t)) return t;
  let out = t
    .replace(PRESENT_LEAD, (m) => `I ${m.slice(0, -1)}`)
    .replace(ADJ_LEAD, (m) => `I'm ${m}`)
    .replace(PAST_LEAD, (m) => `I ${m}`);
  out = out
    .replace(/\b(?:he|she)['’](ll|d|s|ve)\b/gi, (_m, s: string) => `I${s === "s" ? "'m" : `'${s}`}`)
    .replace(/\b(?:he|she)\b/gi, "I")
    .replace(/\b(?:his|her)\b/gi, "my")
    .replace(/\b(and|but|so) (can['’]t|won['’]t|cannot|doesn['’]t)\b/gi, (_m, c: string, v: string) =>
      `${c} I ${/^doesn/i.test(v) ? "don't" : v}`,
    );
  return out.charAt(0).toUpperCase() + out.slice(1);
}
