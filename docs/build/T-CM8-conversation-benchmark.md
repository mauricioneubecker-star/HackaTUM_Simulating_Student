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
