"""Durable task queue: leases, retries with backoff, pause/resume/cancel, priorities."""
import json
import time
import uuid

from .db import log_event, tx

TERMINAL = {"done", "failed", "cancelled"}


class TaskInterrupted(Exception):
    """Raised inside a running handler when the task was paused/cancelled or the lease was lost."""


class Deferred(Exception):
    """Nothing is wrong with the task; try again later without using up an attempt."""
    def __init__(self, seconds, reason):
        super().__init__(reason)
        self.seconds = seconds


def defer(conn, tid, worker, seconds, reason):
    with tx(conn):
        cur = conn.execute(
            "UPDATE tasks SET status='queued', run_after=?, last_error=?, attempts=MAX(attempts-1,0), "
            "lease_owner=NULL, lease_expires=NULL, updated_at=? WHERE id=? AND lease_owner=? "
            "AND status='running'", (_now() + seconds, reason, _now(), tid, worker))
        if cur.rowcount:
            log_event(conn, tid, "info", f"deferred {int(seconds)}s: {reason}")


def _now():
    return time.time()


def _row(r):
    if r is None:
        return None
    d = dict(r)
    d["payload"] = json.loads(d["payload"] or "{}")
    d["result"] = json.loads(d["result"]) if d["result"] else None
    return d


def create_task(conn, kind, title, payload=None, priority=5, max_attempts=3,
                source="cli", dedupe_key=None):
    """Create a task. A repeated dedupe_key (e.g. a Gmail message id) returns the existing id."""
    with tx(conn):
        if dedupe_key:
            ex = conn.execute("SELECT id FROM tasks WHERE dedupe_key=?", (dedupe_key,)).fetchone()
            if ex:
                return ex["id"]
        tid = time.strftime("T%Y%m%d-") + uuid.uuid4().hex[:6]
        t = _now()
        conn.execute(
            "INSERT INTO tasks(id,kind,title,payload,priority,max_attempts,source,dedupe_key,"
            "created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?)",
            (tid, kind, title, json.dumps(payload or {}), priority, max_attempts, source,
             dedupe_key, t, t))
        log_event(conn, tid, "info", "task created", {"kind": kind, "source": source})
    return tid


def get_task(conn, tid):
    return _row(conn.execute("SELECT * FROM tasks WHERE id=?", (tid,)).fetchone())


def list_tasks(conn, status=None):
    q, a = "SELECT * FROM tasks", ()
    if status:
        q, a = q + " WHERE status=?", (status,)
    return [_row(r) for r in conn.execute(q + " ORDER BY priority, created_at", a)]


def claim_next(conn, worker, lease_s=60):
    """Atomically claim the highest-priority runnable task (lower number = higher priority)."""
    with tx(conn):
        t = _now()
        r = conn.execute(
            "SELECT id FROM tasks WHERE status='queued' AND run_after<=? "
            "ORDER BY priority, created_at LIMIT 1", (t,)).fetchone()
        if not r:
            return None
        conn.execute(
            "UPDATE tasks SET status='running', lease_owner=?, lease_expires=?, "
            "attempts=attempts+1, updated_at=? WHERE id=?", (worker, t + lease_s, t, r["id"]))
        log_event(conn, r["id"], "info", "claimed", {"worker": worker})
    return get_task(conn, r["id"])


def heartbeat(conn, tid, worker, lease_s=60):
    """Extend the lease. Raises TaskInterrupted if the task is no longer ours and running."""
    t = _now()
    cur = conn.execute(
        "UPDATE tasks SET lease_expires=?, updated_at=? WHERE id=? AND lease_owner=? "
        "AND status='running'", (t + lease_s, t, tid, worker))
    if cur.rowcount == 0:
        raise TaskInterrupted(tid)


def complete(conn, tid, worker, result=None):
    with tx(conn):
        cur = conn.execute(
            "UPDATE tasks SET status='done', result=?, lease_owner=NULL, lease_expires=NULL, "
            "updated_at=? WHERE id=? AND lease_owner=? AND status='running'",
            (json.dumps(result), _now(), tid, worker))
        if cur.rowcount:
            log_event(conn, tid, "info", "completed")


def fail(conn, tid, worker, error):
    """Retry with exponential backoff until max_attempts, then mark failed."""
    with tx(conn):
        r = conn.execute("SELECT attempts,max_attempts FROM tasks WHERE id=? AND lease_owner=? "
                         "AND status='running'", (tid, worker)).fetchone()
        if not r:
            return None
        t = _now()
        if r["attempts"] >= r["max_attempts"]:
            status, run_after = "failed", 0
        else:
            status, run_after = "queued", t + min(300, 5 * 2 ** r["attempts"])
        conn.execute(
            "UPDATE tasks SET status=?, run_after=?, last_error=?, lease_owner=NULL, "
            "lease_expires=NULL, updated_at=? WHERE id=?", (status, run_after, error[:2000], t, tid))
        log_event(conn, tid, "error", f"attempt failed -> {status}", {"error": error[:500]})
    return status


def set_status(conn, tid, status, note=None, only_from=None):
    with tx(conn):
        q, a = "UPDATE tasks SET status=?, lease_owner=NULL, lease_expires=NULL, updated_at=? " \
               "WHERE id=?", [status, _now(), tid]
        if only_from:
            q += " AND status IN (%s)" % ",".join("?" * len(only_from))
            a += list(only_from)
        cur = conn.execute(q, a)
        if cur.rowcount:
            log_event(conn, tid, "info", f"status -> {status}", {"note": note})
        return bool(cur.rowcount)


def pause(conn, tid):
    t = get_task(conn, tid)
    if not t or t["status"] not in ("queued", "running", "awaiting_approval"):
        return False
    ok = set_status(conn, tid, "paused", only_from=("queued", "running", "awaiting_approval"))
    if ok and t["status"] == "running":  # an interrupted attempt should not burn a retry
        conn.execute("UPDATE tasks SET attempts=MAX(attempts-1,0) WHERE id=?", (tid,))
    return ok


def resume(conn, tid):
    ok = set_status(conn, tid, "queued", only_from=("paused", "needs_review"))
    if ok:
        conn.execute("UPDATE tasks SET run_after=0 WHERE id=?", (tid,))
    return ok


def cancel(conn, tid):
    return set_status(conn, tid, "cancelled",
                      only_from=("queued", "running", "paused", "awaiting_approval", "needs_review"))


def set_priority(conn, tid, priority):
    conn.execute("UPDATE tasks SET priority=?, updated_at=? WHERE id=?", (priority, _now(), tid))
