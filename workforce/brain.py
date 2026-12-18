"""Your profile and each bot's standing instructions, plus the LOCAL model that reads free text.

profile.md and prompts/ are private (git-ignored) and are only given to the local model.
"""
import os
import re
from pathlib import Path

from . import llm
from .agents import AGENTS

BY_ID = {a["id"]: a for a in AGENTS}
ACTIONS = ("jobs", "leads", "build", "status", "answer")


def profile():
    p = Path(os.environ.get("WORKFORCE_PROFILE", "./profile.md"))
    return p.read_text(encoding="utf-8-sig")[:3000] if p.is_file() else ""


def section(title):
    m = re.search(rf"^## {re.escape(title)}\s*\n(.*?)(?=^## |\Z)", profile(), re.M | re.S)
    return m[1].strip() if m else ""


def skills():
    """Search words from the '## Skills' section."""
    text = " ".join(line for line in section("Skills").splitlines() if ":" not in line)
    words = [w.strip(" .-").lower() if not w.strip().startswith(".") else w.strip().lower()
             for w in re.split(r"[,/()\n]|\band\b", text)]
    words = [re.sub(r"\s*engineering$", "", w).strip() for w in words]
    return list(dict.fromkeys(w for w in words if w))[:8]


def _file(agent):
    if agent not in BY_ID:
        raise ValueError(f"unknown agent: {agent}")
    return Path(os.environ.get("WORKFORCE_PROMPTS", "./prompts")) / f"{agent}.md"


def instructions(agent):
    f = _file(agent)
    return f.read_text(encoding="utf-8-sig")[:2000] if f.is_file() else ""


def set_instructions(agent, text):
    f = _file(agent)
    f.parent.mkdir(parents=True, exist_ok=True)
    f.write_text(text.strip()[:2000], encoding="utf-8")


def system_prompt(agent):
    a = BY_ID[agent]
    parts = [f"You are {a['name']}, the {a['role']} on the owner's small team."]
    if profile():
        parts.append("The owner's profile:\n" + profile())
    if instructions(agent):
        parts.append("The owner's standing instructions for you (follow them):\n" + instructions(agent))
    return "\n\n".join(parts)


def decide(text, agent):
    """What the owner wants, as {"action": ..., fields}. Only picks from a fixed list."""
    rules = (
        'Reply with JSON only. Choose one "action":\n'
        '"jobs" (search job listings; "query": short search words, empty to use the profile skills)\n'
        '"leads" (find businesses to sell to; needs "category" like dentist and "city")\n'
        '"build" (write software; "prompt": what to build)\n'
        '"status" (what the team is doing)\n'
        '"answer" (anything else, or a detail is missing; "reply": your answer or your question)\n'
        "You cannot send email or apply to jobs. Never claim you did something.")

    def valid(o):
        assert o["action"] in ACTIONS, f"action must be one of {ACTIONS}"
        if o["action"] == "leads":
            assert o.get("category") and o.get("city"), 'leads needs category and city, else use "answer"'
        if o["action"] == "build":
            assert o.get("prompt"), "build needs prompt"
        if o["action"] == "answer":
            assert o.get("reply"), "answer needs reply"

    return llm.json_chat([{"role": "system", "content": system_prompt(agent) + "\n\n" + rules},
                          {"role": "user", "content": text}], valid, model=llm.model_for("main"))
