import { createHash } from "node:crypto";
import { mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  decodeFareezText, FareezParseError, normalizeFareez, normalizeFareezDirectory,
} from "../../../src/eval/benchmark/fareez.js";
import {
  FAREEZ_ARCHIVE, FAREEZ_MAX_TEXT_BYTES, fareezTextEntries, openFareezArchive, verifyFareezArchive,
  type FareezArchiveReader,
} from "../../../src/eval/benchmark/fareezArchive.js";

const temporary: string[] = [];
async function directory(): Promise<string> {
  const path = await mkdtemp(join(tmpdir(), "vip-fareez-"));
  temporary.push(path);
  return path;
}
const entry = (id: string): string => `Data/Clean Transcripts/${id}.txt`;

/** Entirely synthetic speech and archive-reader metadata; no dataset text or audio is stored in tests. */
function syntheticArchive(files: Record<string, Uint8Array>): { reader: FareezArchiveReader; reads: string[] } {
  const reads: string[] = [];
  const reader: FareezArchiveReader = async (_path, signal) => {
    expect(signal).toBeInstanceOf(AbortSignal);
    return {
      provenance: FAREEZ_ARCHIVE,
      entries: ["Data/Audio Recordings/", "Data/Audio Recordings/CAR9999.mp3", ...Object.keys(files)],
      async readText(path) {
        reads.push(path);
        const bytes = files[path];
        if (!bytes) throw new Error("Synthetic member absent");
        return bytes;
      },
    };
  };
  return { reader, reads };
}

afterEach(async () => {
  vi.restoreAllMocks();
  await Promise.all(temporary.splice(0).map((path) => rm(path, { recursive: true, force: true })));
});

describe("Fareez strict role normalization", () => {
  it("keeps patient-first speech, merges adjacent same-role lines and leaves timing and case metadata unset", () => {
    const result = normalizeFareez("RES9999", "\uFEFFP: Good morning.\r\nP: I   have a concern.\r\nD: Tell me more.\r\n\r\nD:\r\nP: It started yesterday.\r\n");
    expect(result).toEqual({
      source: "fareez", id: "RES9999", licence: "CC0 1.0", turns: [
        { role: "patient", text: "Good morning. I have a concern." },
        { role: "clinician", text: "Tell me more." },
        { role: "patient", text: "It started yesterday." },
      ],
    });
  });

  it("omits empty speech and joins only the remaining adjacent speech", () => {
    expect(normalizeFareez("CAR9999", "D: Hello.\nP: \nD: Welcome.\nP: Thanks.").turns).toEqual([
      { role: "clinician", text: "Hello. Welcome." }, { role: "patient", text: "Thanks." },
    ]);
    expect(() => normalizeFareez("CAR9999", "D:\nP:\n \n")).toThrow(/No nonempty speech/);
  });

  it("accepts explicit D and P roles with horizontal whitespace before the colon", () => {
    expect(normalizeFareez("RES9999", "D : Hello.\nP \t: Morning.").turns).toEqual([
      { role: "clinician", text: "Hello." }, { role: "patient", text: "Morning." },
    ]);
  });

  it("does not join a role on one source line to a colon on the next", () => {
    expect(() => normalizeFareez("RES9999", "D\n: Hello.\nP: Morning.")).toThrow(/Line 1:.*Line 2:/);
  });

  it.each(["D; A question?", "P An answer.", "p: Lowercase.", "DL A question?", "Unlabelled continuation."])(
    "rejects ambiguous nonblank lines with their original line number: %s", (line) => {
      try {
        normalizeFareez("MSK9999", `D: Hello.\n\n${line}\nP: Hello.`);
        throw new Error("Expected strict rejection");
      } catch (error) {
        expect(error).toBeInstanceOf(FareezParseError);
        expect((error as FareezParseError).diagnostics).toEqual([{ line: 3, reason: "Expected canonical D: or P: speaker prefix" }]);
      }
    },
  );

  it("collects every invalid line rather than silently dropping or repairing any", () => {
    expect(() => normalizeFareez("GEN9999", "P; Hello.\nD: A question?\nContinuation.")).toThrow(/Line 1:.*Line 3:/);
    expect(() => normalizeFareez("../RES9999", "P: Hello.")).toThrow(/id is not canonical/);
  });

  it("decodes UTF-8 with optional BOM and BOM-declared UTF-16 in both byte orders", () => {
    const speech = "D: Hello.\nP: Morning.";
    expect(decodeFareezText(Buffer.from(speech))).toEqual({ text: speech, encoding: "utf-8" });
    expect(decodeFareezText(Buffer.from(`\uFEFF${speech}`))).toEqual({ text: speech, encoding: "utf-8" });
    expect(decodeFareezText(Buffer.from(`\uFEFF${speech}`, "utf16le"))).toEqual({ text: speech, encoding: "utf-16le" });
    expect(decodeFareezText(Buffer.from(`\uFEFF${speech}`, "utf16le").swap16())).toEqual({ text: speech, encoding: "utf-16be" });
  });

  it("rejects invalid encodings instead of inserting replacement characters", () => {
    expect(() => decodeFareezText(new Uint8Array([0xc3, 0x28]))).toThrow(/Invalid utf-8/);
    expect(() => decodeFareezText(new Uint8Array([0xff, 0xfe, 0x44]))).toThrow(/Invalid utf-16le/);
  });
});

describe("Fareez archive boundary", () => {
  it("selects only exact canonical text paths, deterministically, without selecting audio", () => {
    expect(fareezTextEntries(["Data/Audio Recordings/RES9999.mp3", entry("RES9999"), entry("CAR9999")])).toEqual([
      entry("CAR9999"), entry("RES9999"),
    ]);
  });

  it.each([
    "../Data/Clean Transcripts/RES9999.txt", "/Data/Clean Transcripts/RES9999.txt", "-option.txt",
    "Data/Clean Transcripts/*.txt", "Data/Clean Transcripts/RES[9999].txt", "Data/Clean Transcripts/RES9999?.txt",
    "Data/Clean Transcripts/../RES9999.txt", "Data\\Clean Transcripts\\RES9999.txt", "Data/\u0000RES9999.txt",
    "Data/Clean Transcripts/UNKNOWN9999.txt", "Data/Clean Transcripts/res9999.txt", "Other/RES9999.txt",
  ])("rejects unsafe or noncanonical text members: %s", (path) => {
    expect(() => fareezTextEntries([path])).toThrow(/unsafe|whitelist/);
  });

  it("rejects duplicate members, excessive listings and archives without text", () => {
    expect(() => fareezTextEntries([entry("RES9999"), entry("RES9999")])).toThrow(/duplicate/);
    expect(() => fareezTextEntries(Array.from({ length: 1001 }, (_, i) => `Other/${i}`))).toThrow(/entry limit/);
    expect(() => fareezTextEntries(["Data/Audio Recordings/RES9999.mp3"])).toThrow(/no whitelisted transcripts/);
  });

  it("rejects a wrong-sized local archive before any unzip operation", async () => {
    const path = join(await directory(), "Data.zip");
    await writeFile(path, "Synthetic invalid archive");
    await expect(verifyFareezArchive(path, AbortSignal.timeout(1000))).rejects.toThrow(/size differs/);
  });

  it("rejects wildcard ambiguity in the archive filename before invoking unzip", async () => {
    await expect(openFareezArchive("/synthetic/Data[1].zip", AbortSignal.timeout(1000))).rejects.toThrow(/ambiguous pattern/);
  });
});

describe("Fareez offline directory import", () => {
  it("preserves original bytes and hashes, quarantines entire ambiguous files and records edited-text attribution", async () => {
    const root = await directory();
    await writeFile(join(root, "ATTRIBUTION.md"), "# Existing credits\n\nKeep prior dataset credit.\n");
    const good = Buffer.from("\uFEFFP: Hello.\nD: What happened?\nP: I tripped.", "utf16le");
    const bad = Buffer.from("D: Hello.\nP; Hello.\nUnlabelled text.");
    const { reader, reads } = syntheticArchive({ [entry("RES9999")]: good, [entry("CAR9999")]: bad });
    const summary = await normalizeFareezDirectory(root, { archivePath: "/synthetic/Data.zip", archiveReader: reader });
    expect(summary).toMatchObject({ source: "fareez", sourceTranscripts: 2, transcripts: 1, excludedTranscripts: 1, patientTurns: 2, clinicianTurns: 1 });
    expect(reads).toEqual([entry("CAR9999"), entry("RES9999")]);
    expect(reads.some((path) => /\.mp3$/u.test(path))).toBe(false);
    expect(await readFile(join(root, "fareez/transcripts/RES9999.txt"))).toEqual(good);
    expect(await readFile(join(root, "fareez/transcripts/CAR9999.txt"))).toEqual(bad);
    const source = JSON.parse(await readFile(join(root, "fareez/source.json"), "utf8"));
    expect(source.archive).toMatchObject(FAREEZ_ARCHIVE);
    expect(source.textEdited).toBe(true);
    expect(source.files[entry("RES9999")]).toEqual({ sha256: createHash("sha256").update(good).digest("hex"), bytes: good.length, encoding: "utf-16le" });
    expect(source.limitations.join(" ")).toContain("disfluencies were minimized");
    expect(JSON.parse(await readFile(join(root, "fareez/exclusions.json"), "utf8"))).toEqual([{
      id: "CAR9999", path: entry("CAR9999"), diagnostics: [
        { line: 2, reason: "Expected canonical D: or P: speaker prefix" },
        { line: 3, reason: "Expected canonical D: or P: speaker prefix" },
      ],
    }]);
    expect(JSON.parse(await readFile(join(summary.outputDir, "accepted.json"), "utf8"))).toEqual({ source: "fareez", ids: ["RES9999"] });
    const credit = await readFile(join(root, "ATTRIBUTION.md"), "utf8");
    expect(credit).toContain("Keep prior dataset credit.");
    expect(credit).toContain("CC0 1.0");
    expect(credit).toContain("edited-text evidence");
    await writeFile(join(root, "ATTRIBUTION.md"), `${credit}\n## Later dataset\n\nKeep later credit.\n`);
    await normalizeFareezDirectory(root, { archiveReader: reader });
    const updated = await readFile(join(root, "ATTRIBUTION.md"), "utf8");
    expect(updated.match(/## Fareez et al\. \(2022\)/gu)).toHaveLength(1);
    expect(updated).toContain("Keep later credit.");
  });

  it("replaces generated output on rerun so newly excluded files cannot leave stale transcripts", async () => {
    const root = await directory();
    const files = { [entry("RES9999")]: Buffer.from("D: Hello.\nP: Hello.") };
    const { reader } = syntheticArchive(files);
    await normalizeFareezDirectory(root, { archiveReader: reader });
    files[entry("RES9999")] = Buffer.from("D: Hello.\nP; Ambiguous.");
    const summary = await normalizeFareezDirectory(root, { archiveReader: reader });
    expect(summary).toMatchObject({ transcripts: 0, excludedTranscripts: 1 });
    expect(await readdir(summary.outputDir)).toEqual(expect.arrayContaining(["summary.json", "accepted.json"]));
    await expect(readFile(join(summary.outputDir, "RES9999.json"))).rejects.toMatchObject({ code: "ENOENT" });
  });

  it("retains invalid-encoding exclusions without inventing a transcript", async () => {
    const root = await directory();
    const { reader } = syntheticArchive({ [entry("RES9999")]: new Uint8Array([0xc3, 0x28]) });
    expect(await normalizeFareezDirectory(root, { archiveReader: reader })).toMatchObject({ transcripts: 0, excludedTranscripts: 1 });
    expect(await readFile(join(root, "fareez/exclusions.json"), "utf8")).toContain("Invalid utf-8 text encoding");
  });

  it("rejects provenance changes before reading any members", async () => {
    const readText = vi.fn();
    const reader: FareezArchiveReader = async () => ({
      provenance: { ...FAREEZ_ARCHIVE, sha256: "not-the-pin" } as unknown as typeof FAREEZ_ARCHIVE,
      entries: [entry("RES9999")], readText,
    });
    await expect(normalizeFareezDirectory(await directory(), { archiveReader: reader })).rejects.toThrow(/provenance differs/);
    expect(readText).not.toHaveBeenCalled();
  });

  it("enforces the per-member limit even on injected archive readers", async () => {
    const root = await directory();
    const { reader } = syntheticArchive({ [entry("RES9999")]: new Uint8Array(FAREEZ_MAX_TEXT_BYTES + 1) });
    await expect(normalizeFareezDirectory(root, { archiveReader: reader })).rejects.toThrow(/byte limit/);
    await expect(readFile(join(root, "fareez/source.json"))).rejects.toMatchObject({ code: "ENOENT" });
  });

  it("enforces the total text limit before publishing a completed import", async () => {
    const root = await directory();
    const bytes = Buffer.alloc(FAREEZ_MAX_TEXT_BYTES, 32);
    bytes.write("P: Synthetic bounded speech.");
    const { reader } = syntheticArchive(Object.fromEntries(Array.from({ length: 5 }, (_, i) => [entry(`RES999${i}`), bytes])));
    await expect(normalizeFareezDirectory(root, { archiveReader: reader })).rejects.toThrow(/byte limit/);
    await expect(readFile(join(root, "fareez/source.json"))).rejects.toMatchObject({ code: "ENOENT" });
  });
});
