/**
 * Seeded PRNG for the persona sampler (#128, #125 B2). No dependency: mulberry32 (public domain, Tommy Ettinger) is a
 * 32-bit generator that is tiny, fast and fully deterministic across platforms; it is NOT cryptographic. Seeds that
 * are strings are folded to 32 bits with FNV-1a so that `(seed, label)` pairs give independent streams.
 */

/**
 * FNV-1a 32-bit hash of a string.
 * @param s Input string.
 * @returns Unsigned 32-bit hash.
 */
export function fnv1a(s: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

/** A seeded random stream. */
export interface Rng {
  /** @returns Uniform float in [0, 1). */
  next(): number;
  /** @returns Standard normal draw (Box-Muller). */
  normal(): number;
  /** @returns Uniform integer in [0, n). */
  int(n: number): number;
  /** @returns A uniformly chosen element of a non-empty array. */
  pick<T>(items: readonly T[]): T;
}

/**
 * Create a mulberry32 stream.
 * @param seed Integer seed, or a string (hashed with FNV-1a).
 * @returns The stream; the same seed always yields the same sequence.
 */
export function createRng(seed: number | string): Rng {
  let a = (typeof seed === "string" ? fnv1a(seed) : seed) >>> 0;
  const next = (): number => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return {
    next,
    normal: () => Math.sqrt(-2 * Math.log(1 - next())) * Math.cos(2 * Math.PI * next()),
    int: (n) => Math.floor(next() * n),
    pick: <T>(items: readonly T[]): T => {
      if (items.length === 0) throw new Error("pick from empty array");
      return items[Math.floor(next() * items.length)] as T;
    },
  };
}

/**
 * Derive an independent stream for a named purpose, so adding a draw to one stream never shifts another.
 * @param seed Base seed.
 * @param label Stream name, e.g. "row", "ocean", "behaviour".
 * @returns A new stream.
 */
export function substream(seed: number, label: string): Rng {
  return createRng(`${seed}:${label}`);
}

/**
 * Derive a stream for a purpose, keyed on seed AND dataset row, so two rows with the same seed differ (#146).
 * @param seed Base seed.
 * @param row Dataset row index.
 * @param label Stream name, e.g. "ocean", "behaviour", "surname".
 * @returns A new stream.
 */
export function rowSubstream(seed: number, row: number, label: string): Rng {
  return createRng(`${seed}:r${row}:${label}`);
}
