import contextlib
import json
import sqlite3
import time
from pathlib import Path

SCHEMA = """
CREATE TABLE IF NOT EXISTS tasks(
 id TEXT PRIMARY KEY, kind TEXT NOT NULL, title TEXT NOT NULL,
 payload TEXT NOT NULL DEFAULT '{}', status TEXT NOT NULL DEFAULT 'queued',
 priority INTEGER NOT NULL DEFAULT 5, attempts INTEGER NOT NULL DEFAULT 0,
 max_attempts INTEGER NOT NULL DEFAULT 3, lease_owner TEXT, lease_expires REAL,
 run_after REAL NOT NULL DEFAULT 0, dedupe_key TEXT UNIQUE, source TEXT,
 result TEXT, last_error TEXT, created_at REAL NOT NULL, updated_at REAL NOT NULL);
CREATE INDEX IF NOT EXISTS idx_tasks_status ON tasks(status, priority, created_at);
CREATE TABLE IF NOT EXISTS events(
 id INTEGER PRIMARY KEY AUTOINCREMENT, task_id TEXT, ts REAL NOT NULL,
 level TEXT NOT NULL, msg TEXT NOT NULL, data TEXT);
CREATE TABLE IF NOT EXISTS checkpoints(
 task_id TEXT NOT NULL, step TEXT NOT NULL, data TEXT NOT NULL, ts REAL NOT NULL,
 PRIMARY KEY(task_id, step));
CREATE TABLE IF NOT EXISTS effects(
 key TEXT NOT NULL, task_id TEXT NOT NULL, kind TEXT NOT NULL, status TEXT NOT NULL,
 verifiable INTEGER NOT NULL DEFAULT 0, payload TEXT, result TEXT, ts REAL NOT NULL,
 PRIMARY KEY(task_id, key));
CREATE TABLE IF NOT EXISTS approvals(
 id INTEGER PRIMARY KEY AUTOINCREMENT, task_id TEXT NOT NULL, key TEXT NOT NULL,
 action TEXT NOT NULL, payload TEXT, status TEXT NOT NULL DEFAULT 'pending',
 ts REAL NOT NULL, decided_ts REAL, UNIQUE(task_id, key));
"""


def connect(path):
    """Open the DB. synchronous=FULL + WAL so a power cut cannot corrupt committed state."""
    if str(path) != ":memory:":
        Path(path).parent.mkdir(parents=True, exist_ok=True)
    conn = sqlite3.connect(str(path), timeout=30, isolation_level=None)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA journal_mode=WAL")
    conn.execute("PRAGMA synchronous=FULL")
    conn.execute("PRAGMA busy_timeout=30000")
    conn.executescript(SCHEMA)
    return conn


@contextlib.contextmanager
def tx(conn):
    conn.execute("BEGIN IMMEDIATE")
    try:
        yield conn
    except BaseException:
        conn.execute("ROLLBACK")
        raise
    else:
        conn.execute("COMMIT")


def log_event(conn, task_id, level, msg, data=None):
    conn.execute(
        "INSERT INTO events(task_id, ts, level, msg, data) VALUES(?,?,?,?,?)",
        (task_id, time.time(), level, msg, json.dumps(data) if data is not None else None),
    )
