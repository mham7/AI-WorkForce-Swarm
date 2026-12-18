"""Exactly-once-ish external side effects with crash safety and approval gates.

Protocol: record INTENT (committed) -> perform action -> record DONE.
If the process dies between the last two, the effect is in an unknown state. On retry we
  * return the stored result if DONE,
  * re-run only if the effect is idempotent, or `verify()` proves it did not / did happen,
  * otherwise raise NeedsReview rather than risk a duplicate email/application.
"""
import json
import time

from .db import log_event, tx

# Actions that always need the owner's explicit approval before they run.
APPROVAL_REQUIRED = {"email.send_external", "job.apply", "deploy.public", "spend", "data.delete",
                     "code.run_external"}


class AwaitingApproval(Exception):
    def __init__(self, key):
        super().__init__(f"awaiting approval: {key}")
        self.key = key


class EffectRejected(Exception):
    pass


class NeedsReview(Exception):
    pass


def _approval_gate(conn, task_id, key, kind, payload):
    created = False
    with tx(conn):
        a = conn.execute("SELECT status FROM approvals WHERE task_id=? AND key=?",
                         (task_id, key)).fetchone()
        if a is None:
            conn.execute("INSERT INTO approvals(task_id,key,action,payload,ts) VALUES(?,?,?,?,?)",
                         (task_id, key, kind, json.dumps(payload), time.time()))
            log_event(conn, task_id, "info", "approval requested", {"key": key, "action": kind})
            created = True
    # raise only AFTER the transaction commits, otherwise the request would roll back
    if created:
        raise AwaitingApproval(key)
    if a["status"] == "rejected":
        raise EffectRejected(key)
    if a["status"] != "approved":
        raise AwaitingApproval(key)


def run_effect(conn, task_id, key, kind, fn, verify=None, idempotent=False, payload=None):
    row = conn.execute("SELECT * FROM effects WHERE task_id=? AND key=?", (task_id, key)).fetchone()
    if row and row["status"] == "done":
        return json.loads(row["result"]) if row["result"] else None
    if kind in APPROVAL_REQUIRED:
        _approval_gate(conn, task_id, key, kind, payload)
    if row and row["status"] == "intent":
        if verify is not None:
            found = verify()
            if found is not None:
                _mark_done(conn, task_id, key, found)
                log_event(conn, task_id, "info", "effect verified as already done", {"key": key})
                return found
        elif not idempotent:
            raise NeedsReview(f"effect '{key}' may have happened before the crash; cannot verify")
    with tx(conn):
        conn.execute(
            "INSERT OR REPLACE INTO effects(key,task_id,kind,status,verifiable,payload,ts) "
            "VALUES(?,?,?,?,?,?,?)",
            (key, task_id, kind, "intent", int(verify is not None or idempotent),
             json.dumps(payload), time.time()))
    result = fn()  # if this raises, the row stays 'intent' (outcome unknown) - the safe default
    _mark_done(conn, task_id, key, result)
    return result


def _mark_done(conn, task_id, key, result):
    conn.execute("UPDATE effects SET status='done', result=?, ts=? WHERE task_id=? AND key=?",
                 (json.dumps(result), time.time(), task_id, key))


def decide(conn, approval_id, approved):
    """Owner decision. Approving re-queues the waiting task."""
    with tx(conn):
        a = conn.execute("SELECT * FROM approvals WHERE id=? AND status='pending'",
                         (approval_id,)).fetchone()
        if not a:
            return False
        conn.execute("UPDATE approvals SET status=?, decided_ts=? WHERE id=?",
                     ("approved" if approved else "rejected", time.time(), approval_id))
        conn.execute("UPDATE tasks SET status='queued', run_after=0, updated_at=? "
                     "WHERE id=? AND status='awaiting_approval'", (time.time(), a["task_id"]))
        log_event(conn, a["task_id"], "info", "approval " + ("granted" if approved else "rejected"),
                  {"key": a["key"]})
    return True


def pending_approvals(conn):
    return [dict(r) for r in conn.execute("SELECT * FROM approvals WHERE status='pending'")]
