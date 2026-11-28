import { createHash } from "node:crypto";
import { open } from "node:fs/promises";
import { basename, join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import type { BenchSample } from "./analysisTypes.js";
import { decodeFareezText, normalizeFareez } from "./fareez.js";
import { FAREEZ_ARCHIVE, FAREEZ_MAX_TEXT_BYTES, FAREEZ_MAX_TOTAL_BYTES, fareezTextEntries } from "./fareezArchive.js";

/** Verify and read through one descriptor; growth cannot cause an unbounded allocation or read. */
async function readBoundedCache(path: string, maxBytes: number, exactBytes?: number): Promise<Buffer> {
  const handle = await open(path, "r");
  const sizeError = (): Error => new Error(`Fareez cached file byte count or size limit mismatch: ${path}`);
  try {
    const before = await handle.stat();
    if (!before.isFile() || before.size > maxBytes || (exactBytes !== undefined && before.size !== exactBytes)) throw sizeError();
    // One extra byte detects growth after fstat without reading or allocating beyond the verified bound.
    const buffer = Buffer.alloc(before.size + 1);
    let offset = 0;
    while (offset < buffer.length) {
      const { bytesRead } = await handle.read(buffer, offset, buffer.length - offset, offset);
      if (!bytesRead) break;
      offset += bytesRead;
    }
    if (offset !== before.size || (await handle.stat()).size !== before.size) throw sizeError();
    return buffer.subarray(0, offset);
  } finally {
    await handle.close();
  }
}

/** Load only admitted transcripts, checking raw hashes and regenerating the expected strict normalized content. */
export async function loadFareezSamples(dataRoot: string): Promise<BenchSample[]> {
  const dataset = join(dataRoot, "fareez");
  const sourcePath = join(dataset, "source.json");
  const acceptedPath = join(dataset, "normalized", "accepted.json");
  const summaryPath = join(dataset, "normalized", "summary.json");
  const source = JSON.parse((await readBoundedCache(sourcePath, 1024 * 1024)).toString("utf8"));
  const accepted = JSON.parse((await readBoundedCache(acceptedPath, 64 * 1024)).toString("utf8"));
  if (!source || source.source !== "fareez" || source.licence !== "CC0 1.0" || source.textEdited !== true ||
      !source.archive || Object.entries(FAREEZ_ARCHIVE).some(([key, value]) => source.archive[key] !== value) ||
      !source.files || typeof source.files !== "object" || Array.isArray(source.files)) {
    throw new Error("Invalid Fareez source manifest or archive provenance");
  }
  const paths = fareezTextEntries(Object.keys(source.files));
  const members = new Map(paths.map((path) => [basename(path, ".txt"), path]));
  if (!accepted || accepted.source !== "fareez" || !Array.isArray(accepted.ids) || !accepted.ids.length ||
      accepted.ids.some((id: unknown) => typeof id !== "string" || !members.has(id)) ||
      new Set(accepted.ids).size !== accepted.ids.length) {
    throw new Error("Invalid or empty Fareez accepted transcript manifest");
  }
  const summary = JSON.parse((await readBoundedCache(summaryPath, 8 * 1024)).toString("utf8"));
  if (!summary || summary.source !== "fareez" || summary.version !== 1 || summary.sourceTranscripts !== paths.length ||
      summary.transcripts !== accepted.ids.length || summary.excludedTranscripts !== paths.length - accepted.ids.length) {
    throw new Error("Fareez accepted transcript counts differ from the import summary");
  }
  let totalBytes = 0;
  const samples: BenchSample[] = [];
  for (const id of accepted.ids as string[]) {
    const member = members.get(id)!;
    const metadata = source.files[member];
    if (!metadata || !Number.isInteger(metadata.bytes) || metadata.bytes < 0 || metadata.bytes > FAREEZ_MAX_TEXT_BYTES ||
        typeof metadata.sha256 !== "string" || !/^[a-f0-9]{64}$/u.test(metadata.sha256)) {
      throw new Error(`Invalid Fareez text provenance: ${id}`);
    }
    const rawPath = join(dataset, "transcripts", `${id}.txt`);
    const raw = await readBoundedCache(rawPath, Math.min(FAREEZ_MAX_TEXT_BYTES, FAREEZ_MAX_TOTAL_BYTES - totalBytes), metadata.bytes);
    totalBytes += raw.byteLength;
    if (raw.byteLength !== metadata.bytes || totalBytes > FAREEZ_MAX_TOTAL_BYTES ||
        createHash("sha256").update(raw).digest("hex") !== metadata.sha256) {
      throw new Error(`Fareez text checksum or byte count mismatch: ${id}`);
    }
    const expected = normalizeFareez(id, decodeFareezText(raw).text);
    const normalizedPath = join(dataset, "normalized", `${id}.json`);
    const normalizedLimit = Buffer.byteLength(JSON.stringify(expected, null, 2), "utf8") + 1024;
    const transcript = JSON.parse((await readBoundedCache(normalizedPath, normalizedLimit)).toString("utf8"));
    if (!isDeepStrictEqual(transcript, expected)) throw new Error(`Fareez normalized transcript differs from strict source: ${id}`);
    samples.push({ transcript: expected, provenance: {
      kind: "human", declaredBy: "source", sourceFiles: [sourcePath, acceptedPath, summaryPath, rawPath, normalizedPath],
      sourceArchiveSha256: FAREEZ_ARCHIVE.sha256, engines: [], models: [], modes: [], pipelines: [],
    } });
  }
  return samples;
}
