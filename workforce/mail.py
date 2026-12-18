"""Gmail over IMAP/SMTP with an app password: read commands from allowed senders, send reports.

Setting up: a separate Gmail account for the workforce is strongly recommended.
"""
import email
import imaplib
import os
import re
import smtplib
import time
from email.message import EmailMessage
from email.policy import default

from . import security, tasks

REPORTABLE = ("done", "failed", "needs_review", "awaiting_approval")
HELP = """Put one command in the subject:
  jobs: python backend
  leads: dentist in Lahore
  build: <what to build>      (waits for approval on the PC)
  status
Approvals can only be given on the PC (office screen or `approve <id>`)."""


def allowlist():
    raw = os.environ.get("WORKFORCE_AUTHORIZED_SENDERS") or os.environ.get("AUTHORIZED_SENDERS", "")
    return [a.strip().lower() for a in raw.split(",") if a.strip()]


def credentials():
    user = os.environ.get("WORKFORCE_MAIL", "").strip()
    pwd = os.environ.get("WORKFORCE_MAIL_APP_PASSWORD", "").replace(" ", "")
    return (user, pwd) if user and pwd else None


def verified_sender(msg, allowed):
    """The From address, only if it is allowed AND Gmail itself says DMARC passed for its domain."""
    addr = security.parse_sender(str(msg.get("From", "")))
    if not security.is_authorized(str(msg.get("From", "")), allowed) or len(msg.get_all("From", [])) != 1:
        return None
    results = msg.get_all("Authentication-Results", [])
    top = " ".join(str(results[0]).lower().split()) if results else ""  # Gmail's is on top
    domain = re.escape(addr.rsplit("@", 1)[-1])
    ok = top.startswith("mx.google.com;") and re.search(
        rf"dmarc=pass[^;]*header\.from={domain}(?![\w.-])", top)
    return addr if ok else None


def parse_command(subject):
    """(kind, payload) or None."""
    s = re.sub(r"^\s*((re|fwd?):\s*)+", "", " ".join((subject or "").split()), flags=re.I)
    name, sep, rest = s.partition(":")
    name, rest = name.strip().lower(), rest.strip()
    if name == "status" and not rest:
        return "report.status", {}
    if not sep or not rest:
        return None
    if name == "jobs":
        return "jobs.search", {"query": rest}
    if name == "leads":
        m = re.fullmatch(r"(.+?)\s+in\s+(.+)", rest, re.I)
        return ("leads.research", {"category": m[1], "city": m[2]}) if m else None
    if name == "build":
        return "software.build", {"prompt": rest}  # never a test_cmd from email: that is a shell
    return None


def ingest(conn, raw, allowed, reply):
    """Turn one raw message into a task. Returns the task id, or None if ignored."""
    msg = email.message_from_bytes(raw, policy=default)
    sender = verified_sender(msg, allowed)
    if not sender:
        return None  # silent: never reply to strangers
    cmd = parse_command(str(msg.get("Subject", "")))
    if not cmd:
        reply(sender, "Workforce: command not understood", HELP)
        return None
    mid = str(msg.get("Message-ID", "")).strip()
    if not mid:
        return None
    tid = tasks.create_task(conn, cmd[0], str(msg.get("Subject", ""))[:120], cmd[1],
                            source="email", dedupe_key=mid)
    conn.execute("CREATE TABLE IF NOT EXISTS mail_tasks(task_id TEXT PRIMARY KEY, sender TEXT)")
    conn.execute("INSERT OR IGNORE INTO mail_tasks VALUES(?,?)", (tid, sender))
    return tid


def send(to, subject, body):
    user, pwd = credentials()
    m = EmailMessage()
    m["From"], m["To"], m["Subject"] = user, to, " ".join(subject.split())[:200]
    m.set_content(body)
    with smtplib.SMTP_SSL("smtp.gmail.com", 465, timeout=60) as s:
        s.login(user, pwd)
        s.send_message(m)


def fetch_commands(conn, reply=send):
    user, pwd = credentials()
    allowed = allowlist()
    if not allowed:
        return []
    made = []
    box = imaplib.IMAP4_SSL("imap.gmail.com", timeout=60)
    try:
        box.login(user, pwd)
        box.select("INBOX")
        for sender in allowed:  # only download mail claiming to be from allowed senders
            _, data = box.search(None, "UNSEEN", "FROM", f'"{sender}"')
            for num in data[0].split():
                _, parts = box.fetch(num, "(BODY.PEEK[])")
                tid = ingest(conn, parts[0][1], allowed, reply)
                box.store(num, "+FLAGS", "\\Seen")
                if tid:
                    made.append(tid)
    finally:
        box.logout()
    return made


def report_text(conn, t):
    if t["status"] == "done":
        r = t["result"] or {}
        return r.get("summary") or f"Finished.\n{r}"
    if t["status"] == "awaiting_approval":
        ids = [str(r["id"]) for r in conn.execute(
            "SELECT id FROM approvals WHERE task_id=? AND status='pending'", (t["id"],))]
        return f"Waiting for your approval on the PC: python -m workforce.cli approve {' '.join(ids)}"
    return f"Status: {t['status']}. See `show {t['id']}` on the PC."


def send_reports(conn, reply=send):
    """One mail per (task, status), only to the allowed sender who asked."""
    conn.execute("CREATE TABLE IF NOT EXISTS mail_tasks(task_id TEXT PRIMARY KEY, sender TEXT)")
    conn.execute("CREATE TABLE IF NOT EXISTS notified(task_id TEXT, status TEXT, ts REAL, "
                 "PRIMARY KEY(task_id,status))")
    for row in conn.execute("SELECT * FROM mail_tasks").fetchall():
        t = tasks.get_task(conn, row["task_id"])
        if not t or t["status"] not in REPORTABLE or row["sender"] not in allowlist():
            continue
        cur = conn.execute("INSERT OR IGNORE INTO notified VALUES(?,?,?)",
                           (t["id"], t["status"], time.time()))
        if not cur.rowcount:
            continue
        try:
            reply(row["sender"], f"Workforce {t['status']}: {t['title']}", report_text(conn, t))
        except (OSError, smtplib.SMTPException):
            conn.execute("DELETE FROM notified WHERE task_id=? AND status=?", (t["id"], t["status"]))
            raise
