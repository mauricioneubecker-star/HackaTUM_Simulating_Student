# Case generation: original plan, how it works today, future directions

Status 2026-11-29 (demo 10:00). Sources: `coordination/DECISIONS.md` (decision ids below), `docs/vip-design/` (requirements C-3, C-4, C-14a, S-10, S-11; ideas-backlog §4.5; research 03, 07, 08, 09, 10, 12, 13), `spikes/case-factory/README.md`, issues #125, #128, #149, #150, #163, #178, #186, #204, #206, #207, #208, #212. Medical content of generated cases is `review: unreviewed` (AI review only, D-CM67; not clinician-reviewed).

## 1. Original plan (built vs deferred)

**Vision** (requirements C-3 / C-4 / C-14a / S-10 / S-11; ideas-backlog §4.5; research 03, 09, 12, 13): statistically representative synthetic patients.

    presenting complaint ~ visit-reason statistics per care setting (GP / ED / hospital)
      -> disease module (guideline-based, cited)       x   persona ~ Nemotron-Personas-Germany (Zensus-grounded)
         weights p(disease | age, sex), SES multiplier         + OCEAN sampled by us (HF release has no Big Five, research 12)
      -> LLM drafts the non-medical story + binding -> separate LLM audit + code lints -> case file
      -> batch distribution audit (chi-square vs target, demographic swap test, S-11)

Design of the factory: #125 (registry, explain, guardrails B1-B8); spike #128, merged to main as a spike (D-CM59 (2)); runtime use through the case lab behind `CASE_FACTORY=1` (D-MN5, D-CM54).

| Part | State | Reference |
|---|---|---|
| Disease modules with cited guideline excerpts, hard/warn/weight constraints | Built: 4 modules (`angina-stable`, `pneumonia-cap`, `t2dm-newonset`, `migraine-noaura`). Angina is hand-written from a guideline; the other three are derived from the authored cases (no new medical claims, `unreviewed`) | `spikes/case-factory/registry/diseases/`, #186, #204 |
| Persona from a dataset row (demographics never LLM-chosen, B8) | Built, but on a **6-row hand-picked excerpt** (the six authored personas), not a census sample | `cases/sources/nemotron-personas-germany.rows.json`, `scripts/nemotron-match.py`, CONTRACTS §1 0.3.1 (#101), #146 |
| Seeded OCEAN, behaviour derived from OCEAN (`behaviour-map@2`), names drawn in code | Built | #147, #163, D-CM74, research 10 |
| Lie decided by code from OCEAN and behaviour, LLM writes only the wording | Built (`lie-rule@2`) | #148, D-CM55, D-CM74 |
| LLM enrichment (non-medical biography), binding draft, separate audit, B-lints, replay cache | Built | `spikes/case-factory/src/{persona,binding,audit,writer.ts,llm.ts}` |
| Pre-flight "explain" (why a person/disease combination is or is not possible) | Built | `spikes/case-factory/src/constraints/explain.ts` |
| Case lab, merged into the case picker | Built | D-CM87, D-CM91, #142, #208 |
| Keep-person disease swap (authored persona + another disease) | Built | D-CM93, D-CM99, #208 |
| **Statistical persona sampling** (encounter-mix complaint statistics, importance weights p(disease given age, sex), SES multiplier, batch distribution audits) | **Deferred** | D-CM59 (1), research 13 #53, #125 P2.3; S-10, S-11 stay open |
| Seeded ~200-row Nemotron excerpt incl. migration background | Open | #178 |
| Disease drafter (LLM writes a module from a guideline) | Written, not wired into the CLI; modules are hand-written | `src/disease/draft.ts`, spike README "Open items" |
| Provenance / AI-review tag on the lab card | Deferred post-hackathon (data exists: `provenance` marker, CONTRACTS §1 0.3.6) | D-CM90, #150 |
| Generated case played through a text smoke test, structured objectives for generated cases | Open | spike README "Open items" |

## 2. How it works today

Both paths end in the same pipeline stages `constraints -> binding -> audit -> B-lints -> write` and the same replay cache (`spikes/case-factory/cache/<key>.json`, key = sha256 of prompt version, model, messages, schema, params, seed; committed). Replay is free and byte-identical; a miss is an error unless live is on. Code: `spikes/case-factory/src/pipeline.ts`, `stages-real.ts`; server: `apps/server/src/caseFactory.ts`.

### Dataset-row path

    disease module + Nemotron row (0-5) + seed
      -> constraints / explain on the raw row (age, sex, timeline, household; no LLM; hard failure stops here, free)
      -> persona: seeded OCEAN -> behaviour, name from code, LLM enrichment (biography; B7 purity lint + 2 repairs)
      -> constraints again on the enriched persona (job tenure, children, household claims from the row)
      -> binding (LLM: opener, mood, ICE, wording, gates; lie yes/no by code; numbers never from the LLM)
      -> audit (separate call, max 2 repair rounds) -> constraints again
      -> assemble (module facts + author-written assembly: labs, exam, ECG, imaging) -> validateCase + B-lints
      -> write cases/generated/gen-<disease>-r<row>-s<seed>.case.json + .lock.json -> replay cache

CLI for this path: `npm run case -- explain|generate --disease <slug> --row <n> --seed <n>` (`--live --max-usd` for paid runs).

### Keep-person path (#208, D-CM93)

    authored persona (e.g. Frank from angina-stable-001) + another disease
      -> eligibility pre-flight (module hard age/sex band AND the authored case's age band; warn-band swaps refused;
         [since D-CM102 / 43b3757: the module's hard band only; the authored example band is a sampling weight;
          keep-person audits use the age-scope rule case-audit@5]
         ineligible diseases disabled in the dropdown with the reason, no paid call)
      -> persona stage = authoredDraft (deterministic, verbatim, no LLM; stand-in row from authoredRow())
      -> binding (LLM) -> audit (LLM)    [the only two paid calls]
      -> B-lints (B7 exempts only the verbatim authored biography/rules; LLM text is still linted)
      -> write gen-keep-<disease>-<base case>-<persona>-s<seed>.* -> replay cache

Code: `spikes/case-factory/src/persona/authored.ts` (`authoredRow`, `authoredCaseId`), `stages-real.ts` (`authoredDraft`, `opts.authored`), server routes `GET /api/case-factory/person-options`, `POST /api/case-factory/generate-for-person` (CONTRACTS §4 0.2.31). The six pre-generated swaps of D-CM99 (Frank to t2dm, Linda to pneumonia, Margaret / Walter / Tom to angina, Sabine to migraine) landed only partly at first; the fixes were the authored age band as a hard pre-flight constraint and the B7 exemption (#208 comments, 690c6fa, 447d4a2). Which swaps are cached in `cases/generated/` is the source of truth, not this list.

### Live vs replay (D-CM97)

`CASE_FACTORY=1` turns the routes on (D-MN8: start scripts set it). Cached combinations replay for free. Uncached combinations generate live only with `CASE_FACTORY_LIVE=1` (in the shared settings since D-CM97; D-CM100 made it hold on every start path); otherwise the picker shows "(not prepared yet)". Caps: `CASE_FACTORY_MAX_USD` for the whole server process (default 1.0, per-case cap inside), optional `CASE_FACTORY_MAX_USD_TOTAL` across processes. Spend is logged in `logs/usage` and summed into `coordination/BUDGET.md` after the demo (D-MN1).

### The picker UI (`apps/web/src/components/PersonBuilder.tsx`, D-CM91)

- One strip under the case tiles, built from the chosen person (tutor view; D-MN8 turns the tutor view on in the start scripts).
- Disease dropdown, current disease = default = the authored preset. Option suffixes: "(current)", "(not eligible)" (disabled, reason listed below the dropdown), "(not prepared yet)" (uncached and live off), "(live, paid)" (uncached, live on).
- "Generate" (free replay) or "Generate (live, paid)", then "Start". The person stays the same (name, background, personality, voice); only the disease changes.
- "Adjust character" opens the personality designer locked to that person (variants of an authored or generated case, `variant-bases` / `variant` routes).
- Authored cases are the presets (angina, pneumonia, t2dm, migraine). The hand-written showcase case is `migraine-noaura-001` (Nina; D-CM88, D-CM99): no dataset row is eligible for migraine, so it comes from authoring, and it lists no test indications (D-CM85).

## 3. Costs and limits

- **Cost:** about $0.012-0.03 per generated case (binding + audit on gpt-5.4-mini; D-CM97 says ~$0.012-0.02 live; regenerates in the spike README: $0.028 for 2 cases, $0.041 for 3). Persona enrichment on the dataset path adds about $0.002 per call and is cached. A rejected row stops before the paid enrichment. Tests never call the API.
- **Age bands:** the module and authored-case age bands are narrow (they were copied from the authored example cases) and are being widened per D-CM102 (work in progress on branch `t-cm-ages`); until it lands, plausible swaps can be refused as "not eligible". *(Landed, kept: 43b3757 uses the module's hard band: angina 18+, pneumonia 60+ (from the authored smoking / COPD timeline), migraine women 25-55 (50-55 warn), t2dm from 30; D-CM104: missing keep-person swaps are no longer pre-generated and generate live on first click.)*
- **Dataset path:** only 6 rows; migraine accepts one row, and that row was blocked by the household bug #206 (enrichment claimed "no partner at home" for a couple household; fixed: household claims now come from the row in code, `householdClaims`; `persona-enrich@4` also gives the household to the LLM as a fact, selectable, paid regenerate needed). More rows: #178 (open). The dropdown hides or disables diseases with no eligible row and no cached combo (D-CM88).
- **B7 authored exemption:** the purity lint (no medical words in the biography/rules) does not apply to the verbatim authored persona text, only to LLM-written text.
- **Generated cases are not in `list()`** by design (`apps/server/src/caseFactory.ts` plays them through the `play` route; test `caseFactory.test.ts`); the engine does not load `cases/generated/` as normal cases.
- **Provenance UI deferred** (D-CM90): the card keeps the plain "unreviewed" chip; the `provenance` marker is in the case file.
- **Medical plausibility is not guaranteed:** the auditor is the same model family as the drafter; some swaps look medically odd (#208 coordination comments on Sabine to migraine at 54). AI review only (D-CM67), stated as such in the demo.
- **Config:** one VIP_MODE preset table and other start-path cleanup are post-hackathon (#212, D-CM100).

## 4. Future directions (not commitments)

### 4.1 Statistical sampling, provenance, config (already parked)

- Statistical persona and case sampling per section 1: complaint statistics (research 09), p(disease given age, sex), SES multiplier, batch distribution audit and bias check (S-10, S-11, research 07). Deferred by D-CM59. Needs a real sample of the dataset first (#178).
- Provenance / AI-review tag on the lab card (D-CM90).
- Config cleanup (#212, D-CM100).
- Disease drafter wired into the CLI, a text-engine smoke test, an auditor from another model family, calibration target per case (D-CM84, #197).

### 4.2 Radiology images and diagnostic sourcing

**State today.** Images are a hand-picked bank of real, licensed files: `cases/images/` + `cases/images/CREDITS.md` + `packages/engine/src/diagnostics/imageBank.ts`; a case points to one by `medical.diagnostics.imaging[].imageBankId` (CONTRACTS §1 0.3.3-0.3.4; validator R10-R12). Rules (D-LM4, D-LM6, D-LM7, D-CM53): real images only, PD / CC0 / CC BY / CC BY-SA, at most 400 kB, EXIF stripped, AI review (D-CM67), a film showing one sex only goes to a persona of that sex. CC BY-SA files are shown with a credit line before the credits page exists (D-LM5); the full "Image credits" page is open (#187). Orders are deterministic lookups, nothing is generated live (D-CM45); order indications `must` / `plausible` feed the planned score card (#132, #196, D-CM85). Related: #133 (closed), #134, #135.
Gaps: the ECG is a placeholder `"record": "PTB-XL:TBD"` with a hand-written report in all four authored cases (never displayed; `MvpEcg` in `packages/shared/src/case.ts`); labs are rule-set numbers shown without any abnormal marker; generated cases reuse the assembly's author-written labs, ECG and imaging, not per-case findings.

**Ideas**
- ECG: pick real PTB-XL records (PhysioNet; verify the licence per record set) per disease module, render a waveform, derive the report from the record's labels.
- Chest X-ray: NIH ChestX-ray14 (no restrictions with attribution per mirrors; labels NLP-mined, about 90%, disputed, so each image needs a check), RSNA Pneumonia Detection (attribution; Kaggle terms narrower), Wikimedia Commons (per-file licence; what the bank uses today). Credentialed or restricted, avoid: MIMIC-CXR, VinDr-CXR, CheXpert, PadChest. Non-commercial or unclear: Radiopaedia (CC BY-NC-SA), MedPix, Open-i. Details and caveats: `docs/vip-design/research/08-imaging.md` (several licences there are marked unverified; re-check before use).
- Pairing rule from research 08: pick the image first, derive structured findings and report text from its labels (sidecar `dx_label`, `findings[]`), never generate a report and then search for an image; CI check that the image label equals the case diagnosis.
- Per disease module: declare a list of acceptable images / ECG records and let the factory choose by persona sex and age (as D-LM7 already does for sex).
- Generated findings per case (labs consistent with the disease and the persona, via rules, never LLM numbers; D-CM55 style split) as a separate, reviewed layer.
- Licence and attribution: one machine-readable credits table (title, author, source, licence link, changes) generating the credits page (#187); keep a per-file licence check in CI.
- AI-generated images: research 08 advises against (cannot be proven to match the findings); revisit only as "verified generation later".

**Open questions**
- Which sources are licence-clean for redistribution in the repo and in the pitch (NIH mirrors vs the official page; PTB-XL record set)?
- Do the Avelios mentors have a licensed teaching image set (research 08 open question)?
- Who reviews image / finding / disease pairings, now that the team has no clinician (D-CM67)? A medical review of each pairing is needed before `reviewed` is set.
- How to handle a normal baseline image for a case whose disease has an abnormal finding, so the image does not give the diagnosis away?
- Should labs get abnormal markers, or stay unmarked so the student reads the reference range (current rule)?

`npm run case -- verify [<lock>...]` (free, replay only, #221): replays each committed case from its lock and compares output hash, input hashes and cache keys; exit 1 on a difference. Vitest runs it over all `cases/generated/*.lock.json`.
