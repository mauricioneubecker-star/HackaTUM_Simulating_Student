import { mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { main } from "../../../src/eval/benchmark/cli.js";
import { downloadPriMock57, normalizePriMock57Directory, PRIMOCK57_COMMIT } from "../../../src/eval/benchmark/download.js";

const temporary: string[] = [];
async function directory(): Promise<string> {
  const path = await mkdtemp(join(tmpdir(), "vip-benchmark-"));
  temporary.push(path);
  return path;
}

/** Entirely synthetic speech; no source-dataset excerpts are checked into git. */
function syntheticResponse(url: string): Response {
  if (url.endsWith("/LICENSE.md")) return new Response("# Creative Commons Attribution 4.0 International\n");
  if (url.endsWith("/README.md")) return new Response("Synthetic test provenance\n");
  const role = url.endsWith("_doctor.TextGrid") ? "Doctor" : "Patient";
  return new Response(`"ooTextFile"\n"TextGrid"\n0 3 <exists> 1\n"IntervalTier" "${role}" 0 3 1\n0 3 "${role === "Doctor" ? "Hello there." : "Good morning."}"\n`);
}

afterEach(async () => {
  vi.restoreAllMocks();
  await Promise.all(temporary.splice(0).map((path) => rm(path, { recursive: true, force: true })));
});

describe("PriMock57 transcript ingestion", () => {
  it("downloads a pinned text-only inventory and normalizes all 57 pairs offline with attribution", async () => {
    const root = await directory();
    await writeFile(join(root, "ATTRIBUTION.md"), "# Existing attribution\n\nOther dataset credit.\n");
    const requests: string[] = [];
    const mockedFetch = vi.fn(async (url: string, init: RequestInit) => {
      requests.push(url);
      expect(init.signal).toBeInstanceOf(AbortSignal);
      expect(init.redirect).toBe("error");
      expect(init.headers).toBeUndefined();
      return syntheticResponse(url);
    });
    await downloadPriMock57(root, { fetch: mockedFetch });
    expect(requests).toHaveLength(117); // 114 transcript files plus repository/readme/licence provenance.
    expect(requests.every((url) => url.startsWith(`https://raw.githubusercontent.com/babylonhealth/primock57/${PRIMOCK57_COMMIT}/`))).toBe(true);
    expect(requests.some((url) => /\/audio\/|\.wav|\.mp3|git-lfs/.test(url))).toBe(false);
    const source = JSON.parse(await readFile(join(root, "primock57/source.json"), "utf8"));
    expect(source.commit).toBe(PRIMOCK57_COMMIT);
    expect(Object.keys(source.files)).toHaveLength(117);
    const summary = await normalizePriMock57Directory(root);
    expect(summary).toMatchObject({ source: "primock57", transcripts: 57, clinicianTurns: 57, patientTurns: 57 });
    const transcript = JSON.parse(await readFile(join(summary.outputDir, "day1_consultation01.json"), "utf8"));
    expect(transcript.licence).toBe("CC BY 4.0");
    expect(transcript.turns).toEqual([
      { role: "clinician", text: "Hello there.", startMs: 0, endMs: 3000 },
      { role: "patient", text: "Good morning.", startMs: 0, endMs: 3000 },
    ]);
    const credit = await readFile(join(root, "ATTRIBUTION.md"), "utf8");
    expect(credit).toContain("Other dataset credit.");
    expect(credit).toContain("## PriMock57");
    expect(credit).toContain(PRIMOCK57_COMMIT);
    expect(credit).toContain("CC BY 4.0");
    expect(mockedFetch).toHaveBeenCalledTimes(117); // Normalization adds no network calls.
    await writeFile(join(root, "ATTRIBUTION.md"), `${credit}\n## A later dataset\n\nKeep this credit too.\n`);
    await downloadPriMock57(root, { fetch: mockedFetch });
    const refreshedCredit = await readFile(join(root, "ATTRIBUTION.md"), "utf8");
    expect(refreshedCredit.match(/## PriMock57/g)).toHaveLength(1);
    expect(refreshedCredit).toContain("Other dataset credit.");
    expect(refreshedCredit).toContain("Keep this credit too.");
  });

  it("rejects HTTP failures without claiming a completed source manifest", async () => {
    const root = await directory();
    await expect(downloadPriMock57(root, { fetch: async () => new Response("missing", { status: 404 }) })).rejects.toThrow(/HTTP 404/);
    await expect(readFile(join(root, "primock57/source.json"))).rejects.toMatchObject({ code: "ENOENT" });
  });

  it("checks the licence before recording the verified CC BY attribution", async () => {
    const root = await directory();
    const fetch = async (url: string): Promise<Response> => url.endsWith("/LICENSE.md") ? new Response("Unverified licence") : syntheticResponse(url);
    await expect(downloadPriMock57(root, { fetch })).rejects.toThrow(/licence differs/);
    await expect(readFile(join(root, "primock57/source.json"))).rejects.toMatchObject({ code: "ENOENT" });
  });

  it("stops an oversized response at the per-file byte limit", async () => {
    const root = await directory();
    await expect(downloadPriMock57(root, {
      fetch: async () => new Response("x".repeat(512 * 1024 + 1)),
    })).rejects.toThrow(/byte limit/);
  });

  it("stops the complete download at its total byte limit", async () => {
    const root = await directory();
    await expect(downloadPriMock57(root, {
      fetch: async (url) => url.endsWith("/LICENSE.md") ? syntheticResponse(url) : new Response("x".repeat(100_000)),
    })).rejects.toThrow(/byte limit/);
    await expect(readFile(join(root, "primock57/source.json"))).rejects.toMatchObject({ code: "ENOENT" });
  });

  it("rejects modified source files instead of attributing them to the pinned commit", async () => {
    const root = await directory();
    await downloadPriMock57(root, { fetch: async (url) => syntheticResponse(url) });
    await writeFile(join(root, "primock57/transcripts/day1_consultation01_doctor.TextGrid"), "changed after download");
    await expect(normalizePriMock57Directory(root)).rejects.toThrow(/checksum mismatch/);
  });

  it("rejects a different source commit without attempting normalization", async () => {
    const root = await directory();
    await mkdir(join(root, "primock57"));
    await writeFile(join(root, "primock57/source.json"), JSON.stringify({ source: "primock57", commit: "not-the-pin", licence: "CC BY 4.0", files: {} }));
    await expect(normalizePriMock57Directory(root)).rejects.toThrow(/provenance/);
  });

  it.each([[], ["download", "unknown"], ["normalize", "primock57", "--data-dir"], ["download", "primock57", "--extra"]].map((args) => ({ args })))(
    "reports invalid CLI arguments without starting a download: $args", async ({ args }) => {
      const error = vi.spyOn(console, "error").mockImplementation(() => {});
      expect(await main(args)).toBe(2);
      expect(error).toHaveBeenCalledWith(expect.stringContaining("usage:"));
    },
  );
});
