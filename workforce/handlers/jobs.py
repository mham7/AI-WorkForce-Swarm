"""jobs.search: remote jobs from free public APIs, filtered for Pakistan eligibility.

payload: {"query": "python backend", "limit": 15}
No model is used: matching and eligibility are plain rules you can check.
"""
import re
import urllib.parse

from .. import brain, web

OPEN_WORDS = ("worldwide", "anywhere", "global", "pakistan", "asia")
REGION_TITLE = re.compile(r"\b(latam|emea|(us|usa|uk|eu|europe)[ -]only)\b", re.I)


def eligibility(location):
    """'yes', 'no' or 'check'. A blank location is not proof of anything."""
    loc = (location or "").strip().lower()
    if not loc or loc == "remote":
        return "check"
    return "yes" if any(re.search(rf"\b{w}\b", loc) for w in OPEN_WORDS) else "no"


def remotive(query):
    url = "https://remotive.com/api/remote-jobs?limit=200&search=" + urllib.parse.quote(query)
    for j in web.get_json(url)["jobs"]:
        yield dict(title=j["title"], company=j["company_name"], url=j["url"],
                   location=j.get("candidate_required_location"), tags=" ".join(j.get("tags", [])))


def jobicy(query):
    url = "https://jobicy.com/api/v2/remote-jobs?count=50&tag=" + urllib.parse.quote(query)
    for j in web.get_json(url).get("jobs", []):
        yield dict(matched=True, title=j["jobTitle"], company=j["companyName"], url=j["url"],
                   location=j.get("jobGeo"), tags=" ".join(j.get("jobIndustry") or []))


def remoteok(query):
    url = "https://remoteok.com/api?tags=" + urllib.parse.quote(query.split()[0].lower())
    for j in web.get_json(url):
        if "position" in j:
            yield dict(matched=True, title=j["position"], company=j.get("company", ""), url=j.get("url", ""),
                       location=j.get("location"), tags=" ".join(j.get("tags") or []))


SOURCES = (remotive, jobicy, remoteok)


def rank(jobs, query):
    """Keep jobs that mention a query word and are not region-locked; best first."""
    words = [w for w in re.findall(r"[a-z0-9+#.]+", query.lower()) if len(w) > 1]
    seen, out = set(), []
    for j in jobs:
        key = (j["title"].lower(), j["company"].lower())
        where = "no" if REGION_TITLE.search(j["title"]) else eligibility(j["location"])
        score = sum(3 * bool(_has(w, j["title"])) + bool(_has(w, j["tags"])) for w in words)
        score += bool(j.get("matched"))  # the board's own search matched it
        if score and where != "no" and key not in seen:
            seen.add(key)
            matched = [w for w in words if _has(w, j["title"]) or _has(w, j["tags"])]
            out.append({**j, "eligible": where, "score": score, "matched": matched})
    return sorted(out, key=lambda j: (j["eligible"] != "yes", -j["score"]))


def _has(word, text):
    return re.search(rf"(?<![a-z0-9]){re.escape(word)}(?![a-z0-9])", (text or "").lower())


def jobs_search(ctx):
    p = ctx.task["payload"]
    words = [p["query"]] if p.get("query") else brain.skills()[:5]
    if not words:
        raise ValueError("no search words: add a '## Skills' section to profile.md")
    query, found, errors = p.get("query") or " ".join(words), [], {}
    for source in SOURCES:
        ctx.log(f"searching {source.__name__}")
        for word in words:
            ctx.checkpoint(source.__name__, {"word": word})
            try:
                found += list(source(word))
            except (OSError, ValueError, KeyError, TypeError) as e:
                errors[source.__name__] = f"{source.__name__}: {e}"
                ctx.log(f"{source.__name__} failed: {e}", "warn")
                break
    if len(errors) == len(SOURCES):
        raise RuntimeError("every job source failed: " + "; ".join(errors.values()))
    jobs = rank(found, query)[:int(p.get("limit", 15))]
    lines = [f"# Remote jobs for: {query}", "",
             "`yes` = listing says worldwide/Asia/Pakistan. `check` = location not stated; verify.", ""]
    lines += [f"- [{j['eligible']}] {j['title']} - {j['company']} ({j['location'] or 'not stated'})"
              + (f" | matches: {', '.join(j['matched'])}" if j['matched'] else "") + f"\n  {j['url']}"
              for j in jobs] or ["No matching open listings right now."]
    if errors:
        lines += ["", "Sources that failed: " + "; ".join(errors.values())]
    text = "\n".join(lines)
    return {"count": len(jobs), "report": web.save_report(ctx.task["id"], text), "summary": text}
