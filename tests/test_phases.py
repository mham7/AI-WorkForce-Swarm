import os, tempfile, unittest
from pathlib import Path
from unittest import mock

from workforce import llm, mail, ops, talk, tasks, web
from workforce.db import connect
from workforce.handlers import HANDLERS, jobs, leads
from workforce.worker import process_one

# never read the owner's real profile or prompts
os.environ["WORKFORCE_PROFILE"] = os.path.join(tempfile.mkdtemp(), "profile.md")
os.environ["WORKFORCE_PROMPTS"] = tempfile.mkdtemp()

ME = "me@example.com"


def raw(subject, sender=ME, auth="mx.google.com; dmarc=pass header.from=example.com", mid="<1@x>",
        body="hi", extra=""):
    head = f"Authentication-Results: {auth}\r\n" if auth else ""
    return (f"{head}{extra}From: {sender}\r\nSubject: {subject}\r\nMessage-ID: {mid}\r\n\r\n{body}").encode()


class MailTests(unittest.TestCase):
    def setUp(self):
        self.c, self.sent = connect(":memory:"), []
        p = mock.patch.dict(os.environ, {"WORKFORCE_AUTHORIZED_SENDERS": ME, "WORKFORCE_MAIL": ME,
                                         "WORKFORCE_KEYWORD": "team"})
        p.start(); self.addCleanup(p.stop)

    def reply(self, *a):
        self.sent.append(a)

    def ingest(self, message, **kw):
        return mail.ingest(self.c, message, [ME], self.reply, **kw)

    def test_keyword_or_name_is_required(self):
        self.assertIsNone(self.ingest(raw("jobs: python", mid="<a>")))
        self.assertIsNone(self.ingest(raw("teamwork lunch", mid="<b>")))
        a = self.ingest(raw("team: find python jobs", mid="<c>"))
        b = self.ingest(raw("Scout, react", mid="<d>"))
        self.assertEqual([tasks.get_task(self.c, x)["kind"] for x in (a, b)], ["jobs.search"] * 2)
        self.assertIsNone(self.ingest(raw("team: find python jobs", mid="<c>")))
        self.assertEqual(self.sent, [])

    def test_writing_to_yourself(self):
        self.assertIsNone(self.ingest(raw("team status", auth=None, mid="<e>")))
        self.assertTrue(self.ingest(raw("team status", auth=None, mid="<f>"), sent_by_me=True))
        ours = raw("team status", auth=None, mid="<g>", extra="X-Workforce: 1\r\n")
        self.assertIsNone(self.ingest(ours, sent_by_me=True))

    def test_strangers_and_spoofs_are_ignored_silently(self):
        bad = (raw("team status", sender="evil@example.com"),
               raw("team status", auth="mx.google.com; dmarc=fail header.from=example.com"),
               raw("team status", auth="evil.host; dmarc=pass header.from=example.com"),
               raw("team status", auth="mx.google.com; dmarc=pass header.from=example.com.evil.io"))
        for m in bad:
            self.assertIsNone(self.ingest(m))
        self.assertEqual(self.sent, [])

    def test_asks_then_uses_the_answer(self):
        self.assertIsNone(self.ingest(raw("team: find jobs", mid="<h>")))
        subject = self.sent[0][1]
        tid = self.ingest(raw("Re: " + subject, mid="<i>", body="python\r\n> quoted"))
        self.assertEqual(tasks.get_task(self.c, tid)["payload"], {"query": "python"})

    def test_approve_by_reply(self):
        tid = self.ingest(raw("dex: build a tool", mid="<j>"))
        process_one(self.c, HANDLERS, "w")
        mail.send_reports(self.c, self.reply)
        subject = self.sent[-1][1]
        self.assertIn(tid, subject)
        self.ingest(raw("Re: " + subject, mid="<k>", body="maybe"))
        self.assertEqual(tasks.get_task(self.c, tid)["status"], "awaiting_approval")
        self.ingest(raw("Re: " + subject, mid="<l>", body="Yes"))
        self.assertEqual(tasks.get_task(self.c, tid)["status"], "queued")

    def test_email_cannot_supply_a_test_command(self):
        self.assertEqual(talk.understand("build: a tool; echo hi"),
                         ("software.build", {"prompt": "a tool; echo hi"}))

    def test_report_sent_once_also_for_office_tasks(self):
        tasks.create_task(self.c, "report.status", "s", source="gui")
        process_one(self.c, HANDLERS, "w")
        for _ in range(2):
            mail.send_reports(self.c, self.reply)
        self.assertEqual([x[0] for x in self.sent], [ME])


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
        self.assertEqual(jobs.rank([j("Python LATAM", "")], "python"), [])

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
