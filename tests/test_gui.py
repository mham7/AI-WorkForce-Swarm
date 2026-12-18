import os
import json, tempfile, threading, unittest, urllib.request, urllib.error
from pathlib import Path

from workforce import effects, tasks
from workforce.agents import agent_for
from workforce.db import connect
from workforce.gui.server import make_server
from workforce.gui.state import build_state

# never read the owner's real profile or prompts
os.environ["WORKFORCE_PROFILE"] = os.path.join(tempfile.mkdtemp(), "profile.md")
os.environ["WORKFORCE_PROMPTS"] = tempfile.mkdtemp()


class StateTests(unittest.TestCase):
    def test_agent_mapping(self):
        self.assertEqual(agent_for("software.build"), "developer")
        self.assertEqual(agent_for("software.review"), "qa")
        self.assertEqual(agent_for("jobs.match"), "career")
        self.assertEqual(agent_for("something.new"), "ceo")
        self.assertEqual(agent_for("jobs.search", {"agent": "lead"}), "lead")

    def test_states(self):
        c = connect(":memory:")
        a = tasks.create_task(c, "software.build", "Build X"); tasks.claim_next(c, "w")
        b = tasks.create_task(c, "leads.research", "Find leads"); tasks.claim_next(c, "w")
        tasks.set_status(c, b, "needs_review", only_from=("running",))
        s = {x["id"]: x for x in build_state(c)["agents"]}
        self.assertEqual(s["developer"]["state"], "working")
        self.assertEqual(s["lead"]["state"], "stuck")
        self.assertEqual(s["qa"]["state"], "idle")
        self.assertEqual(len(build_state(c)["agents"]), 12)


class ServerTests(unittest.TestCase):
    def setUp(self):
        self.db = str(Path(tempfile.mkdtemp()) / "g.db")
        self.srv = make_server(self.db, 0)
        threading.Thread(target=self.srv.serve_forever, daemon=True).start()
        self.addCleanup(self.srv.shutdown); self.addCleanup(self.srv.server_close)
        self.base = f"http://127.0.0.1:{self.srv.server_address[1]}"

    def call(self, path, data=None, token=None, host=None):
        h = {"Content-Type": "application/json"}
        if token: h["X-Token"] = token
        if host: h["Host"] = host
        req = urllib.request.Request(self.base + path, json.dumps(data).encode() if data else None, h)
        try:
            with urllib.request.urlopen(req) as r: return r.status, r.read().decode()
        except urllib.error.HTTPError as e: return e.code, e.read().decode()

    def test_page_and_state(self):
        code, html = self.call("/")
        self.assertEqual(code, 200); self.assertIn(self.srv.token, html); self.assertNotIn("__TOKEN__", html)
        code, body = self.call("/api/state"); self.assertEqual(code, 200)
        self.assertEqual(len(json.loads(body)["agents"]), 12)

    def test_actions_need_token_and_localhost(self):
        c = connect(self.db); tid = tasks.create_task(c, "jobs.search", "x")
        self.assertEqual(self.call("/api/action", {"action": "pause", "id": tid})[0], 403)
        self.assertEqual(self.call("/api/action", {"action": "pause", "id": tid}, token="wrong")[0], 403)
        self.assertEqual(self.call("/api/action", {"action": "pause", "id": tid}, token=self.srv.token, host="evil.com")[0], 403)
        self.assertEqual(tasks.get_task(c, tid)["status"], "queued")
        self.assertEqual(self.call("/api/action", {"action": "pause", "id": tid}, token=self.srv.token)[0], 200)
        self.assertEqual(tasks.get_task(c, tid)["status"], "paused")
        self.assertEqual(self.call("/api/action", {"action": "bogus", "id": tid}, token=self.srv.token)[0], 400)

    def test_new_task_and_detail(self):
        body = {"action": "new", "form": "jobs", "fields": {"query": "python"}}
        self.assertEqual(self.call("/api/action", body)[0], 403)
        code, out = self.call("/api/action", body, token=self.srv.token)
        self.assertEqual(code, 200)
        tid = json.loads(out)["id"]
        detail = json.loads(self.call(f"/api/task/{tid}")[1])
        self.assertEqual((detail["status"], detail["title"]), ("queued", "jobs: python"))
        for bad in ({"form": "jobs", "fields": {}}, {"form": "outreach", "fields": {}}, {"form": "jobs", "fields": []}):
            self.assertEqual(self.call("/api/action", {"action": "new", **bad}, token=self.srv.token)[0], 400)

    def test_approve_from_ui(self):
        from workforce.handlers import HANDLERS
        from workforce.worker import process_one
        c = connect(self.db); out = Path(self.db).parent / "o.txt"
        tid = tasks.create_task(c, "demo.approval", "send it", {"out": str(out)})
        process_one(c, HANDLERS, "w")
        st = json.loads(self.call("/api/state")[1])
        self.assertEqual(len(st["approvals"]), 1)
        self.call("/api/action", {"action": "approve", "id": st["approvals"][0]["id"]}, token=self.srv.token)
        process_one(c, HANDLERS, "w")
        self.assertEqual(out.read_text(), "sent\n")


if __name__ == "__main__":
    unittest.main()
