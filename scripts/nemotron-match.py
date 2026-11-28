#!/usr/bin/env python3
"""Find Nemotron-Personas-Germany rows that fit the 6 demo personas (issue #101).

Usage: python3 -I scripts/nemotron-match.py [--top N] SHARD.parquet [SHARD2.parquet ...]
    --export   print the picked rows (PICKS) as JSON (-> cases/sources/nemotron-personas-germany.rows.json)
    --values   only print the observed value set of each demographic column (no matching)

The shards come from https://huggingface.co/datasets/nvidia/Nemotron-Personas-Germany (CC BY 4.0). They are
untrusted data: keep them in an empty directory outside the repo, never commit them. Needs `pyarrow` and `pandas`.

Hard filter: same sex and age within +-2 years. Soft score: marital status, household type, employment status,
job position, industry and an occupation regex per persona, taken from the persona biography in `cases/*.case.json`.
Prints the top candidates per persona; the pick is then a human judgement (see `cases/sources/`).
"""
import re
import sys

import pandas as pd
import pyarrow.parquet as pq

DEMOGRAPHIC_COLUMNS = [
    "sex", "age", "marital_status", "migration_background", "household_type", "housing_tenure", "education_level",
    "employment_status", "job_position", "industry", "occupation", "kreis", "bundesland", "country",
]

# Hand-written targets from the biographies. `occ` is a regex on `occupation` (German); weights are fixed below.
TARGETS = {
    "angina-stable-001/P-downplayer": dict(  # Frank Miller, 58 m, truck dispatcher, married 30 years, grown daughter
        sex="Männlich", age=58, marital_status="Verheiratet", employment_status="Erwerbstätig",
        job_position="Angestellte/Arbeiter/-innen", industry="Verkehr und Lagerei", occ=r"Disponent|Speditions|Logistik"),
    "angina-stable-001/P-worrier": dict(  # Linda Hoffmann, 61 f, primary-school secretary, widowed, lives alone
        sex="Weiblich", age=61, marital_status="Verwitwet", household_type="Einpersonenhaushalte (Singlehaushalte)",
        employment_status="Erwerbstätig", job_position="Angestellte/Arbeiter/-innen", industry="Erziehung und Unterricht",
        occ=r"Sekretär|Büro|Verwaltung"),
    "pneumonia-cap-001/P-chatty": dict(  # Margaret Klein, 71 f, retired primary-school teacher, married
        sex="Weiblich", age=71, marital_status="Verheiratet", household_type="Paare ohne Kind(er)",
        employment_status="Ruhestand", occ=r"Lehr|Grundschul"),
    "pneumonia-cap-001/P-withdrawn": dict(  # Walter Klein, 74 m, retired railway engineer, married
        sex="Männlich", age=74, marital_status="Verheiratet", household_type="Paare ohne Kind(er)",
        employment_status="Ruhestand", occ=r"Eisenbahn|Bahn|Lokführ|Ingenieur|Fahrdienst"),
    "t2dm-newonset-001/P-impatient": dict(  # Tom Berger, 52 m, runs a restaurant with his brother, divorced
        sex="Männlich", age=52, marital_status="Geschieden", employment_status="Erwerbstätig",
        job_position="Selbstständige mit Beschäftigten", industry="Gastgewerbe", occ=r"Gastronom|Gastwirt|Restaurant|Koch"),
    "t2dm-newonset-001/P-distrustful": dict(  # Sabine Wolf, 54 f, restaurant manager, lives with her partner
        sex="Weiblich", age=54, household_type="Paare ohne Kind(er)", employment_status="Erwerbstätig",
        job_position="Angestellte/Arbeiter/-innen", industry="Gastgewerbe", occ=r"Restaurant|Gastronom|Gaststätten|Gastgewerbe"),
}
# The row picked per persona (judgement after reading the candidates; see cases/sources/ and issue #101).
PICKS = {
    "angina-stable-001/P-downplayer": "55ef73fa-4cb0-4982-9827-46b4d317761e",
    "angina-stable-001/P-worrier": "604c3588-eb78-4f07-874a-77d58b3dd22f",
    "pneumonia-cap-001/P-chatty": "295756ad-9f8a-40cb-9e57-24c19dda2ecd",
    "pneumonia-cap-001/P-withdrawn": "bb8c5e71-8c35-4d51-a181-0d7974283a1a",
    "t2dm-newonset-001/P-impatient": "fd5895f4-8c8a-497b-9eae-d13a089f0901",
    "t2dm-newonset-001/P-distrustful": "3834d470-2cc5-4dea-b2c8-118dd53e46fc",
}
SOFT = ["marital_status", "household_type", "employment_status", "job_position", "industry"]


def score(row: pd.Series, t: dict) -> int:
    """Score how well one dataset row fits a persona target.

    Args:
        row: one dataset row (demographic columns).
        t: target dict from `TARGETS`.

    Returns:
        Sum of 2 per matching soft column, 4 for a matching occupation regex, minus the age distance.
    """
    s = sum(2 for k in SOFT if k in t and row[k] == t[k])
    if re.search(t["occ"], str(row["occupation"]), re.I):
        s += 4
    return s - abs(int(row["age"]) - t["age"])


def candidates(df: pd.DataFrame, t: dict, top: int) -> pd.DataFrame:
    """Hard-filter by sex and age +-2, then rank by `score`.

    Args:
        df: dataset rows.
        t: target dict.
        top: number of rows to return.

    Returns:
        The `top` best rows with a `score` column.
    """
    sub = df[(df.sex == t["sex"]) & (df.age.between(t["age"] - 2, t["age"] + 2))].copy()
    sub["score"] = sub.apply(lambda r: score(r, t), axis=1)
    return sub.sort_values("score", ascending=False).head(top)


def main(argv: list[str]) -> None:
    """Entry point: load the shards, print value sets or the candidates per persona.

    Args:
        argv: command-line arguments after the program name.
    """
    top, values_only, export, paths = 5, False, False, []
    it = iter(argv)
    for a in it:
        if a == "--top":
            top = int(next(it))
        elif a == "--export":
            export = True
        elif a == "--values":
            values_only = True
        else:
            paths.append(a)
    if not paths:
        sys.exit(__doc__)
    df = pd.concat([pq.read_table(p, columns=["uuid", *DEMOGRAPHIC_COLUMNS]).to_pandas() for p in paths])
    if export:
        import json
        rows = []
        for key, uid in PICKS.items():
            r = df[df.uuid == uid].iloc[0]
            rows.append({"persona": key, "uuid": uid, **{c: (int(r[c]) if c == "age" else r[c]) for c in DEMOGRAPHIC_COLUMNS}})
        print(json.dumps({
            "dataset": "nvidia/Nemotron-Personas-Germany", "url": "https://huggingface.co/datasets/nvidia/Nemotron-Personas-Germany",
            "licence": "CC BY 4.0", "attribution": "Contains demographic columns of 6 rows of Nemotron-Personas-Germany, "
            "(c) NVIDIA Corporation, licensed CC BY 4.0 (https://creativecommons.org/licenses/by/4.0/). Only these columns and uuid, unchanged.",
            "generatedBy": "scripts/nemotron-match.py --export", "rows": rows}, ensure_ascii=False, indent=2))
        return
    print(f"{len(df)} rows from {len(paths)} shard(s)")
    if values_only:
        for c in DEMOGRAPHIC_COLUMNS:
            if c in ("occupation", "kreis"):
                print(f"## {c}: {df[c].nunique()} distinct values")
            elif c == "age":
                print(f"## age: {df.age.min()}..{df.age.max()}")
            else:
                print(f"## {c}: {sorted(df[c].unique())}")
        return
    pd.set_option("display.width", 250, "display.max_colwidth", 60, "display.max_columns", 30)
    for key, t in TARGETS.items():
        print(f"\n=== {key} (target: {t})")
        print(candidates(df, t, top)[["uuid", "score", "age", "marital_status", "household_type", "employment_status",
                                      "job_position", "industry", "occupation", "education_level", "kreis"]].to_string(index=False))


if __name__ == "__main__":
    main(sys.argv[1:])
