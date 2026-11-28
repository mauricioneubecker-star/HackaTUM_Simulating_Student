/**
 * #133 / #134 (D-LM4): the image bank table and the files in `cases/images/` belong together, every image carries
 * its source and licence, and nothing but author + licence is prepared for the student.
 */
import { readdirSync, statSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { DIAGNOSTIC_IMAGE_PATH, IMAGING_MODALITIES, IMAGING_REGIONS } from "@vip/shared";
import { diagnosticImage, forPatientSex, IMAGE_BANK, IMAGE_BANK_ID_RE, imageBankEntry, normalStudy } from "../../src/diagnostics/imageBank.js";

const IMAGES_DIR = resolve(import.meta.dirname, "../../../../cases/images");
/** D-LM4: each image at most 400 kB. */
const MAX_BYTES = 400_000;
/** D-LM4: public domain, CC0, CC BY and CC BY-SA only (any version). */
const LICENCE_OK = /^(CC0|Public domain|CC BY(-SA)? \d\.\d( [a-z]{2})?)$/;

/**
 * The Commons file title behind a source URL, without the extension.
 * @param sourceUrl `https://commons.wikimedia.org/wiki/File:<title>.<ext>`.
 * @returns The title with spaces.
 */
function titleOf(sourceUrl: string): string {
  const name = decodeURIComponent(sourceUrl.slice(sourceUrl.indexOf("File:") + "File:".length));
  return name.replace(/\.[a-z]+$/i, "").replaceAll("_", " ");
}

describe("IMAGE_BANK (#133)", () => {
  it("has at least the normal chest X-ray", () => {
    expect(normalStudy("xray", "chest")).toBeDefined();
  });

  it("has a normal X-ray of the skull and of the lumbar spine (#134), whose reports name no side", () => {
    for (const region of ["head", "lumbar_spine"] as const) {
      const e = normalStudy("xray", region);
      expect(e, region).toBeDefined();
      expect(`${e?.report} ${e?.impression}`, region).not.toMatch(/\b(left|right)\b/i);
    }
  });

  it("every entry has a file in cases/images/ and every file there (except CREDITS.md) has an entry", () => {
    const files = readdirSync(IMAGES_DIR).filter((f) => f !== "CREDITS.md").sort();
    expect(IMAGE_BANK.map((e) => e.file).sort()).toEqual(files);
  });

  it.each(IMAGE_BANK.map((e) => [e.id, e] as const))("%s: id, file, size, licence, source and texts are in order", (_id, e) => {
    expect(e.id).toMatch(IMAGE_BANK_ID_RE);
    expect(e.id).toMatch(/^ib-[0-9a-f]{4,8}$/);
    // The file is named after the opaque id only: neither says what the image shows.
    expect(e.file).toMatch(new RegExp(`^${e.id}\\.(jpg|png)$`));
    expect(statSync(resolve(IMAGES_DIR, e.file)).size).toBeLessThanOrEqual(MAX_BYTES);
    expect(e.licence).toMatch(LICENCE_OK);
    expect(e.sourceUrl).toMatch(/^https:\/\/commons\.wikimedia\.org\/wiki\/File:/);
    expect(IMAGING_MODALITIES).toContain(e.modality);
    expect(IMAGING_REGIONS).toContain(e.region);
    for (const text of [e.view, e.report, e.impression, e.author]) expect(text.trim().length).toBeGreaterThan(0);
    // D-LM4: images ship unchecked until a human has looked; a check names who and when.
    if (e.checked !== null) {
      expect(e.checked.who.trim().length).toBeGreaterThan(0);
      expect(e.checked.date).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    }
  });

  it("ids and files are unique", () => {
    expect(new Set(IMAGE_BANK.map((e) => e.id)).size).toBe(IMAGE_BANK.length);
    expect(new Set(IMAGE_BANK.map((e) => e.file)).size).toBe(IMAGE_BANK.length);
  });

  it("at most one normal study per (modality, region, sex); two of one pair are each other's counterparts (#194)", () => {
    const slots = IMAGE_BANK.filter((e) => e.normal).map((e) => `${e.modality}:${e.region}:${e.sex ?? "any"}`);
    expect(new Set(slots).size).toBe(slots.length);
    for (const e of IMAGE_BANK.filter((b) => b.normal)) {
      const same = IMAGE_BANK.filter((b) => b.normal && b !== e && b.modality === e.modality && b.region === e.region);
      // A sexless normal study is the only one of its pair; a sexed one has at most its counterpart beside it.
      if (e.sex === undefined) expect(same, e.id).toEqual([]);
      else expect(same.map((b) => b.id), e.id).toEqual(e.counterpart ? [e.counterpart] : []);
    }
  });

  it("counterparts are mutual and show the same study for the other sex (#194)", () => {
    for (const e of IMAGE_BANK.filter((b) => b.counterpart !== undefined)) {
      const other = imageBankEntry(e.counterpart!);
      expect(other, e.id).toBeDefined();
      expect(other?.counterpart, e.id).toBe(e.id);
      expect([other?.modality, other?.region, other?.normal], e.id).toEqual([e.modality, e.region, e.normal]);
      expect(e.sex, e.id).toBeDefined();
      expect(other?.sex, e.id).not.toBe(e.sex);
    }
  });

  it("a normal study's report names no side: it answers every case without an own entry, whichever side hurts", () => {
    for (const e of IMAGE_BANK.filter((b) => b.normal && (b.region === "hand" || b.region === "knee")))
      expect(`${e.report} ${e.impression}`, e.id).not.toMatch(/\b(left|right)\b/i);
  });

  it("the attribution is author + licence only: no file title, no word about the content", () => {
    for (const e of IMAGE_BANK) {
      expect(e.attribution, e.id).toBe(`${e.author}, ${e.licence}`);
      expect(e.attribution.toLowerCase(), e.id).not.toContain(titleOf(e.sourceUrl).toLowerCase());
      expect(e.attribution, e.id).not.toMatch(/normal|pneumon|x-ray|radiograph|mri|file:|https?:/i);
    }
  });

  it("imageBankEntry finds by id and nothing else", () => {
    for (const e of IMAGE_BANK) expect(imageBankEntry(e.id)).toBe(e);
    for (const id of ["", "ib-", "ib-zzzz", "IB-7C2E", "../ib-7c2e", "toString", "__proto__"]) expect(imageBankEntry(id), id).toBeUndefined();
  });

  it("forPatientSex: a film of the other sex is swapped for its counterpart, else dropped; no sex = no choice (#194)", () => {
    const female = imageBankEntry("ib-7c2e")!;
    const male = imageBankEntry("ib-0fe9")!;
    expect([female.sex, male.sex]).toEqual(["female", "male"]);
    expect(forPatientSex(female, "female")).toBe(female);
    expect(forPatientSex(female, "male")).toBe(male);
    expect(forPatientSex(male, "female")).toBe(female);
    for (const sex of [undefined, "intersex"] as const) expect(forPatientSex(female, sex)).toBe(female);
    // The pneumonia film shows a woman and has no counterpart: a man gets no image.
    const pneumonia = imageBankEntry("ib-b90c")!;
    expect([pneumonia.sex, pneumonia.counterpart]).toEqual(["female", undefined]);
    expect(forPatientSex(pneumonia, "male")).toBeUndefined();
    expect(forPatientSex(pneumonia, "female")).toBe(pneumonia);
    // A film that shows no sex goes to everyone.
    const knee = normalStudy("xray", "knee")!;
    expect(knee.sex).toBeUndefined();
    for (const sex of ["female", "male", "intersex", undefined] as const) expect(forPatientSex(knee, sex)).toBe(knee);
  });

  it("normalStudy picks the normal film of the patient's sex (#194)", () => {
    expect(normalStudy("xray", "chest", "male")?.id).toBe("ib-0fe9");
    expect(normalStudy("xray", "chest", "female")?.id).toBe("ib-7c2e");
    expect(normalStudy("xray", "chest")).toBeDefined();
    expect(normalStudy("mri", "hand", "male")?.id).toBe("ib-0439");
  });

  it("normalStudy returns only a normal study of that modality and region", () => {
    for (const modality of IMAGING_MODALITIES)
      for (const region of IMAGING_REGIONS) {
        const e = normalStudy(modality, region);
        if (!e) continue;
        expect([e.modality, e.region, e.normal]).toEqual([modality, region, true]);
      }
  });

  it("diagnosticImage gives the relative URL under DIAGNOSTIC_IMAGE_PATH and the attribution, nothing else", () => {
    expect(DIAGNOSTIC_IMAGE_PATH).toBe("/api/diagnostic-images/");
    for (const e of IMAGE_BANK) expect(diagnosticImage(e)).toEqual({ url: `/api/diagnostic-images/${e.id}`, attribution: e.attribution });
  });
});
