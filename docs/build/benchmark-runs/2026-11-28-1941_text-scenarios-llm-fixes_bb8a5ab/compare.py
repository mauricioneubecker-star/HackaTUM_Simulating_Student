"""Deterministic counts of the 1941 run vs the 1851 run (#123). Run from the repo root:
python3 docs/build/benchmark-runs/2026-11-28-1941_text-scenarios-llm-fixes_bb8a5ab/compare.py
Prints the numbers used in summary.md (no LLM, no network)."""
import collections
import glob
import json
import os

B = "docs/build/benchmark-runs/"
RUNS = {
    "1851": (B + "2026-11-28-1851_text-scenarios-llm-brain-ctx_5abc6d9/results/", "logs/usage/2026-11-28/scenario-acc8ac7b.jsonl"),
    "1941": (B + "2026-11-28-1941_text-scenarios-llm-fixes_bb8a5ab/results/", "logs/usage/2026-11-28/scenario-9bceb324.jsonl"),
}
EVENTS = ["unexpected_ref", "leak_suspect", "ref_unknown", "deflection_dropped", "deflection_redundant", "brain_fallback", "brain_lenient", "release_blocked", "stt_dropped"]


def load(d):
    """Return {file: [turn lines]} (session lines dropped)."""
    out = {}
    for f in sorted(glob.glob(d + "*.jsonl")):
        out[os.path.basename(f)] = [x for x in map(json.loads, open(f)) if "kind" not in x]
    return out


for name, (d, usage) in RUNS.items():
    runs = load(d)
    lines = [l for v in runs.values() for l in v]
    print("=====", name, "turns", len(lines))
    ev = collections.Counter(e.split(":")[0] for l in lines for e in l.get("events", []))
    print("events", {k: ev.get(k, 0) for k in EVENTS}, "all", dict(ev))
    wh = collections.Counter(w["why"].split(":")[0] for l in lines for w in l.get("withheld", []))
    print("withheld", sum(wh.values()), dict(wh))
    parts = collections.Counter(p for l in lines for p in l.get("director", {}).get("brain", {}).get("parts", []))
    print("brain parts", dict(parts))
    for f, v in runs.items():
        ice = [i for l in v for i in l.get("iceRevealed", [])]
        print(" ", f, "rapport max", max(l["rapport"] for l in v), "ice", ice,
              "irritated-affect turns", sum(1 for l in v if l["affect"]["label"] == "irritated"),
              "turn0 sentences", v[0]["patientHeard"].count(". ") + 1)
        if "P-downplayer" in f:
            st = [(l["turn"], r["toStage"]) for l in v for r in l["released"] if r["id"] == "F-alcohol"]
            st += [(l["turn"], r["stage"] + "(revealed)") for l in v for r in l["revealed"] if r["id"] == "F-alcohol" and not any(x["id"] == "F-alcohol" for x in l["released"])]
            print("    F-alcohol stages", st)
        if "runbook-frank" in f:
            for l in v:
                if "fever or cough" in l["student"].lower():
                    print("    row13 turn", l["turn"], "released", [r["id"] for r in l["released"]], "events", l["events"], "|", l["patientHeard"])
    u = {"speaker": [0, 0], "brain": [0, 0]}
    for x in map(json.loads, open(usage)):
        if x["kind"] in u:
            u[x["kind"]][0] += x["inputTokens"]
            u[x["kind"]][1] += x.get("cachedTokens", 0)
    print("cache", {k: {"in": a, "cached": c, "pct": round(100 * c / a, 1) if a else 0} for k, (a, c) in u.items()})
