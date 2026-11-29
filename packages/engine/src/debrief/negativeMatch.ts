/**
 * T-CM93 (#179, D-CM80): did the student ask about a pertinent negative of the case, in any words? A negative such as
 * "no night sweats or weight loss" counts as asked when ANY of its parts (see `pertinentNegativeTerms`) is named. Each
 * part is matched against a synonym table of lay wordings; an unknown part falls back to "every content word of at
 * least 4 letters appears as a stem". Used by the score card (`score.ts`) and the debrief (`buildDebrief.ts`), so the
 * two never disagree. Deterministic, no model call.
 */
import { pertinentNegativeTerms } from "../director/pertinentNegatives.js";

/** One synonym rule: a part of a negative (tested on the normalised term) and the student wording that asks it. */
interface NegativeRule {
  readonly term: RegExp;
  readonly asked: RegExp;
}

/**
 * Synonym table. The first rule whose `term` matches a part decides; `asked` is tested on the raw student text.
 * Ordered most specific first ("pain in jaw" before a bare "pain"). Alcohol is never fluids ("drinking fluids").
 */
const RULES: readonly NegativeRule[] = [
  { term: /\bfever\b/, asked: /\b(fever|temperature|feverish|chills|hot and cold)\b/i },
  { term: /^(?!worse)(?=.*\bcough)/, asked: /\bcough/i },
  { term: /fresh|\bblood\b/, asked: /\b(blood|bloody|haemoptysis|hemoptysis)\b/i },
  { term: /leg swelling/, asked: /\b(swell|swollen|swelling|ankles?|puffy)\b/i },
  { term: /palpitat/, asked: /\b(palpitat\w*|racing|pounding|flutter\w*|irregular|skip(s|ping)? a beat|heart ?beat)\b/i },
  { term: /faint/, asked: /\b(faint\w*|pass(ed)? out|black(ed)? out|lose consciousness|collaps\w*)\b/i },
  { term: /heartburn|reflux/, asked: /\b(heartburn|indigestion|(?<!folic |uric |amino |fatty )acid|reflux)\b/i },
  { term: /hospital|stay/, asked: /\b(hospital\w*|admitted|admission\w*|inpatient|overnight stay)\b/i },
  { term: /antibiotic/, asked: /\b(antibiotics?|steroids?)\b/i },
  { term: /\bcalf\b/, asked: /\b(calf|calves|leg (pain|swelling)|swelling in (a|one|your) leg)\b/i },
  { term: /diarrh/, asked: /\b(diarrh\w*|loose stools?|runny (stools?|poo))\b/i },
  { term: /night sweats?/, asked: /\b(night sweats?|sweat\w*)\b/i },
  { term: /^sweating/, asked: /\b(sweat\w*|clammy)\b/i },
  { term: /weight/, asked: /\b(weight (loss|change|gain)|(lost|lose|losing|gain|gained|gaining|put on|dropped) (any |some |much )?weight|(change|loss|gain) in (your )?weight)\b/i },
  { term: /nausea/, asked: /\b(nause\w*|sick(?! (notes?|contacts?|leave|days?|note))|feel(ing)? ill|queasy)\b/i },
  { term: /abdominal|tummy|stomach/, asked: /\b(abdomen|abdominal|tummy|stomach|belly)\b/i },
  { term: /vomit/, asked: /\b(vomit\w*|throw(ing)? up|been sick|being sick)\b/i },
  { term: /tingling/, asked: /\b(tingl\w*|numb\w*|pins and needles)\b/i },
  { term: /\bjaw\b/, asked: /\bjaw\b/i },
  { term: /^neck$/, asked: /\bneck\b/i },
  { term: /dizz/, asked: /\b(dizz\w*|light-?headed|giddy|spinning)\b/i },
  { term: /chest pain/, asked: /\b(chest pain|pain in (your |the )?chest|chest (hurt\w*|discomfort|tightness|pressure))\b/i },
  { term: /breathless|breathing/, asked: /\b(breathless\w*|short(ness)? of breath|out of breath|(difficulty|trouble) breathing|can'?t breathe)\b/i },
  { term: /drows|confus/, asked: /\b(drows\w*|sleepy|confus\w*|muddled|disorientat\w*)\b/i },
  { term: /burning|passing (urine|water)/, asked: /\b(burn\w*|sting\w*|pass(ing)? (urine|water)|pain when you (pass|urinate|wee)|urinat\w*)\b/i },
  { term: /tremor|shak/, asked: /\b(tremor\w*|shak\w*|trembl\w*)\b/i },
  { term: /heat intolerance/, asked: /\b(heat|intoleran\w*|(feel|feeling|get|getting|always|too) (too )?(hot|warm))\b/i },
  { term: /heart disease/, asked: /\b(heart (disease|problems?|condition|attack|trouble)|cardiac)\b/i },
  { term: /leg pain|walking/, asked: /\b(leg (pain|cramps?)|calf|cramp\w*|when (you )?walk\w*|claudicat\w*)\b/i },
  { term: /press|deep breath/, asked: /\b(press(ing|ed)?|push(ing|ed)?|tender\w*|deep breath\w*|breathe in|breathing in|take a breath)\b/i },
  { term: /fluids?|drinking/, asked: /^(?![\s\S]*\balcohol\b)[\s\S]*\b(fluids?|drink and eat|eat and drink|drinking|keep(ing)? (anything )?down|able to drink)\b/i },
  // D-CM104 F7: migraine red flags in lay wording. The cough-aggravation negative needs the trigger context.
  { term: /worse on cough|^sneezing$|^straining$/, asked: /\b(worse|aggravat\w*|trigger\w*|bring\w* (it|the (pain|headache)) on|set\w* (it|the (pain|headache)) off)\b.{0,40}\b(cough\w*|sneez\w*|strain\w*|bear\w* down)\b|\b(cough\w*|sneez\w*|strain\w*)\b.{0,40}\b(worse|aggravat\w*|make\w* (it|the (pain|headache)))\b|\b(sneez\w*|strain\w*|bear\w* down)\b/i },
  { term: /flicker|zigzag|during the headache/, asked: /\b(flicker\w*|flash\w*|zig-?zag\w*|aura|sparkl\w*|visual (disturbance|symptom|change)s?|see (lights|lines|stars|spots)|bright (lights?|spots?))\b/i },
  { term: /worst|sudden/, asked: /\b(worst|thunderclap|sudden(ly)?|out of the blue|all at once|ever had)\b/i },
  { term: /neck stiff/, asked: /\b(stiff\w*|rigid\w*|(touch|chin to) (your )?chin|chin (down )?(to|on) (your )?chest)\b/i },
  { term: /weakness|numb/, asked: /\b(weak\w*|numb\w*|tingl\w*|pins and needles|paraly\w*|droop\w*)\b/i },
  { term: /speaking|speech/, asked: /\b(slur\w*|speech|(trouble|difficulty|problems?) (with )?(speaking|talking|finding (the )?words?)|words? (coming|come) out)\b/i },
  { term: /waking|wake/, asked: /\b(wak(e|es|ing|en)|woke|wakened)\b|\bdisturb\w* (your )?sleep\b/i },
  { term: /new kind|new type/, asked: /\b(new|different|unusual) (kind|type|sort)? ?(of )?headache\b|\bdifferent from (your )?(usual|normal|other)\b|\b(wak(e|es|ing|en)|woke)\b/i },
  { term: /head injury/, asked: /\b(head (injur\w*|trauma|knock\w*|bump\w*)|(hit|hurt|bang\w*|bump\w*|knock\w*|injur\w*) (your |the |on the )?head|knock (on|to) (your |the )?head|fall\w*|fell)\b/i },
  { term: /vision|double/, asked: /\b(vision|double|blurr\w*|eyesight|see (double|properly|clearly)|lose (your )?sight|loss of sight)\b/i },
  { term: /seizure/, asked: /\b(seizur\w*|convuls\w*|epilep\w*|fits|(a|any|had|have|having) fit)\b/i },
  { term: /lying|standing/, asked: /\b(lying|lie|lay|standing|stand(s)? up|stood|posture|(chang\w*|different) position)\b/i },
  { term: /^red$|watery eye|runny nose|eyelid|droop/, asked: /\b(red (eyes?|and watery)|watery|watering|tearing|teary|runny|stuffy (nose)?|blocked nose|eyelid\w*|droop\w*|eyes? (is |are )?(red|water\w*))\b/i },
  { term: /pregnan/, asked: /\b(pregnan\w*|expecting|contracepti\w*|missed (a |your )?period)\b/i },
  { term: /personality/, asked: /\b(personality|behaviou?r\w*|(not|aren'?t) (yourself|like yourself)|acting (differently|strange\w*)|mood changes?)\b/i },
  { term: /swallow/, asked: /\b(swallow\w*|choking|gulp\w*)\b/i },
];

/** Words ignored by the fallback match. */
const STOP = new Set(["with", "that", "this", "have", "last", "months", "when", "from", "into", "than", "recent", "pain"]);

/**
 * Fallback for a part without a rule: every content word (4+ letters) must appear as a stem.
 * @param term Normalised part of a negative.
 * @param text Student text.
 * @returns True when all content words are present; false when there is none.
 */
function stemsAllPresent(term: string, text: string): boolean {
  const words = term.split(" ").filter((w) => w.length >= 4 && !STOP.has(w));
  if (words.length === 0) return false;
  const lower = text.toLowerCase();
  return words.every((w) => {
    const stem = w.replace(/(ing|ed|es|s)$/u, "");
    return lower.includes(stem.length >= 4 ? stem : w);
  });
}

/**
 * Does the student's text ask about one part of a negative?
 * @param term Normalised part (from `pertinentNegativeTerms`).
 * @param text Student text.
 * @returns True when asked.
 */
function partAsked(term: string, text: string): boolean {
  const rules = RULES.filter((r) => r.term.test(term));
  if (rules.length > 0) return rules.some((r) => r.asked.test(text));
  return stemsAllPresent(term, text);
}

/**
 * Did the student ask about this pertinent negative (any part of it counts, D-CM80)?
 * @param negative One entry of `medical.pertinentNegatives`, e.g. "no night sweats or weight loss".
 * @param text The student's words (one turn or several).
 * @returns True when any part of the negative is named in any wording.
 */
export function negativeAsked(negative: string, text: string): boolean {
  return pertinentNegativeTerms([negative]).some((t) => partAsked(t, text));
}

/**
 * Spoken answers need more precise evidence than score credit (#180). Keep discriminating symptom words:
 * cough alone never asks haemoptysis, dizziness never asks fainting, and exertion never asks leg pain.
 * The original grouped entry is still indivisible (D-CM80), and its qualifiers must be kept by the speaker.
 */
export function negativeRequested(negative: string, text: string): boolean {
  const precise: readonly NegativeRule[] = [
    { term: /faint|collapse/, asked: /\b(faint\w*|pass(ed)? out|black(ed)? out|lose consciousness|collaps\w*)\b/i },
    { term: /antibiotic/, asked: /\bantibiotics?\b/i },
    { term: /leg pain|walking/, asked: /\b(leg (pain|cramps?)|pain in (your |the )?legs?|calf|calves|claudicat\w*)\b/i },
    { term: /press|deep breath|chest wall/, asked: /\b(press(ing|ed)?|push(ing|ed)?|tender\w*|deep breath\w*|breathe in|breathing in|take a breath)\b/i },
  ];
  return pertinentNegativeTerms([negative]).some((term) => {
    if (/blood|ha?emoptysis/.test(term)) {
      // A shared word is not symptom evidence: blood pressure/sugar and blood in urine are not haemoptysis.
      if (/cough|phlegm|sputum|ha?emoptysis/.test(term)) {
        return /\bha?emoptysis\b/i.test(text) ||
          /\b(cough\w*|spit\w*)\s+(?:(?:up|out|any|some|much|fresh|red)\s+){0,3}blood\b/i.test(text) ||
          /\b(blood|bloody)\s+(?:(?:in|your|the|any|that)\s+){0,3}(phlegm|sputum|mucus|spit)\b/i.test(text) ||
          /\bblood\s+(when|if|as)\s+(?:you\s+)?(cough\w*|spit\w*)\b/i.test(text) ||
          /\bblood\s+in\s+(what|anything|something)\s+(?:you\s+)?(cough\w*|spit\w*|bring)\s+(up|out)\b/i.test(text) ||
          /\b(phlegm|sputum|mucus|spit)\s+(?:(?:with|contains?|containing|have|has|any|some|red|fresh)\s+){0,3}(blood|bloody)\b/i.test(text);
      }
      return stemsAllPresent(term, text);
    }
    const rule = precise.find((r) => r.term.test(term));
    return rule ? rule.asked.test(text) : partAsked(term, text);
  });
}
