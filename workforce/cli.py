import argparse
import json
import os
import sys

from . import effects, tasks
from .db import connect
from .handlers import HANDLERS
from .recovery import recover
from .worker import run_worker


def load_env(path=".env"):
    """Read KEY=VALUE lines; variables already set in the shell win."""
    if not os.path.isfile(path):
        return
    with open(path, encoding="utf-8-sig") as f:
        for line in f:
            k, sep, v = line.strip().partition("=")
            if sep and not k.startswith("#") and v.strip():
                os.environ.setdefault(k.strip(), v.strip().strip('"'))


def read_payload(text):
    """JSON text, or @file.json (PowerShell mangles quotes in inline JSON)."""
    if text.startswith("@"):
        with open(text[1:], encoding="utf-8-sig") as f:
            return json.load(f)
    return json.loads(text)


def main(argv=None):
    load_env()
    ap = argparse.ArgumentParser(prog="workforce")
    ap.add_argument("--db", default=os.environ.get("WORKFORCE_DB", "./data/workforce.db"))
    sub = ap.add_subparsers(dest="cmd", required=True)
    a = sub.add_parser("add"); a.add_argument("kind"); a.add_argument("title")
    a.add_argument("--payload", default="{}"); a.add_argument("--priority", type=int, default=5)
    l = sub.add_parser("list"); l.add_argument("--status")
    for n in ("show", "pause", "resume", "cancel"):
        sub.add_parser(n).add_argument("task_id")
    p = sub.add_parser("priority"); p.add_argument("task_id"); p.add_argument("value", type=int)
    sub.add_parser("approvals")
    for n in ("approve", "reject"):
        sub.add_parser(n).add_argument("approval_id", type=int)
    r = sub.add_parser("run"); r.add_argument("--once", action="store_true")
    sub.add_parser("recover")
    for n in ("serve", "backup", "doctor"):
        sub.add_parser(n)
    args = ap.parse_args(argv)
    from . import ops  # imported late: ops needs the handlers
    if args.cmd == "doctor":
        print(ops.doctor())
        return
    lock = ops.single_instance() if args.cmd in ("serve", "run", "recover") else None
    conn = connect(args.db)

    if args.cmd == "add":
        print(tasks.create_task(conn, args.kind, args.title, read_payload(args.payload), args.priority))
    elif args.cmd == "list":
        for t in tasks.list_tasks(conn, args.status):
            print(f"{t['id']}  {t['status']:<18} p{t['priority']}  {t['kind']:<16} {t['title']}")
    elif args.cmd == "show":
        t = tasks.get_task(conn, args.task_id)
        print(json.dumps(t, indent=2))
        for e in conn.execute("SELECT ts,level,msg FROM events WHERE task_id=? ORDER BY id", (args.task_id,)):
            print(f"  [{e['level']}] {e['msg']}")
    elif args.cmd in ("pause", "resume", "cancel"):
        print("ok" if getattr(tasks, args.cmd)(conn, args.task_id) else "not applicable")
    elif args.cmd == "priority":
        tasks.set_priority(conn, args.task_id, args.value); print("ok")
    elif args.cmd == "approvals":
        for x in effects.pending_approvals(conn):
            print(f"#{x['id']} task={x['task_id']} action={x['action']} payload={x['payload']}")
    elif args.cmd in ("approve", "reject"):
        print("ok" if effects.decide(conn, args.approval_id, args.cmd == "approve") else "not found")
    elif args.cmd == "recover":
        print(recover(conn, ignore_lease=True))
    elif args.cmd == "backup":
        print(ops.backup(args.db))
    elif args.cmd == "serve":
        recover(conn, ignore_lease=True)
        ops.serve(conn, args.db)
    elif args.cmd == "run":
        acts = recover(conn, ignore_lease=True)  # single-worker startup recovery
        if acts:
            print("recovered:", acts, file=sys.stderr)
        run_worker(conn, HANDLERS, once=args.once)


if __name__ == "__main__":
    main()
