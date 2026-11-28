# Patient answer-length baseline

![Patient answer length: descriptive human SP and fake/template fixture summaries](answer-length.png)

Snapshot from the offline aggregate benchmark report generated **2026-11-28T13:00:22.641Z** (UTC).
The chart compares descriptive distributions of human standardized-patient (SP) transcripts with explicitly
**fake/template VIP fixtures**. It is not a live-model evaluation or a medical-consistency result.

| Group | Transcripts / sessions | Patient turns | Patient words | Median words | p90 words |
|---|---:|---:|---:|---:|---:|
| PriMock57 · human SP | 57 | 2,666 | 33,919 | 6 | 32 |
| Fareez · human SP (edited transcripts) | 228 | 10,961 | 127,088 | 6 | 30 |
| VIP P-downplayer · fake/template | 4 | 54 | 471 | 6 | 23 |
| VIP P-worrier · fake/template | 4 | 54 | 497 | 6 | 23 |

All values come from `metrics.answerWords` in the same `benchmark-form-1` report. Words use English
`Intl.Segmenter`; each source/persona pools nonempty patient turns, including unprompted openings.
Median and p90 interpolate at `(n-1)*q`. p90 is a percentile, not a confidence interval. The graph does not
show sampling uncertainty or weight transcripts equally; longer transcripts contribute more turns.

- Unmatched settings, cases and question mixes; pooled turn summaries are descriptive, not a controlled comparison.
- Fake/template fixtures test benchmark plumbing. They provide no live-model realism, medical-consistency or latency evidence.
- Segmentation differs: PriMock57 merges adjacent same-speaker utterances and omits annotated unintelligible speech; VIP uses committed replies.
- No timing, leak or volunteering results are shown. Missing measures are never converted to zero.
- Fareez consists of edited transcripts; recorded fillers/disfluencies are not directly comparable with PriMock57.
- Fareez includes only the strict D:/P: accepted subset; ambiguous role-labelled transcripts are excluded without repair.

The figures are static exports from installed matplotlib 3.10.7+dfsg1; no application dependency,
Python service, or paid call is involved. `summary.json` contains only the plotted aggregate values, counts,
method notes and source credits. No transcript excerpts, speech data or local source-file paths are included.

## Provenance and regeneration

Input report SHA-256: `e05e0ccd5a4e3b3cd8c8ec171a3c3e45f385a489b9c4fbf470aeb0c5b2eb6d43`.

The artifact-only generator is preserved locally at the ignored path `logs/benchmark/figures/plot_baseline.py`.
Given that generator and a regenerated local report, run from the repository root:

```bash
python3 logs/benchmark/figures/plot_baseline.py \
  --report logs/benchmark/report.json \
  --output-dir docs/build/benchmark-baseline
```

The generator reads the aggregate JSON only; it neither reads transcripts nor downloads data. It accepts
human PriMock57/Fareez groups and fake VIP groups, preserves missing values, and rejects unsupported
provenance. Its input report and plotting script remain local artifacts under ignored `logs/`.
For a fresh checkout, preserve those local artifacts or recreate the static figure from `summary.json`.

## Attribution

- [primock57](https://github.com/babylonhealth/primock57/tree/cd2ac707ad03cb4d2531f4ec6b90c659bf4357c5): Papadopoulos Korfiatis et al. (2022), Babylon Health; CC BY 4.0.
- [fareez](https://doi.org/10.6084/m9.figshare.16550013.v1): Fareez et al. (2022); CC0.

Licence links: [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/),
[CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/).

PriMock57 transformations: normalize whitespace, retain words inside uncertain spans, omit annotated
unintelligible speech, and join chronologically adjacent same-speaker utterances before measuring.

Raw runs (new runs from 2026-11-28, D-CM40): one folder per run in [`../benchmark-runs/`](../benchmark-runs/README.md) (meta.json, results.json, summary.md); this page stays the curated summary.
