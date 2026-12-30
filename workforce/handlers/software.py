"""software.build: OpenCode writes the code, we run the test/build command, it fixes failures.
If no cloud model works (no key, bad key, rate limited, no OpenCode), the local model writes it.

payload: {"prompt": "...", "workspace": "name", "test_cmd": "...", "rounds": 4}
"""
import json
import os
import re
import shutil
import subprocess
import tempfile
import time
from pathlib import Path

from .. import brain, llm, providers
from ..tasks import Deferred

# The agent's shell is deny-by-default. This limits mistakes; it is NOT a sandbox, because
# allowed interpreters can run any code.
PERMISSIONS = {
    "permission": {
        "edit": "allow",
        "webfetch": "deny",
        "external_directory": "deny",
        "bash": {"*": "deny", **{p: "allow" for p in (
            "python *", "python -m *", "pip install *", "pytest*", "node *", "npm install*",
            "npm test*", "npm run *", "dotnet new *", "dotnet build*", "dotnet test*",
            "dotnet run*", "dotnet add *", "git init*", "git status*", "git diff*", "git log*",
            "ls*", "dir*", "mkdir *")}},
    }
}
PROMPT = "Read TASK.md in the current directory and complete the task it describes."
TRUSTED_SOURCES = {"cli", "gui"}  # both need access to this PC
LOCAL_PROMPT = ('You write code. Reply with JSON only: {"files": [{"path": "relative/path", '
                '"content": "the complete file"}]}. Give every file you create or change, in full.')


def workspace_for(payload, task_id):
    name = payload.get("workspace") or task_id
    if not re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9._-]{0,60}", name):
        raise ValueError(f"bad workspace name: {name!r}")
    path = Path(os.environ.get("WORKFORCE_WORKSPACES", "./workspaces")).resolve() / name
    path.mkdir(parents=True, exist_ok=True)
    return path


def run_process(ctx, cmd, cwd, env, timeout, shell=False):
    """Run a command while keeping the task lease alive; pause/cancel kills the process tree."""
    with tempfile.TemporaryFile() as out:
        p = subprocess.Popen(cmd, cwd=cwd, env=env, shell=shell, stdin=subprocess.DEVNULL,
                             stdout=out, stderr=subprocess.STDOUT,
                             start_new_session=os.name != "nt")
        end = time.time() + timeout
        try:
            while p.poll() is None:
                ctx.checkpoint("running", {"pid": p.pid})
                if time.time() > end:
                    kill_tree(p)
                    break
                time.sleep(1)
        except BaseException:
            kill_tree(p)
            raise
        out.seek(0)
        return p.returncode, out.read().decode("utf-8", "replace")


def kill_tree(p):
    if os.name == "nt":
        subprocess.run(["taskkill", "/T", "/F", "/PID", str(p.pid)], capture_output=True)
    else:
        import signal
        try:
            os.killpg(p.pid, signal.SIGKILL)
        except ProcessLookupError:
            pass
    p.wait()


def run_agent(ctx, ws, instructions):
    """One coding turn: free cloud models first, the local model when none of them works."""
    exe = shutil.which("opencode")
    models = providers.configured_models() if exe else []
    if models:
        (ws / "TASK.md").write_text(instructions, encoding="utf-8")
    for model in providers.available(ctx.conn, models):
        env = providers.child_env(model)
        env["OPENCODE_CONFIG_CONTENT"] = json.dumps(PERMISSIONS)
        env["OPENCODE_DISABLE_CLAUDE_CODE"] = "1"  # keep personal ~/.claude notes off the cloud
        ctx.log(f"coding with {model}")
        code, output = run_process(ctx, [exe, "run", "--model", model, PROMPT], ws, env,
                                   int(os.environ.get("WORKFORCE_AGENT_TIMEOUT", "1800")))
        if code == 0:
            return model
        ctx.log(f"{model} failed (exit {code})", "warn", output=output[-1500:])
        limited = providers.RATE_LIMIT.search(output[-3000:])
        providers.cool_down(ctx.conn, model, providers.COOLDOWN_S if limited else 300)
    return run_local(ctx, ws, instructions)


def existing_code(ws, limit=6000):
    """The files already in the workspace, so the local model can fix them."""
    out = ""
    for f in sorted(ws.rglob("*")):
        parts = f.relative_to(ws).parts
        if (len(out) >= limit or not f.is_file() or f.name == "TASK.md"
                or any(x.startswith(".") or x in ("node_modules", "__pycache__", "bin", "obj")
                       for x in parts)):
            continue
        try:
            out += f"\n--- {'/'.join(parts)}\n{f.read_text(encoding='utf-8')}"
        except (UnicodeDecodeError, OSError):
            pass
    return out[:limit]


def safe_target(ws, path):
    """Where the local model may write: inside the workspace and nowhere under .git."""
    target = (ws / path).resolve()
    if (":" in path or ws not in target.parents
            or any(x.lower().startswith(".git") for x in target.relative_to(ws).parts)):
        raise ValueError(f"unsafe file path: {path!r}")
    return target


def run_local(ctx, ws, instructions):
    """The local model returns whole files. It cannot run commands or install anything."""
    model = llm.model_for("code")
    ctx.log(f"coding with the local model {model} (no cloud model worked); this is slow", "warn")
    if code := existing_code(ws):
        instructions += f"\n\nFiles now in the project:{code}"

    def validate(d):
        assert d["files"], "no files"
        for f in d["files"]:
            assert isinstance(f["content"], str), "content must be text"
            safe_target(ws, f["path"])

    try:
        d = llm.json_chat([{"role": "system", "content": LOCAL_PROMPT},
                           {"role": "user", "content": instructions}], validate,
                          model=model, num_ctx=8192, timeout=900, retries=1)
    except llm.LLMError as e:
        raise Deferred(1800, f"no cloud model worked and the local model did not answer: {e}")
    ctx.checkpoint("running", {})  # a pause or cancel during the wait stops us writing
    for f in d["files"]:
        target = safe_target(ws, f["path"])
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_text(f["content"], encoding="utf-8")
    return f"ollama/{model}"


def software_build(ctx):
    p = ctx.task["payload"]
    prompt, test_cmd = p["prompt"], p.get("test_cmd")
    ws = workspace_for(p, ctx.task["id"])
    if ctx.task["source"] not in TRUSTED_SOURCES:
        ctx.effect("approve-code", "code.run_external", lambda: True, idempotent=True,
                   payload={"prompt": prompt, "test_cmd": test_cmd})
    if rules := brain.instructions("developer"):  # goes to the cloud with the task
        prompt = f"{prompt}\n\nStanding instructions:\n{rules}"
    instructions, output = prompt, ""
    for n in range(1, int(p.get("rounds", 4)) + 1):
        model = run_agent(ctx, ws, instructions)
        if not test_cmd:
            return {"workspace": str(ws), "model": model, "tested": False}
        env = {k: v for k, v in os.environ.items()
               if not k.endswith(("_API_KEY", "_TOKEN", "_SECRET", "_PASSWORD"))}
        code, output = run_process(ctx, test_cmd, ws, env, 900, shell=True)
        ctx.log(f"round {n}: test command exit {code}")
        if code == 0:
            return {"workspace": str(ws), "model": model, "tested": True, "rounds": n}
        instructions = (f"{prompt}\n\nThe code already exists here. `{test_cmd}` fails with exit "
                        f"{code}. Fix the cause. Output:\n```\n{output[-4000:]}\n```")
    raise RuntimeError(f"tests still failing after {n} rounds in {ws}: {output[-800:]}")
