# 12 · Nemotron-Personas-Germany (Q-C11) and evaluation dataset licences (Q-F6)

Research date: 2026-11-28. Web lookups only; nothing downloaded. Items marked **[not verified]** could not be confirmed on a primary page.

## Summary

1. **The Hugging Face dataset has NO Big Five fields.** `nvidia/Nemotron-Personas-Germany` (CC BY 4.0, 1M rows, 27 columns, Parquet, ungated, ~1.9 GB download) lists "Big Five traits" among the fields it excludes. Personality appears only inside free-text personas.
2. **OCEAN lives in the "Extended" release,** reached through NeMo Data Designer / NGC (`de_DE` managed dataset, 2.55 GB, 50 fields in NVIDIA's smoke tests). It needs an **NGC account and API key** (the NGC page says "Sign in to access"; Data Designer docs require `ngc config set`). The German OCEAN column names could **not** be confirmed: the NGC page is login-gated, and the Data Designer docs say that with `with_synthetic_personas=True` every locale carries Big Five traits with a t-score and label. A `de_DE` test fixture only shows an `openness` field shaped `{"t_score", "label"}`. Whether a per-trait description also exists for German is **[not verified]**.
3. **Score generation (per NVIDIA developer note):** five T-scores sampled N(50, 10), clipped to [20, 80], bucketed into a label (very low to very high), mapped to a curated prose description. Stage 1 (OCEAN) has no demographic input in the docs; demographics come later from a separate PGM stage. So scores look **independent of demographics, which fits H3**, but NVIDIA never states this explicitly. Whether the five traits are independent of each other is also not stated. The label mapping is shared across all traits and locales, so the German personality distribution is **not localised** (it is a generic N(50, 10), not German survey norms). Verify empirically after getting the file (correlation of scores with age, sex and education).
4. **Licence of the Extended release** is not stated on any page I could open. Assume CC BY 4.0 only after checking the NGC Overview tab.
5. **Evaluation datasets:** all are usable for evaluation. Clean open licences: ACI-Bench, MTS-Dialog, PriMock57 (all CC BY 4.0), Fareez (CC0), DDXPlus (CC BY 4.0). **Caveats:** the French OSCE set is CC BY 4.0 but its files are access-restricted (request, case by case), so excerpts in the pitch need the authors' consent. NoteChat has no licence declared, and its text derives from MIMIC-III notes **[not verified]**, so avoid showing it.

## Nemotron findings

### Two releases compared

| Aspect | Hugging Face `nvidia/Nemotron-Personas-Germany` | NGC / Data Designer "Germany-Extended" (`nemotron-personas-dataset-de_de`) |
|---|---|---|
| Release | Card date 2026-10-20 (with the Soofi consortium) | Same period; the HF card says "an extended version ... is available for use in NeMo Data Designer itself" |
| Size | 1M records ("6M personas"), 4.6 GB uncompressed, 1.93 GB download, 10 Parquet shards | 1M records, 2.55 GB managed asset (per Data Designer PR #1061) |
| Fields | 27 (see below) | About 50 (PR #1061 smoke tests); adds name, nationality, KldB codes, religion, previous occupation and more; personality block expected |
| Big Five / OCEAN | **No** (explicitly excluded; names, addresses, health, finance and Big Five are excluded) | Expected yes via `with_synthetic_personas=True` (t-score + label per trait); exact German columns **[not verified]** |
| Licence | CC BY 4.0 (card and metadata) | Not stated on pages I could open **[not verified]** |
| Download | `datasets.load_dataset("nvidia/Nemotron-Personas-Germany", split="train")`; no login, not gated | NGC account + API key, NGC CLI (`ngc config set`), then `data-designer download personas --locale de_DE`, or `ngc registry` directly; files go to `~/.data-designer/managed-assets/datasets/`; read through `PersonSampler` |
| Format | Parquet | Parquet |
| Generator | NeMo Data Designer, PGM, `google/gemma-4-31B-it` (Apache 2.0) | Same pipeline plus OCEAN stage |

### HF schema (27 columns, from dataset metadata)

| Group | Columns |
|---|---|
| ID | `uuid` |
| Persona text (German) | `persona`, `professional_persona`, `sports_persona`, `arts_persona`, `travel_persona`, `culinary_persona` |
| Context text | `cultural_background`, `skills_and_expertise`, `hobbies_and_interests`, `career_goals_and_ambitions` |
| Lists | `skills_and_expertise_list`, `hobbies_and_interests_list` |
| Demographics | `sex`, `age` (int, 18 to 108), `marital_status`, `migration_background`, `household_type`, `housing_tenure`, `education_level` |
| Work | `employment_status`, `job_position`, `industry`, `occupation` |
| Geography | `kreis` (400), `bundesland` (16), `country` |

No health fields, no names (first/last names are excluded), no OCEAN.

### Extended German fields confirmed so far (Data Designer docs and PR #1061)

`district` (Kreis), `region` (Bundesland), `kreis_code`, `migration_background`, `nationality`, `employment_status`, `job_position`, `industry`, `occupation_kldb`, `last_occupation`, `last_occupation_kldb`, `household_type`, `housing_tenure`, `religion`, plus `first_name`, `last_name`, `age`, `sex` ("Weiblich"/"Männlich"), persona texts, and a personality block (`openness` seen in a fixture as `{t_score, label}`). Germany has no city, street or postcode fields.

### OCEAN generation and independence

| Question | Finding | Source |
|---|---|---|
| Distribution | T-scores N(50, 10), clipped [20, 80]; label very low to very high; curated description per label | designing-nemotron-personas dev note |
| Conditioned on age, sex, education? | Not stated; Stage 1 lists no demographic input; demographics are a separate Stage 2 (PGM); Stage 3 prompt merges both. Looks independent, but not guaranteed | same |
| Traits independent of each other? | Not stated | same |
| Localised for Germany? | No evidence; label mapping "shared across all five traits"; locale adaptation is in seed distributions and prompts, not OCEAN norms. The dev note does not list de_DE at all | same |
| Validity | "Grounded in the personality literature"; no validation discussed | same |

Consequence: the scores are an arbitrary N(50, 10) draw, not measured German norms. Do not claim "German Big Five distribution" in the pitch; say "NVIDIA's T-score sampling". We can sample the same distribution ourselves (fallback in C-15), which makes independence from demographics true by construction.

### Known data-quality issues

- The HF card names only: independence assumptions between attributes (limited data and model complexity), no gender-identity statistics, names are a statistical approximation, adults only.
- No documented issues for the German OCEAN block. I found no independent audit.
- Generic risks to test: LLM-written persona text may correlate with demographics (stereotyped hobbies and character); the free-text `persona` fields may leak personality that conflicts with the numeric OCEAN scores (use numbers, not the prose).

## Dataset licence table

| Dataset | Licence (primary source) | Evaluation use? | Excerpts in pitch? | Size | Relation to history taking with a simulated patient |
|---|---|---|---|---|---|
| **ACI-Bench** | CC BY 4.0 (GitHub README); cite the Nature Sci. Data paper | Yes | Yes, with attribution | 207 encounters (67 train, 20 val, 3x40 test) | Full doctor-patient dialogues plus notes; **actors playing patients**, so closest to a scripted-patient style; short; ASR speaker-tag errors in some subsets |
| **MTS-Dialog** | CC BY 4.0 (README); cite EACL 2023 paper | Yes | Yes, with attribution | ~1.7k dialogues + summaries (1,201 / 100 / 2x200); 3.6k augmented | Short, **simulated** (role-played) dialogues from MTSamples notes; clinical-note target, so weak for interview style |
| **PriMock57** | CC BY 4.0 (`LICENSE.md` text opened) | Yes | Yes, with attribution | 57 mock primary-care consultations, 7 clinicians, audio (Git LFS), transcripts, notes | Best match: **UK GP mock consultations with employees as actors from case cards**; audio + transcripts |
| **Fareez et al. 2022** (Figshare 10.6084/m9.figshare.c.5545842.v1) | Collection page not readable. Linked article 10.6084/m9.figshare.16550013.v1 "Collection of simulated medical exams": **CC0**, Data.zip 1.03 GB (MP3 + text files). The paper's count of 272 dialogues is **[not verified]** | Yes | Yes (public domain), cite anyway | ~1 GB | OSCE-style **simulated patient-physician interviews, respiratory cases** (medical students); audio + transcripts; good for history-taking style and a chest-symptom demo |
| **French OSCE dataset** (arXiv 2606.28526; Zenodo 20719833) | Zenodo: CC BY 4.0, but **files restricted**: public record, access by request, "evaluated case by case for research and educational purposes" (doria.bonzi@loria.fr). arXiv page: paper is CC BY 4.0; says 240 interactions and gives no Zenodo link, while Zenodo says 294 dialogues, 29 stations, ~30 h, 26 corrected transcripts, 8 MB, v2 of 2026-06-16 (newer version exists) | Probably yes after the request (not instant) | Ask the authors first; contains human participant data | 294 dialogues, 29 stations, ~30 h audio | Student vs. simulated patient in real OSCE stations; **closest to our use case**, but French, and access takes time |
| **DDXPlus** | CC BY 4.0 (HF card; Figshare says CC-BY) | Yes | Yes | ~1.29M synthetic patients, 49 pathologies, 110 symptoms, 113 antecedents | **Not dialogues**; structured evidence and differential; useful as a symptom/antecedent prior for case sanity checks, not for dialogue style |
| **NoteChat** | **No licence declared** on HF (`akemiH/NoteChat`, not gated, CSV, 100K to 1M rows); paper: Wang et al., arXiv 2310.15959 | Unclear; ask or avoid | No (unclear) | 100K to 1M rows | LLM-synthetic dialogues from clinical notes; source notes believed to be MIMIC-III **[not verified]**, which carries data-use terms; we would be evaluating against LLM text, which is weak as a realism reference |

## Recommendations

1. **Get the NGC Extended file tonight if the team wants OCEAN from the dataset:** one team member creates an NGC account (free), generates an API key, runs the Data Designer download for `de_DE` (2.55 GB). Then check the columns (`openness`, etc.), the licence, and run a correlation check of scores vs. age, sex and education. Account creation is the only blocker.
2. **Fallback if that fails or takes more than ~1 h:** use the HF release for demographics (no login) and sample OCEAN ourselves, N(50, 10) clipped [20, 80], independently per persona and independent of demographics (satisfies H3 by construction; same as NVIDIA's method). Document it as such.
3. **Never use the free-text `persona` prose as a personality source;** only the numeric scores, so behaviour is not a stereotype of the demographics.
4. **Pitch wording:** "OCEAN T-scores sampled as in NVIDIA's Nemotron-Personas pipeline"; do not claim German survey norms.
5. **Evaluation set priority:** PriMock57 (closest match, clean CC BY, audio + transcripts), then Fareez (CC0, OSCE respiratory, audio), then ACI-Bench. MTS-Dialog is only useful for note-style checks. Send the access request for the French OSCE set now (low cost; do not count on it for the weekend). Use DDXPlus only as a symptom-frequency sanity check.
6. **Drop NoteChat** from the pitch and evaluation (no licence, synthetic, possible MIMIC derivative).
7. **Attribution slide:** list Nemotron-Personas (CC BY 4.0, NVIDIA / Soofi), GMA template (CC BY 4.0), PriMock57 (Babylon Health), Fareez et al., ACI-Bench, MTS-Dialog.

## Sources

- HF dataset: https://huggingface.co/datasets/nvidia/Nemotron-Personas-Germany (card: https://huggingface.co/datasets/nvidia/Nemotron-Personas-Germany/raw/main/README.md; metadata: https://huggingface.co/api/datasets/nvidia/Nemotron-Personas-Germany)
- NGC page (login-gated, content not readable): https://catalog.ngc.nvidia.com/orgs/nvidia/nemotron-personas/resources/nemotron-personas-dataset-de_de
- Designing Nemotron-Personas dev note: https://docs.nvidia.com/nemo/datadesigner/dev-notes/designing-nemotron-personas
- Data Designer person sampling (locales, NGC key): https://docs.nvidia.com/nemo/datadesigner/concepts/person-sampling
- Data Designer PR adding de_DE: https://github.com/NVIDIA-NeMo/DataDesigner/pull/1061
- Nemotron-Personas-USA card (comparison): https://huggingface.co/datasets/nvidia/Nemotron-Personas-USA
- ACI-Bench: https://github.com/wyim/aci-bench
- MTS-Dialog: https://github.com/abachaa/MTS-Dialog
- PriMock57: https://github.com/babylonhealth/primock57 and https://raw.githubusercontent.com/babylonhealth/primock57/main/LICENSE.md
- Fareez collection: https://doi.org/10.6084/m9.figshare.c.5545842.v1 ; article API: https://api.figshare.com/v2/articles/16550013 ; paper: https://doi.org/10.1038/s41597-022-01423-1 (not opened)
- French OSCE: https://arxiv.org/abs/2606.28526 ; https://zenodo.org/records/20719833
- DDXPlus: https://huggingface.co/datasets/aai530-group6/ddxplus ; https://figshare.com/articles/dataset/DDXPlus_Dataset/20043374 ; https://arxiv.org/abs/2205.09148
- NoteChat: https://huggingface.co/datasets/akemiH/NoteChat ; https://arxiv.org/abs/2310.15959
