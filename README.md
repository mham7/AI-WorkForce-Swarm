# Personal AI Workforce (local, $0)

Email-controlled multi-agent system for job hunting, lead research and software builds.
**Status: Phases 0-8 built (Telegram skipped); Gmail not yet tested against a real account (see docs/ARCHITECTURE.md).**

## Quick start
```bash
python scripts/inspect_hardware.py          # Phase 0 - read-only, installs nothing
cp .env.example .env                        # then edit models after Phase 0
python -m unittest discover -s tests        # 23 tests, stdlib only, no installs
python -m workforce.cli add demo.approval "test" --payload '{"out":"out.txt"}'
python -m workforce.cli run --once          # -> awaiting_approval
python -m workforce.cli approvals && python -m workforce.cli approve 1
python -m workforce.cli run --once          # -> done
```
Requires only Python 3.10+. Ollama (free) is needed from Phase 4 on.

## Coding agent
`software.build` tasks write, test and fix code using free cloud models through OpenCode.
Setup for a second laptop, usage and safety limits: [docs/CODING.md](docs/CODING.md).

## Email, jobs, leads and auto-start
See [docs/OPERATE.md](docs/OPERATE.md).

## The office game (GUI)
```bash
python -m workforce.gui --demo     # simulated activity so you can see it work today
python -m workforce.gui            # live view of your real task database
```
Opens http://127.0.0.1:8765. Each of the 12 agents is a pixel character: typing at the desk when working,
waving when it needs your approval, sweating when stuck, wandering to the lounge when idle. Click a character
for details; add quests, click one to see its log and result, approve/reject "scrolls" and pause/resume/cancel.
Queued quests only run while `python -m workforce.cli serve` is running.
Localhost-only, action token per run, no internet or installs needed.

## Commands
`add | list | show | pause | resume | cancel | priority | approvals | approve | reject | run [--once] | recover`

## Guarantees (tested)
- State is in SQLite (WAL, synchronous=FULL): survives crashes and power cuts.
- External actions use intent -> act -> done records. After a crash they are never blindly repeated:
  verified-done -> skipped, verified-not-done -> retried, unknowable -> `needs_review` (you decide).
- Sending outreach, applying, deploying, spending and deleting are approval-gated in code, not by prompt.
- Sender allowlist + SPF/DKIM/DMARC check; external text is fenced and scanned as untrusted.
- Local LLM calls retry, validate JSON and self-repair; failures never crash the worker.

## Limits (honest)
- The laptop must be on and awake for work to run. Plugged in, sleep off.
- Single worker process is the supported setup (startup recovery assumes it).
- Small local models do routine work well; they will not reliably do autonomous software engineering.
  Phase 6 therefore uses strict plans, tests and a reviewer pass, and keeps you in the loop.

## Backup
Stop the worker, copy `data/workforce.db` (and `-wal`/`-shm` if present). Restore = copy it back.
