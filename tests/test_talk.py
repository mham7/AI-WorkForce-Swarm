import unittest

from workforce.talk import understand


class TalkTests(unittest.TestCase):
    def test_plain_words(self):
        self.assertEqual(understand("find python jobs"), ("jobs.search", {"query": "python"}))
        self.assertEqual(understand("find dentists in Lahore"),
                         ("leads.research", {"category": "dentists", "city": "Lahore"}))
        self.assertEqual(understand("build a todo app")[0], "software.build")
        self.assertEqual(understand("status"), ("report.status", {}))

    def test_character_gives_context(self):
        self.assertEqual(understand("react", "jobhunter"), ("jobs.search", {"query": "react"}))
        self.assertEqual(understand("a snake game", "developer")[0], "software.build")

    def test_unclear_is_not_guessed(self):
        self.assertIsNone(understand("hello there"))
        self.assertIsNone(understand("send email to bob", "outreach"))
        self.assertIsNone(understand(""))
