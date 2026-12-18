"""Startup recovery: decide, from durable state, what really needs to happen to unfinished work."""
import time

from .db import log_event, tx


def recover(conn, ignore_lease=False):
    """Handle tasks left 'running' by a dead worker.

    ignore_lease=True is for single-worker startup: nothing else can be running, so every
    'running' task is orphaned. Returns a list of (task_id, action).
    """
    actions = []
    with tx(conn):
        q = "SELECT id, attempts, max_attempts FROM tasks WHERE status='running'"
        if not ignore_lease:
            q += " AND lease_expires < %f" % time.time()
        for t in conn.execute(q).fetchall():
            unsafe = conn.execute(
                "SELECT key FROM effects WHERE task_id=? AND status='intent' AND verifiable=0",
                (t["id"],)).fetchall()
            if unsafe:
                new, why = "needs_review", "unverifiable external action may have run: " + \
                    ",".join(r["key"] for r in unsafe)
            elif t["attempts"] >= t["max_attempts"]:
                new, why = "failed", "crashed with no retries left"
            else:
                new, why = "queued", "resumed from last checkpoint after crash"
            conn.execute("UPDATE tasks SET status=?, lease_owner=NULL, lease_expires=NULL, "
                         "run_after=0, updated_at=? WHERE id=?", (new, time.time(), t["id"]))
            log_event(conn, t["id"], "warn", "recovery: " + why, {"new_status": new})
            actions.append((t["id"], new))
    return actions
