import tempfile
import os
import unittest
from pathlib import Path
from unittest import mock

from workforce import brain, llm, tasks
from workforce.db import connect
from workforce.handlers import HANDLERS
from workforce.talk import understand
from workforce.worker import process_one

# never read the owner's real profile or prompts
os.environ["WORKFORCE_PROFILE"] = os.path.join(tempfile.mkdtemp(), "profile.md")
os.environ["WORKFORCE_PROMPTS"] = tempfile.mkdtemp()


class BrainTests(unittest.TestCase):
    def setUp(self):
        self.p = Path(os.environ["WORKFORCE_PROFILE"])
        self.p.write_text("## Skills\n.NET / C#, React, Python (FastAPI), AI engineering\n\nYears:\n\n## What I offer\n- Websites\n",
                          encoding="utf-8")
        self.addCleanup(self.p.unlink)

    def test_profile(self):
        self.assertEqual(brain.skills(), [".net", "c#", "react", "python", "fastapi", "ai"])
        self.assertEqual(brain.section("What I offer"), "- Websites")
        self.assertEqual(understand("find jobs"), ("jobs.search", {}))

    def test_instructions_reach_the_model(self):
        brain.set_instructions("jobhunter", "Only senior roles.")
        self.assertIn("Only senior roles.", brain.system_prompt("jobhunter"))
        with self.assertRaises(ValueError):
            brain.set_instructions("../x", "no")

    def test_free_text_starts_a_task(self):
        c = connect(":memory:")
        tid = tasks.create_task(c, "agent.prompt", "t", {"text": "need remote work", "agent": "ceo"}, source="gui")
        with mock.patch.object(llm, "chat", return_value='{"action":"build","prompt":"a todo app"}'):
            process_one(c, HANDLERS, "w")
        child = tasks.get_task(c, tasks.get_task(c, tid)["result"]["started"])
        self.assertEqual((child["kind"], child["source"], child["payload"]),
                         ("software.build", "gui", {"prompt": "a todo app"}))
