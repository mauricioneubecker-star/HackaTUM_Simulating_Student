"""Render sessions/<label>/transcript.jsonl (written by student-cli.mjs) as sessions/<label>/transcript.md.

Usage (from this folder): python3 render_transcripts.py
"""
import json
from pathlib import Path

HERE = Path(__file__).parent


def render(label_dir: Path) -> str:
    """Build the Markdown transcript of one session.

    Args:
        label_dir: Folder sessions/<label> holding transcript.jsonl.

    Returns:
        Markdown text: one block per student turn, order and end.
    """
    lines = [json.loads(l) for l in (label_dir / "transcript.jsonl").read_text().splitlines() if l.strip()]
    out = []
    for r in lines:
        k = r["kind"]
        if k == "start":
            out += [f"# {label_dir.name}: {r['caseId']} / {r['personaId']}", "", f"session `{r['sessionId']}`", ""]
        elif k == "open":
            out += [f"**T0 PATIENT** ({r.get('emotion')}): {r.get('patient')}", ""]
        elif k == "turn":
            out += [f"**T{r['n']} STUDENT:** {r['student']}", ""]
            if r.get("error"):
                out += [f"**T{r['n']} ERROR:** {r['error']}", ""]
            out += [f"**T{r['n']} PATIENT** ({r.get('emotion')}, engine turn {r.get('turn')}): {r.get('patient')}", ""]
            for d in r.get("diagnostics") or []:
                out += [f"> diagnostic_result on this turn stream: `{json.dumps(d)}`", ""]
        elif k == "order":
            out += [f"> ORDER {r['method']} {r.get('region') or ''}: `{json.dumps(r['response'])}`", ""]
        elif k == "end":
            out += [f"_session ended by student (HTTP {r['status']})_", ""]
    return "\n".join(out)


if __name__ == "__main__":
    for d in sorted((HERE / "sessions").iterdir()):
        if (d / "transcript.jsonl").exists():
            (d / "transcript.md").write_text(render(d))
            print("wrote", d / "transcript.md")
