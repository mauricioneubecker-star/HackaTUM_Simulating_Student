# 08 Imaging (R27): open image datasets, virtual-patient products, generated images, browser display

Date of research: 2026-11-28. Method: web search plus fetches of dataset pages. Many dataset sites (Kaggle, Box, Nature, Open-i) did not render for the fetcher. Items marked **(unverified)** come from search snippets, mirrors or memory, not from the primary licence text. Nothing was downloaded or signed up for. Check each licence on the dataset page before you commit an image to the repo.

## Summary

- Do not build a general imaging pipeline. Build a small **image bank**: 4-8 hand-picked real images, each with a sidecar JSON (`dx_label`, `modality`, `findings[]`, `source`, `licence`, `attribution`). The case file points to an image ID, and K10 serves it by lookup.
- **Consistency rule:** pick the image first, then derive the structured findings and the report text from the image's labels. A radiologist or medical teammate must eyeball each image. Do not generate a report and then search for a matching image.
- **Best open candidates for adult chest X-ray:**
  - NIH ChestX-ray14: 112,120 frontal images, free download, no restrictions with attribution (mirror statement; the Hugging Face metadata says "unknown"). Labels come from NLP on the reports, accuracy about 90% claimed and disputed, so each image needs a manual check.
  - RSNA Pneumonia Detection Challenge: RSNA's page says academic, education and other uses are allowed with attribution. The Kaggle terms are narrower.
- **Gated or non-commercial, so avoid:**
  - VinDr-CXR: PhysioNet credentialed, needs CITI training and a DUA. Verified.
  - CheXpert: research use agreement, non-commercial, redistribution barred.
  - PadChest: the full set needs a request form. Only a 167 MB sample sits on Kaggle.
  - MIMIC-CXR: credentialed (unverified).
  - IU X-ray / Open-i: mirrors say CC BY-NC-ND (unverified).
  - Radiopaedia: modified CC BY-NC-SA 3.0, so non-commercial only. Verified from the terms page snippet.
- **Other modalities with permissive licences:**
  - Fractures: FracAtlas, 4,083 images (717 with fractures), figshare, CC BY 4.0 per mirrors (unverified on figshare).
  - Pediatric pneumonia CXR: Kermany, CC BY 4.0 (mirror statement). Children aged 1-5 only, so it fits a paediatric case only.
  - Breast ultrasound (BUSI): 780 PNGs, licence unverified, duplicate and label problems reported (letter to the editor, 2023).
  - Appendicitis ultrasound: Regensburg set on Zenodo, direct download, but **CC BY-NC 4.0**, 523 MB. Verified.
  - Echo: CAMUS, 500 patients, no licence stated on the page. Download is via the HeartHuman portal.
- **Wikimedia Commons** is the fastest source for single, labelled teaching images (pneumothorax, heart failure, Kerley B lines, and so on). Licence is per file (public domain or CC BY / CC BY-SA). Pick a few by hand and record the file URL and licence. No registration.
- **AI-generated images: Don't use.**
  - A 2026 RSNA/Radiology study found radiologists told RoentGen images from real ones with about 70% accuracy (62-78%). The images are convincing, but nobody can check them for subtle errors.
  - A 2025 reader study (arXiv 2508.07128) found diffusion models realistic overall but weaker than GANs on some conditions, with radiologists still finding visual cues.
  - A generated image cannot be proven to match the structured findings. That breaks the "no invented results" rule.
  - Keep it for the pitch (phase 2, cases without real images).
- **Virtual-patient products:** I could not verify details for Body Interact or Oxford Medical Simulation (searches returned nothing primary). AgentClinic (verified): NEJM image-challenge cases supply the image at the start or on request from the instrument agent. Accuracy dropped for all models when images had to be requested.
- **Display:** a plain `<img>` (PNG/JPEG, about 1024 px) plus the report text is enough for the weekend. Use DICOM with Cornerstone3D only as a pitch point (zoom, window/level). OHIF is too heavy.

## Answers per question

### 1. Open image datasets

| Dataset | Licence / access | Size | Labels | Quick single image? | Verdict |
|---|---|---|---|---|---|
| NIH ChestX-ray14 | Mirror card: no restrictions, attribution required (link, CVPR 2017 citation, NIH as provider). HF metadata says "unknown". Official Box page did not render. | 112,120 frontal CXRs, 30,805 patients | 14 thoracic labels mined by NLP, about 90% claimed, disputed. Relabelled sets exist. | Yes, via Box or HF mirror, but the archives are large. The sample images are on the Box page. | **Maybe**: fine for a manually checked pick |
| CheXpert (Stanford AIMI) | Research use agreement, registration. AIMI says non-commercial; the CheXpert Plus paper says redistribution is barred. The page's licence text did not render. | 224,316 images, 65,240 patients | 14 labels from a rule-based labeller (uncertainty labels) | No (sign-up) | **Don't use** (no sign-ups, redistribution barred) |
| PadChest (BIMCV) | Free for researchers, full set needs a request form and the Research Use Agreement. No named licence. Verified on page. | 1.02 TB, over 160k images; sample 167 MB on Kaggle | 174 findings, 19 differential diagnoses. 27% manual, the rest auto (Micro-F1 0.93). Reports in Spanish. | Sample only | **Don't use** |
| VinDr-CXR (PhysioNet) | Credentialed access: CITI training and DUA. Verified. | 18,000 DICOMs | 22 local and 6 global labels (pneumonia, TB, COPD, ...). Test set from 5 radiologists. Best label quality. | No | **Don't use** (gating); pitch the label quality |
| MIMIC-CXR | PhysioNet credentialed (unverified here; also noted in 04) | about 377k images | CheXpert/NegBio labels, with reports | No | **Don't use** |
| IU X-ray / Open-i (NLM) | Mirrors: CC BY-NC-ND 4.0 (unverified; the Open-i FAQ did not load). Open-i shows the rights holder per image. | 3,996 reports, 8,121 images (JAMIA paper) | Reports with MeSH-style tags, so the radiologist's own report text is included | Yes, searchable via the Open-i web UI | **Maybe**: free to browse, ND clause is a risk (no resizing or cropping) |
| Kermany paediatric pneumonia CXR (Mendeley) | CC BY 4.0 per papers (unverified on Mendeley) | 5,856 JPEGs | Normal / pneumonia (bacterial/viral), children aged 1-5 | Yes (also on HF, Kaggle) | **Maybe**: only for a paediatric case |
| RSNA Pneumonia Detection | RSNA page: academic, education and other uses with attribution. Kaggle competition terms are narrower. Verified from search excerpts. | about 30k CXRs (from NIH data; unverified) | Pneumonia opacity boxes | Kaggle login for competition data | **Maybe** (adult pneumonia, boxes are handy) |
| MedPix (NLM) | Per-contributor copyright. Library guides disagree (personal/educational use vs permission needed). Official terms not found. | Thousands of cases with images and teaching text | Teaching cases with diagnosis | Yes, web UI | **Maybe/pitch**: good diagnosis match, licence unclear; do not redistribute |
| Radiopaedia | Modified CC BY-NC-SA 3.0, contributors control commercial use, attribution with links. Verified from terms snippet (reviewed 2022). | Large case library, all modalities | Expert-diagnosed cases | Yes, web UI | **Maybe** for a non-commercial demo only if the case is shown with attribution; don't bundle or scrape |
| Wikimedia Commons | Per-file licence (PD, CC BY, CC BY-SA). The licence is on each file page. | Category "X rays of the chest" has 2,641 files; pneumonia category 64 files | Human-captioned, diagnosis in file name or description | Yes, instantly, no sign-up | **Use now** (hand-picked, record licence) |
| FracAtlas (figshare) | CC BY 4.0 per mirrors/papers with code (unverified on figshare) | 4,083 images, 717 with fractures (922 instances) | Fracture class, boxes, masks. By two radiologists and an orthopaedist. | Yes (figshare download) | **Use now** for a fracture case |
| GRAZPEDWRI-DX / MURA | Licence not found. MURA is from Stanford (agreement). | 20k paediatric wrists; MURA 40,561 images | Fracture/other labels | - | **Don't use** until the licence is checked |
| BUSI breast US | Licence not confirmed. Mendeley/Kaggle record not checked. | 780 PNGs, 3 classes | Normal/benign/malignant plus masks. 2023 letter reports 155 duplicates and doubtful labels. | Yes (Kaggle, torrent) | **Maybe** (breast mass case only) |
| Regensburg paediatric appendicitis (Zenodo) | CC BY-NC 4.0, no login. Verified. | 523 MB zip, 1-15 views per patient | Diagnosis, management, severity, plus lab/clinical data. Paediatric. | Yes (full zip needed) | **Use now** for a paediatric appendicitis case, non-commercial hackathon only |
| CAMUS echo (Lyon) | Licence not stated on the project page; citation required. Verified. | 500 patients, 2- and 4-chamber views | Segmentation (LV, myocardium) | Yes (portal) | **Maybe** (echo clip for heart failure; no diagnosis labels, so EF only) |
| MedMNIST v2/+ | CC BY 4.0 (DermaMNIST is NC). Verified. Sizes 28-224 px. | 18 datasets (Pneumonia, Chest, Fracture3D, ...) | Class labels | `pip install medmnist` | **Don't use** for display: 28-224 px is too small and too blurry |
| TCIA | Most collections CC BY 3.0 or 4.0, some need registration. Licence per collection. Verified from search excerpts. | Hundreds of oncology-heavy collections, DICOM | Mostly tumours | Yes, via the NBIA data retriever, large downloads | **Maybe**: only if a tumour case is needed |
| BraTS (brain tumour MRI) | Registration via Synapse (unverified, from memory) | 1000+ cases | Tumour segmentation | No (sign-up) | **Don't use** |
| fastMRI (NYU) | Request form, agreement (unverified, from memory); raw k-space | Large | Not diagnosis-labelled | No | **Don't use** |
| OpenNeuro | Mostly CC0, no sign-up needed to download (unverified, from memory); research cohorts, not diagnosis teaching images | - | Diagnosis only at participant level | - | **Don't use** (stroke MRI is not a picked case) |

### 2. Common diagnoses with usable images

Verdict for each is what is practical for the weekend, not a clinical recommendation.

| Diagnosis | Source | Verdict |
|---|---|---|
| Pneumonia (adult) | Commons category "Pneumonia" (64 files, per-file licences); RSNA Pneumonia set; NIH ChestX-ray14 (Pneumonia label) | **Use now** (Commons or NIH, after a medical teammate has checked it) |
| Pneumonia (child) | Kermany CC BY 4.0 | **Maybe** (paediatric case only) |
| Pneumothorax | Commons "Chest X-ray of pneumothorax.png" is in the chest X-ray category. NIH ChestX-ray14 has the label. | **Use now** (Commons first) |
| Heart failure / cardiomegaly / pleural effusion | Commons (heart failure, Kerley B lines); NIH ChestX-ray14 (Cardiomegaly, Effusion). Cardiomegaly is the label with the best agreement in the literature (unverified). | **Use now** |
| Fracture | FracAtlas (CC BY 4.0) | **Use now** |
| Appendicitis | Regensburg paediatric ultrasound (CC BY-NC) | **Use now** if non-commercial is acceptable; adult appendicitis CT has no open source found |
| Stroke / ICH | RSNA ICH challenge (licence not checked, large, DICOM, sign-up via Kaggle); BraTS is tumours, not stroke | **Don't use** (report text only) |
| Heart failure by echo | CAMUS (licence unclear) | **Pitch only** |
| Other (MRI, CT) | TCIA, Radiopaedia | **Pitch only** unless a medical teammate wants one specific case |

### 3. Existing virtual-patient products

- **AgentClinic (npj Digital Medicine 2026; arXiv 2405.07960, verified):** NEJM cases (120 sampled from 932) carry the real journal images. The doctor agent gets the image at the start or from an instrument agent on request. Accuracy dropped for all models when images had to be requested. The idea fits our `ResultsServer`: image by lookup, never described by an LLM.
- **Body Interact** and **Oxford Medical Simulation (OMS):** I found no primary description of how they show imaging. One NHS document (HEE East of England) says OMS blood results, blood gases and ECGs are dynamic across the scenario, and lists NSTEMI and pneumothorax among the scenarios. Treat everything else as **unverified**. Do not make claims about their imaging features in the pitch. Ask a mentor or look at their demos.
- **KCL virtual patients** (ehealth.kcl.ac.uk) show an investigation page with chest X-ray and ECG images followed by model interpretation. Not a product we need to match, but a simple pattern: image, then "What do you see?", then model answer.

### 4. AI-generated medical images

- **Realism is high, which is the problem.** In an RSNA/Radiology study of 17 radiologists, accuracy at spotting RoentGen chest X-rays was about 70% (62-78% range), and multimodal LLMs varied from 52% to 89%. Experience did not predict accuracy. Another report with 40 real and 120 synthetic films found readers were better on diffusion images (82-100%) than LLMs (32-72%). Inter-reader agreement was poor (as reported in the AuntMinnie/News-Medical summaries; the Radiology paper itself was not fully read).
- **Perceptual study (arXiv 2508.07128, three radiologists, 480 MIMIC-CXR-based images):** diffusion models look more realistic overall; GANs were better for some conditions (for example, absence of cardiomegaly); readers named visual cues that give synthetic images away; the authors conclude both need refinement before use for training data. Common metrics (FID) do not capture clinical authenticity.
- **RoentGen** (Stanford, arXiv 2211.12737) is trained on MIMIC-CXR-like data and conditions on report text. Conditioning accuracy is the weak point: the image does not necessarily show what the prompt says. Not verified in detail here. **MedSyn and MINIM** were not read in this pass.
- **Not found:** direct evidence on specific anatomical hallucination rates, and evidence on teaching outcomes. Do not claim either.
- **Verdict: Don't use** for the demo. For the pitch you can say: "phase 2: generated images only after a radiologist-verified conditioning check". Also, plausible but wrong images would be the opposite of what a judge scoring medical consistency wants.

### 5. Display in the browser

| Option | What it is | Verdict |
|---|---|---|
| `<img>` with PNG/JPEG | Convert once offline. About 1024 px on the long side. Add a CSS zoom or a pan library such as Panzoom. | **Use now** |
| Cornerstone3D (`@cornerstonejs/core`) | JS rendering library for DICOM (and PNG/JPEG through other loaders). Gives window/level, zoom, scroll through a CT or MRI stack. | **Maybe** (a few hours if you want windowing; only for CT/MRI series) |
| OHIF Viewer | Full DICOMweb viewer that uses Cornerstone3D. Needs a DICOMweb backend. | **Don't use** this weekend (heavy); pitch only |
| DICOM vs PNG | DICOM keeps metadata and the 12-16 bit range, so windowing is real. PNG is 8-bit after export. Strip patient tags in DICOM. For teaching, PNG with a fixed window is enough. | Use PNG; mention DICOM as the production path |

The `ResultsServer` imaging provider should return `{image_url, modality, view, caption, report_text, source, licence}`. The report stays the K3 text (the same lookup as other results). The image URL points to a static file.

## Recommendations

1. **Weekend scope (Use now):** one image bank of 4-8 images for the demo case plus one or two backups.
   - Chest X-ray normal baseline: NIH ChestX-ray14 or Commons.
   - Demo diagnosis image: pneumonia, pneumothorax or heart failure from Commons or NIH.
   - Optional fracture image: FracAtlas.
   - Store the images and sidecar JSON in the repo, with attribution text shown under each image in the UI.
2. **Consistency checks (cheap):** a CI check that each case image has `dx_label` equal to the case diagnosis; the report generator receives the sidecar `findings[]` as its only source; a medical teammate signs off each image.
3. **Licence hygiene:** write the licence and source URL into the sidecar. Prefer Commons PD/CC BY, FracAtlas and NIH. Avoid committing Radiopaedia, MedPix, CheXpert and Open-i images (NC/ND/unclear). If you do use an NC source (Regensburg), say "hackathon, non-commercial" in the repo README.
4. **No generated images** in the live demo. Pitch line: "image bank today, verified generation later".
5. **Pitch only:** Cornerstone3D windowing for CT/MRI stacks; echo clips (CAMUS); MedPix/Radiopaedia as teacher-supplied content; gated datasets (VinDr-CXR for label quality, MIMIC-CXR).
6. **Open questions for mentors:** do the Avelios mentors have a licensed teaching image set? Is a pitch screenshot with NC images acceptable?
7. **Fallback:** if no suitable image is found within about 1 h, ship report text only (already planned in 04) and show a placeholder "image not available in this case".

## Sources

- AgentClinic: https://arxiv.org/abs/2405.07960 and https://agentclinic.github.io/
- VinDr-CXR (PhysioNet): https://physionet.org/content/vindr-cxr/1.0.0/ and https://arxiv.org/pdf/2012.15029
- CheXpert (Stanford AIMI): https://aimi.stanford.edu/datasets/chexpert-chest-x-rays and https://aimi.stanford.edu/shared-datasets
- CheXpert Plus paper: https://arxiv.org/pdf/2405.19538
- PadChest (BIMCV): https://bimcv.cipf.es/bimcv-projects/padchest/
- NIH ChestX-ray14 download page: https://nihcc.app.box.com/v/ChestXray-NIHCC (did not render); mirror card: https://huggingface.co/datasets/alkzar90/NIH-Chest-X-ray-dataset
- Label-quality discussion: https://pmc.ncbi.nlm.nih.gov/articles/PMC6476887
- IU X-ray / Open-i: https://pmc.ncbi.nlm.nih.gov/articles/PMC5009925 ; licence mirror https://huggingface.co/datasets/ykumards/open-i
- Kermany pneumonia CXR: https://data.mendeley.com/datasets/rscbjbr9sj/2
- RSNA Pneumonia Detection Challenge: https://www.rsna.org/rsnai/ai-image-challenge/rsna-pneumonia-detection-challenge-2018
- Radiopaedia terms: https://radiopaedia.org/terms?lang=us and https://images.radiopaedia.org/licence
- MedPix (guides only): https://www.nlm.nih.gov/news/medpix_image_database.html
- Wikimedia Commons: https://commons.wikimedia.org/wiki/Category:Pneumonia and https://commons.wikimedia.org/wiki/Category:X-rays_of_the_chest
- FracAtlas: https://www.nature.com/articles/s41597-023-02432-4 ; data doi 10.6084/m9.figshare.22363012
- Regensburg appendicitis: https://zenodo.org/records/7669442
- BUSI: https://pmc.ncbi.nlm.nih.gov/articles/PMC6906728 ; critique https://pmc.ncbi.nlm.nih.gov/articles/PMC10293973
- CAMUS: https://www.creatis.insa-lyon.fr/Challenge/camus/
- MedMNIST: https://medmnist.com/
- TCIA data usage policy: https://wiki.cancerimagingarchive.net/x/JIb7B
- RoentGen: https://arxiv.org/abs/2211.12737 ; v2 https://arxiv.org/html/2508.16783v1
- Perceptual evaluation of GANs and diffusion models: https://arxiv.org/abs/2508.07128
- RSNA 2026 study on AI-generated radiographs: https://www.rsna.org/news/2026/march/chatgpt-generated-radiographs ; coverage https://www.auntminnie.com/clinical-news/digital-x-ray/article/15837620/radiologists-llms-fail-at-spotting-aigenerated-chest-xrays
- OHIF / Cornerstone3D: https://docs.ohif.org/ and https://github.com/OHIF/Viewers
- Oxford Medical Simulation (secondary): https://heeoe.hee.nhs.uk/sites/default/files/vr_simulation_-_preparation_for_fy1_august_2020.pdf
- KCL virtual patient example: https://ehealth.kcl.ac.uk/tel/virtual-patients/S2Y2-SL/SL-21_JohnBarker_ChestPain/investigations-results.html

Not verified at primary sources: NIH licence text, Open-i licence, BUSI licence, FracAtlas licence on figshare, MedPix terms, Body Interact and OMS imaging features, BraTS / fastMRI / OpenNeuro / MIMIC-CXR terms, MedSyn and MINIM results.
