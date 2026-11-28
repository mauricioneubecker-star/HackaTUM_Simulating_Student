import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { stat } from "node:fs/promises";
import { resolve } from "node:path";

/** Figshare article 16550013, version 1, file 30598530; verified before any member is read. */
export const FAREEZ_ARCHIVE = {
  articleId: 16550013,
  version: 1,
  fileId: 30598530,
  url: "https://ndownloader.figshare.com/files/30598530",
  bytes: 1_034_153_474,
  md5: "9c79f2050dbdaf13fb1c2c5d38587d60",
  sha256: "20ef65540768d49ab6368672994aaef6acb21117d139e5d91e76a32432da951e",
} as const;

export const FAREEZ_MAX_TEXT_BYTES = 5 * 1024 * 1024;
export const FAREEZ_MAX_TOTAL_BYTES = 20 * 1024 * 1024;
const MAX_LIST_BYTES = 1024 * 1024;
const MAX_ENTRIES = 1000;
const TEXT_ENTRY = /^Data\/Clean Transcripts\/(?:CAR|DER|GAS|GEN|MSK|RES)\d{4}\.txt$/u;

export interface FareezArchive {
  provenance: typeof FAREEZ_ARCHIVE;
  entries: string[];
  readText(entry: string): Promise<Uint8Array>;
}

/** Test seam: synthetic text members can be supplied without constructing ZIP files. */
export type FareezArchiveReader = (archivePath: string, signal: AbortSignal) => Promise<FareezArchive>;

/** Validate names before selecting or passing any member name to unzip's pattern argument. */
export function fareezTextEntries(entries: string[]): string[] {
  if (entries.length > MAX_ENTRIES) throw new Error("Fareez archive exceeds the entry limit");
  const seen = new Set<string>();
  const texts: string[] = [];
  for (const entry of entries) {
    if (!entry || entry.startsWith("/") || entry.startsWith("-") || /[\x00-\x1f\x7f\\*?\[\]]/u.test(entry) ||
        entry.split("/").some((part) => part === "." || part === "..")) {
      throw new Error("Fareez archive contains an unsafe member name");
    }
    if (seen.has(entry)) throw new Error(`Fareez archive has a duplicate member: ${entry}`);
    seen.add(entry);
    if (entry.toLowerCase().endsWith(".txt")) {
      if (!TEXT_ENTRY.test(entry)) throw new Error(`Fareez transcript member is outside the whitelist: ${entry}`);
      texts.push(entry);
    }
  }
  if (!texts.length) throw new Error("Fareez archive contains no whitelisted transcripts");
  return texts.sort();
}

function unzip(args: string[], maxBuffer: number, signal: AbortSignal): Promise<Buffer> {
  return new Promise((resolveOutput, reject) => {
    execFile("/usr/bin/unzip", args, { encoding: "buffer", maxBuffer, timeout: 15_000, signal }, (error, stdout) => {
      if (error) reject(new Error("Fareez unzip failed or exceeded its time/output limit", { cause: error }));
      else resolveOutput(stdout);
    });
  });
}

/** Stream both hashes, bounding bytes and time; never buffer the approximately 1 GB source archive. */
export async function verifyFareezArchive(archivePath: string, signal: AbortSignal): Promise<void> {
  const info = await stat(archivePath);
  if (!info.isFile() || info.size !== FAREEZ_ARCHIVE.bytes) throw new Error("Fareez archive size differs from the pinned source");
  const md5 = createHash("md5");
  const sha256 = createHash("sha256");
  let bytes = 0;
  for await (const chunk of createReadStream(archivePath, { signal })) {
    bytes += chunk.length;
    if (bytes > FAREEZ_ARCHIVE.bytes) throw new Error("Fareez archive exceeds the pinned size");
    md5.update(chunk);
    sha256.update(chunk);
  }
  if (bytes !== FAREEZ_ARCHIVE.bytes || md5.digest("hex") !== FAREEZ_ARCHIVE.md5 || sha256.digest("hex") !== FAREEZ_ARCHIVE.sha256) {
    throw new Error("Fareez archive checksum differs from the pinned source");
  }
}

/**
 * Offline ZIP inspection only. List the central directory, then read exact whitelisted text members to stdout.
 * No shell, wildcard selection, audio decompression or filesystem extraction is used.
 */
export const openFareezArchive: FareezArchiveReader = async (archivePath, signal) => {
  const path = resolve(archivePath); // An absolute path cannot be interpreted as an unzip option.
  if (/[\x00-\x1f\x7f*?\[\]]/u.test(path)) throw new Error("Fareez archive path contains ambiguous pattern characters");
  const before = await stat(path);
  await verifyFareezArchive(path, signal);
  const assertUnchanged = async (): Promise<void> => {
    const current = await stat(path);
    if (current.size !== before.size || current.ino !== before.ino || current.dev !== before.dev || current.mtimeMs !== before.mtimeMs) {
      throw new Error("Fareez archive changed during inspection");
    }
  };
  await assertUnchanged();
  const listing = new TextDecoder("utf-8", { fatal: true }).decode(await unzip(["-Z1", path], MAX_LIST_BYTES, signal));
  const entries = listing.replace(/\r?\n$/u, "").split(/\r?\n/u);
  const allowed = new Set(fareezTextEntries(entries));
  let total = 0;
  return {
    provenance: FAREEZ_ARCHIVE,
    entries,
    async readText(entry) {
      if (!allowed.has(entry)) throw new Error("Fareez member is not a whitelisted transcript");
      signal.throwIfAborted();
      await assertUnchanged();
      const bytes = await unzip(["-p", path, entry], FAREEZ_MAX_TEXT_BYTES, signal);
      total += bytes.byteLength;
      if (total > FAREEZ_MAX_TOTAL_BYTES) throw new Error("Fareez transcripts exceed the total byte limit");
      await assertUnchanged();
      return bytes;
    },
  };
};
