import { createHash } from "node:crypto";
import { mkdir, mkdtemp, readFile, rename, rm, writeFile } from "node:fs/promises";
import { basename, join, resolve } from "node:path";
import {
  FAREEZ_ARCHIVE, FAREEZ_MAX_TEXT_BYTES, FAREEZ_MAX_TOTAL_BYTES, fareezTextEntries, openFareezArchive,
  type FareezArchiveReader,
} from "./fareezArchive.js";
import type { BenchTranscript, BenchTurn } from "./types.js";

export interface FareezDiagnostic { line?: number; reason: string }

export class FareezParseError extends Error {
  constructor(readonly diagnostics: FareezDiagnostic[]) {
    super(diagnostics.map(({ line, reason }) => `${line === undefined ? "Transcript" : `Line ${line}`}: ${reason}`).join("; "));
    this.name = "FareezParseError";
  }
}

/** Only BOM-declared UTF-16 is accepted; all other inputs must be valid UTF-8. */
export function decodeFareezText(bytes: Uint8Array): { text: string; encoding: "utf-8" | "utf-16le" | "utf-16be" } {
  const encoding = bytes[0] === 0xff && bytes[1] === 0xfe ? "utf-16le" :
    bytes[0] === 0xfe && bytes[1] === 0xff ? "utf-16be" : "utf-8";
  try {
    return { text: new TextDecoder(encoding, { fatal: true }).decode(bytes), encoding };
  } catch {
    throw new FareezParseError([{ reason: `Invalid ${encoding} text encoding` }]);
  }
}

/** Explicit uppercase D/P, optional horizontal whitespace, then colon; no inferred roles or continuations. */
export function normalizeFareez(id: string, text: string): BenchTranscript {
  if (!/^(?:CAR|DER|GAS|GEN|MSK|RES)\d{4}$/u.test(id)) throw new Error("Fareez transcript id is not canonical");
  const diagnostics: FareezDiagnostic[] = [];
  const turns: BenchTurn[] = [];
  for (const [index, raw] of text.replace(/^\uFEFF/u, "").split(/\r\n?|\n/u).entries()) {
    const line = raw.trim();
    if (!line) continue;
    const match = /^([DP])[ \t]*:(.*)$/u.exec(line);
    if (!match) {
      diagnostics.push({ line: index + 1, reason: "Expected canonical D: or P: speaker prefix" });
      continue;
    }
    const speech = match[2]!.replace(/\s+/gu, " ").trim();
    if (!speech) continue;
    const role = match[1] === "D" ? "clinician" : "patient";
    const previous = turns.at(-1);
    if (previous?.role === role) previous.text += ` ${speech}`;
    else turns.push({ role, text: speech });
  }
  if (diagnostics.length) throw new FareezParseError(diagnostics);
  if (!turns.length) throw new FareezParseError([{ reason: "No nonempty speech" }]);
  return { source: "fareez", id, licence: "CC0 1.0", turns };
}

export interface FareezExclusion {
  id: string;
  path: string;
  diagnostics: FareezDiagnostic[];
}

export interface FareezSummary {
  source: "fareez";
  version: 1;
  sourceTranscripts: number;
  transcripts: number;
  excludedTranscripts: number;
  patientTurns: number;
  clinicianTurns: number;
  outputDir: string;
}

const LIMITATIONS = [
  "Source transcripts were manually edited for grammar and punctuation and disfluencies were minimized; this is edited-text evidence, not raw conversational naturalness.",
  "No timestamps are supplied or inferred. Filename categories do not establish clinical case or persona metadata.",
  "Speaker delimiters must be uppercase D or P followed by optional spaces/tabs and a colon; any other nonblank line excludes the entire transcript, without role repair.",
];

async function attribution(dataRoot: string): Promise<void> {
  const path = join(dataRoot, "ATTRIBUTION.md");
  let existing = "";
  try { existing = await readFile(path, "utf8"); } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
  }
  const section = [
    "## Fareez et al. (2022)", "",
    "Fareez et al. (2022), simulated patient–physician medical interviews.",
    "Source: https://doi.org/10.6084/m9.figshare.16550013.v1 (article 16550013, version 1, file 30598530).",
    "Licence: CC0 1.0 (https://creativecommons.org/publicdomain/zero/1.0/). Cite the authors and source with results or excerpts.",
    "Paper: https://pmc.ncbi.nlm.nih.gov/articles/PMC9203765/", ...LIMITATIONS,
    "The verified archive includes audio, but the importer only reads text members; no audio is extracted or analyzed.",
    "Original text bytes, checksums, provenance and strict exclusions are preserved under fareez/. Dataset text stays in gitignored data/.", "",
  ].join("\n");
  const heading = "## Fareez et al. (2022)\n";
  const start = existing.indexOf(heading);
  const end = start < 0 ? -1 : existing.indexOf("\n## ", start + heading.length);
  const updated = start < 0 ? `${existing || "# Benchmark dataset attribution\n"}\n${section}` :
    `${existing.slice(0, start)}${section}${end < 0 ? "" : `\n${existing.slice(end + 1)}`}`;
  const temporary = `${path}.tmp-${process.pid}`;
  await writeFile(temporary, updated);
  await rename(temporary, path);
}

/**
 * Import a locally cached, pinned archive without network access. The 120 s deadline includes hash verification,
 * listing and text reads. Parse failures are explicitly quarantined; operational/integrity failures abort the import.
 */
export async function normalizeFareezDirectory(
  dataRoot: string,
  options: { archivePath?: string; archiveReader?: FareezArchiveReader } = {},
): Promise<FareezSummary> {
  const dataset = join(dataRoot, "fareez");
  const archivePath = resolve(options.archivePath ?? join(dataset, "Data.zip"));
  const signal = AbortSignal.timeout(120_000);
  const archive = await (options.archiveReader ?? openFareezArchive)(archivePath, signal);
  if (Object.entries(FAREEZ_ARCHIVE).some(([key, value]) => archive.provenance[key as keyof typeof FAREEZ_ARCHIVE] !== value)) {
    throw new Error("Fareez archive provenance differs from the pinned source");
  }
  const entries = fareezTextEntries(archive.entries);
  const transcripts: BenchTranscript[] = [];
  const exclusions: FareezExclusion[] = [];
  const files: Record<string, { sha256: string; bytes: number; encoding?: string }> = {};
  const rawFiles: { id: string; bytes: Uint8Array }[] = [];
  let total = 0;
  for (const path of entries) {
    signal.throwIfAborted();
    const id = basename(path, ".txt");
    const bytes = await archive.readText(path);
    signal.throwIfAborted();
    total += bytes.byteLength;
    if (bytes.byteLength > FAREEZ_MAX_TEXT_BYTES || total > FAREEZ_MAX_TOTAL_BYTES) throw new Error("Fareez transcripts exceed the byte limit");
    rawFiles.push({ id, bytes });
    files[path] = { sha256: createHash("sha256").update(bytes).digest("hex"), bytes: bytes.byteLength };
    try {
      const decoded = decodeFareezText(bytes);
      files[path]!.encoding = decoded.encoding;
      transcripts.push(normalizeFareez(id, decoded.text));
    } catch (error) {
      if (!(error instanceof FareezParseError)) throw error;
      exclusions.push({ id, path, diagnostics: error.diagnostics });
    }
  }
  const outputDir = join(dataset, "normalized");
  const summary: FareezSummary = {
    source: "fareez", version: 1, sourceTranscripts: entries.length, transcripts: transcripts.length,
    excludedTranscripts: exclusions.length,
    patientTurns: transcripts.reduce((sum, transcript) => sum + transcript.turns.filter((turn) => turn.role === "patient").length, 0),
    clinicianTurns: transcripts.reduce((sum, transcript) => sum + transcript.turns.filter((turn) => turn.role === "clinician").length, 0),
    outputDir,
  };
  await mkdir(dataset, { recursive: true });
  const stage = await mkdtemp(join(dataset, ".import-"));
  const json = (value: unknown): string => `${JSON.stringify(value, null, 2)}\n`;
  try {
    await mkdir(join(stage, "normalized"));
    await mkdir(join(stage, "transcripts"));
    for (const { id, bytes } of rawFiles) await writeFile(join(stage, "transcripts", `${id}.txt`), bytes);
    for (const transcript of transcripts) await writeFile(join(stage, "normalized", `${transcript.id}.json`), json(transcript));
    await writeFile(join(stage, "normalized", "summary.json"), json(summary));
    await writeFile(join(stage, "normalized", "accepted.json"), json({ source: "fareez", ids: transcripts.map(({ id }) => id) }));
    await writeFile(join(stage, "exclusions.json"), json(exclusions));
    await writeFile(join(stage, "source.json"), json({
      source: "fareez", licence: "CC0 1.0", archive: { ...FAREEZ_ARCHIVE, path: archivePath },
      importedAt: new Date().toISOString(), textEdited: true, limitations: LIMITATIONS, files,
    }));
    for (const name of ["normalized", "transcripts", "exclusions.json", "source.json"]) {
      await rm(join(dataset, name), { recursive: true, force: true });
      await rename(join(stage, name), join(dataset, name));
    }
    await attribution(dataRoot);
  } finally {
    await rm(stage, { recursive: true, force: true });
  }
  return summary;
}
