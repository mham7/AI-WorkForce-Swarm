"""agent.prompt: free text for a bot. The local model answers it or starts the matching task."""
from .. import brain, llm, tasks
from .outreach import report_status

KINDS = {"jobs": "jobs.search", "leads": "leads.research", "build": "software.build"}
FIELDS = {"jobs": ("query",), "leads": ("category", "city"), "build": ("prompt",)}


def _text(value):
    """Small models sometimes answer with a list where words were asked for."""
    return " ".join(map(str, value)) if isinstance(value, list) else str(value)


def agent_prompt(ctx):
    p = ctx.task["payload"]
    agent = p.get("agent") or "ceo"
    ctx.checkpoint("thinking", {})
    ctx.log("thinking about what you asked")
    try:
        d = brain.decide(p["text"], agent)
    except llm.LLMError as e:
        raise tasks.Deferred(300, f"the local model did not answer: {e}")
    act = d["action"]
    if act == "status":
        return report_status(ctx)
    if act == "answer":
        return {"summary": str(d["reply"])}
    payload = {k: _text(d[k]) for k in FIELDS[act] if d.get(k)}
    if act == "jobs":  # every board is remote already, so these words only narrow the search wrongly
        payload = {"query": " ".join(w for w in payload.get("query", "").split()
                                     if w.lower() not in ("remote", "job", "jobs"))}
        payload = {k: v for k, v in payload.items() if v}
    title = f"{act}: " + " ".join(payload.values() or ["from your profile"])
    tid = tasks.create_task(ctx.conn, KINDS[act], title[:120], payload, source=ctx.task["source"],
                            dedupe_key="child-" + ctx.task["id"])
    if ctx.task["source"] == "email":  # the result should reach whoever asked
        ctx.conn.execute("INSERT OR IGNORE INTO mail_tasks SELECT ?, sender FROM mail_tasks WHERE task_id=?",
                         (tid, ctx.task["id"]))
    return {"summary": f"On it. I started: {title}", "started": tid}
