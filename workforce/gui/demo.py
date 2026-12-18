"""Simulated office activity so you can see the game working before real agents exist (Phase 4+).
Writes ONLY to a separate demo database."""
import json
import random
import time

from .. import tasks
from ..db import connect, log_event

TEMPLATES = [
    ("jobs.search", "Search remote AI roles open to Pakistan"), ("jobs.verify", "Verify eligibility: 9 listings"),
    ("jobs.match", "Score 12 shortlisted roles vs CV"), ("jobs.draft", "Draft tailored cover note"),
    ("leads.research", "Find evidence-backed prospects: dental clinics"), ("leads.analyze", "Score lead: slow site, no booking form"),
    ("strategy.pricing", "Package audit + automation offer"), ("outreach.draft", "Draft audit offer for prospect #4"),
    ("software.plan", "Plan: invoice-parser MVP"), ("software.build", "Build milestone 2: API + tests"),
    ("software.review", "Review milestone 1 diff"), ("email.command", "Parse command from authorized sender"),
    ("orchestrate.plan", "Prioritise this week's queue"),
]


def run(db_path, stop=lambda: False):
    c = connect(db_path)
    while not stop():
        active = [t for t in tasks.list_tasks(c) if t["status"] in ("queued", "running", "awaiting_approval")]
        while len(active) < 9:
            k, title = random.choice(TEMPLATES)
            tasks.create_task(c, k, title, {}, random.randint(1, 8), source="demo")
            active.append({})
        running = tasks.list_tasks(c, "running")
        if len(running) < 5:
            tasks.claim_next(c, "demo")
        for t in running:
            r = random.random()
            if r < 0.22:
                tasks.complete(c, t["id"], "demo", {"demo": True})
            elif r < 0.30 and t["kind"].startswith(("outreach", "jobs.draft")):
                c.execute("INSERT OR IGNORE INTO approvals(task_id,key,action,payload,ts) VALUES(?,?,?,?,?)",
                          (t["id"], "send-1", "email.send_external", json.dumps({"to": "prospect@example.com"}), time.time()))
                tasks.set_status(c, t["id"], "awaiting_approval", only_from=("running",))
            elif r < 0.33:
                tasks.set_status(c, t["id"], "needs_review", note="demo", only_from=("running",))
            elif r < 0.36:
                log_event(c, t["id"], "warn", "recovery: resumed from last checkpoint after crash")
        for t in tasks.list_tasks(c, "needs_review"):
            if random.random() < 0.15:
                tasks.resume(c, t["id"])
        time.sleep(1.3)
