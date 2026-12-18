"""Builds the JSON the game screen renders, straight from the durable task DB."""
import json
import re
import socket
import time

from ..agents import AGENTS, agent_for

ACTIVE = ("queued", "running", "paused", "awaiting_approval", "needs_review")


def worker_running(port=8766):
    """The worker holds this port while it runs (see ops.single_instance)."""
    with socket.socket() as s:
        try:
            s.bind(("127.0.0.1", port))
        except OSError:
            return True
    return False


def say(msg):
    """A log line in words a person would use."""
    if msg.startswith("coding with "):
        return "writing code with " + msg.split("/")[-1]
    if m := re.match(r"round (\d+): test command exit (\d+)", msg):
        return "tests passed" if m[2] == "0" else f"tests failed (try {m[1]}), fixing"
    if " failed (exit" in msg:
        return msg.split(" failed")[0].split("/")[-1] + " did not work, trying the next model"
    if msg.startswith("deferred"):
        return "no model is available, will try again later (check your keys)"
    if msg.startswith("attempt failed"):
        return "hit a problem" + (", will retry" if msg.endswith("queued") else " and gave up")
    return {"task created": "got it, waiting my turn", "claimed": "starting now", "completed": "done!",
            "approval requested": "I need your OK before I continue"}.get(msg, msg)


def task_detail(conn, task_id):
    r = conn.execute("SELECT * FROM tasks WHERE id=?", (task_id,)).fetchone()
    if not r:
        return None
    result = json.loads(r["result"]) if r["result"] else {}
    if not isinstance(result, dict):
        result = {"summary": str(result)}
    text = result.get("summary") or "\n".join(f"{k}: {v}" for k, v in result.items())
    log = conn.execute("SELECT ts,msg FROM events WHERE task_id=? ORDER BY id DESC LIMIT 15", (task_id,))
    return {"id": r["id"], "title": r["title"], "status": r["status"], "result": text[:4000],
            "error": (r["last_error"] or "")[:600] if r["status"] != "done" else "",
            "log": [{"ts": e["ts"], "msg": say(e["msg"])} for e in log]}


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
    for t in tasks:
        last = conn.execute("SELECT msg FROM events WHERE task_id=? ORDER BY id DESC LIMIT 1", (t["id"],)).fetchone()
        t["step"] = say(last["msg"]) if last else ""
    by_id = {t["id"]: t for t in tasks}

    ev = []
    for e in conn.execute(
            "SELECT e.ts, e.level, e.msg, e.task_id, t.kind, t.payload FROM events e "
            "LEFT JOIN tasks t ON t.id=e.task_id ORDER BY e.id DESC LIMIT 60"):
        ag = by_id[e["task_id"]]["agent"] if e["task_id"] in by_id else (
            agent_for(e["kind"], {}) if e["kind"] else "ceo")
        if e["msg"].startswith("recovery:"):
            ag = "recovery"
        ev.append({"ts": e["ts"], "level": e["level"], "msg": e["msg"], "say": say(e["msg"]), "agent": ag, "task_id": e["task_id"]})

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
                state, text, tid = st, label + (group[0]["step"] if st == "working" else group[0]["title"]), group[0]["id"]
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
             "spend_usd": 0.0, "worker": worker_running()}
    return {"now": now, "agents": agents, "approvals": approvals, "stats": stats,
            "tasks": tasks[:60], "events": ev[:25]}
