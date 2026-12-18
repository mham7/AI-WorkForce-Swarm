import os
import time
import traceback

from . import effects, tasks
from .db import log_event


class TaskContext:
    def __init__(self, conn, task, worker, lease_s):
        self.conn, self.task, self.worker, self.lease_s = conn, task, worker, lease_s

    def checkpoint(self, step, data=None):
        """Persist progress. Also extends the lease and detects pause/cancel."""
        import json
        tasks.heartbeat(self.conn, self.task["id"], self.worker, self.lease_s)
        self.conn.execute("INSERT OR REPLACE INTO checkpoints(task_id,step,data,ts) VALUES(?,?,?,?)",
                          (self.task["id"], step, json.dumps(data), time.time()))

    def get_checkpoint(self, step, default=None):
        import json
        r = self.conn.execute("SELECT data FROM checkpoints WHERE task_id=? AND step=?",
                              (self.task["id"], step)).fetchone()
        return json.loads(r["data"]) if r else default

    def log(self, msg, level="info", **data):
        log_event(self.conn, self.task["id"], level, msg, data or None)

    def effect(self, key, kind, fn, verify=None, idempotent=False, payload=None):
        tasks.heartbeat(self.conn, self.task["id"], self.worker, self.lease_s)
        return effects.run_effect(self.conn, self.task["id"], key, kind, fn,
                                  verify=verify, idempotent=idempotent, payload=payload)


def process_one(conn, handlers, worker, lease_s=60):
    t = tasks.claim_next(conn, worker, lease_s)
    if not t:
        return None
    tid = t["id"]
    handler = handlers.get(t["kind"])
    try:
        if handler is None:
            raise RuntimeError(f"no handler for kind '{t['kind']}'")
        result = handler(TaskContext(conn, t, worker, lease_s))
        tasks.complete(conn, tid, worker, result)
    except tasks.Deferred as e:
        tasks.defer(conn, tid, worker, e.seconds, str(e))
    except tasks.TaskInterrupted:
        log_event(conn, tid, "info", "handler stopped (paused/cancelled/lease lost)")
    except effects.AwaitingApproval as e:
        tasks.set_status(conn, tid, "awaiting_approval", note=e.key, only_from=("running",))
    except effects.EffectRejected as e:
        tasks.set_status(conn, tid, "cancelled", note=f"approval rejected: {e}", only_from=("running",))
    except effects.NeedsReview as e:
        tasks.set_status(conn, tid, "needs_review", note=str(e), only_from=("running",))
    except Exception as e:  # noqa: BLE001 - worker must survive handler bugs
        tasks.fail(conn, tid, worker, f"{type(e).__name__}: {e}\n{traceback.format_exc(limit=3)}")
    return tid


def run_worker(conn, handlers, once=False, poll_s=2.0, lease_s=60):
    worker = f"worker-{os.getpid()}"
    while True:
        did = process_one(conn, handlers, worker, lease_s)
        if did is None:
            if once:
                return
            time.sleep(poll_s)
