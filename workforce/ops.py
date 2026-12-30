"""Always-on service loop, backups, single-instance lock and a settings check."""
import imaplib
import os
import shutil
import smtplib
import socket
import sqlite3
import sys
import time
from pathlib import Path

from . import mail, providers, telegram
from .handlers import HANDLERS
from .worker import process_one

LOCK_PORT = 8766


def single_instance(port=LOCK_PORT):
    """Two workers would 'recover' each other's running tasks, so allow only one."""
    s = socket.socket()
    try:
        s.bind(("127.0.0.1", port))
    except OSError:
        s.close()
        raise SystemExit("another workforce worker is already running")
    s.listen()
    return s  # keep a reference: closing it releases the lock


def backup(db_path, keep=7):
    d = Path(db_path).parent / "backups"
    d.mkdir(parents=True, exist_ok=True)
    out = d / f"workforce-{time.strftime('%Y%m%d')}.db"
    src, dst = sqlite3.connect(db_path), sqlite3.connect(out)
    try:
        src.backup(dst)
    finally:
        dst.close()
        src.close()
    for old in sorted(d.glob("workforce-*.db"))[:-keep]:
        old.unlink()
    return str(out)


def serve(conn, db_path, poll_s=5, mail_every=60):
    next_mail, backed_up = 0.0, ""
    print("serving; Ctrl+C to stop", file=sys.stderr)
    while True:
        day = time.strftime("%Y%m%d")
        if day != backed_up:
            backup(db_path)
            backed_up = day
        if mail.credentials() and time.time() >= next_mail:
            next_mail = time.time() + mail_every
            try:
                mail.fetch_commands(conn)
                mail.send_reports(conn)
            except (OSError, imaplib.IMAP4.error, smtplib.SMTPException) as e:
                print(f"mail check failed: {e}", file=sys.stderr)
        if telegram.token():
            try:
                telegram.fetch_commands(conn)
                telegram.send_reports(conn)
            except OSError as e:
                print(f"telegram check failed: {e}", file=sys.stderr)
        if process_one(conn, HANDLERS, f"worker-{os.getpid()}") is None:
            time.sleep(poll_s)
        else:
            next_mail = 0.0  # report the result straight away


def doctor():
    """Which parts are ready. Prints names only, never values."""
    checks = {
        "coding agent (opencode installed)": bool(shutil.which("opencode")),
        "local model (ollama installed)": bool(shutil.which("ollama")),
        "cloud keys set (not checked online)": bool(providers.configured_models()),
        "Gmail address + app password": bool(mail.credentials()),
        "authorized senders": bool(mail.allowlist()),
        "Telegram bot token + chat id": bool(telegram.token() and telegram.chat_id()),
    }
    return "\n".join(f"{'ok     ' if v else 'MISSING'} {k}" for k, v in checks.items())
