"""outreach.send and report.status.

outreach.send payload: {"to": "...", "subject": "...", "body": "..."}; always needs approval.
"""
import os
import re
import time

from .. import brain, mail, tasks


def outreach_send(ctx):
    p = ctx.task["payload"]
    to = p["to"].strip()
    if not re.fullmatch(r"[^@\s,;<>]+@[^@\s,;<>]+\.[^@\s,;<>]+", to):
        raise ValueError("`to` must be exactly one email address")
    if not mail.credentials():
        raise RuntimeError("Gmail is not set up (WORKFORCE_MAIL, WORKFORCE_MAIL_APP_PASSWORD)")

    def send():
        sent = ctx.conn.execute(
            "SELECT COUNT(*) FROM effects WHERE kind='email.send_external' AND status='done' AND ts>?",
            (time.time() - 86400,)).fetchone()[0]
        if sent >= int(os.environ.get("WORKFORCE_DAILY_SEND_LIMIT", "10")):
            raise tasks.Deferred(3600, "daily outreach limit reached")
        mail.send(to, p["subject"], p["body"])
        return {"sent_to": to}

    # idempotent=False: after a crash mid-send the task goes to needs_review, never re-sent blindly
    ctx.effect("send", "email.send_external", send,
               payload={"to": to, "subject": p["subject"], "body": p["body"]})
    return {"summary": f"Sent to {to}"}


def remember(ctx):
    p = ctx.task["payload"]
    brain.set_instructions(p["agent"], p["text"])
    return {"summary": "Saved. I will follow that from now on."}


def report_status(ctx):
    rows = tasks.list_tasks(ctx.conn)[-30:]
    return {"summary": "\n".join(f"{t['id']} {t['status']:<18} {t['title']}" for t in rows)}
