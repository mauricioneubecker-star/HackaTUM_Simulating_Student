import type { TextGrid, TextGridInterval, TextGridPointTier } from "./types.js";

type Token = string | number | { flag: string };

/**
 * Read Praat's full/short text tokens: labels and bracketed indices are comments, not data.
 * Deliberately excludes binary TextGrid and unrelated annotation formats.
 * Source: https://praat.org/manual/TextGrid_file_formats.html
 */
function tokens(text: string): Token[] {
  if (text.length > 512 * 1024) throw new Error("TextGrid exceeds the 512 KiB text limit");
  const out: Token[] = [];
  const number = /[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?/y;
  let cursor = 0;
  while (cursor < text.length) {
    if (/\s/u.test(text[cursor]!)) { cursor++; continue; }
    if (text[cursor] === "!") {
      while (cursor < text.length && text[cursor] !== "\n" && text[cursor] !== "\r") cursor++;
      continue;
    }
    if (text[cursor] === '"') {
      let value = "";
      let closed = false;
      cursor++;
      while (cursor < text.length) {
        const char = text[cursor++]!;
        if (char !== '"') { value += char; continue; }
        if (text[cursor] === '"') { value += '"'; cursor++; continue; }
        closed = true;
        break;
      }
      if (!closed) throw new Error("TextGrid has an unterminated quoted string");
      out.push(value);
      continue;
    }
    const flag = /^(<exists>|<absent>)(?=\s|$)/.exec(text.slice(cursor));
    if (flag) {
      out.push({ flag: flag[1]! });
      cursor += flag[0].length;
      continue;
    }
    number.lastIndex = cursor;
    const match = number.exec(text);
    if (match && (number.lastIndex === text.length || /\s/u.test(text[number.lastIndex]!))) {
      out.push(Number(match[0]));
      cursor = number.lastIndex;
      continue;
    }
    // A non-data word (xmin, =, item, [1]:, ...). Quoted strings may contain any of these literally.
    while (cursor < text.length && !/\s/u.test(text[cursor]!)) cursor++;
  }
  return out;
}

/** Parse the text-only Praat formats used by PriMock57, rejecting malformed counts and time domains. */
export function parseTextGrid(text: string): TextGrid {
  const data = tokens(text);
  let cursor = 0;
  const string = (): string => {
    const value = data[cursor++];
    if (typeof value !== "string") throw new Error("TextGrid expected quoted text");
    return value;
  };
  const number = (): number => {
    const value = data[cursor++];
    if (typeof value !== "number" || !Number.isFinite(value)) throw new Error("TextGrid expected a finite number");
    return value;
  };
  const count = (maximum: number): number => {
    const value = number();
    if (!Number.isInteger(value) || value < 0 || value > maximum) throw new Error("TextGrid has an invalid item count");
    return value;
  };
  const domain = (outer?: { start: number; end: number }): { start: number; end: number } => {
    const start = number();
    const end = number();
    if (start < 0 || end < start || (outer && (start < outer.start - 1e-7 || end > outer.end + 1e-7))) {
      throw new Error("TextGrid has a reversed or out-of-bounds time domain");
    }
    return { start, end };
  };
  if (!["ooTextFile", "ooTextFile short"].includes(string()) || string() !== "TextGrid") {
    throw new Error("Expected a text TextGrid header");
  }
  const grid: TextGrid = { ...domain(), tiers: [] };
  const flag = data[cursor++];
  if (typeof flag !== "object" || flag === null || !["<exists>", "<absent>"].includes(flag.flag)) {
    throw new Error("TextGrid expected the tiers flag");
  }
  const tierCount = flag.flag === "<absent>" ? 0 : count(100);
  for (let tierIndex = 0; tierIndex < tierCount; tierIndex++) {
    const kind = string();
    const name = string();
    const bounds = domain(grid);
    const itemCount = count(100_000);
    if (kind === "IntervalTier") {
      const intervals: TextGridInterval[] = [];
      for (let index = 0; index < itemCount; index++) {
        const interval = { ...domain(bounds), text: string() };
        if (interval.end <= interval.start) throw new Error("TextGrid interval must have positive duration");
        const previous = intervals.at(-1);
        if (previous && interval.start < previous.end - 1e-7) throw new Error("TextGrid interval tier overlaps itself");
        intervals.push(interval);
      }
      grid.tiers.push({ kind: "interval", name, ...bounds, intervals });
    } else if (kind === "TextTier") {
      const points: TextGridPointTier["points"] = [];
      for (let index = 0; index < itemCount; index++) {
        const time = number();
        if (time < bounds.start || time > bounds.end || (points.at(-1)?.time ?? time) > time) {
          throw new Error("TextGrid point is out of bounds or order");
        }
        points.push({ time, text: string() });
      }
      grid.tiers.push({ kind: "point", name, ...bounds, points });
    } else {
      throw new Error(`Unsupported TextGrid tier class: ${kind}`);
    }
  }
  if (cursor !== data.length) throw new Error("TextGrid has unexpected trailing data or a count mismatch");
  return grid;
}
