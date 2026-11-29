import { MARKUP_PATTERNS } from "@vip/shared";
import type { EmotionTag, FactId, IceId, MarkupParser, ParsedSentence } from "@vip/shared";

/** Longest markup token (including brackets) that is held back waiting for its closing character. */
export const MAX_MARKUP_LENGTH = 40;

/** A MarkupParser that also exposes the warnings it collected (unknown tags). */
export interface MarkupParserWithWarnings extends MarkupParser {
  /** Human-readable warnings, e.g. dropped unknown tags. */
  readonly warnings: string[];
}

/** Abbreviations after which a full stop does not end a sentence. */
// "No" is not in the list (review #2): "No. Not that I've noticed." is two sentences.
const ABBREVIATION = /(?:^|[\s(])(?:Dr|Mr|Mrs|Ms|Prof|St|Mt|Jr|Sr|vs|etc|approx)\.\s*$/;

/** A span that is only a short fragment ending in an ellipsis ("I... ", "Well… "), which continues in the next span. */
const ELLIPSIS_FRAGMENT = /^\s*(?:\S+\s+){0,2}\S*(?:\.{3}|…)\s*$/;

/** A fact or ICE id anywhere inside a `{...}` markup token. */
const REF_ID = /[FI]-[A-Za-z0-9_-]+/g;

/**
 * Creates a streaming parser for the Speaker markup (`[tag]`, `{F-id}`, `{I-id}`); one per reply.
 * Clean text is emitted char by char, so the result never depends on how the input is split into deltas.
 * @param allowedTags Emotion tags the persona may use; others are dropped with a warning.
 * @returns A MarkupParser (with a `warnings` list).
 */
export function createMarkupParser(allowedTags: EmotionTag[]): MarkupParserWithWarnings {
  const allowed = new Set<string>(allowedTags);
  const tagRe = new RegExp(`^${MARKUP_PATTERNS.tag.source}$`);
  const warnings: string[] = [];
  let pending = "";
  let clean = "";
  /**
   * Space owed before the next visible char: `hard` after whitespace, `soft` after stripped markup between two
   * non-space chars (review #2: "hurts.{F-a}Yes" -> "hurts. Yes"; not before punctuation). Held back so the
   * clean text never ends with a space.
   */
  let owed: "none" | "soft" | "hard" = "none";
  /** True when markup was stripped since the last visible char (#198: a held space before punctuation is then dropped). */
  let markupSince = false;
  const tagEvents: { offset: number; tag: EmotionTag }[] = [];
  const refEvents: { offset: number; ref: FactId | IceId }[] = [];

  /**
   * Appends one char to the clean text, collapsing whitespace, skipping leading space and holding back a trailing one.
   * @param c Single character.
   * @returns The text actually emitted (the char, possibly after an owed space), or "".
   */
  function emit(c: string): string {
    if (/\s/.test(c)) {
      if (clean !== "") owed = "hard";
      return "";
    }
    let out = "";
    // #198: "night {F-rest}." -> "night." (the held space goes when punctuation follows the marker).
    const punct = /[.,!?;:)]/.test(c);
    if ((owed === "hard" && !(markupSince && punct)) || (owed === "soft" && !punct)) {
      // Tags recorded right before this space belong to the following sentence.
      for (const e of tagEvents) if (e.offset === clean.length) e.offset++;
      clean += " ";
      out = " ";
    }
    owed = "none";
    markupSince = false;
    clean += c;
    return out + c;
  }

  /** Marks stripped markup: a space is owed if the text so far ends without one. */
  function stripped(): void {
    markupSince = true;
    if (clean !== "" && owed === "none") owed = "soft";
  }

  /**
   * Consumes as much of `pending` as can be decided now.
   * @param final True at end of stream: undecided markup is dropped.
   * @returns Newly emitted clean text.
   */
  function drain(final: boolean): string {
    let out = "";
    while (pending.length > 0) {
      const c = pending[0]!;
      if (c !== "[" && c !== "{") {
        out += emit(c);
        pending = pending.slice(1);
        continue;
      }
      const closer = c === "[" ? "]" : "}";
      const close = pending.indexOf(closer);
      if (close === -1 && pending.length <= MAX_MARKUP_LENGTH) {
        if (final) pending = "";
        break;
      }
      if (close === -1 || close >= MAX_MARKUP_LENGTH) {
        out += emit(c); // too long to be markup: literal
        pending = pending.slice(1);
        continue;
      }
      const token = pending.slice(0, close + 1);
      if (c === "[") {
        const name = token.slice(1, -1).trim().toLowerCase().replace(/\s+/g, "_");
        if (tagRe.test(`[${name}]`)) {
          if (allowed.has(name)) tagEvents.push({ offset: clean.length, tag: name as EmotionTag });
          else warnings.push(`dropped unknown emotion tag [${name}]`);
          pending = pending.slice(close + 1);
          stripped();
          continue;
        }
      } else {
        // Review #2 (finding 4): any short {...} is markup, never spoken; every id in it is a ref ({F-a, F-b}, { F-a }).
        for (const m of token.matchAll(REF_ID)) {
          refEvents.push({ offset: clean.length, ref: m[0] as FactId | IceId });
        }
        pending = pending.slice(close + 1);
        stripped();
        continue;
      }
      out += emit(c); // not valid markup: literal
      pending = pending.slice(1);
    }
    return out;
  }

  return {
    warnings,
    push(rawDelta: string): string {
      pending += rawDelta;
      return drain(false);
    },
    end(): string {
      return drain(true);
    },
    sentences(): ParsedSentence[] {
      return buildSentences(clean, tagEvents, refEvents);
    },
  };
}

/**
 * Sentence spans of clean text: `Intl.Segmenter` sentences, merged after an abbreviation ("Dr. Smith") or a short ellipsis fragment ("Well... Then"). Each span
 * includes its trailing whitespace. Shared by the parser and the canary cut (speaker/canary.ts), so both split alike.
 * @param clean Clean text.
 * @returns Spans in order, covering the whole text.
 */
export function sentenceSpans(clean: string): { start: number; end: number }[] {
  const spans: { start: number; end: number }[] = [];
  const seg = new Intl.Segmenter("en", { granularity: "sentence" });
  for (const s of seg.segment(clean)) {
    const end = s.index + s.segment.length;
    const prev = spans[spans.length - 1];
    const before = prev ? clean.slice(prev.start, prev.end) : "";
    // #75: "Well... It started." / "I… I don't know." is one utterance with a pause, not a lone-fragment sentence.
    if (prev && (ABBREVIATION.test(before) || ELLIPSIS_FRAGMENT.test(before))) prev.end = end;
    else spans.push({ start: s.index, end });
  }
  return spans;
}

/**
 * Segments clean text into sentences and attaches tags (to the sentence they precede) and refs (to the sentence they follow).
 * @param clean Clean text so far.
 * @param tagEvents Tags with the clean-text offset where they occurred.
 * @param refEvents Refs with the clean-text offset where they occurred.
 * @returns Non-empty sentences.
 */
function buildSentences(
  clean: string,
  tagEvents: { offset: number; tag: EmotionTag }[],
  refEvents: { offset: number; ref: FactId | IceId }[],
): ParsedSentence[] {
  const spans = sentenceSpans(clean);
  const sentences: ParsedSentence[] = spans.map((sp) => ({
    text: clean.slice(sp.start, sp.end).trim(),
    tags: [],
    refs: [],
  }));
  const find = (pos: number): number => spans.findIndex((sp) => pos >= sp.start && pos < sp.end);
  for (const e of tagEvents) {
    const i = find(e.offset);
    if (i >= 0 && !sentences[i]!.tags.includes(e.tag)) sentences[i]!.tags.push(e.tag);
  }
  for (const e of refEvents) {
    const i = find(e.offset - 1);
    if (i >= 0 && !sentences[i]!.refs.includes(e.ref)) sentences[i]!.refs.push(e.ref);
  }
  return sentences.filter((s) => s.text !== "");
}
