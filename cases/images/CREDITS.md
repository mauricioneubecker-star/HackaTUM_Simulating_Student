# Image bank: sources and licences

Images for X-ray / MRI results (#133 / #134, D-LM4 accepted as D-CM53). The table that uses them is
`packages/engine/src/diagnostics/imageBank.ts`; the server serves them at `GET /api/diagnostic-images/<id>`.

Rules: real images only (no AI-generated images); licence read per file from the Wikimedia Commons file page (only
public domain, CC0, CC BY, CC BY-SA); each file at most 400 kB; file names are opaque ids that say nothing about the
content. Every image and its report were drafted by an agent and then reviewed by an AI agent (Claude Opus 5.5, 2026-11-28,
#165; decision D-CM67: the team has no medical member); ib-a62e and ib-33f5 were drafted and checked by an AI
agent on 2026-11-29 (#134 / #192) and then cold-reviewed by a second AI agent; no human with medical background has looked. Training material, not for diagnosis. No patient data: none of
the files carries a name, date of birth or ID, and EXIF data was removed.

Changes made to every file: resized so the longest side is at most 1024 px (smaller originals keep their size),
saved as JPEG (quality 85) without EXIF or other metadata, with Pillow. Further changes are listed per file.

**Credits shown to a student:** next to an image the app shows author + licence only (a file title can name the
diagnosis). That line alone does not meet CC BY / CC BY-SA 4.0 section 3(a)(1) (title, source link, licence link,
indication of changes). So a client that shows these images must also offer one general "Image credits" page with
the content of this file (title, author, source, licence link, changes for all images), not tied to a single result
and reachable outside a running encounter (after it, or on an about page). Until that page exists, the CC BY-SA
images (ib-e58b, ib-63a7, ib-b90c) are not to be shown (CONTRACTS §2, Images; open for the web part of #133).
(Lifted for the web by D-LM5, 2026-11-29: the web shows them with the credit line before the credits page of #187
exists; kept.) ib-a62e (CC BY 3.0) and ib-33f5 (CC BY-SA 4.0), added 2026-11-29 (#192), are shown the same way
(D-LM6 addendum, LM's human).

## ib-7c2e.jpg

- **Shows:** chest X-ray, PA view, normal (by the uploader's description: 21-year-old woman, normal chest). Burned-in
  side markers "Dx" / "Sin" (right / left).
- **Commons title:** File:Normal posteroanterior (PA) chest radiograph (X-ray).jpg
- **Source:** https://commons.wikimedia.org/wiki/File:Normal_posteroanterior_(PA)_chest_radiograph_(X-ray).jpg
- **Author:** Mikael Häggström
- **Licence:** CC0 (Creative Commons Zero, Public Domain Dedication)
- **Changes:** resized from the 1280 x 1464 px Commons rendering (original 1929 x 2207 px) to 895 x 1024 px.
- **Open point for the medical check:** the film is of a woman (faint breast shadows) and is also the chest X-ray of
  the male personas of angina and t2dm, and the fallback for every other case.
- **Checked:** AI agent review (Claude Opus 5.5, 2026-11-28, #165, D-CM67); no human with medical background has looked

## ib-a41f.jpg

- **Report wording:** the bank report names no side (the image is the fallback for any case; the marker shows it).
- **Shows:** X-ray of the left hand with wrist, dorsopalmar view, normal (by the uploader's description: 31-year-old
  man, normal anatomy and no injuries). Mirrored lead marker "Sin" (left) in the top left corner.
- **Commons title:** File:X-ray of normal hand by dorsoplantar projection.jpg ("dorsoplantar" is the uploader's
  wording; the view is dorsopalmar)
- **Source:** https://commons.wikimedia.org/wiki/File:X-ray_of_normal_hand_by_dorsoplantar_projection.jpg
- **Author:** Mikael Häggström, M.D.
- **Licence:** CC0 (Creative Commons Zero, Public Domain Dedication)
- **Changes:** resized from the 1280 x 1818 px Commons rendering (original 1466 x 2082 px) to 721 x 1024 px.
- **Checked:** AI agent review (Claude Opus 5.5, 2026-11-28, #165, D-CM67); no human with medical background has looked

## ib-0d93.jpg

- **Report wording:** the bank report names no side (the image is the fallback for any case; the marker shows it).
- **Shows:** X-ray of the right knee, AP view, normal (by the uploader's description: 31-year-old man, normal anatomy
  and no injuries). Small lead marker "Dx" (right) at the left edge.
- **Commons title:** File:X-ray of a normal knee by anteroposterior projection.jpg
- **Source:** https://commons.wikimedia.org/wiki/File:X-ray_of_a_normal_knee_by_anteroposterior_projection.jpg
- **Author:** Mikael Häggström, M.D.
- **Licence:** CC0 (Creative Commons Zero, Public Domain Dedication)
- **Changes:** resized from the original 1067 x 1913 px to 571 x 1024 px.
- **Checked:** AI agent review (Claude Opus 5.5, 2026-11-28, #165, D-CM67); no human with medical background has looked

## ib-e58b.jpg

- **Shows:** MRI of the head, one axial T2-weighted slice through the lateral ventricles and basal ganglia,
  normal (by the uploader's description: "Normal axial T2-weighted MR image of the brain"). No overlays or text.
- **Commons title:** File:Brain-T2-axial.png
- **Source:** https://commons.wikimedia.org/wiki/File:Brain-T2-axial.png
- **Author:** Sean Novak
- **Licence:** CC BY-SA 4.0 (Creative Commons Attribution-Share Alike 4.0,
  https://creativecommons.org/licenses/by-sa/4.0/); this converted file is shared under the same licence.
- **Changes:** converted from PNG to JPEG at the original size (724 x 851 px); no crop, no resize.
- **Checked:** AI agent review (Claude Opus 5.5, 2026-11-28, #165, D-CM67); no human with medical background has looked

## ib-63a7.jpg

- **Shows:** MRI of a knee, one sagittal T1-weighted (TSE) slice through the lateral compartment; the cruciate
  ligaments are not in this slice. No overlays or text.
- **Normality is NOT confirmed:** the uploader's description gives sequence and device only ("Knee MRI (sagittal T1
  TSE) Device: Siemens MAGNETOM Aera 1.5T") and does not say the knee is normal. The table uses the image as the
  normal knee MRI because it looked unremarkable to a non-radiologist. It needs a medical check before the demo;
  if it fails, set `normal: false` or remove the entry.
- **Commons title:** File:Knee MRI T1 TSE Sagittal.jpg
- **Source:** https://commons.wikimedia.org/wiki/File:Knee_MRI_T1_TSE_Sagittal.jpg
- **Author:** Ptrump16
- **Licence:** CC BY-SA 4.0 (Creative Commons Attribution-Share Alike 4.0,
  https://creativecommons.org/licenses/by-sa/4.0/); this re-encoded file is shared under the same licence.
- **Changes:** re-encoded as greyscale JPEG at the original size (902 x 895 px); no crop, no resize.
- **Checked:** AI agent review (Claude Opus 5.5, 2026-11-28, #165, D-CM67); no human with medical background has looked

## ib-a62e.jpg

- **Report wording:** the bank report names no side (the image is the fallback for any case; the marker shows it).
- **Shows:** X-ray of a skull, lateral view, adult, with dental fillings. Burned-in lead marker "L" (left) at the lower
  right, an empty white frame at the lower left and ruler ticks at the image edges; no text.
- **Normality is NOT confirmed by the source:** the description says only "x-ray image of skull (lat.)" (Czech:
  "Bočná projekce lbi, snímkováno digitálním rentgenem", lateral projection of the skull, digital radiography). The
  table uses it as the normal skull X-ray because it looked unremarkable to a non-radiologist (agent draft).
- **Commons title:** File:Lat lebka.jpg
- **Source:** https://commons.wikimedia.org/wiki/File:Lat_lebka.jpg (the file page names http://radiologieplzen.eu as
  source; uploaded as own work by the author)
- **Author:** Tomáš Vendiš
- **Licence:** CC BY 3.0 (Creative Commons Attribution 3.0 Unported, https://creativecommons.org/licenses/by/3.0/);
  the file is dual-licensed GFDL / CC BY 3.0 on Commons, used here under CC BY 3.0.
- **Changes:** converted to greyscale and resized from the original 1616 x 1760 px to 940 x 1024 px; no crop.
- **Checked:** AI agent review (Claude Opus 5.5, 2026-11-29, #134, D-CM67); no human with medical background has looked

## ib-33f5.jpg

- **Report wording:** the bank report names no side (the image is the fallback for any case).
- **Shows:** X-ray of the lumbar spine, AP view, of a 34-year-old man (by the uploader's description). The source is
  a phone photograph of the film (slight glare and vignetting). No side marker, no text.
- **Normality is NOT confirmed by the source:** the description says only "AP lumbar x-ray of a 34-year-old male".
  The table uses it as the normal lumbar spine X-ray because it looked unremarkable to a non-radiologist (agent
  draft). One view only (no lateral view).
- **Commons title:** File:AP lumbar xray.jpg
- **Source:** https://commons.wikimedia.org/wiki/File:AP_lumbar_xray.jpg
- **Author:** FitBro
- **Licence:** CC BY-SA 4.0 (Creative Commons Attribution-Share Alike 4.0,
  https://creativecommons.org/licenses/by-sa/4.0/); this cropped file is shared under the same licence.
- **Changes:** cropped from the original 1947 x 2315 px to 1920 x 2235 px (27 px off the right edge, 80 px off the
  bottom edge) to remove the photographed film edge and a small dense object at the lower midline (probably a lead
  gonad shield); converted to greyscale; resized to 880 x 1024 px. The original's EXIF data (including GPS
  coordinates of where the photo was taken) was removed.
- **Checked:** AI agent review (Claude Opus 5.5, 2026-11-29, #134, D-CM67); no human with medical background has looked

## ib-b90c.jpg

- **Shows:** chest X-ray, PA view, with an airspace opacity in the right mid zone. By the uploader's
  description (German): pneumococcal pneumonia of the apical segment of the right lower lobe in a 59-year-old woman;
  the lateral view assigns the opacity to segment VI. No arrows, circles or text in the image. Not a normal study.
- **Commons title:** File:Pneumokokkenpneumonie apikaler Unterlappen rechts 59W - CR pa und seitlich - 001.jpg (the
  title names the diagnosis: it must not be shown to a student; the app shows author + licence only)
- **Source:** https://commons.wikimedia.org/wiki/File:Pneumokokkenpneumonie_apikaler_Unterlappen_rechts_59W_-_CR_pa_und_seitlich_-_001.jpg
- **Author:** Hellerhoff
- **Licence:** CC BY-SA 4.0 (Creative Commons Attribution-Share Alike 4.0,
  https://creativecommons.org/licenses/by-sa/4.0/); this cropped file is shared under the same licence.
- **Changes:** the source shows the PA and the lateral view side by side in one file; **cropped to the PA view**
  (left 643 of 1280 px of the Commons rendering, full height 742 px; original 2016 x 1169 px). The lateral view is
  not used. No resize.
- **Open points for the medical check:** on the PA view the opacity lies in the mid zone, while the case's exam
  findings are at the right base; the film shows a female chest, the case also has a male persona; the case's mild
  COPD (hyperinflation) is not visible on this film. **A human with medical background decides before the web shows this image:** accept
  it and adapt the exam wording (mid zone / apical lower-lobe segment), or drop `imageBankId` from the pneumonia
  entry (report only) until a fitting film is found. With the male persona (Walter Klein) the film contradicts the
  case visibly (breast shadows; opacity in the mid zone, exam findings at the right base).
- **Checked:** AI agent review (Claude Opus 5.5, 2026-11-28, #165, D-CM67); no human with medical background has looked
