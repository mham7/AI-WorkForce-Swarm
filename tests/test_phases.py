import os, tempfile, unittest
from pathlib import Path
from unittest import mock

from workforce import llm, mail, ops, tasks, web
from workforce.db import connect
from workforce.handlers import HANDLERS, jobs, leads
from workforce.worker import process_one

ME = "me@example.com"


def raw(subject, sender=ME, auth="mx.google.com; dmarc=pass header.from=example.com", mid="<1@x>"):
    head = f"Authentication-Results: {auth}\r\n" if auth else ""
    return (f"{head}From: {sender}\r\nSubject: {subject}\r\nMessage-ID: {mid}\r\n\r\nhi").encode()


class MailTests(unittest.TestCase):
    def setUp(self):
        self.c, self.sent = connect(":memory:"), []
        p = mock.patch.dict(os.environ, {"WORKFORCE_AUTHORIZED_SENDERS": ME})
        p.start(); self.addCleanup(p.stop)

    def ingest(self, message):
        return mail.ingest(self.c, message, [ME], lambda *a: self.sent.append(a))

    def test_command_creates_one_task(self):
        a = self.ingest(raw("jobs: python"))
        self.assertEqual(a, self.ingest(raw("Re: jobs: python")))
        self.assertEqual(tasks.get_task(self.c, a)["source"], "email")

    def test_strangers_and_spoofs_are_ignored_silently(self):
        for m in (raw("status", sender="evil@example.com"), raw("status", auth=None),
                  raw("status", auth="mx.google.com; dmarc=fail header.from=example.com"),
                  raw("status", auth="evil.host; dmarc=pass header.from=example.com"),
                  raw("status", auth="mx.google.com; dmarc=pass header.from=example.com.evil.io")):
            self.assertIsNone(self.ingest(m))
        self.assertEqual(self.sent, [])

    def test_email_cannot_supply_a_test_command_or_approve(self):
        kind, payload = mail.parse_command("build: a tool; echo hi")
        self.assertEqual((kind, payload), ("software.build", {"prompt": "a tool; echo hi"}))
        self.assertIsNone(mail.parse_command("approve: 1"))

    def test_report_sent_once(self):
        self.ingest(raw("status"))
        process_one(self.c, HANDLERS, "w")
        for _ in range(2):
            mail.send_reports(self.c, lambda *a: self.sent.append(a))
        self.assertEqual(len(self.sent), 1)
        self.assertEqual(self.sent[0][0], ME)


class OutreachTests(unittest.TestCase):
    def test_nothing_sent_until_approved(self):
        c = connect(":memory:")
        env = {"WORKFORCE_MAIL": "w@example.com", "WORKFORCE_MAIL_APP_PASSWORD": "x"}
        with mock.patch.dict(os.environ, env), mock.patch.object(mail, "send") as send:
            tid = tasks.create_task(c, "outreach.send", "t", {"to": "a@b.com", "subject": "s", "body": "b"})
            process_one(c, HANDLERS, "w")
            self.assertEqual(tasks.get_task(c, tid)["status"], "awaiting_approval")
            send.assert_not_called()


class SearchTests(unittest.TestCase):
    def test_eligibility_and_ranking(self):
        self.assertEqual([jobs.eligibility(x) for x in ("Worldwide", "USA only", "", "Asia")],
                         ["yes", "no", "check", "yes"])
        j = lambda t, loc: dict(title=t, company="c", url="u", location=loc, tags="")
        got = jobs.rank([j("Python dev", "USA"), j("Python lead", ""), j("Python eng", "Anywhere"),
                         j("Chef", "Anywhere")], "python")
        self.assertEqual([x["title"] for x in got], ["Python eng", "Python lead"])

    def test_leads_score_and_local_draft(self):
        data = {"elements": [{"tags": {"name": "A", "website": "w"}},
                             {"tags": {"name": "B", "phone": "1", "email": "b@b.com"}}]}
        d = tempfile.mkdtemp()
        with mock.patch.dict(os.environ, {"WORKFORCE_REPORTS": d}), \
             mock.patch.object(web, "get_json", return_value=data), \
             mock.patch.object(llm, "chat", return_value="DRAFT"):
            c = connect(":memory:")
            tid = tasks.create_task(c, "leads.research", "t", {"category": "dentists", "city": "Lahore"})
            process_one(c, HANDLERS, "w")
            t = tasks.get_task(c, tid)
        self.assertEqual(t["status"], "done", t["last_error"])
        text = t["result"]["summary"]
        self.assertLess(text.index("90/100 B"), text.index("0/100 A"))
        self.assertIn("DRAFT", text)

    def test_query_injection_is_stripped(self):
        self.assertNotIn('"];', leads.query_for('den"];tist', 'La"];hore'))


class OpsTests(unittest.TestCase):
    def test_backup_and_lock(self):
        d = Path(tempfile.mkdtemp()) / "w.db"
        connect(str(d)).close()
        self.assertTrue(Path(ops.backup(str(d))).exists())
        ops.single_instance(0).close()
