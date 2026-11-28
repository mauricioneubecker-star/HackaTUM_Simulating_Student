import { createHash } from "node:crypto";
import { mkdir, readFile, rename, stat, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { normalizePriMock57 } from "./primock57.js";
import type { BenchTranscript } from "./types.js";

export const PRIMOCK57_COMMIT = "cd2ac707ad03cb4d2531f4ec6b90c659bf4357c5";
const REPOSITORY = "https://github.com/babylonhealth/primock57";
const RAW = `https://raw.githubusercontent.com/babylonhealth/primock57/${PRIMOCK57_COMMIT}`;
const MAX_FILE_BYTES = 512 * 1024;
const MAX_TOTAL_BYTES = 8 * 1024 * 1024;

/** These 57 pairs are the complete transcript inventory at the pinned upstream commit. */
export const PRIMOCK57_IDS = [15, 10, 10, 10, 12].flatMap((count, day) =>
  Array.from({ length: count }, (_, consultation) => `day${day + 1}_consultation${String(consultation + 1).padStart(2, "0")}`),
);

const transcriptPath = (id: string, role: "doctor" | "patient"): string => `transcripts/${id}_${role}.TextGrid`;
const sourcePaths = ["README.md", "LICENSE.md", "transcripts/README.md", ...PRIMOCK57_IDS.flatMap((id) =>
  [transcriptPath(id, "doctor"), transcriptPath(id, "patient")])];
const digest = (bytes: Uint8Array): string => createHash("sha256").update(bytes).digest("hex");

interface SourceManifest {
  source: "primock57";
  repository: string;
  commit: string;
  licence: "CC BY 4.0";
  retrievedAt: string;
  files: Record<string, string>;
}

export interface PriMock57Summary {
  source: "primock57";
  commit: string;
  transcripts: number;
  patientTurns: number;
  clinicianTurns: number;
  outputDir: string;
}

type DownloadFetch = (url: string, init: RequestInit) => Promise<Response>;

async function atomicWrite(path: string, value: string | Uint8Array): Promise<void> {
  await mkdir(dirname(path), { recursive: true });
  const temporary = `${path}.tmp-${process.pid}`;
  await writeFile(temporary, value);
  await rename(temporary, path);
}

async function attribution(dataRoot: string): Promise<void> {
  const path = join(dataRoot, "ATTRIBUTION.md");
  let existing = "";
  try { existing = await readFile(path, "utf8"); } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
  }
  const section = [
    "## PriMock57",
    "",
    "Papadopoulos Korfiatis et al. (2022), PriMock57: A Dataset Of Primary Care Mock Consultations, Babylon Health.",
    `Source: ${REPOSITORY}/tree/${PRIMOCK57_COMMIT}`,
    `Licence: CC BY 4.0 (${REPOSITORY}/blob/${PRIMOCK57_COMMIT}/LICENSE.md).`,
    "Text transcripts only; no audio downloaded. Normalization removes UNSURE/UNIN markers and the source-observed",
    "INAUDIBLE_SPEECH alias (unintelligible spans are omitted, never reconstructed),",
    "retains uncertain words and disfluencies, normalizes whitespace, and joins adjacent same-speaker utterances.",
    "Keep this attribution with exported excerpts, benchmark results and pitch material using this dataset.",
    "Raw and derived transcripts remain in gitignored data/. Per-file hashes and provenance: primock57/source.json.",
    "",
  ].join("\n");
  const start = existing.indexOf("## PriMock57\n");
  if (start < 0) {
    await atomicWrite(path, `${existing || "# Benchmark dataset attribution\n"}\n${section}`);
  } else {
    const end = existing.indexOf("\n## ", start + "## PriMock57\n".length);
    await atomicWrite(path, `${existing.slice(0, start)}${section}${end < 0 ? "" : `\n${existing.slice(end + 1)}`}`);
  }
}

/**
 * Download only the fixed transcript inventory and provenance files. No API keys, audio, LFS, or model calls.
 * Four requests at a time, 15 s per response, 2 min overall, 512 KiB/file and 8 MiB total hard limits.
 */
export async function downloadPriMock57(dataRoot: string, options: { fetch?: DownloadFetch } = {}): Promise<void> {
  const fetchFile = options.fetch ?? fetch;
  const abort = new AbortController();
  const overall = AbortSignal.timeout(120_000);
  const files: Record<string, string> = {};
  let next = 0;
  let total = 0;
  async function worker(): Promise<void> {
    for (;;) {
      const path = sourcePaths[next++];
      if (!path || abort.signal.aborted) return;
      const signal = AbortSignal.any([abort.signal, overall, AbortSignal.timeout(15_000)]);
      const response = await fetchFile(`${RAW}/${path}`, { signal, redirect: "error" });
      if (!response.ok) throw new Error(`PriMock57 download failed: ${path} (HTTP ${response.status})`);
      if (!response.body) throw new Error(`PriMock57 download has an empty body: ${path}`);
      const reader = response.body.getReader();
      const chunks: Uint8Array[] = [];
      let size = 0;
      try {
        for (;;) {
          const { value, done } = await reader.read();
          if (done) break;
          size += value.byteLength;
          total += value.byteLength;
          if (size > MAX_FILE_BYTES || total > MAX_TOTAL_BYTES) {
            throw new Error(`PriMock57 download exceeds its byte limit: ${path}`);
          }
          chunks.push(value);
        }
      } catch (error) {
        await reader.cancel().catch(() => {});
        throw error;
      } finally {
        reader.releaseLock();
      }
      const bytes = Buffer.concat(chunks);
      const text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
      if (path === "LICENSE.md" && !text.includes("Creative Commons Attribution 4.0")) {
        throw new Error("PriMock57 licence differs from the verified CC BY 4.0 source");
      }
      files[path] = digest(bytes);
      await atomicWrite(join(dataRoot, "primock57", path), bytes);
    }
  }
  const workers = Array.from({ length: 4 }, () => worker());
  try {
    await Promise.all(workers);
  } catch (error) {
    abort.abort();
    await Promise.allSettled(workers);
    throw error;
  }
  const manifest: SourceManifest = {
    source: "primock57", repository: REPOSITORY, commit: PRIMOCK57_COMMIT,
    licence: "CC BY 4.0", retrievedAt: new Date().toISOString(), files,
  };
  await atomicWrite(join(dataRoot, "primock57/source.json"), `${JSON.stringify(manifest, null, 2)}\n`);
  await attribution(dataRoot);
}

/** Normalize the complete pinned, hash-checked local transcript set without network access. */
export async function normalizePriMock57Directory(dataRoot: string): Promise<PriMock57Summary> {
  const dataset = join(dataRoot, "primock57");
  const manifest = JSON.parse(await readFile(join(dataset, "source.json"), "utf8")) as Partial<SourceManifest>;
  if (manifest.source !== "primock57" || manifest.commit !== PRIMOCK57_COMMIT || manifest.licence !== "CC BY 4.0" || !manifest.files) {
    throw new Error("PriMock57 provenance is missing or differs from the pinned source; run download primock57");
  }
  let total = 0;
  const readChecked = async (path: string): Promise<string> => {
    const file = join(dataset, path);
    if ((await stat(file)).size > MAX_FILE_BYTES) throw new Error(`PriMock57 input exceeds the byte limit: ${path}`);
    const bytes = await readFile(file);
    total += bytes.byteLength;
    if (total > MAX_TOTAL_BYTES) throw new Error("PriMock57 inputs exceed the total byte limit");
    if (manifest.files![path] !== digest(bytes)) throw new Error(`PriMock57 checksum mismatch: ${path}`);
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  };
  const transcripts: BenchTranscript[] = [];
  for (const id of PRIMOCK57_IDS) {
    const [doctor, patient] = await Promise.all([readChecked(transcriptPath(id, "doctor")), readChecked(transcriptPath(id, "patient"))]);
    try {
      transcripts.push(normalizePriMock57(id, doctor, patient));
    } catch (error) {
      throw new Error(`PriMock57 ${id}: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
  const outputDir = join(dataset, "normalized");
  for (const transcript of transcripts) {
    await atomicWrite(join(outputDir, `${transcript.id}.json`), `${JSON.stringify(transcript, null, 2)}\n`);
  }
  const summary: PriMock57Summary = {
    source: "primock57", commit: PRIMOCK57_COMMIT, transcripts: transcripts.length,
    patientTurns: transcripts.reduce((sum, transcript) => sum + transcript.turns.filter((turn) => turn.role === "patient").length, 0),
    clinicianTurns: transcripts.reduce((sum, transcript) => sum + transcript.turns.filter((turn) => turn.role === "clinician").length, 0),
    outputDir,
  };
  await atomicWrite(join(outputDir, "summary.json"), `${JSON.stringify(summary, null, 2)}\n`);
  await attribution(dataRoot);
  return summary;
}
