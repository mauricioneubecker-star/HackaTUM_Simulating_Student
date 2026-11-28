# Image bank: sources and licences

Images for X-ray / MRI results (#133 / #134, D-LM4 accepted as D-CM53). The table that uses them is
`packages/engine/src/diagnostics/imageBank.ts`; the server serves them at `GET /api/diagnostic-images/<id>`.

Rules: real images only (no AI-generated images); licence read per file from the Wikimedia Commons file page (only
public domain, CC0, CC BY, CC BY-SA); each file at most 400 kB; file names are opaque ids that say nothing about the
content. Every image and its report are **unchecked drafts** until a teammate with medical background has looked;
then set `checked` in the table and "checked" here. Training material, not for diagnosis. No patient data: none of
the files carries a name, date of birth or ID, and EXIF data was removed.

Changes made to every file: resized so the longest side is at most 1024 px (smaller originals keep their size),
saved as JPEG (quality 85) without EXIF or other metadata, with Pillow. Further changes are listed per file.

## ib-7c2e.jpg

- **Shows:** chest X-ray, PA view, normal (by the uploader's description: 21-year-old woman, normal chest). Burned-in
  side markers "Dx" / "Sin" (right / left).
- **Commons title:** File:Normal posteroanterior (PA) chest radiograph (X-ray).jpg
- **Source:** https://commons.wikimedia.org/wiki/File:Normal_posteroanterior_(PA)_chest_radiograph_(X-ray).jpg
- **Author:** Mikael Häggström
- **Licence:** CC0 (Creative Commons Zero, Public Domain Dedication)
- **Changes:** resized from the 1280 x 1464 px Commons rendering (original 1929 x 2207 px) to 895 x 1024 px.
- **Checked:** no
