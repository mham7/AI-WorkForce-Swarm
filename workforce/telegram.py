"""Talk to the workforce in a private Telegram chat (Bot API, standard library only).

Only the chat in TELEGRAM_CHAT_ID is obeyed. Messages pass through Telegram's servers.
"""
import json
import os
import re
import time
import urllib.request

from . import effects, mail, talk, tasks

TAG = re.compile(r"T\d{8}-[0-9a-f]{6}")
YES, NO = ("yes", "approve", "ok"), ("no", "reject")
HELP = ("Just tell me what you need:\n  find python jobs\n  find dentists in Lahore\n"
        "  build a todo app\n  status\nReply to one of my messages to follow up.")
TABLES = """
CREATE TABLE IF NOT EXISTS tg_state(key TEXT PRIMARY KEY, value TEXT);
CREATE TABLE IF NOT EXISTS tg_notified(task_id TEXT, status TEXT, PRIMARY KEY(task_id,status));
"""


def token():
    return os.environ.get("TELEGRAM_BOT_TOKEN", "").strip()


def chat_id():
    return os.environ.get("TELEGRAM_CHAT_ID", "").strip()


def api(method, **params):
    try:
        req = urllib.request.Request(f"https://api.telegram.org/bot{token()}/{method}",
                                     json.dumps(params).encode(), {"Content-Type": "application/json"})
        with urllib.request.urlopen(req, timeout=30) as r:
            return json.loads(r.read())["result"]
    except OSError:
        raise
    except Exception as e:  # these messages can contain the URL, which holds the token
        raise OSError(f"telegram {method} failed ({type(e).__name__})") from None


def send(chat, text):
    api("sendMessage", chat_id=chat, text=text[:4000])


def _get(conn, key):
    r = conn.execute("SELECT value FROM tg_state WHERE key=?", (key,)).fetchone()
    return r["value"] if r else None


def _set(conn, key, value):
    conn.execute("INSERT OR REPLACE INTO tg_state VALUES(?,?)", (key, value))


def _new(conn, kind, title, payload, uid):
    tid = tasks.create_task(conn, kind, title[:120], payload, source="telegram",
                            dedupe_key=f"tg-{uid}")
    return tid, f"On it [{tid}]. I will message you when it is done."


def handle(conn, text, quoted, uid):
    """One message from the owner. Returns what to say back."""
    if text.lower() in ("/start", "/help", "help"):
        return HELP
    tag = TAG.search(text) or TAG.search(quoted)
    words = TAG.sub("", text).strip(" .!/").lower()
    if words in YES + NO:
        waiting = sorted({r["task_id"] for r in effects.pending_approvals(conn)})
        if tag:
            waiting = [t for t in waiting if t == tag[0]]
        if len(waiting) > 1:
            return "More than one is waiting. Reply to the message you mean: " + ", ".join(waiting)
        if waiting:
            for r in effects.pending_approvals(conn):
                if r["task_id"] == waiting[0]:
                    effects.decide(conn, r["id"], words in YES)
            return ("Approved " if words in YES else "Rejected ") + waiting[0]
        if words in NO or tag:
            return "Nothing is waiting for that answer."
    template = _get(conn, "question")
    if template:  # the answer to what we just asked
        _set(conn, "question", "")
        text = template.replace("{}", text)
    elif tag and (t := tasks.get_task(conn, tag[0])):
        before = str((t["result"] or {}).get("summary", ""))[:1200]
        follow = f"Earlier I asked: {t['title']}\nYou answered: {before}\nNow I say: {text}"
        return _new(conn, "agent.prompt", text, {"text": follow, "agent": "ceo"}, uid)[1]
    agent, rest = talk.addressed(text) or (None, text)
    if not rest:
        return HELP
    if not talk.understand(rest, agent):
        question, ask = talk.question_for(rest)  # a known request with one thing missing
        if ask != "{}":
            _set(conn, "question", ask)
            return question
    kind, payload = talk.request(rest, agent)
    return _new(conn, kind, rest, payload, uid)[1]


def fetch_commands(conn, call=api, reply=send):
    conn.executescript(TABLES)
    owner = chat_id()
    for u in call("getUpdates", offset=int(_get(conn, "offset") or 0), timeout=0):
        m = u.get("message") or {}
        chat = m.get("chat") or {}
        text = (m.get("text") or "").strip()
        out = None
        if text and chat.get("type") == "private":
            if not owner:  # setup: tell them the id to put in .env, and do nothing else
                out = f"Your chat id is {chat['id']}. Add TELEGRAM_CHAT_ID={chat['id']} to .env and restart."
            elif str(chat.get("id")) == owner:
                out = handle(conn, text, (m.get("reply_to_message") or {}).get("text", ""), u["update_id"])
        _set(conn, "offset", str(u["update_id"] + 1))  # before replying: never act twice
        if out:
            reply(chat["id"], out)


def send_reports(conn, reply=send):
    """One message per (task, status), whoever started the task."""
    conn.executescript(TABLES)
    owner = chat_id()
    if not owner:
        return
    for t in tasks.list_tasks(conn):
        if t["status"] not in mail.REPORTABLE or t["updated_at"] < time.time() - 86400:
            continue
        key = (t["id"], t["status"])
        if not conn.execute("INSERT OR IGNORE INTO tg_notified VALUES(?,?)", key).rowcount:
            continue
        try:
            reply(owner, f"{t['status']}: {t['title']} [{t['id']}]\n\n{mail.report_text(conn, t)}")
        except OSError:
            conn.execute("DELETE FROM tg_notified WHERE task_id=? AND status=?", key)
            raise
