import os, tempfile, unittest
from unittest import mock

from workforce import effects, tasks, telegram
from workforce.db import connect

os.environ["WORKFORCE_PROFILE"] = os.path.join(tempfile.mkdtemp(), "profile.md")
os.environ["WORKFORCE_PROMPTS"] = tempfile.mkdtemp()


class TelegramTests(unittest.TestCase):
    def setUp(self):
        self.c = connect(":memory:")
        self.addCleanup(self.c.close)
        p = mock.patch.dict(os.environ, {"TELEGRAM_CHAT_ID": "7"})
        p.start(); self.addCleanup(p.stop)
        self.sent, self.uid = [], 0

    def say(self, text, chat=7, quoted=None, kind="private"):
        self.uid += 1
        m = {"text": text, "chat": {"id": chat, "type": kind}}
        if quoted:
            m["reply_to_message"] = {"text": quoted}
        telegram.fetch_commands(self.c, call=lambda *a, **k: [{"update_id": self.uid, "message": m}],
                                reply=lambda to, t: self.sent.append((to, t)))

    def test_owner_message_starts_a_task(self):
        self.say("find python jobs")
        t = tasks.list_tasks(self.c)[0]
        self.assertEqual((t["kind"], t["source"]), ("jobs.search", "telegram"))
        self.assertIn(t["id"], self.sent[0][1])

    def test_strangers_and_groups_are_ignored(self):
        self.say("find python jobs", chat=8)
        self.say("find python jobs", kind="group")
        self.assertEqual((tasks.list_tasks(self.c), self.sent), ([], []))

    def test_without_chat_id_only_tells_the_id(self):
        os.environ["TELEGRAM_CHAT_ID"] = ""
        self.say("build a todo app", chat=42)
        self.assertEqual(tasks.list_tasks(self.c), [])
        self.assertIn("TELEGRAM_CHAT_ID=42", self.sent[0][1])

    def test_asks_for_the_missing_part(self):
        self.say("find dentists")
        self.assertIn("city", self.sent[0][1])
        self.say("Lahore")
        self.assertEqual(tasks.list_tasks(self.c)[0]["payload"], {"category": "dentists", "city": "Lahore"})

    def test_reports_once_and_yes_approves(self):
        tid = tasks.create_task(self.c, "software.build", "t", {"prompt": "x"}, source="telegram")
        tasks.claim_next(self.c, "w")
        with self.assertRaises(effects.AwaitingApproval):
            effects._approval_gate(self.c, tid, "k", "code.run_external", {"prompt": "x"})
        tasks.set_status(self.c, tid, "awaiting_approval")
        out = []
        for _ in range(2):
            telegram.send_reports(self.c, reply=lambda to, t: out.append(t))
        self.assertEqual(len(out), 1)
        self.say("yes", quoted=out[0])
        self.assertEqual(tasks.get_task(self.c, tid)["status"], "queued")

    def test_errors_never_show_the_token(self):
        with mock.patch.dict(os.environ, {"TELEGRAM_BOT_TOKEN": "bad token\n123"}):
            with self.assertRaises(OSError) as e:
                telegram.api("getMe")
        self.assertNotIn("123", str(e.exception))


if __name__ == "__main__":
    unittest.main()
