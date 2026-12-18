"""Small JSON-over-HTTP helper for the public data sources."""
import json
import urllib.parse
import urllib.request

AGENT = "personal-workforce/1.0"


def get_json(url, data=None, timeout=60):
    body = urllib.parse.urlencode(data).encode() if data else None
    req = urllib.request.Request(url, body, {"User-Agent": AGENT, "Accept": "application/json"})
    with urllib.request.urlopen(req, timeout=timeout) as r:
        return json.loads(r.read())


def report_dir():
    import os
    from pathlib import Path
    d = Path(os.environ.get("WORKFORCE_REPORTS", "./data/reports"))
    d.mkdir(parents=True, exist_ok=True)
    return d


def save_report(task_id, text):
    path = report_dir() / f"{task_id}.md"
    path.write_text(text, encoding="utf-8")
    return str(path)
