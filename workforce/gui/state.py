"""Builds the JSON the game screen renders, straight from the durable task DB."""
import json
import time

from ..agents import AGENTS, agent_for

ACTIVE = ("queued", "running", "paused", "awaiting_approval", "needs_review")


def _midnight(now):
    t = time.localtime(now)
    return time.mktime((t.tm_year, t.tm_mon, t.tm_mday, 0, 0, 0, 0, 0, -1))


def build_state(conn, now=None):
    now = now or time.time()
    midnight = _midnight(now)
    rows = conn.execute(
        "SELECT * FROM tasks WHERE status IN (%s) OR updated_at > ? ORDER BY updated_at DESC LIMIT 400"
        % ",".join("?" * len(ACTIVE)), (*ACTIVE, now - 86400)).fetchall()
    tasks = []
    for r in rows:
        try:
            payload = json.loads(r["payload"] or "{}")
        except ValueError:
            payload = {}
        tasks.append({"id": r["id"], "title": r["title"], "kind": r["kind"], "status": r["status"],
                      "priority": r["priority"], "attempts": r["attempts"], "updated": r["updated_at"],
                      "agent": agent_for(r["kind"], payload)})
    by_id = {t["id"]: t for t in tasks}

    ev = []
    for e in conn.execute(
            "SELECT e.ts, e.level, e.msg, e.task_id, t.kind, t.payload FROM events e "
            "LEFT JOIN tasks t ON t.id=e.task_id ORDER BY e.id DESC LIMIT 60"):
        ag = by_id[e["task_id"]]["agent"] if e["task_id"] in by_id else (
            agent_for(e["kind"], {}) if e["kind"] else "ceo")
        if e["msg"].startswith("recovery:"):
            ag = "recovery"
        ev.append({"ts": e["ts"], "level": e["level"], "msg": e["msg"], "agent": ag, "task_id": e["task_id"]})

    agents = []
    for a in AGENTS:
        mine = [t for t in tasks if t["agent"] == a["id"]]
        running = [t for t in mine if t["status"] == "running"]
        waiting = [t for t in mine if t["status"] == "awaiting_approval"]
        stuck = [t for t in mine if t["status"] == "needs_review" or
                 (t["status"] == "failed" and now - t["updated"] < 600)]
        queued = [t for t in mine if t["status"] == "queued"]
        done_today = sum(1 for t in mine if t["status"] == "done" and t["updated"] >= midnight)
        state, text, tid = "idle", "", None
        for st, group, label in (("stuck", stuck, "needs you: "), ("waiting", waiting, "awaiting OK: "),
                                 ("working", running, "")):
            if group:
                state, text, tid = st, label + group[0]["title"], group[0]["id"]
                break
        if a["id"] == "recovery":
            rec = [e for e in ev if e["msg"].startswith("recovery:") and now - e["ts"] < 90]
            if rec and state == "idle":
                state, text, tid = "working", rec[0]["msg"][10:].strip(), rec[0]["task_id"]
        agents.append({**a, "state": state, "text": text, "task_id": tid, "queued": len(queued),
                       "done_today": done_today,
                       "recent": [{"ts": e["ts"], "msg": e["msg"], "level": e["level"]}
                                  for e in ev if e["agent"] == a["id"]][:5]})

    approvals = []
    for p in conn.execute("SELECT * FROM approvals WHERE status='pending' ORDER BY id"):
        t = by_id.get(p["task_id"])
        approvals.append({"id": p["id"], "task_id": p["task_id"], "action": p["action"],
                          "payload": (p["payload"] or "")[:300], "title": t["title"] if t else "",
                          "agent": t["agent"] if t else "ceo"})
    stats = {"done_today": sum(a["done_today"] for a in agents),
             "running": sum(1 for t in tasks if t["status"] == "running"),
             "waiting": len(approvals),
             "stuck": sum(1 for a in agents if a["state"] == "stuck"),
             "queued": sum(1 for t in tasks if t["status"] == "queued"),
             "spend_usd": 0.0}
    return {"now": now, "agents": agents, "approvals": approvals, "stats": stats,
            "tasks": [t for t in tasks if t["status"] in ACTIVE][:60], "events": ev[:25]}
