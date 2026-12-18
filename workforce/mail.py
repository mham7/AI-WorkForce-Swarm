"""Gmail over IMAP/SMTP with an app password: a conversation with the workforce.

You write "team: find python jobs" (or "scout: python"). It answers, asks what is missing and asks
before risky steps; you reply. The mailbox is only read: no message is changed or deleted.
"""
import email
import imaplib
import os
import re
import smtplib
import time
from datetime import date, timedelta
from email.message import EmailMessage
from email.policy import default

from . import effects, security, talk, tasks

REPORTABLE = ("done", "failed", "needs_review", "awaiting_approval")
TAG = re.compile(r"\[(T\d{8}-[0-9a-f]{6}|Q\d+)\]")
MARK = "X-Workforce"  # on our own mail, so it is never read back as an instruction
TABLES = """
CREATE TABLE IF NOT EXISTS mail_tasks(task_id TEXT PRIMARY KEY, sender TEXT);
CREATE TABLE IF NOT EXISTS notified(task_id TEXT, status TEXT, ts REAL, PRIMARY KEY(task_id,status));
CREATE TABLE IF NOT EXISTS questions(id INTEGER PRIMARY KEY AUTOINCREMENT, sender TEXT, template TEXT, open INTEGER DEFAULT 1);
CREATE TABLE IF NOT EXISTS mail_seen(key TEXT PRIMARY KEY);
"""


def help_text():
    k = talk.keyword()
    return (f"Start the subject with '{k}' or an agent's name:\n  {k}: find python jobs\n"
            f"  {k}: find dentists in Lahore\n  dex: build a todo app\n  {k}: status")


def credentials():
    user = os.environ.get("WORKFORCE_MAIL", "").strip().lower()
    pwd = os.environ.get("WORKFORCE_MAIL_APP_PASSWORD", "").replace(" ", "")
    return (user, pwd) if user and pwd else None


def allowlist():
    """Who may give orders. With nothing set, only the mailbox's own address."""
    raw = os.environ.get("WORKFORCE_AUTHORIZED_SENDERS") or os.environ.get("AUTHORIZED_SENDERS") \
        or os.environ.get("WORKFORCE_MAIL", "")
    return [a.strip().lower() for a in raw.split(",") if a.strip()]


def verified_sender(msg, allowed, sent_by_me=False):
    """The From address if it is allowed AND proven: either Gmail's DMARC pass, or (writing to
    yourself) Gmail filed it as sent by this account and it never passed an outside server."""
    addr = security.parse_sender(str(msg.get("From", "")))
    if not security.is_authorized(str(msg.get("From", "")), allowed) or len(msg.get_all("From", [])) != 1:
        return None
    results = msg.get_all("Authentication-Results", [])
    own = os.environ.get("WORKFORCE_MAIL", "").strip().lower()
    if sent_by_me and addr == own and not results:
        return addr
    top = " ".join(str(results[0]).lower().split()) if results else ""  # Gmail's is on top
    domain = re.escape(addr.rsplit("@", 1)[-1])
    ok = top.startswith("mx.google.com;") and re.search(
        rf"dmarc=pass[^;]*header\.from={domain}(?![\w.-])", top)
    return addr if ok else None


def first_line(msg):
    """The first line the person typed, ignoring quoted text."""
    part = msg.get_body(preferencelist=("plain",))
    for line in (part.get_content() if part else "").splitlines():
        line = line.strip()
        if line.startswith(">") or re.match(r"On .+wrote:$", line):
            break
        if line:
            return line
    return ""


def ingest(conn, raw, allowed, reply, sent_by_me=False):
    """Handle one raw message. Returns the task id it created or acted on, else None."""
    conn.executescript(TABLES)
    msg = email.message_from_bytes(raw, policy=default)
    if msg.get(MARK):
        return None
    sender = verified_sender(msg, allowed, sent_by_me)
    mid = str(msg.get("Message-ID", "")).strip()
    if not sender or not mid:
        return None  # silent: never reply to strangers
    if not conn.execute("INSERT OR IGNORE INTO mail_seen VALUES(?)", (mid,)).rowcount:
        return None
    subject = str(msg.get("Subject", ""))
    tag = TAG.search(subject)
    if tag and re.match(r"\s*re:", subject, re.I):
        return answer(conn, sender, tag[1], first_line(msg), mid, reply)
    to_us = talk.addressed(subject)
    if not to_us:
        return None  # ordinary mail, not for the workforce
    agent, text = to_us
    return start(conn, sender, text or first_line(msg), agent, mid, reply)


def start(conn, sender, text, agent, mid, reply):
    if not talk.understand(text, agent) and talk.question_for(text)[1] != "{}":
        question, template = talk.question_for(text)  # a known request with one thing missing
        qid = conn.execute("INSERT INTO questions(sender,template) VALUES(?,?)", (sender, template)).lastrowid
        reply(sender, f"Workforce needs to know [Q{qid}]", question + "\n\nReply with just the answer.")
        return None
    if not text:
        reply(sender, "Workforce: what should I do?", help_text())
        return None
    kind, payload = talk.request(text, agent)
    tid = tasks.create_task(conn, kind, text[:120], payload, source="email", dedupe_key=mid)
    conn.execute("INSERT OR IGNORE INTO mail_tasks VALUES(?,?)", (tid, sender))
    return tid


def answer(conn, sender, tag, line, mid, reply):
    """A reply to one of our mails: the answer to a question, or yes/no for an approval."""
    if tag.startswith("Q"):
        q = conn.execute("SELECT * FROM questions WHERE id=? AND sender=? AND open=1",
                         (tag[1:], sender)).fetchone()
        if not q or not line:
            return None
        conn.execute("UPDATE questions SET open=0 WHERE id=?", (q["id"],))
        return start(conn, sender, q["template"].replace("{}", line), None, mid, reply)
    pending = conn.execute("SELECT id FROM approvals WHERE task_id=? AND status='pending'", (tag,)).fetchall()
    if not pending:  # a reply to a result: carry on the conversation
        t = tasks.get_task(conn, tag)
        if not t or not line:
            return None
        before = str((t["result"] or {}).get("summary", ""))[:1200]
        text = f"Earlier I asked: {t['title']}\nYou answered: {before}\nNow I say: {line}"
        new = tasks.create_task(conn, "agent.prompt", line[:120], {"text": text, "agent": "ceo"},
                                source="email", dedupe_key=mid)
        conn.execute("INSERT OR IGNORE INTO mail_tasks VALUES(?,?)", (new, sender))
        return new
    word = line.lower().strip(" .!")
    if word not in ("yes", "approve", "ok", "no", "reject"):
        reply(sender, f"Workforce needs a yes or no [{tag}]", "Reply YES to approve or NO to reject.")
        return None
    for row in pending:
        effects.decide(conn, row["id"], word not in ("no", "reject"))
    return tag


def send(to, subject, body):
    user, pwd = credentials()
    m = EmailMessage()
    m["From"], m["To"], m["Subject"] = user, to, " ".join(subject.split())[:200]
    if subject.startswith("Workforce"):
        m[MARK] = "1"
    m.set_content(body)
    with smtplib.SMTP_SSL("smtp.gmail.com", 465, timeout=60) as s:
        s.login(user, pwd)
        s.send_message(m)


def fetch_commands(conn, reply=send):
    user, pwd = credentials()
    allowed = allowlist()
    conn.executescript(TABLES)
    since = (date.today() - timedelta(days=1)).strftime("%d-%b-%Y")
    made = []
    box = imaplib.IMAP4_SSL("imap.gmail.com", timeout=60)
    try:
        box.login(user, pwd)
        box.select("INBOX", readonly=True)
        for sender in allowed:  # only download mail claiming to be from allowed senders
            # not UNSEEN: Gmail marks mail you send yourself as already read
            _, data = box.uid("search", None, "FROM", f'"{sender}"', "SINCE", since)
            for uid in data[0].split():
                key = "uid:" + uid.decode()
                if conn.execute("SELECT 1 FROM mail_seen WHERE key=?", (key,)).fetchone():
                    continue
                _, parts = box.uid("fetch", uid, "(X-GM-LABELS BODY.PEEK[])")
                raw = parts[0][1]
                labels = parts[0][0] + b" ".join(p for p in parts[1:] if isinstance(p, bytes))
                tid = ingest(conn, raw, allowed, reply, sent_by_me=b"\\Sent" in labels)
                conn.execute("INSERT OR IGNORE INTO mail_seen VALUES(?)", (key,))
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
        rows = conn.execute("SELECT action,payload FROM approvals WHERE task_id=? AND status='pending'",
                            (t["id"],)).fetchall()
        what = "\n\n".join(f"{r['action']}\n{(r['payload'] or '')[:2000]}" for r in rows)
        return f"May I do this?\n\n{what}\n\nReply YES to approve or NO to reject."
    return f"Status: {t['status']}.\n{(t.get('last_error') or '')[:600]}"


def send_reports(conn, reply=send):
    """One mail per (task, status). Tasks from the office or command line go to the owner."""
    conn.executescript(TABLES)
    allowed = allowlist()
    if not allowed:
        return
    senders = {r["task_id"]: r["sender"] for r in conn.execute("SELECT * FROM mail_tasks")}
    for t in tasks.list_tasks(conn):
        if t["status"] not in REPORTABLE or t["updated_at"] < time.time() - 86400:
            continue
        to = senders.get(t["id"], allowed[0])
        if to not in allowed:
            continue
        cur = conn.execute("INSERT OR IGNORE INTO notified VALUES(?,?,?)",
                           (t["id"], t["status"], time.time()))
        if not cur.rowcount:
            continue
        try:
            reply(to, f"Workforce {t['status']}: {t['title']} [{t['id']}]", report_text(conn, t))
        except (OSError, smtplib.SMTPException):
            conn.execute("DELETE FROM notified WHERE task_id=? AND status=?", (t["id"], t["status"]))
            raise
