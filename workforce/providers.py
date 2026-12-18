"""Free cloud models for CODING TASKS ONLY, tried in order, with a cooldown after rate limits.

Emails, leads and other private data never come through here; they use llm.py (local Ollama).
"""
import os
import re
import time

KEY_FOR = {"google": "GEMINI_API_KEY", "openrouter": "OPENROUTER_API_KEY", "groq": "GROQ_API_KEY"}

# Model ids change often. Override with WORKFORCE_CODE_MODELS; list them with `opencode models`.
DEFAULT_MODELS = ("google/gemini-3-flash-preview,openrouter/z-ai/glm-5.3:free,"
                  "groq/openai/gpt-oss-120b,openrouter/nvidia/nemotron-3-ultra-550b-a55b:free")

COOLDOWN_S = 3600
RATE_LIMIT = re.compile(r"rate.?limit|quota|too many requests|resource.?exhausted|\b429\b", re.I)


def configured_models(env=None):
    """Models from the list whose provider has an API key."""
    env = os.environ if env is None else env
    names = env.get("WORKFORCE_CODE_MODELS") or DEFAULT_MODELS
    return [m for m in (n.strip() for n in names.split(","))
            if m and env.get(KEY_FOR.get(m.split("/")[0], ""))]


def child_env(model, env=None):
    """Environment for the coding agent: only the key of the provider in use."""
    env = dict(os.environ if env is None else env)
    keep = KEY_FOR[model.split("/")[0]]
    for k in [k for k in env if k.endswith(("_API_KEY", "_TOKEN", "_SECRET", "_PASSWORD"))]:
        if k != keep:
            del env[k]
    if keep == "GEMINI_API_KEY":
        env["GOOGLE_GENERATIVE_AI_API_KEY"] = env[keep]
        del env[keep]
    return env


def cool_down(conn, model, seconds=COOLDOWN_S):
    conn.execute("CREATE TABLE IF NOT EXISTS cooldowns(model TEXT PRIMARY KEY, until REAL)")
    conn.execute("INSERT OR REPLACE INTO cooldowns VALUES(?,?)", (model, time.time() + seconds))


def available(conn, models):
    conn.execute("CREATE TABLE IF NOT EXISTS cooldowns(model TEXT PRIMARY KEY, until REAL)")
    busy = {r[0] for r in conn.execute("SELECT model FROM cooldowns WHERE until>?", (time.time(),))}
    return [m for m in models if m not in busy]
