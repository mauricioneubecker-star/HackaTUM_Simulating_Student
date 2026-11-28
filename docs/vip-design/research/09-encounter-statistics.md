# 09 · Encounter statistics per care setting (R28)

Research date 2026-11-28. Web research only; nothing downloaded except HTTP header checks and two PDFs read for table titles. Tags: [verified] = opened or header-checked in this session; [snippet] = only a search result; [memory] = not checked.

## Summary

- **US is the only setting with free, record-level, age x sex x reason-for-visit data.** NHAMCS 2022 ED public-use file (last NHAMCS year) plus the 2022 ED web tables (Table 9: top-10 principal reasons by age and sex; Tables 10-11: primary diagnosis) [verified]. Weekend-ready in under 2 hours.
- **US office (NAMCS) reason-for-visit microdata is only public up to 2019** (`namcs2019.zip`, 0.8 MB, HTTP 200) [verified]. 2023 NAMCS provider survey (physicians) is restricted (RDC, pilot, unweighted); the public 2022/2023 files are the Health Center component only [verified]. Use 2019 and label it "US 2019".
- **Germany GP: no free table of reasons for encounter by age and sex found.** CONTENT (Heidelberg, ICPC-2, 2006, 17 practices, 39,699 patients) is published as papers only; the BMC paper (CC BY 2.0) has no RFE table [verified]. Zi/Versorgungsatlas gives diagnosis prevalence, not reasons for visit. Do not promise a German GP table.
- **Germany ED: AKTIN annual report 2024 has only top-10 CEDIS complaints and top-10 ICD-10 diagnoses as figures, no age/sex split** [verified]. RKI/AKTIN Zenodo time series (CC BY 4.0) is syndrome counts, not CEDIS by age [partly verified]. Usable as a German sanity check and for the pitch.
- **Best European proxy: BEACH (Australia)** open-access books with RFE and problem-managed tables by age and sex (ICPC-2) up to 2015-16 [verified exists; tables not opened]. Dutch NIVEL/Transition Project: aggregates only, microdata paid and restricted.
- **P(diagnosis | complaint):** published as diagnostic odds ratios / likelihood ratios for common RFEs in the Transition Project (Soler et al. 2012, Fam Pract; Corrigan et al. BMC Fam Pract 2015) [snippet]. NHAMCS gives it directly for the US (RFV x primary diagnosis within the same visit) [verified variables exist; cross-tab must be computed].
- **Recommendation:** L1 = NHAMCS ED 2022 (setting "Notaufnahme") and NAMCS 2019 (setting "Hausarzt/Praxis", US proxy), both labelled US; German AKTIN/CONTENT top lists as plausibility check; BEACH as optional second proxy for primary care.

## Answers

### Germany, GP / primary care
| Source | What it gives | Access | Verdict |
|---|---|---|---|
| CONTENT (Heidelberg, Laux/Kuehlein et al.) | ICPC-2-R coded RFE, episodes, 2006, 17 practices / 24 GPs / 39,699 patients / 76,428 episodes. BMC Health Serv Res 2008;8:14 is open (CC BY 2.0) but tabulates comorbidity, not RFE [verified]. A search snippet reports top RFEs fever, sore throat, cough, ear pain, insect bites at 3.6-5.8 % each [snippet, source page not opened; probably Thieme/Gesundheitswesen paper or a pediatric/out-of-hours subset, unverified]. | Papers; microdata not public [memory] | **Pitch only** (cite as method and German evidence that RFE != diagnosis) |
| Zi Versorgungsatlas / ADT-Panel | Diagnosis prevalence from SHI claims, dashboards for chronic diseases; no reason for encounter [snippet] | Free web reports and dashboard | **Use now for comorbidities (B8)**, not L1 |
| KBV statistics | Treatment case counts, not complaint distributions [memory] | Free | Don't use for L1 |
| SESAM, EVaS, Barmer/AOK reports | Search found no accessible RFE table by age/sex [snippet]; Hamburg dissertations compare their RFEs to CONTENT, full text not read | Dissertation PDFs (ediss.sub.uni-hamburg.de) | **Maybe** (only if a team member has 1 h to extract a top-20 list); do not plan on it |

Honest status: German GP RFE by age and sex is not available as a free table. Say so in the pitch and use a labelled proxy.

### Germany, ED
- **AKTIN Notaufnahmeregister Jahresbericht 2024** (public PDF): 88 clinics, data from 55 clinics; section 4.6 CEDIS-PCL v5 top-10 presenting complaints (937,583 cases with a complaint, 61 %), section 4.7 ICD-10-GM top-10 diagnoses; age/sex distribution of the population only as a figure; results are figures, no machine-readable table, and no complaint x age x sex [verified from PDF text]. CEDIS German translation is CC BY-SA 4.0 [verified in report footnote]. **Maybe** (hand-copy the top-10 lists as a German reality check, 30 min).
- **RKI Notaufnahmesurveillance (Zenodo 13208681, CC BY 4.0)**: aggregated time series by syndrome from AKTIN-linked EDs, TSV 17.8 MB; does not look like CEDIS x age x sex [verified metadata, content of TSV not opened]. **Don't use** for L1.
- Record-level AKTIN data: request-based, not weekend-feasible [memory].

### Germany, hospital
Destatis 23131 (inpatient main diagnosis by age and sex) was already rated Use now in 03. It is a **discharge diagnosis**, not a presenting complaint; use only to define the "Station/Klinik" setting mix and as the diagnosis layer, not L1 complaint. [GENESIS download terms not re-checked.]

### US
- **NHAMCS ED 2022**: public-use file `ed2022.zip` (~37 MB unzipped) and doc `doc22-ed-508.pdf` on ftp.cdc.gov; readme says statistical use only, no re-identification [verified readme]. 2022 was the last NHAMCS collection; ED data will come from the National Hospital Care Survey [snippet from NCHS]. Web tables 2022 (PDF, 19 tables): Table 9 "Ten principal reasons for ED visits by patient age and sex" (RVC coded, NCHS RFV classification), Table 10-11 primary diagnosis groups [verified table titles]. Table 9 is a ready top-10 by age band x sex with standard errors but only top-10 (rest "all other"); the PUF gives the full RFV distribution.
- **NAMCS office visits**: PUF `namcs2019.zip` [verified exists]. 2020-2022 office PUF status [unverified; do not rely on it]. NAMCS 2022/2023 HC component PUF (community health centers, SAS/Stata/R .rds ~11 MB) [verified], but that is a safety-net clinic population, not general office care. 2023 provider (physician) survey: RDC only [verified]. 2019 data brief on visits by age incl. reason for visit exists (stacks.cdc.gov/view/cdc/125462) [snippet].
- Formats: SAS/Stata/R and fixed-width ASCII with input statements; the `surveytable` R vignette replicates NAMCS tables [snippet]. Weights (PATWT) are required.
- Licence: US federal public data, statistical use only [verified readme for NHAMCS].

### International
- **BEACH (Univ. Sydney / AIHW)**: annual reports "General practice activity in Australia 2015-16" (series no. 40) and "A decade of Australian general practice activity 2006-07 to 2015-16" (no. 41), open access on Sydney eScholarship [verified pages exist]. Contents: patient reasons for encounter (up to 3 per encounter, patient's words, ICPC-2) and problems managed by age and sex, ~100,000 encounters/yr [snippet + BEACH method]. Program ended 2016. Tables not opened. **Maybe** (good second proxy for Western primary care; PDF table extraction ~1-2 h).
- **NIVEL Primary Care Database**: public site has aggregated incidence/prevalence for ~123 diagnoses; RFE data by request, fee, restricted [snippet]. **Don't use**.
- **Transition Project (Amsterdam, Okkes/Lamberts)**: ICPC-coded RFE -> episode of care -> diagnosis; data not open; published through papers and the book "Episode of Care" [snippet].

### Coding systems
- CONTENT, BEACH, Transition Project: **ICPC-2** (RFE, diagnosis and process of care coded separately; RFE is the patient's own wording).
- AKTIN ED: **CEDIS-PCL v5** for complaint, **ICD-10-GM** for diagnosis.
- NHAMCS/NAMCS: **NCHS Reason for Visit Classification (RVC)** for complaint (patient's words), **ICD-10-CM** (truncated) for diagnoses, since 2016 also in web tables [verified table footnote and snippet].
- Destatis 23131: ICD-10-GM main diagnosis.
- Crosswalk need: ICPC-2 and CEDIS/RVC to our ~40-80 disease list; ICPC-2 to ICD-10 maps exist (WHO/WONCA) [memory, not verified]. For the hackathon, map by hand at the level of 40-80 complaint buckets.

### Complaint to diagnosis, P(diagnosis | presenting complaint)
- Transition Project: Soler et al. 2012 (Fam Pract 29(3):299-314, 315-331) compute diagnostic odds ratios for common RFEs vs episode titles across NL, Malta, Japan, Serbia; Corrigan et al. (BMC Fam Pract 2015, s12875-015-0271-4) use Bayes' theorem (pre-test odds x LR) on the same data [snippet; tables not opened]. One NCVHS slide cites shortness-of-breath episodes: acute bronchitis 30.4 %, heart failure 10.5 % in one age group, labels ambiguous [snippet, unverified].
- US: NHAMCS records up to three RFVs and up to five diagnoses per visit, so P(primary dx | principal RFV, age, sex) can be estimated directly from the PUF with weights; table cells under ~30 records should be pooled and flagged.
- Caveat: in primary care many complaints end in symptom diagnoses, not diseases; the ICPC design explicitly keeps these separate. Our table needs a "symptom diagnosis / no disease found" row, otherwise the case generator is pushed to invent diseases.

## Recommendations

1. **ED setting (weekend, Use now):** NHAMCS ED 2022 PUF. Compute weighted P(RVC bucket | age band, sex) and P(primary dx group | RVC bucket, age band). Label "US ED 2022". Cross-check top-10 with AKTIN 2024 (DE) in the README.
2. **GP setting (Use now, as proxy):** NAMCS 2019 PUF office visits: same computation. Label "US office visits 2019, proxy for German GP". Be explicit that German practice differs (e.g. more sick-note and prescription-renewal visits, direct specialist access in US).
3. **Optional (Maybe):** BEACH 2015-16 tables for an ICPC-coded second proxy; take top-30 RFE by age and sex from the PDF.
4. **Hospital setting:** Destatis 23131 for the diagnosis mix; no complaint layer, so complaint is generated from diagnosis via guideline text (opposite order to L1, state this).
5. **Pitch:** name CONTENT, Transition Project and AKTIN as the German/European sources a production version should license or request; this shows we know the right data and know why prevalence is wrong for L1.

### How the best sources fill L1 (sketch)
```
setting in {ED, GP}  ->  table T_setting
  rows:  (age_band, sex, RFV_bucket) -> weight  [NHAMCS ED 2022 / NAMCS 2019, PATWT-weighted]
  step 1: draw RFV_bucket ~ P(RFV | setting)            (overall frequency)
  step 2: persona row ~ P(RFV | age, sex) * P(persona)  (C-14a, Nemotron weights)
  step 3: dx ~ P(primary dx group | RFV_bucket, age_band) incl. "symptom only / no disease"
  step 4: comorbidities ~ prevalence (Zi, NHANES), not from this table
```
Output CSVs: `rfv_by_age_sex_<setting>.csv`, `dx_given_rfv_<setting>.csv`, plus a `source` and `n_unweighted` column so thin cells are visible. Pool age bands to 6 (0-4, 5-17, 18-34, 35-49, 50-64, 65+) to keep cells >= 30 records (rule of thumb [mine]).

### Verdict table
| Source | Verdict | Feasibility |
|---|---|---|
| NHAMCS ED 2022 PUF + web tables | **Use now** | 1-2 h |
| NAMCS office 2019 PUF | **Use now** (US proxy, old) | 1-2 h |
| NAMCS HC 2022/2023 PUF | Maybe (clinic population, not general) | 1 h |
| NAMCS 2023 provider survey | Don't use (restricted) | n/a |
| BEACH 2015-16 / decade report | Maybe | 1-2 h PDF extraction |
| AKTIN Jahresbericht 2024 | Maybe (top-10 sanity check) | 30 min |
| RKI/AKTIN Zenodo surveillance | Don't use for L1 | n/a |
| CONTENT papers | Pitch only | n/a |
| Zi Versorgungsatlas / KBV | Use now for comorbidities only | n/a |
| SESAM / EVaS / Barmer / AOK | Don't use (nothing accessible found) | n/a |
| Transition Project / NIVEL | Pitch only (aggregates in papers; data restricted) | n/a |
| Destatis 23131 | Use now for hospital dx mix, not L1 complaint | as in 03 |

### Not verified
Exact 2020-2022 NAMCS office PUF availability; contents of BEACH RFE tables; whether the CONTENT top-RFE snippet is from the full adult cohort; ICPC-2/ICD-10 map licence; GENESIS download terms; contents of the Zenodo TSV; the NCVHS Transition Project slide numbers; Corrigan 2015 figures.

## Sources

- NHAMCS 2022 readme: https://ftp.cdc.gov/pub/health_statistics/nchs/dataset_documentation/NHAMCS/readme2022.txt
- NHAMCS 2022 ED documentation: https://ftp.cdc.gov/pub/HEALTH_STATISTICS/NCHS/Dataset_Documentation/NHAMCS/doc22-ed-508.pdf
- NHAMCS 2022 ED web tables: https://cdc.gov/nchs/data/nhamcs/web_tables/2022-nhamcs-ed-web-tables.pdf
- NHAMCS documentation hub: https://cdc.gov/nchs/nhamcs/documentation
- NAMCS 2019 PUF: https://ftp.cdc.gov/pub/Health_Statistics/NCHS/Datasets/NAMCS/namcs2019.zip ; doc: https://ftp.cdc.gov/pub/Health_statistics/NCHs/Dataset_Documentation/NAMCS/doc2019-508.pdf (the differently-cased URL in the search result; the plain ".../NCHS/..." casing returned 404)
- NAMCS 2023 data page: https://www.cdc.gov/nchs/namcs/documentation/about-the-data-2023.html ; HC file https://ftp.cdc.gov/pub/Health_Statistics/NCHS/Dataset_Documentation/NAMCS/2023/namcshc2023_r.rds
- NAMCS 2019 visits by age report: https://stacks.cdc.gov/view/cdc/125462/cdc_125462_DS1.pdf
- surveytable NAMCS vignette: https://cran.ma.imperial.ac.uk/web/packages/surveytable/vignettes/Example-National-Ambulatory-Medical-Care-Survey-NAMCS-tables.html
- AKTIN Jahresbericht 2024: https://www.netzwerk-universitaetsmedizin.de/media/20_projekte/aktin/ueber_uns/AKTIN_Jahresbericht_2024_deutsch_2025-05-06_web_neu.pdf
- RKI Notaufnahmesurveillance Zenodo: https://zenodo.org/records/13208681
- CONTENT, Laux et al. 2008: https://pmc.ncbi.nlm.nih.gov/articles/PMC2244601
- CONTENT Gesundheitswesen 2007: https://www.thieme-connect.com/products/ejournals/pdf/10.1055/s-2007-976517.pdf
- BEACH 2015-16: https://ses.library.usyd.edu.au/handle/2123/15514 ; decade 2006-16: https://ses.library.usyd.edu.au/handle/2123/15482 ; programme: https://sydney.edu.au/medicine/fmrc/beach/
- NIVEL Primary Care Database: https://nivel.nl/en/our-databases-and-panels/nivel-primary-care-database
- Soler et al. 2012 (Malta repository): https://www.um.edu.mt/library/oar/handle/123456789/45803
- Corrigan et al. 2015: https://link.springer.com/10.1186/s12875-015-0271-4
- NCVHS ICPC slides: https://www.ncvhs.hhs.gov/wp-content/uploads/2017/06/8.8-NCVHS-June-mtg-Bobs-slides-on-International-Classification-of-Primary-Care.pdf
- Zi Versorgungsatlas: https://versorgungsatlas.de
- Destatis GENESIS 23131: https://www-genesis.destatis.de
