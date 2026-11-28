# T-CM8 — Conversation analysis benchmark (Stage 2)

> Self-contained brief. **Stage 2: start only after M4 is green** (README §5). Read first: `CLAUDE.md`,
> [`docs/build/README.md`](README.md), `coordination/CONTRACTS.md` §3 (turn log), [T-CM7](T-CM7-consistency-check.md)
> (shares the eval folder and metric helpers), `docs/vip-design/research/12-nemotron-and-dataset-licences.md`
> (dataset licences) and `docs/vip-design/research/01-simulated-patients-prior-art.md` (R13 recordings/transcripts,
> R15 evaluation methods). Branch: `t-cm8-benchmark` · Issue: [#7](https://github.com/mauricioneubecker-star/HackaTUM_Simulating_Student/issues/7) (`T-CM8`) · Area: `eval`.

## 1. Goal

Compare how **human simulated patients** answer in real recorded interviews with how **VIP** answers, using the
same metric code on both, and turn the result into one pitch chart ("VIP vs. human SP") plus a report. This is our
answer to "evaluation based only on user surveys" (CLAUDE.md §3).

## 2. Ownership

| Owns | Must not touch |
|---|---|
| `packages/engine/src/eval/benchmark/` (download scripts, normalisers, metrics, report, chart) | `packages/engine/src/eval/*` outside `benchmark/` (T-CM7) — shared helpers: propose, then T-CM7 adds them |
| `packages/engine/test/eval/benchmark/` | all other engine folders (T-CM2, T-CM3), `apps/*`, `cases/*.json` |
| `data/` (downloads, **gitignored**; never commit data) | `packages/shared/src` (additive only, D-CM9) |
| script `"benchmark"` in `packages/engine/package.json` (touchpoint: announce in MESSAGES) | |

Same package as T-CM7 (`@vip/engine`, folder `src/eval/`) for the reason given there: no new workspace, no lockfile churn.

## 3. Sources (licences checked in research 12)

| Priority | Dataset | Licence | Content | Get it |
|---|---|---|---|---|
| 1 | **PriMock57** (Babylon Health) | CC BY 4.0 | 57 mock GP consultations, 7 clinicians, actors from case cards; audio (Git LFS) + transcripts + notes | https://github.com/babylonhealth/primock57 |
| 2 | **Fareez et al. 2022** | CC0 (cite anyway) | OSCE-style respiratory history-taking interviews (paper: 272, count not verified), MP3 + text, Data.zip ~1 GB | Figshare 10.6084/m9.figshare.16550013.v1 (API: https://api.figshare.com/v2/articles/16550013) |
| optional | **ACI-Bench** | CC BY 4.0 | 207 encounters, actors as patients; some ASR speaker-tag errors | https://github.com/wyim/aci-bench |
| — | MTS-Dialog | CC BY 4.0 | short role-played dialogues for notes — only for note-style checks, not interview style | https://github.com/abachaa/MTS-Dialog |
| skip | French OSCE set | CC BY 4.0 but access-restricted | — | not for this weekend |

- **Download scripts only** (`npm run benchmark -w @vip/engine -- download primock57|fareez|aci`), into `data/<dataset>/`
  (`data/` is already in `.gitignore`). No dataset content in git, no excerpts in the
  pitch without attribution.
- **Attribution** (CC BY): write `data/ATTRIBUTION.md` from the script and list PriMock57, Fareez et al., ACI-Bench on the
  pitch's attribution slide (research 12, point 7).

## 4. Normalised transcript format

Both sides are converted into one format; the metric code only sees this.

```ts
/** One speaker turn of a doctor–patient interview, human or VIP. */
interface BenchTurn {
  role: "clinician" | "patient";
  text: string;            // clean text (no markup, no speaker tags)
  startMs?: number;        // when timestamps exist (PriMock57 audio alignment, VIP voice logs)
  endMs?: number;
}
/** One interview. */
interface BenchTranscript {
  source: "primock57" | "fareez" | "aci-bench" | "vip";
  id: string;              // dataset file id or VIP sessionId
  caseId?: string;         // VIP case / dataset case card if known
  personaId?: string;      // VIP persona
  licence: string;         // e.g. "CC BY 4.0"
  turns: BenchTurn[];
}
```

Proposal: add these as an **additive** type in `packages/shared/src/benchmark.ts` (exported from `@vip/shared`; patch
note in CONTRACTS §3, `→ CM`, D-CM9) once T-CM7 or a second consumer needs them; until then keep them local.

- **VIP side:** `TurnLogLine` JSONL (§3: `student` → clinician turn, `patientHeard` → patient turn, `latency` for
  timing) or scenario-runner output (T-CM3, Stage 2).
- **Human side:** one small normaliser per dataset (speaker-tag mapping, strip annotations/timestamps into fields).

## 5. Metrics (patient turns; identical code for human and VIP)

| Metric | Definition (first version) |
|---|---|
| Answer length | words and sentences per patient turn (`Intl.Segmenter`); distribution, median, p90 |
| Volunteering (leak proxy) | share of patient answers that add information not asked for: answer mentions a topic (T-CM2 lexicon) that the preceding clinician turn did not; VIP side can be cross-checked with `released` |
| Jargon rate | medical terms per 100 patient words (same list as T-CM7) |
| Question → answer pattern | clinician question type (open / closed, via T-CM2's act rules) × patient answer length / yes-no answers |
| Turn-taking | where timestamps exist: response gap, overlap/interruptions, turn duration |
| Disfluency | fillers ("um", "uh", "you know", "I mean"), repairs, per 100 words |
| Emotion / affect expression | emotion words and hedges per turn (small lexicon); VIP side also `affect.label` from the log |

Optional, paid (only `VIP_LIVE=1` **and** the human's explicit yes, cost estimated first):
- LLM realism judge per interview (rubric, temperature 0, cached);
- **blinded "which is the AI?" A/B** (research 01 R15): pairs of human and VIP excerpts on similar complaints, shown to an
  LLM judge and 2–3 humans;
- **persona distinctness** (blind judge guesses the persona from a VIP transcript) — **lives here in T-CM8**, not in T-CM7.

## 6. Output

- `logs/benchmark/report.json` + `report.md`: per source and per VIP persona, every metric with n, median, p90.
- One pitch chart "VIP vs. human SP" (e.g. answer length + volunteering + jargon, grouped bars) as SVG/PNG.

## 7. Libraries (library first)

| Need | Candidates | Status |
|---|---|---|
| Sentence / word stats | `Intl.Segmenter` (built in); `compromise` 14.x or `wink-nlp` for POS / question detection | stage 2 — check first; prefer the one T-CM2 picks |
| Topic / act detection | reuse T-CM2's `RuleAnalyzer` and lexicon | in repo |
| Dataset download | `fetch` (Node 22) + Figshare API; `git lfs` for PriMock57 audio (only if turn timing is needed) | built in / CLI |
| Zip extraction (Fareez) | check npm (e.g. `yauzl`, `adm-zip` — note open `adm-zip` advisories in `npm audit`) or the system `unzip` | stage 2 |
| Chart | check npm (e.g. `vega-lite` + `vega` server-side SVG) before hand-writing SVG | stage 2 |

Add libraries only with the lockfile workflow (README §8) and record them in `docs/reference-links.md`.

## 8. Plan (Stage 2; each checkpoint ≤ 1 h, own ✔, planning step first — README §8)

1. **Download + normalise PriMock57** (`data/` gitignored, attribution file). ✔ 57 `BenchTranscript`s, roles mapped.
2. **Metrics v1** (length, jargon, disfluency, question → answer) on hand-made fixtures, then PriMock57. ✔ unit tests per metric.
3. **VIP side** from turn logs (and scripted replays via T-CM7's runner). ✔ same report for 2 personas.
4. **Report + chart.** ✔ `report.md` + chart for the pitch; numbers posted in MESSAGES.
5. **Fareez normaliser** (+ ACI-Bench if time). ✔ second human source in the report.
6. **Optional paid judges** (after the human's yes).

## 9. Dependencies and risks

- **D-CM21:** the VIP side runs with `LLM_MODE=replay` by default (free, deterministic); `live` only behind `VIP_LIVE=1` and the human's yes. Replay numbers measure the pipeline and policy, not the live model's wording.

- Needs a stable `TurnLogLine` (§3) and T-CM7's shared helpers (jargon list, sentence counting) — agree with T-CM7 who
  owns which helper before checkpoint 2.
- Human SP transcripts differ in setting (UK GP, respiratory OSCE) from our cases — compare distributions, not single
  answers; say so on the slide.
- Some transcripts have speaker-tag errors (ACI-Bench ASR); filter turns with unknown role.
- Licence: CC BY needs attribution wherever numbers or excerpts are shown.

## 10. When done — post in `coordination/MESSAGES.md`

`YYYY-MM-DD HH:MM | <XX> → all | T-CM8 done: npm run benchmark -w @vip/engine; PriMock57 (+ Fareez) vs. VIP: median answer <a> vs <b> words, volunteering <x>% vs <y>%, jargon <j> vs <k> /100 words; chart logs/benchmark/. Known gaps: …`

## Checkpoint 1 implementation — transcript ingestion (#7)

The RM coordinator's Stage-1/2 work delegation is recorded as D-RM1; Stage-3 work stays excluded.
The `benchmark` script currently implements **ingestion only**:

```bash
npm run benchmark -w @vip/engine -- download primock57
npm run benchmark -w @vip/engine -- normalize primock57
# Optional explicit destination (both commands): --data-dir /absolute/path/to/data
```

`download` retrieves 114 paired doctor/patient TextGrids and three provenance files, then normalizes the 57
consultations. It fetches no audio or LFS content. `normalize` reads the local inputs without network access.
The source is pinned to [PriMock57 commit cd2ac707](https://github.com/babylonhealth/primock57/tree/cd2ac707ad03cb4d2531f4ec6b90c659bf4357c5);
the [licence](https://github.com/babylonhealth/primock57/blob/cd2ac707ad03cb4d2531f4ec6b90c659bf4357c5/LICENSE.md)
is CC BY 4.0. `data/ATTRIBUTION.md` preserves credits from other downloads and adds the PriMock57 credit.
All raw and normalized speech remains in gitignored `data/`; no source excerpts are test fixtures in git.

The downloader uses four concurrent requests, a 15-second response timeout, a two-minute overall timeout,
512 KiB per-file limit and 8 MiB total limit. `data/primock57/source.json` records the pin and SHA-256 hashes;
offline normalization rejects changed inputs. Derived files and counts go to `data/primock57/normalized/`.

Normalization follows the [upstream transcript description](https://github.com/babylonhealth/primock57/blob/cd2ac707ad03cb4d2531f4ec6b90c659bf4357c5/transcripts/README.md):
retain words inside `<UNSURE>` tags, omit `<UNIN/>` markers and empty speech, normalize whitespace, then join
chronologically adjacent same-speaker utterances. Cross-speaker overlap is preserved; timestamps are milliseconds.
Most files name their sole interval tier `Speaker`; the paired `_doctor` / `_patient` filename supplies that role.
An ambiguous generic tier is rejected instead of guessed.
The pinned files also contain 814 `<INAUDIBLE_SPEECH/>` markers, an observed alias absent from the upstream README.
Only that explicit alias is treated like `<UNIN/>`; surrounding speech remains. Omitted unintelligible spans are
never reconstructed, and no general tag-stripping rule is applied.
This produces conversational turns rather than counting each source utterance as an answer. Source settings and
annotation granularity still differ from VIP; later reports must describe this limitation.

Library check (2026-11-28): no TextGrid reader exists in current dependencies. npm metadata shows `textgrid` 2.2.0
(2014), `praatio` 2.3.4 (2021/2022; no types), and typed `@nianyi-wang/textgrid` 1.0.0 (2023; extra encoding dependency).
No dependency was added for this bounded text-only import. The small reader handles the full/short token formats,
doubled quotes and interval/point tiers described in the [primary Praat format documentation](https://praat.org/manual/TextGrid_file_formats.html),
and rejects malformed counts/time domains instead of repairing them. Binary TextGrid and other formats are outside scope.

Validation uses synthetic parser/normalizer/download fixtures and the actual pinned 57-pair import. Shared metrics,
VIP normalization, comparison report/chart, Fareez and optional paid judges remain later checkpoints; #7 stays open.

Observed import (2026-11-28): all 114 TextGrid files plus provenance downloaded, about 1.76 MB total. All 57
consultations normalized successfully. Before handling the observed `INAUDIBLE_SPEECH` alias, counts were 2,762
patient / 2,778 clinician turns; omitting those unintelligible spans produced **2,666 patient / 2,681 clinician
turns**, with zero remaining annotation tags. These are ingestion counts, not a VIP comparison or recovered speech.
37 synthetic tests cover parsing, exact role binding, overlap, annotations, complete pair ingestion, provenance,
HTTP/licence failures, byte limits, changed-input rejection, attribution preservation and CLI arguments.

## Checkpoints 2–3 — descriptive metrics and VIP inputs (#7)

This supersedes the ingestion-only status recorded above; the checkpoint-1 record is retained. The comparison
command runs offline over the hash-checked PriMock57 inputs and existing VIP turn logs. It constructs no model,
STT or TTS client and does not make an API call.

```bash
npm run benchmark -w @vip/engine -- compare primock57 \
  --data-dir /absolute/path/to/data \
  --vip-kind fake \
  --vip-log /absolute/path/to/session-1.jsonl \
  --vip-log /absolute/path/to/session-2.jsonl \
  --out-dir /absolute/path/to/logs/benchmark
```

Repeat `--vip-log` for each input file. A shell glob after a single flag is not the repeated-flag syntax. `compare`
resolves relative paths against npm's initiating directory (`INIT_CWD`), and defaults to repo-root `data/` and
`logs/benchmark/`. It refreshes normalized PriMock57 files from the pinned, hash-checked raw inputs, then writes
`report.json` and `report.md`. Duplicate interview/session identities and repeated input paths are rejected, so a
repeated file cannot silently increase the sample size. Invalid or decreasing VIP turn order is rejected; gaps
and logs starting after turn zero are allowed. Symlink aliases to the same log are also rejected before loading
human transcript data.

`--vip-kind fake|replay|live` is required and labels existing log evidence; it never starts a live run. JSON records
the caller declaration plus the actual engine/model/mode/pipeline labels. VIP text comes only from `patientHeard`,
with a nonempty student turn before it. Empty heard text remains absent speech, never an invented denial. An
opening with no clinician text remains a patient opening. The normalizer validates the shared `P-` persona-id
shape while allowing Unicode suffixes; it does not invent an ASCII restriction on session/case ids.

All sources pass through the same metric functions. Words use built-in English `Intl.Segmenter`; sentence and
jargon checks import T-CM7's existing helpers unchanged. The initial jargon density is **distinct jargon hits
per 100 patient words**, deduplicated within each turn by `findJargon`; it is not a term-occurrence rate. Corpus
rates use total patient words, and answer distributions retain their sample counts. Median/p90 interpolate at
`(n - 1) × q`. Disfluency/hedge counts and question-form groups are explicitly lexical heuristics, not validated
clinical acts or emotion/realism scores. The shared `RuleAnalyzer` now exists, but its contract classifies student
utterances using case/context inputs; it does not define a context-free patient-topic comparison. Applying it to
patient speech with invented context would not establish volunteering, so volunteering and leak rates remain null
with reasons. Reported negative gaps preserve real interval overlap; missing timing stays null.
The VIP log normalizer never turns `ts`, `firstAudioMs` or other latency values into a speech timeline.

Groups separate human sources and VIP case/persona/evidence kinds. Reports include denominators, input/provenance,
source credits and caveats for differing settings, question mixes, segmentation and omitted unintelligible speech.
No overall realism claim follows from these distributions. A static chart may be exported separately from the
report JSON with a standard plotting tool; no plotting dependency or hand-written chart was added to this CLI.

Observed free plumbing comparison (2026-11-28): 57 PriMock57 consultations / 2,666 patient turns / 33,919 patient
words, versus eight **fake/template** angina script sessions (four per persona). Downplayer: 54 patient turns /
471 words; worrier: 54 / 497. Answer-word median/p90: human 6 / 32, fake downplayer 6 / 23, fake worrier 6 / 23.
Distinct-jargon density: human 0.0235856 hits per 100 words, both fake groups 0. Human response-gap sample count is
2,649; both fake timing sample counts are 0 and their timing values are unavailable. These numbers exercise the
analysis pipeline; they do not show the new actor anchors working or establish live-model quality. The actual
report artifacts remain in gitignored `logs/benchmark/` with attribution.

Remaining #7 work includes the requested jargon occurrence count once a shared helper defines it, a shared-analyzer
volunteering proxy, real-engine/replay/live comparisons as authorized, a second human source (Fareez), the chart
artifact and optional paid/human judges. The current form report does not close the full issue.

## Checkpoint 5 — strict Fareez import and combined comparison (#7)

This supersedes Fareez's pending status above; that earlier checkpoint record is retained. The importer accepts
an existing local archive and makes no download or paid API call:

```bash
npm run benchmark -w @vip/engine -- normalize fareez \
  --data-dir /absolute/path/to/data --archive-path /absolute/path/to/Data.zip
npm run benchmark -w @vip/engine -- compare all \
  --data-dir /absolute/path/to/data --vip-kind fake \
  --vip-log /absolute/path/to/session-1.jsonl --out-dir /absolute/path/to/logs/benchmark
```

Without `--archive-path`, normalization expects `data/fareez/Data.zip`. `compare fareez` selects this source alone;
`compare primock57` retains its earlier behavior; `compare all` requires both local human sources. VIP provenance
and repeated `--vip-log` arguments work as above. No archive is downloaded automatically.

The importer pins Figshare article 16550013 version 1, file 30598530, to its size, MD5 and SHA-256 before listing
members with the installed system `unzip`. It reads only explicitly whitelisted text members to stdout, with
byte/time limits, and extracts no audio. UTF-8 and BOM-declared UTF-16 are supported. Only canonical line-leading
uppercase `D:` / `P:` roles (with optional horizontal whitespace before the colon) are accepted; an ambiguous
nonblank line excludes the whole file, with line-number diagnostics. Adjacent same-role speech is merged; times
and case/persona metadata are never inferred from filenames. Raw bytes, file hashes, accepted IDs and exclusions
remain under gitignored `data/fareez/`, with attribution in `data/ATTRIBUTION.md`.

The verified archive contains 272 text/audio pairs; the strict parser admits **228 transcripts** and excludes
**44**, yielding **10,961 patient / 11,087 clinician turns**. Category prefixes include CAR, DER, GAS, GEN, MSK
and RES; the loader treats them only as identifiers. This corrects the initial source table's respiratory-only
description without assigning clinical metadata from filenames.

Comparison loads only `normalized/accepted.json` IDs, checks their source-manifest membership and import counts,
verifies admitted raw-byte hashes, and compares each normalized JSON with fresh output from the strict parser.
Cache files are checked through opened descriptors before bounded reads; normalized JSON limits derive from the
expected strict output size, and raw reads enforce the source byte count and remaining corpus budget.
An edited derived file or stale unlisted transcript cannot silently enter the report. The report preserves the
archive SHA-256, source paths and CC0 citation. Fareez's manually edited grammar/punctuation and minimized
disfluencies are stated in the report: its filler rates do not measure raw spoken naturalness. Timing remains
unavailable. The full issue remains open for the outstanding metrics, chart and evidence checks described above.

### Offline baseline figure (2026-11-28)

The reviewed [answer-length baseline](benchmark-baseline/README.md) commits aggregate counts plus PNG/SVG exports,
with source credits, segmentation caveats and the input report hash. It compares the two human sources with
**fake/template fixtures only**; the graph is descriptive and is not live-model or medical-consistency evidence.
Raw transcripts, VIP turn logs, the complete report and the optional matplotlib generator remain ignored local
artifacts. Occurrence-based jargon, validated question acts/volunteering, real-engine/live evidence and optional
judges remain unresolved or deferred as recorded above; this checkpoint leaves #7 open.
