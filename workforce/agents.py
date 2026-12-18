"""The 12 agents and how task kinds map onto them."""
AGENTS = [
    dict(id="ceo",        name="Nova",   role="CEO / Orchestrator",    color="#f5c542", hair="#3b2a1a"),
    dict(id="jobhunter",  name="Scout",  role="Job Hunter",            color="#4da3ff", hair="#1a1a1a"),
    dict(id="career",     name="Sage",   role="Career Analyst",        color="#7c6cf0", hair="#5a3b1e"),
    dict(id="lead",       name="Hawk",   role="Lead Researcher",       color="#ff8a4c", hair="#222222"),
    dict(id="biz",        name="Quill",  role="Business Analyst",      color="#2fbf9b", hair="#6b3a1d"),
    dict(id="revenue",    name="Mint",   role="Revenue Strategist",    color="#8bd44a", hair="#2a2a2a"),
    dict(id="outreach",   name="Echo",   role="Outreach Agent",        color="#ff6fa8", hair="#7a4a1d"),
    dict(id="architect",  name="Archie", role="Software Architect",    color="#5ec8e8", hair="#444444"),
    dict(id="developer",  name="Dex",    role="Developer",             color="#9aa5ff", hair="#111111"),
    dict(id="qa",         name="Vex",    role="QA / Reviewer",         color="#e86a6a", hair="#2b1d12"),
    dict(id="recovery",   name="Phoenix", role="Recovery Agent",       color="#ffb347", hair="#8a2a1a"),
    dict(id="comms",      name="Relay",  role="Communication Agent",   color="#c58cf0", hair="#222233"),
]
AGENT_IDS = {a["id"] for a in AGENTS}

# longest matching prefix wins; anything unmatched is the CEO's job
KIND_MAP = [
    ("jobs.search", "jobhunter"), ("jobs.verify", "jobhunter"), ("jobs.match", "career"),
    ("jobs.draft", "career"), ("jobs.", "jobhunter"),
    ("leads.research", "lead"), ("leads.analyze", "biz"), ("leads.", "lead"),
    ("strategy.", "revenue"), ("outreach.", "outreach"),
    ("software.plan", "architect"), ("software.build", "developer"),
    ("software.review", "qa"), ("software.", "developer"),
    ("email.", "comms"), ("report.", "comms"), ("recover", "recovery"),
    ("orchestrate", "ceo"), ("demo.", "ceo"),
]


def agent_for(kind, payload=None):
    a = (payload or {}).get("agent")
    if a in AGENT_IDS:
        return a
    best = None
    for prefix, aid in KIND_MAP:
        if kind.startswith(prefix) and (best is None or len(prefix) > len(best[0])):
            best = (prefix, aid)
    return best[1] if best else "ceo"
