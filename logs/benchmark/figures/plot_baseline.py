#!/usr/bin/env python3
"""Artifact-only plotter for the local benchmark-form-1 aggregate report."""

import argparse
import hashlib
import json
import math
from pathlib import Path

import matplotlib

matplotlib.use("Agg")
import matplotlib.pyplot as plt
from matplotlib.lines import Line2D
from matplotlib.ticker import MaxNLocator


PRIMOCK_URL = "https://github.com/babylonhealth/primock57/tree/cd2ac707ad03cb4d2531f4ec6b90c659bf4357c5"
FAREEZ_URL = "https://doi.org/10.6084/m9.figshare.16550013.v1"


def number(value):
    if isinstance(value, bool) or not isinstance(value, (int, float)):
        return None
    return value if math.isfinite(value) and value > 0 else None


def fmt(value):
    return "unavailable" if value is None else f"{value:,.1f}".removesuffix(".0")


def extract_group(group):
    source, kind = group["source"], group["evidenceKind"]
    if source in ("primock57", "fareez") and kind == "human":
        label = "PriMock57 · human SP" if source == "primock57" else "Fareez · human SP (edited transcripts)"
        color = "#24628a"
    elif source == "vip" and kind == "fake":
        label = f"VIP {group['personaId']} · fake/template"
        color = "#ad6a24"
    else:
        raise ValueError(f"Unsupported source/provenance for this baseline: {source}/{kind}")
    counts = {key: group[key] for key in ("transcripts", "patientTurns", "patientWords")}
    if any(isinstance(v, bool) or not isinstance(v, int) or v <= 0 for v in counts.values()):
        raise ValueError("Group counts must be positive integers")
    metric = group["metrics"]["answerWords"]
    median, p90 = number(metric.get("median")), number(metric.get("p90"))
    n = metric["n"]
    if isinstance(n, bool) or not isinstance(n, int) or n < 0 or n > counts["patientTurns"]:
        raise ValueError("Invalid answerWords sample count")
    if n == 0:
        median, p90 = None, None
    if median is not None and p90 is not None and median > p90:
        raise ValueError("Median exceeds p90")
    return {
        "source": source, "evidenceKind": kind, "personaId": group.get("personaId"),
        "caseId": group.get("caseId"), "label": label, "color": color, **counts,
        "answerWords": {"n": n, "median": median, "p90": p90},
    }


def render(report_path, output):
    raw = report_path.read_bytes()
    report = json.loads(raw)
    if report["v"] != "benchmark-form-1":
        raise ValueError("Expected benchmark-form-1 report")
    digest = hashlib.sha256(raw).hexdigest()
    groups = [extract_group(group) for group in report["groups"]]
    order = {"primock57": 0, "fareez": 1, "vip": 2}
    groups.sort(key=lambda group: (order[group["source"]], group["personaId"] or ""))
    if not groups:
        raise ValueError("No groups in report")
    available = [v for g in groups for v in (g["answerWords"]["median"], g["answerWords"]["p90"]) if v is not None]
    if not available:
        raise ValueError("No positive, available answer-length measures")
    has_fareez = any(group["source"] == "fareez" for group in groups)
    limitations = [
        "Unmatched settings, cases and question mixes; pooled turn summaries are descriptive, not a controlled comparison.",
        "Fake/template fixtures test benchmark plumbing. They provide no live-model realism, medical-consistency or latency evidence.",
        "Segmentation differs: PriMock57 merges adjacent same-speaker utterances and omits annotated unintelligible speech; VIP uses committed replies.",
        "No timing, leak or volunteering results are shown. Missing measures are never converted to zero.",
    ]
    if has_fareez:
        limitations.append("Fareez consists of edited transcripts; recorded fillers/disfluencies are not directly comparable with PriMock57.")
        limitations.append("Fareez includes only the strict D:/P: accepted subset; ambiguous role-labelled transcripts are excluded without repair.")
    sources = [{"source": "primock57", "credit": "Papadopoulos Korfiatis et al. (2022), Babylon Health", "licence": "CC BY 4.0", "url": PRIMOCK_URL}]
    if has_fareez:
        sources.append({"source": "fareez", "credit": "Fareez et al. (2022)", "licence": "CC0", "url": FAREEZ_URL})
    summary = {
        "v": "benchmark-answer-length-figure-1", "inputReportVersion": report["v"],
        "inputReportGeneratedAt": report["generatedAt"], "inputReportSha256": digest,
        "unit": "words per nonempty patient turn", "aggregation": "pooled patient turns within each source/persona group",
        "quantiles": "Linear interpolation at (n-1)*q; median q=0.5, p90 q=0.9. p90 is a percentile, not a confidence interval.",
        "groups": [{k: v for k, v in group.items() if k != "color"} for group in groups],
        "limitations": limitations, "sources": sources,
    }
    plt.rcParams.update({"font.family": "DejaVu Sans", "font.size": 11, "svg.fonttype": "none", "axes.unicode_minus": False})
    fig = plt.figure(figsize=(13.8, 8.6), facecolor="white")
    ax = fig.add_axes([0.405, 0.335, 0.535, 0.40])
    ys = list(range(len(groups)))[::-1]
    xmax = max(available) * 1.17
    ax.set_xlim(0, xmax)
    ax.set_ylim(-0.6, len(groups) - 0.4)
    ax.set_yticks([])
    ax.set_xlabel("Words per patient turn", labelpad=11, color="#25313b")
    ax.xaxis.set_major_locator(MaxNLocator(nbins=6, integer=True))
    ax.set_axisbelow(True)
    ax.grid(axis="x", color="#e4e8eb", linewidth=0.8)
    for spine in ("top", "right", "left"):
        ax.spines[spine].set_visible(False)
    ax.spines["bottom"].set_color("#9ba7af")
    ax.tick_params(axis="x", colors="#465560", length=3)
    for y, group in zip(ys, groups):
        if group["evidenceKind"] == "fake":
            ax.axhspan(y - 0.43, y + 0.43, color="#fbf4eb", zorder=0)
        m = group["answerWords"]
        ax.text(-0.075, y + 0.10, group["label"], transform=ax.get_yaxis_transform(), ha="right", va="center", fontsize=11.3, weight="bold", color="#25313b")
        session_word = "sessions" if group["source"] == "vip" else "transcripts"
        counts = f"{group['transcripts']:,} {session_word} · {group['patientTurns']:,} patient turns"
        ax.text(-0.075, y - 0.17, counts, transform=ax.get_yaxis_transform(), ha="right", va="center", fontsize=10, color="#5c6871")
        if m["median"] is not None and m["p90"] is not None:
            ax.plot([m["median"], m["p90"]], [y, y], color=group["color"], alpha=0.4, linewidth=2, zorder=2)
        for key, marker, offset in (("median", "o", 0.20), ("p90", "D", -0.22)):
            value = m[key]
            if value is not None:
                ax.scatter([value], [y], marker=marker, s=76, color=group["color"] if key == "median" else "white", edgecolor=group["color"], linewidth=1.6, zorder=3)
                ax.text(value, y + offset, fmt(value), ha="center", va="center", fontsize=11, color=group["color"], weight="bold")
        if m["median"] is None and m["p90"] is None:
            ax.text(xmax * 0.03, y, "Unavailable", va="center", color="#6e7378")
    fig.text(0.06, 0.91, "Patient answer length: a descriptive baseline", fontsize=22, weight="bold", color="#182b3a")
    fig.text(0.06, 0.865, "Human standardized patients and VIP fake/template fixtures", fontsize=13.5, color="#425463")
    fig.text(0.06, 0.827, "Unmatched settings and cases · fixture plumbing only · no live-model quality claim", fontsize=11, color="#7d532c")
    handles = [Line2D([], [], marker="o", color="#475866", linestyle="None", markersize=7, label="Median"), Line2D([], [], marker="D", color="#475866", markerfacecolor="white", linestyle="None", markersize=7, label="90th percentile")]
    fig.legend(handles=handles, loc="upper right", bbox_to_anchor=(0.95, 0.803), ncol=2, frameon=False, fontsize=10.5)
    fig.text(0.06, 0.246, "Reading the figure", fontsize=10.5, weight="bold", color="#25313b")
    note = "Each point summarizes pooled nonempty patient turns; p90 is not a confidence interval. Counts differ across sources.\nPriMock57 merges adjacent same-speaker utterances and omits unintelligible spans; VIP uses committed replies."
    if has_fareez:
        note += "\nFareez transcripts are edited; recorded fillers/disfluencies are not directly comparable across human sources."
    note += "\nThese summaries do not measure realism, medical consistency, leaks, volunteering, or live-model latency."
    fig.text(0.06, 0.221, note, fontsize=9.3, linespacing=1.55, va="top", color="#53616c")
    credit = "PriMock57: Papadopoulos Korfiatis et al. (2022), Babylon Health · CC BY 4.0 · normalized; unintelligible spans omitted"
    credit += "\nSource: github.com/babylonhealth/primock57 (pin cd2ac707) · License: creativecommons.org/licenses/by/4.0/"
    if has_fareez:
        credit += "\nFareez et al. (2022) · CC0 · doi:10.6084/m9.figshare.16550013.v1"
    fig.text(0.06, 0.087, credit, fontsize=8.2, linespacing=1.5, va="top", color="#66747e")
    fig.text(0.94, 0.022, f"Report {report['generatedAt']} · SHA-256 {digest[:12]}", ha="right", fontsize=8.2, color="#66747e")
    output.mkdir(parents=True, exist_ok=True)
    fig.savefig(output / "answer-length.png", dpi=220, facecolor="white")
    fig.savefig(output / "answer-length.svg", facecolor="white", metadata={"Date": report["generatedAt"], "Description": "Unmatched descriptive patient-turn summaries; VIP fake/template fixtures are not live-model evidence."})
    plt.close(fig)
    (output / "summary.json").write_text(json.dumps(summary, indent=2, ensure_ascii=False) + "\n")
    rows = ["| Group | Transcripts / sessions | Patient turns | Patient words | Median words | p90 words |", "|---|---:|---:|---:|---:|---:|"]
    for group in groups:
        m = group["answerWords"]
        rows.append(f"| {group['label']} | {group['transcripts']:,} | {group['patientTurns']:,} | {group['patientWords']:,} | {fmt(m['median'])} | {fmt(m['p90'])} |")
    source_md = "\n".join(f"- [{s['source']}]({s['url']}): {s['credit']}; {s['licence']}." for s in sources)
    limitation_md = "\n".join(f"- {line}" for line in limitations)
    readme = f"""# Patient answer-length baseline

![Patient answer length: descriptive human SP and fake/template fixture summaries](answer-length.png)

Snapshot from the offline aggregate benchmark report generated **{report['generatedAt']}** (UTC).
The chart compares descriptive distributions of human standardized-patient (SP) transcripts with explicitly
**fake/template VIP fixtures**. It is not a live-model evaluation or a medical-consistency result.

{chr(10).join(rows)}

All values come from `metrics.answerWords` in the same `benchmark-form-1` report. Words use English
`Intl.Segmenter`; each source/persona pools nonempty patient turns, including unprompted openings.
Median and p90 interpolate at `(n-1)*q`. p90 is a percentile, not a confidence interval. The graph does not
show sampling uncertainty or weight transcripts equally; longer transcripts contribute more turns.

{limitation_md}

The figures are static exports from installed matplotlib {matplotlib.__version__}; no application dependency,
Python service, or paid call is involved. `summary.json` contains only the plotted aggregate values, counts,
method notes and source credits. No transcript excerpts, speech data or local source-file paths are included.

## Provenance and regeneration

Input report SHA-256: `{digest}`.

The artifact-only generator is preserved locally at the ignored path `logs/benchmark/figures/plot_baseline.py`.
Given that generator and a regenerated local report, run from the repository root:

```bash
python3 logs/benchmark/figures/plot_baseline.py \\
  --report logs/benchmark/report.json \\
  --output-dir docs/build/benchmark-baseline
```

The generator reads the aggregate JSON only; it neither reads transcripts nor downloads data. It accepts
human PriMock57/Fareez groups and fake VIP groups, preserves missing values, and rejects unsupported
provenance. Its input report and plotting script remain local artifacts under ignored `logs/`.
For a fresh checkout, preserve those local artifacts or recreate the static figure from `summary.json`.

## Attribution

{source_md}

Licence links: [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/),
[CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/).

PriMock57 transformations: normalize whitespace, retain words inside uncertain spans, omit annotated
unintelligible speech, and join chronologically adjacent same-speaker utterances before measuring.
"""
    (output / "README.md").write_text(readme)
    print(json.dumps({"output": str(output), "groups": len(groups), "inputReportSha256": digest}))


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--report", type=Path, required=True)
    parser.add_argument("--output-dir", type=Path, required=True)
    arguments = parser.parse_args()
    render(arguments.report, arguments.output_dir)
