import os, sys, tempfile, unittest
from unittest import mock

from workforce import llm, providers, tasks
from workforce.db import connect
from workforce.handlers import HANDLERS, software
from workforce.worker import process_one

# never read the owner's real profile or prompts
os.environ["WORKFORCE_PROFILE"] = os.path.join(tempfile.mkdtemp(), "profile.md")
os.environ["WORKFORCE_PROMPTS"] = tempfile.mkdtemp()

KEYS = {"GEMINI_API_KEY": "g", "GROQ_API_KEY": "q", "OPENROUTER_API_KEY": ""}


class ProviderTests(unittest.TestCase):
    def test_only_models_with_keys(self):
        got = providers.configured_models(KEYS)
        self.assertEqual({m.split("/")[0] for m in got}, {"google", "groq"})

    def test_child_env_keeps_only_one_key(self):
        env = providers.child_env("groq/x", {**KEYS, "GITHUB_TOKEN": "t", "PATH": "p"})
        self.assertEqual(env, {"GROQ_API_KEY": "q", "PATH": "p"})


class BuildTests(unittest.TestCase):
    """The agent process is faked; the loop, fallback and queue behaviour are real."""

    def setUp(self):
        self.c = connect(":memory:")
        d = tempfile.mkdtemp()
        p = mock.patch.dict(os.environ, {**KEYS, "WORKFORCE_WORKSPACES": d,
                                         "WORKFORCE_CODE_MODELS": "google/a,groq/b"})
        p.start(); self.addCleanup(p.stop)
        w = mock.patch.object(software.shutil, "which", return_value="opencode")
        w.start(); self.addCleanup(w.stop)
        self.models = []
        self.local = mock.patch.object(llm, "chat", side_effect=llm.LLMError("ollama is off"))
        self.chat = self.local.start(); self.addCleanup(self.local.stop)

    def run_task(self, agent, source="cli", **payload):
        real = software.run_process

        def fake(ctx, cmd, cwd, env, timeout, shell=False):
            if shell:
                return real(ctx, cmd, cwd, env, timeout, shell)
            self.models.append(cmd[3])
            return agent(cmd[3], cwd)

        tid = tasks.create_task(self.c, "software.build", "t", {"prompt": "x", **payload},
                                source=source)
        with mock.patch.object(software, "run_process", fake):
            process_one(self.c, HANDLERS, "w")
        return tasks.get_task(self.c, tid)

    def test_fixes_failing_test_and_falls_back(self):
        def agent(model, ws):
            if model == "google/a":
                return 1, "429 Too Many Requests"
            n = len(self.models)
            (ws / "main.py").write_text("raise SystemExit(%d)" % (0 if n > 2 else 1))
            return 0, ""

        t = self.run_task(agent, test_cmd=f'"{sys.executable}" main.py')
        self.assertEqual(t["status"], "done", t["last_error"])
        self.assertEqual(t["result"]["rounds"], 2)
        self.assertEqual(self.models, ["google/a", "groq/b", "groq/b"])

    def test_all_limited_defers_without_burning_attempt(self):
        t = self.run_task(lambda m, ws: (1, "quota exceeded"))
        self.assertEqual((t["status"], t["attempts"]), ("queued", 0))

    def test_local_model_writes_code_when_cloud_fails(self):
        self.chat.side_effect = None
        self.chat.return_value = '{"files": [{"path": "src/main.py", "content": "print(1)"}]}'
        t = self.run_task(lambda m, ws: (1, "API key not valid"),
                          test_cmd=f'"{sys.executable}" src/main.py')
        self.assertEqual(t["status"], "done", t["last_error"])
        self.assertEqual(t["result"]["model"], "ollama/qwen2.5:3b")

    def test_local_model_cannot_write_outside_workspace(self):
        self.chat.side_effect = None
        for path in ("../x.py", "C:/x.py", ".git/hooks/pre-commit"):
            self.chat.return_value = '{"files": [{"path": "%s", "content": "x"}]}' % path
            t = self.run_task(lambda m, ws: (1, "no"))
            self.assertEqual(t["status"], "queued", path)
            self.assertIn("unsafe file path", t["last_error"] or "")

    def test_outside_source_needs_approval(self):
        t = self.run_task(lambda m, ws: (0, ""), source="email")
        self.assertEqual(t["status"], "awaiting_approval")
        self.assertEqual(self.models, [])

    def test_workspace_cannot_escape(self):
        t = self.run_task(lambda m, ws: (0, ""), workspace="../x")
        self.assertIn("bad workspace", t["last_error"])
