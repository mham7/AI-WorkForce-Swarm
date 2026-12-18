"""Turns what you type or email into a task. Plain rules, no model, so it never guesses."""
import os
import re

from . import brain
from .agents import AGENTS

HELP = ("I didn't get that. Try: 'find python jobs', 'find dentists in Lahore', "
        "'build a todo app' or 'status'. Or click a character and tell them directly.")
CODERS = ("developer", "architect", "qa")
JOBS = ("jobhunter", "career")
LEADS = ("lead", "biz", "revenue")


NAMES = {a["name"].lower(): a["id"] for a in AGENTS}


def keyword():
    return os.environ.get("WORKFORCE_KEYWORD", "team").strip().lower() or "team"


def addressed(subject):
    """(agent or None, rest) if the line starts with the keyword or an agent's name, else None."""
    s = re.sub(r"^\s*((re|fwd?):\s*)+", "", " ".join((subject or "").split()), flags=re.I)
    names = "|".join(map(re.escape, [keyword(), *NAMES]))
    m = re.match(rf"@?({names})(?![\w-])[\s,:-]*(.*)$", s, re.I)
    return (NAMES.get(m[1].lower()), m[2].strip()) if m else None


def question_for(text):
    """(question, template) for an incomplete request; {} takes the answer."""
    s = " ".join((text or "").split())
    if re.fullmatch(r"(?:please )?(?:(?:find|search|get)(?: me)? )?jobs?:?", s, re.I):
        return "What kind of jobs? For example: python, react, data entry.", "find {} jobs"
    if m := re.fullmatch(r"(?:please )?(?:(?:find|search|get) (?:leads? (?:for )?)?|leads: *)(.+)", s, re.I):
        return f"Which city should I search for {m[1]}?", f"leads: {m[1]} in {{}}"
    return "What should I do? For example: find python jobs, or build a todo app.", "{}"


def parse_command(s):
    """The explicit 'name: ...' form, as (kind, payload) or None."""
    name, sep, rest = s.partition(":")
    name, rest = name.strip().lower(), rest.strip()
    if name == "status" and not rest:
        return "report.status", {}
    if not sep or not rest:
        return None
    if name == "jobs":
        return "jobs.search", {"query": rest}
    if name == "leads":
        m = re.fullmatch(r"(.+?)\s+in\s+(.+)", rest, re.I)
        return ("leads.research", {"category": m[1], "city": m[2]}) if m else None
    if name == "build":
        return "software.build", {"prompt": rest}  # never a test_cmd from text: that is a shell
    return None


def understand(text, agent=None):
    """(kind, payload) or None. `agent` is the character you are talking to, if any."""
    s = " ".join((text or "").split())
    if not s:
        return None
    if m := re.fullmatch(r"(?:remember|instructions?)\s*:\s*(.+)", s, re.I):
        return "agent.remember", {"agent": agent or "ceo", "text": m[1]}
    command = parse_command(s)
    if command:
        return command
    low = s.lower()
    if low in ("status", "what are you doing", "what are you doing?", "report"):
        return "report.status", {}
    if brain.skills() and re.fullmatch(r"(?:please )?(?:(?:find|search|get)(?: me)? )?jobs?", s, re.I):
        return "jobs.search", {}  # search from the profile
    if m := re.fullmatch(r"(?:please )?(?:find|search|get|look for) (\S+(?: \S+)?) jobs?", s, re.I):
        return "jobs.search", {"query": m[1]}
    if m := re.fullmatch(r"(?:please )?(?:find|search|get) (?:leads? (?:for )?)?(.+?) in (.+)", s, re.I):
        return "leads.research", {"category": m[1], "city": m[2]}
    if re.match(r"(?:please )?(build|create|write|make|code|fix)\b", low) or agent in CODERS:
        return "software.build", {"prompt": s}
    if agent in JOBS and len(s.split()) <= 3:
        return "jobs.search", {"query": s}
    if agent in LEADS and (m := re.fullmatch(r"(.+?) in (.+)", s, re.I)):
        return "leads.research", {"category": m[1], "city": m[2]}
    return None  # anything else is for the model


def request(text, agent=None):
    """Like understand(), but free text becomes a prompt for the bot's model."""
    return understand(text, agent) or ("agent.prompt", {"text": text.strip(), "agent": agent or "ceo"})
