# Architecture

Deterministic core (this repo today) + LLM "agents" that are just handlers on the queue.

```
Gmail (Phase 3) -> security (allowlist, auth, untrusted fencing) -> create_task(dedupe_key=message id)
                                   |
                         SQLite: tasks / events / checkpoints / effects / approvals
                                   |
                  worker (claim w/ lease) -> handler(ctx) -> checkpoint / effect(approval-gated)
                                   |
                    llm.py (Ollama, role routing fast/main/code, JSON repair)
```
Agents = handler functions per task kind, not 12 always-on processes. The orchestrator is
deterministic code that creates child tasks; models are called only where judgment is needed.

## Roadmap
| Phase | Scope | Status |
|---|---|---|
| 0 | scripts/inspect_hardware.py, model + cost proposal | script done; needs your report |
| 1-2 | DB, queue, retries, recovery, approvals, LLM client | done, 18 tests |
| 3 | Gmail OAuth, command parsing, reports | next |
| 4 | Job discovery + Pakistan-eligibility verification | |
| 5 | Lead research, 100-point scoring, drafts | |
| 6 | Software workflow, isolated workspaces, QA agent | |
| 7 | Auto-start (Task Scheduler/systemd/launchd), health checks, backups | |
| 8 | Dashboard, optional Telegram | |
