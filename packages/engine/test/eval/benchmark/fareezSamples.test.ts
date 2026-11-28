import { mkdtemp, readFile, rm, truncate, writeFile } from "node:fs/promises";
import * as fs from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import * as fareez from "../../../src/eval/benchmark/fareez.js";
import { FAREEZ_ARCHIVE, type FareezArchiveReader } from "../../../src/eval/benchmark/fareezArchive.js";
import { loadFareezSamples } from "../../../src/eval/benchmark/fareezSamples.js";
import { downloadPriMock57 } from "../../../src/eval/benchmark/download.js";
import { buildComparisonReport } from "../../../src/eval/benchmark/comparison.js";
import { main } from "../../../src/eval/benchmark/cli.js";
import { makeLine } from "../fixtures.js";

vi.mock("node:fs/promises", async (importOriginal) => {
  const original = await importOriginal<typeof import("node:fs/promises")>();
  return { ...original, open: vi.fn(original.open) };
});

const temporary: string[] = [];
async function directory(): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), "vip-fareez-comparison-"));
  temporary.push(root);
  return root;
}

/** Synthetic source text only; the real importer produces all manifests used by these loader tests. */
async function fixture(): Promise<string> {
  const root = await directory();
  const texts: Record<string, Uint8Array> = {
    "Data/Clean Transcripts/RES9999.txt": Buffer.from("D: How do you feel?\nP: I feel tired."),
    "Data/Clean Transcripts/CAR9999.txt": Buffer.from("D: Hello.\nP; Ambiguous."),
  };
  const archiveReader: FareezArchiveReader = async () => ({
    provenance: FAREEZ_ARCHIVE, entries: Object.keys(texts),
    readText: async (path) => texts[path]!,
  });
  await fareez.normalizeFareezDirectory(root, { archiveReader });
  return root;
}

async function editJson(path: string, change: (value: any) => void): Promise<void> {
  const value = JSON.parse(await readFile(path, "utf8"));
  change(value);
  await writeFile(path, JSON.stringify(value));
}

afterEach(async () => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  vi.mocked(fs.open).mockReset().mockImplementation((await vi.importActual<typeof import("node:fs/promises")>("node:fs/promises")).open);
  await Promise.all(temporary.splice(0).map((path) => rm(path, { recursive: true, force: true })));
});

describe("Fareez comparison input integrity", () => {
  it("loads only admitted source-backed transcripts and reports the archive pin and edited-text caveat", async () => {
    const root = await fixture();
    // A stale or unrelated derived file must never enter the sample through a directory glob.
    await writeFile(join(root, "fareez/normalized/RES8888.json"), "Not a transcript");
    const samples = await loadFareezSamples(root);
    expect(samples.map(({ transcript }) => transcript.id)).toEqual(["RES9999"]);
    expect(samples[0]!.provenance.sourceArchiveSha256).toBe(FAREEZ_ARCHIVE.sha256);
    expect(samples[0]!.provenance.sourceFiles).toContain(join(root, "fareez/normalized/accepted.json"));
    expect(samples[0]!.transcript.turns).toEqual([
      { role: "clinician", text: "How do you feel?" }, { role: "patient", text: "I feel tired." },
    ]);
    const report = buildComparisonReport(samples);
    expect(report.groups[0]!.provenance.sourceArchiveSha256s).toEqual([FAREEZ_ARCHIVE.sha256]);
    expect(report.groups[0]!.metrics.responseGapMs).toMatchObject({ n: 0, median: null });
    expect(report.attributions[0]).toMatchObject({ url: "https://doi.org/10.6084/m9.figshare.16550013.v1" });
    expect(report.limitations.join(" ")).toContain("disfluencies were minimized");
  });

  it.each([
    { ids: ["RES9999", "RES9999"] }, { ids: ["../RES9999"] }, { ids: ["RES8888"] }, { ids: [] }, { source: "other", ids: ["RES9999"] },
  ])("rejects invalid accepted manifests %j", async (accepted) => {
    const root = await fixture();
    await writeFile(join(root, "fareez/normalized/accepted.json"), JSON.stringify({ source: "fareez", ...accepted }));
    await expect(loadFareezSamples(root)).rejects.toThrow(/accepted transcript manifest/);
  });

  it("rejects changed pinned archive metadata, altered raw bytes and edited normalized content", async () => {
    const root = await fixture();
    const source = join(root, "fareez/source.json");
    await editJson(source, (value) => { value.archive.sha256 = "changed"; });
    await expect(loadFareezSamples(root)).rejects.toThrow(/archive provenance/);
    await editJson(source, (value) => { value.archive.sha256 = FAREEZ_ARCHIVE.sha256; });
    const raw = join(root, "fareez/transcripts/RES9999.txt");
    const original = await readFile(raw);
    await writeFile(raw, "D: Hello.\nP: Altered.");
    await expect(loadFareezSamples(root)).rejects.toThrow(/checksum|byte count/);
    await writeFile(raw, original);
    await editJson(join(root, "fareez/normalized/RES9999.json"), (value) => { value.turns[1].text = "Invented speech."; });
    await expect(loadFareezSamples(root)).rejects.toThrow(/differs from strict source/);
  });

  it.each(["transcripts/RES9999.txt", "normalized/RES9999.json"])("rejects an oversized %s before reading its contents", async (relative) => {
    const root = await fixture();
    const path = join(root, "fareez", relative);
    await truncate(path, 8 * 1024 * 1024); // Sparse extension; no large fixture bytes are created or read.
    const actualOpen = (await vi.importActual<typeof import("node:fs/promises")>("node:fs/promises")).open;
    const reads: ReturnType<typeof vi.spyOn>[] = [];
    vi.mocked(fs.open).mockImplementation(async (...args) => {
      const handle = await actualOpen(...args);
      if (args[0] === path) reads.push(vi.spyOn(handle, "read"));
      return handle;
    });
    await expect(loadFareezSamples(root)).rejects.toThrow(/byte count or size limit/);
    expect(reads).toHaveLength(1);
    expect(reads[0]).not.toHaveBeenCalled();
  });

  it("rejects inconsistent import counts and admission of a strictly excluded source", async () => {
    const root = await fixture();
    const summary = join(root, "fareez/normalized/summary.json");
    await editJson(summary, (value) => { value.transcripts = 2; });
    await expect(loadFareezSamples(root)).rejects.toThrow(/counts differ/);
    await editJson(summary, (value) => { value.transcripts = 1; });
    await writeFile(join(root, "fareez/normalized/accepted.json"), JSON.stringify({ source: "fareez", ids: ["CAR9999"] }));
    await expect(loadFareezSamples(root)).rejects.toThrow(/canonical D: or P:/);
  });
});

describe("Fareez and combined benchmark CLI", () => {
  it("dispatches offline normalization with both explicitly resolved paths", async () => {
    const root = await directory();
    vi.stubEnv("INIT_CWD", root);
    const normalize = vi.spyOn(fareez, "normalizeFareezDirectory").mockResolvedValue({
      source: "fareez", version: 1, sourceTranscripts: 2, transcripts: 1, excludedTranscripts: 1,
      patientTurns: 1, clinicianTurns: 1, outputDir: resolve(root, "output/fareez/normalized"),
    });
    vi.spyOn(console, "log").mockImplementation(() => {});
    expect(await main(["normalize", "fareez", "--archive-path", "cache/Data.zip", "--data-dir", "output"])).toBe(0);
    expect(normalize).toHaveBeenCalledWith(resolve(root, "output"), { archivePath: resolve(root, "cache/Data.zip") });
  });

  it.each([
    ["normalize", "fareez", "--archive-path"], ["normalize", "fareez", "--archive-path", "a", "--archive-path", "b"],
    ["normalize", "fareez", "--unknown", "x"], ["download", "fareez"],
    ["compare", "fareez", "--vip-log", "a"], ["compare", "all", "--vip-kind", "fake"],
  ].map((args) => ({ args })))("rejects malformed or unsupported source arguments $args", async ({ args }) => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    expect(await main(args)).toBe(2);
  });

  it.each(["fareez", "all"])("compares %s offline through the same metric/report pipeline", async (source) => {
    const root = await fixture();
    vi.spyOn(console, "log").mockImplementation(() => {});
    if (source === "all") await downloadPriMock57(root, { fetch: async (url) => {
      if (url.endsWith("LICENSE.md")) return new Response("Creative Commons Attribution 4.0 International");
      if (url.endsWith("README.md")) return new Response("Synthetic provenance");
      const role = url.endsWith("_doctor.TextGrid") ? "Doctor" : "Patient";
      return new Response(`"ooTextFile"\n"TextGrid"\n0 3 <exists> 1\n"IntervalTier" "${role}" 0 3 1\n0 3 "Synthetic speech."\n`);
    } });
    const log = join(root, "vip.jsonl");
    await writeFile(log, `${JSON.stringify(makeLine())}\n`);
    const out = join(root, "report");
    expect(await main(["compare", source, "--data-dir", root, "--vip-kind", "fake", "--vip-log", log, "--out-dir", out])).toBe(0);
    const report = JSON.parse(await readFile(join(out, "report.json"), "utf8"));
    expect(report.groups.map((group: { source: string }) => group.source)).toEqual(source === "all" ? ["fareez", "primock57", "vip"] : ["fareez", "vip"]);
    expect(report.groups.find((group: { source: string }) => group.source === "fareez")).toMatchObject({ transcripts: 1, patientTurns: 1, patientWords: 3 });
    expect(report.attributions).toHaveLength(source === "all" ? 2 : 1);
    expect(await readFile(join(out, "report.md"), "utf8")).toContain("strict accepted subset");
  });
});
